-- Lead Profile Social/Logo Links, Contact Validation & Blue-Tick Verification,
-- Contact Change Audit Trail (lead_contact_history), and Lead-linked Tasks.

-- 1. Extend public.leads with branding, social/directory links, verification, and audit counters
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS company_logo_url text,
  ADD COLUMN IF NOT EXISTS linkedin_url text,
  ADD COLUMN IF NOT EXISTS instagram_url text,
  ADD COLUMN IF NOT EXISTS facebook_url text,
  ADD COLUMN IF NOT EXISTS directory_links jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS phone_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS phone_verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS phone_change_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_change_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS contact_change_reason text;

-- 2. Contact change audit trail table
CREATE TABLE IF NOT EXISTS public.lead_contact_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  field_name text NOT NULL CHECK (field_name IN ('phone', 'email')),
  old_value text,
  new_value text,
  revision_number integer NOT NULL DEFAULT 1,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  change_reason text
);

CREATE INDEX IF NOT EXISTS idx_lead_contact_history_lead_field
  ON public.lead_contact_history (lead_id, field_name, changed_at DESC);

ALTER TABLE public.lead_contact_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view lead contact history based on role" ON public.lead_contact_history;
CREATE POLICY "Users can view lead contact history based on role"
  ON public.lead_contact_history FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'leads', 'read')
    OR (lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  );

DROP POLICY IF EXISTS "Users can insert lead contact history based on role" ON public.lead_contact_history;
CREATE POLICY "Users can insert lead contact history based on role"
  ON public.lead_contact_history FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'leads', 'update')
    OR (lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  );

-- 3. Automatic BEFORE/AFTER triggers to track contact revisions and reset verification on edits
CREATE OR REPLACE FUNCTION public.prepare_lead_contact_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_phone_changed boolean := COALESCE(trim(NEW.phone), '') IS DISTINCT FROM COALESCE(trim(OLD.phone), '');
  v_email_changed boolean := lower(COALESCE(trim(NEW.email), '')) IS DISTINCT FROM lower(COALESCE(trim(OLD.email), ''));
BEGIN
  IF v_phone_changed THEN
    NEW.phone_change_count := COALESCE(OLD.phone_change_count, 0) + 1;
    NEW.phone_verified := false;
    NEW.phone_verified_by := NULL;
    NEW.phone_verified_at := NULL;
  ELSIF NEW.phone_verified IS DISTINCT FROM OLD.phone_verified THEN
    IF NEW.phone_verified THEN
      NEW.phone_verified_by := COALESCE(NEW.phone_verified_by, v_uid);
      NEW.phone_verified_at := COALESCE(NEW.phone_verified_at, now());
    ELSE
      NEW.phone_verified_by := NULL;
      NEW.phone_verified_at := NULL;
    END IF;
  END IF;

  IF v_email_changed THEN
    NEW.email_change_count := COALESCE(OLD.email_change_count, 0) + 1;
    NEW.email_verified := false;
    NEW.email_verified_by := NULL;
    NEW.email_verified_at := NULL;
  ELSIF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
    IF NEW.email_verified THEN
      NEW.email_verified_by := COALESCE(NEW.email_verified_by, v_uid);
      NEW.email_verified_at := COALESCE(NEW.email_verified_at, now());
    ELSE
      NEW.email_verified_by := NULL;
      NEW.email_verified_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prepare_lead_contact_audit ON public.leads;
CREATE TRIGGER trg_prepare_lead_contact_audit
  BEFORE UPDATE ON public.leads
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_lead_contact_audit();

CREATE OR REPLACE FUNCTION public.log_lead_contact_audit_trail()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := NULLIF(trim(COALESCE(NEW.contact_change_reason, '')), '');
  v_phone_changed boolean := COALESCE(trim(NEW.phone), '') IS DISTINCT FROM COALESCE(trim(OLD.phone), '');
  v_email_changed boolean := lower(COALESCE(trim(NEW.email), '')) IS DISTINCT FROM lower(COALESCE(trim(OLD.email), ''));
