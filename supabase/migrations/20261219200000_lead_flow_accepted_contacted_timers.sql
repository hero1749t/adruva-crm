-- Lead Lifecycle State Machine: Accepted (Green), Contacted (1-5 Outreach Screenshots <= 8MB),
-- Contacted Sub-Statuses (Not Responded + Follow-up Schedule vs Responded + Response Evidence -> In Progress),
-- and Multi-Stage SLA Timers & Schedulers.

-- 1. Extend lead_status enum
ALTER TYPE public.lead_status ADD VALUE IF NOT EXISTS 'accepted';
ALTER TYPE public.lead_status ADD VALUE IF NOT EXISTS 'contacted';

-- 2. Add sub-status and stage timer/scheduler columns to public.leads
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS sub_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS contacted_at timestamptz,
  ADD COLUMN IF NOT EXISTS responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS next_followup_at timestamptz,
  ADD COLUMN IF NOT EXISTS followup_notes text,
  ADD COLUMN IF NOT EXISTS stage_sla_deadline_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.leads'::regclass AND conname = 'leads_sub_status_check'
  ) THEN
    ALTER TABLE public.leads
      ADD CONSTRAINT leads_sub_status_check
      CHECK (sub_status IN (
        'none',
        'pending_acceptance',
        'awaiting_outreach',
        'not_responded',
        'responded',
        'active_followup',
        'qualified'
      ));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_leads_sub_status ON public.leads (sub_status);
CREATE INDEX IF NOT EXISTS idx_leads_stage_sla_deadline ON public.leads (stage_sla_deadline_at)
  WHERE is_deleted = false AND status IN ('new_lead', 'accepted', 'contacted', 'in_progress');

-- Backfill timestamps/sub_status safely for existing records
UPDATE public.leads
SET assigned_at = COALESCE(assigned_at, created_at),
    sub_status = CASE
      WHEN status = 'new_lead' AND assigned_to IS NOT NULL THEN 'pending_acceptance'
      WHEN status = 'in_progress' THEN 'active_followup'
      WHEN status = 'lead_won' THEN 'qualified'
      ELSE 'none'
    END,
    stage_sla_deadline_at = CASE
      WHEN status = 'new_lead' AND assigned_to IS NOT NULL AND stage_sla_deadline_at IS NULL
        THEN COALESCE(assigned_at, created_at, now()) + interval '24 hours'
      ELSE stage_sla_deadline_at
    END
WHERE is_deleted = false AND sub_status = 'none';

-- 3. Validate screenshot evidence limits (<= 8MB image, max 5 per stage category per lead)
CREATE OR REPLACE FUNCTION public.crm_documents_validate_evidence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_existing_count integer;
BEGIN
  IF NEW.category IN ('outreach_evidence', 'response_evidence') THEN
    IF NEW.mime_type IS NULL OR NEW.mime_type NOT LIKE 'image/%' THEN
      RAISE EXCEPTION 'Evidence must be an image screenshot (PNG, JPG, or WEBP)';
    END IF;

    IF NEW.file_size IS NULL OR NEW.file_size <= 0 OR NEW.file_size > 8388608 THEN
      RAISE EXCEPTION 'Each evidence screenshot must be 8 MB or smaller (max 8388608 bytes)';
    END IF;

    IF NEW.entity_type = 'lead' AND COALESCE(NEW.lead_id, NEW.entity_id) IS NOT NULL THEN
      SELECT COUNT(*) INTO v_existing_count
      FROM public.crm_documents
      WHERE category = NEW.category
        AND COALESCE(lead_id, entity_id) = COALESCE(NEW.lead_id, NEW.entity_id);

      IF v_existing_count >= 5 THEN
        RAISE EXCEPTION 'Maximum 5 % screenshots allowed per lead', replace(NEW.category, '_', ' ');
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_documents_validate_evidence ON public.crm_documents;
CREATE TRIGGER trg_crm_documents_validate_evidence
  BEFORE INSERT ON public.crm_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.crm_documents_validate_evidence();

