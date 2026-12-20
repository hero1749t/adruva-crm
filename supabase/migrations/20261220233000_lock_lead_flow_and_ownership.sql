-- Enforce strict lead lifecycle integrity:
-- 1. Never allow reverting back to 'new_lead' once a lead has progressed (accepted/contacted/in_progress/meeting_booked/lead_won/lead_lost).
-- 2. Lock ownership (assigned_to) once a lead has been accepted.
-- 3. Clear follow-up SLA/next_followup_at and prevent setting follow-ups on rejected/lost leads.

CREATE OR REPLACE FUNCTION public.enforce_lead_flow_and_timers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_outreach_count integer := 0;
  v_response_count integer := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.assigned_to IS NOT NULL THEN
      NEW.assigned_at := COALESCE(NEW.assigned_at, now());
      IF NEW.status::text = 'new_lead' THEN
        NEW.sub_status := 'pending_acceptance';
        NEW.stage_sla_deadline_at := COALESCE(NEW.stage_sla_deadline_at, NEW.assigned_at + interval '24 hours');
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- Skip strict user ownership transition checks when restoring or soft-deleting
  IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted THEN
    RETURN NEW;
  END IF;

  -- Rule 2: Lock ownership once a lead has been accepted (or progressed beyond new_lead)
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    IF OLD.status::text IN ('accepted', 'contacted', 'in_progress', 'meeting_booked', 'lead_won', 'lead_lost')
       OR OLD.accepted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Lead ownership is locked after acceptance and cannot be reassigned to another team member';
    END IF;

    IF NEW.assigned_to IS NULL THEN
      NEW.assigned_at := NULL;
      IF NEW.status::text = 'new_lead' THEN
        NEW.sub_status := 'none';
        NEW.stage_sla_deadline_at := NULL;
      END IF;
    ELSE
      NEW.assigned_at := now();
      IF NEW.status::text = 'new_lead' THEN
        NEW.sub_status := 'pending_acceptance';
        NEW.stage_sla_deadline_at := now() + interval '24 hours';
      END IF;
    END IF;
  END IF;

  -- Rule 3: Never allow scheduling follow-ups on rejected or lost leads
  IF NEW.status::text IN ('rejected', 'lead_lost') THEN
    NEW.next_followup_at := NULL;
    NEW.stage_sla_deadline_at := NULL;
  END IF;

  -- Handle status transitions
  IF NEW.status::text IS DISTINCT FROM OLD.status::text THEN
    -- Transition -> accepted (from new_lead only, assigned rep only)
    IF NEW.status::text = 'accepted' THEN
      IF OLD.status::text <> 'new_lead' THEN
        RAISE EXCEPTION 'Only leads in New Lead stage can be Accepted';
      END IF;
      IF NEW.assigned_to IS NULL THEN
        RAISE EXCEPTION 'Unassigned leads cannot be accepted. Assign this lead to a team member first.';
      END IF;
      IF v_uid IS NOT NULL AND NEW.assigned_to <> v_uid THEN
        RAISE EXCEPTION 'Only the assigned team member can accept this lead';
      END IF;

      NEW.accepted_at := COALESCE(NEW.accepted_at, now());
      NEW.accepted_by := COALESCE(NEW.accepted_by, v_uid, NEW.assigned_to);
      NEW.sub_status := 'awaiting_outreach';
      NEW.stage_sla_deadline_at := now() + interval '24 hours';

    -- Transition -> rejected from new_lead (assigned rep only)
    ELSIF NEW.status::text = 'rejected' AND OLD.status::text = 'new_lead' THEN
      IF NEW.assigned_to IS NULL THEN
        RAISE EXCEPTION 'Unassigned leads must be assigned before they can be accepted or rejected';
      END IF;
      IF v_uid IS NOT NULL AND NEW.assigned_to <> v_uid THEN
        RAISE EXCEPTION 'Only the assigned team member can reject a newly assigned lead';
      END IF;
      NEW.sub_status := 'none';
      NEW.stage_sla_deadline_at := NULL;
      NEW.next_followup_at := NULL;

    -- Transition -> contacted (from accepted only + requires 1..5 outreach screenshots <= 8MB)
    ELSIF NEW.status::text = 'contacted' THEN
      IF OLD.status::text <> 'accepted' THEN
        RAISE EXCEPTION 'Lead must be Accepted before moving to Contacted';
      END IF;

      SELECT COUNT(*) INTO v_outreach_count
      FROM public.crm_documents
      WHERE category = 'outreach_evidence'
        AND COALESCE(lead_id, entity_id) = NEW.id
        AND mime_type LIKE 'image/%'
        AND COALESCE(file_size, 0) BETWEEN 1 AND 8388608;

      IF v_outreach_count < 1 THEN
        RAISE EXCEPTION 'Upload 1 to 5 outreach evidence screenshots (max 8 MB each) before marking Contacted';
      END IF;

      NEW.contacted_at := COALESCE(NEW.contacted_at, now());
      IF NEW.sub_status NOT IN ('not_responded', 'responded') THEN
        NEW.sub_status := 'not_responded';
      END IF;

      IF NEW.sub_status = 'not_responded' THEN
        IF NEW.next_followup_at IS NULL THEN
          RAISE EXCEPTION 'Schedule the next follow-up date & time when the lead has not responded';
        END IF;
        NEW.stage_sla_deadline_at := NEW.next_followup_at;
      END IF;

    -- Transition -> in_progress
    ELSIF NEW.status::text = 'in_progress' THEN
      IF OLD.status::text IN ('new_lead', 'accepted') THEN
        RAISE EXCEPTION 'Lead must pass Accepted and Contacted (with response evidence) before In Progress';
      END IF;

      IF OLD.status::text = 'contacted' THEN
        IF NEW.sub_status NOT IN ('responded', 'active_followup') THEN
          RAISE EXCEPTION 'Lead must be marked Responded before moving from Contacted to In Progress';
        END IF;

        SELECT COUNT(*) INTO v_response_count
        FROM public.crm_documents
        WHERE category = 'response_evidence'
          AND COALESCE(lead_id, entity_id) = NEW.id
          AND mime_type LIKE 'image/%'
          AND COALESCE(file_size, 0) BETWEEN 1 AND 8388608;

        IF v_response_count < 1 THEN
          RAISE EXCEPTION 'Upload response evidence screenshot(s) (max 8 MB each) before moving to In Progress';
        END IF;

        NEW.responded_at := COALESCE(NEW.responded_at, now());
      END IF;

      NEW.sub_status := 'active_followup';
      NEW.stage_sla_deadline_at := COALESCE(NEW.next_followup_at, now() + interval '3 days');

    -- Transition -> meeting_booked (marks moved_to_meeting = true)
    ELSIF NEW.status::text = 'meeting_booked' THEN
      IF OLD.status::text IN ('new_lead', 'accepted', 'contacted', 'rejected', 'lead_lost') THEN
        RAISE EXCEPTION 'Lead must be In Progress before booking a Meeting';
      END IF;
      NEW.moved_to_meeting := true;
      NEW.moved_to_meeting_at := COALESCE(NEW.moved_to_meeting_at, now());
      NEW.sub_status := 'qualified';
      NEW.stage_sla_deadline_at := NULL;

    -- Closed states clear stage timers
    ELSIF NEW.status::text IN ('lead_won', 'lead_lost', 'rejected') THEN
      IF NEW.status::text = 'lead_won' AND OLD.status::text = 'meeting_booked' THEN
        NEW.moved_to_meeting := true;
        NEW.moved_to_meeting_at := COALESCE(NEW.moved_to_meeting_at, now());
      END IF;
      NEW.sub_status := CASE WHEN NEW.status::text = 'lead_won' THEN 'qualified' ELSE 'none' END;
      NEW.stage_sla_deadline_at := NULL;
      IF NEW.status::text IN ('lead_lost', 'rejected') THEN
        NEW.next_followup_at := NULL;
      END IF;

    -- Rule 1: Strictly block reverting back to new_lead after progression
    ELSIF NEW.status::text = 'new_lead' THEN
      IF OLD.status::text IN ('accepted', 'contacted', 'in_progress', 'meeting_booked', 'lead_won', 'lead_lost') THEN
        RAISE EXCEPTION 'Cannot revert lead back to New Lead once it has moved past New Lead (current status: %)', OLD.status::text;
      END IF;
      NEW.accepted_at := NULL;
      NEW.accepted_by := NULL;
      NEW.contacted_at := NULL;
      NEW.responded_at := NULL;
      NEW.next_followup_at := NULL;
      IF NEW.assigned_to IS NOT NULL THEN
        NEW.sub_status := 'pending_acceptance';
        NEW.stage_sla_deadline_at := now() + interval '24 hours';
      ELSE
        NEW.sub_status := 'none';
        NEW.stage_sla_deadline_at := NULL;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