BEGIN
  IF v_phone_changed THEN
    INSERT INTO public.lead_contact_history (
      lead_id, field_name, old_value, new_value, revision_number, changed_by, change_reason
    )
    VALUES (
      NEW.id, 'phone', OLD.phone, NEW.phone, NEW.phone_change_count, v_uid, v_reason
    );

    INSERT INTO public.lead_activities (lead_id, type, content, created_by)
    VALUES (
      NEW.id,
      'contact_audit',
      'Phone updated (#' || NEW.phone_change_count || '): ' || COALESCE(NULLIF(OLD.phone, ''), '—') || ' → ' || COALESCE(NULLIF(NEW.phone, ''), '—') ||
      CASE WHEN v_reason IS NOT NULL THEN ' · Reason: ' || v_reason ELSE '' END,
      v_uid
    );
  ELSIF NEW.phone_verified IS DISTINCT FROM OLD.phone_verified THEN
    INSERT INTO public.lead_activities (lead_id, type, content, created_by)
    VALUES (
      NEW.id,
      'contact_audit',
      CASE WHEN NEW.phone_verified THEN 'Phone number verified (Blue Tick)' ELSE 'Phone verification removed' END,
      v_uid
    );
  END IF;

  IF v_email_changed THEN
    INSERT INTO public.lead_contact_history (
      lead_id, field_name, old_value, new_value, revision_number, changed_by, change_reason
    )
    VALUES (
      NEW.id, 'email', OLD.email, NEW.email, NEW.email_change_count, v_uid, v_reason
    );

    INSERT INTO public.lead_activities (lead_id, type, content, created_by)
    VALUES (
      NEW.id,
      'contact_audit',
      'Email updated (#' || NEW.email_change_count || '): ' || COALESCE(NULLIF(OLD.email, ''), '—') || ' → ' || COALESCE(NULLIF(NEW.email, ''), '—') ||
      CASE WHEN v_reason IS NOT NULL THEN ' · Reason: ' || v_reason ELSE '' END,
      v_uid
    );
  ELSIF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
    INSERT INTO public.lead_activities (lead_id, type, content, created_by)
    VALUES (
      NEW.id,
      'contact_audit',
      CASE WHEN NEW.email_verified THEN 'Email address verified (Blue Tick)' ELSE 'Email verification removed' END,
      v_uid
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_lead_contact_audit_trail ON public.leads;
CREATE TRIGGER trg_log_lead_contact_audit_trail
  AFTER UPDATE ON public.leads
  FOR EACH ROW
  EXECUTE FUNCTION public.log_lead_contact_audit_trail();

-- 4. Allow public.tasks to link directly to Leads (for In-Progress / Contacted Call & Follow-up tasks)
ALTER TABLE public.tasks
  ALTER COLUMN client_id DROP NOT NULL;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS task_type text NOT NULL DEFAULT 'general';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tasks'::regclass AND conname = 'tasks_task_type_check'
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_task_type_check
      CHECK (task_type IN ('general', 'call', 'follow_up', 'discovery', 'meeting_prep', 'proposal'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tasks'::regclass AND conname = 'tasks_entity_link_check'
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_entity_link_check
      CHECK (client_id IS NOT NULL OR lead_id IS NOT NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_lead_id
  ON public.tasks (lead_id)
  WHERE lead_id IS NOT NULL;

-- Expand tasks RLS policies so Lead assignees can also view/create/update lead-linked tasks
DROP POLICY IF EXISTS "Users can view tasks based on role" ON public.tasks;
CREATE POLICY "Users can view tasks based on role"
  ON public.tasks FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'read')
    OR (assigned_to = auth.uid())
    OR (lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  );

DROP POLICY IF EXISTS "Users can insert tasks based on role" ON public.tasks;
CREATE POLICY "Users can insert tasks based on role"
  ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'create')
    OR (lead_id IS NOT NULL AND lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  );

DROP POLICY IF EXISTS "Users can update tasks based on role" ON public.tasks;
CREATE POLICY "Users can update tasks based on role"
  ON public.tasks FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'update')
    OR (assigned_to = auth.uid())
    OR (lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  )
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'update')
    OR (assigned_to = auth.uid())
    OR (lead_id IS NOT NULL AND lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  );