-- 4. Lead lifecycle state machine & stage SLA timer trigger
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
      IF NEW.status = 'new_lead' THEN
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

  -- Track assignment changes & reset Acceptance Scheduler when a new_lead is assigned
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    IF NEW.assigned_to IS NULL THEN
      NEW.assigned_at := NULL;
      IF NEW.status = 'new_lead' THEN
        NEW.sub_status := 'none';
        NEW.stage_sla_deadline_at := NULL;
      END IF;
    ELSE
      NEW.assigned_at := now();
      IF NEW.status = 'new_lead' THEN
        NEW.sub_status := 'pending_acceptance';
        NEW.stage_sla_deadline_at := now() + interval '24 hours';
      END IF;
    END IF;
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

    -- Transition -> in_progress (requires contacted + responded + response evidence; or reopen from rejected)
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

    -- Closed states clear stage timers
    ELSIF NEW.status::text IN ('lead_won', 'lead_lost', 'rejected') THEN
      NEW.sub_status := CASE WHEN NEW.status::text = 'lead_won' THEN 'qualified' ELSE 'none' END;
      NEW.stage_sla_deadline_at := NULL;

    -- Reopen to new_lead
    ELSIF NEW.status::text = 'new_lead' THEN
      NEW.sub_status := CASE WHEN NEW.assigned_to IS NOT NULL THEN 'pending_acceptance' ELSE 'none' END;
      NEW.stage_sla_deadline_at := CASE WHEN NEW.assigned_to IS NOT NULL THEN now() + interval '24 hours' ELSE NULL END;
    END IF;

  -- Intra-stage updates inside contacted or in_progress
  ELSE
    IF NEW.status::text = 'contacted' AND NEW.sub_status = 'not_responded' THEN
      IF NEW.next_followup_at IS NULL THEN
        RAISE EXCEPTION 'Follow-up schedule is required while lead is Not Responded';
      END IF;
      NEW.stage_sla_deadline_at := NEW.next_followup_at;
    ELSIF NEW.status::text = 'in_progress' AND NEW.next_followup_at IS DISTINCT FROM OLD.next_followup_at THEN
      NEW.stage_sla_deadline_at := COALESCE(NEW.next_followup_at, now() + interval '3 days');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_lead_flow_and_timers ON public.leads;
CREATE TRIGGER trg_enforce_lead_flow_and_timers
  BEFORE INSERT OR UPDATE ON public.leads
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_lead_flow_and_timers();

-- 5. Multi-stage Lead Timer sweep (feeds in-app bell & WhatsApp outbox)
CREATE OR REPLACE FUNCTION public.sweep_lead_stage_timers()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_count integer := 0;
  v_row record;
  v_title text;
  v_msg text;
BEGIN
  FOR v_row IN
    SELECT id, name, company_name, status::text AS status_text, sub_status, assigned_to, stage_sla_deadline_at
    FROM public.leads
    WHERE is_deleted = false
      AND assigned_to IS NOT NULL
      AND status::text IN ('new_lead', 'accepted', 'contacted', 'in_progress')
      AND stage_sla_deadline_at IS NOT NULL
      AND stage_sla_deadline_at <= now()
  LOOP
    IF v_row.status_text = 'new_lead' THEN
      v_title := 'Accept Lead Overdue';
      v_msg := v_row.name || ' is waiting to be Accepted or Rejected past its 24h SLA.';
    ELSIF v_row.status_text = 'accepted' THEN
      v_title := 'First Contact SLA Due';
      v_msg := v_row.name || ' was accepted — upload outreach screenshots and mark Contacted.';
    ELSIF v_row.status_text = 'contacted' THEN
      v_title := 'Scheduled Follow-up Due';
      v_msg := 'Follow-up scheduled for ' || v_row.name || ' (' || COALESCE(v_row.company_name, 'Lead') || ') is now due.';
    ELSE
      v_title := 'In-Progress Follow-up Due';
      v_msg := v_row.name || ' needs a scheduled follow-up update.';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = v_row.assigned_to
        AND n.notification_date = v_today
        AND n.title = v_title
        AND n.message = v_msg
    ) THEN
      INSERT INTO public.notifications (user_id, type, title, message, notification_date)
      VALUES (v_row.assigned_to, 'overdue', v_title, v_msg, v_today);
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('sweep-lead-stage-timers')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sweep-lead-stage-timers');

    PERFORM cron.schedule(
      'sweep-lead-stage-timers',
      '*/15 * * * *',
      'SELECT public.sweep_lead_stage_timers();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
