-- Persistent Single-Session WhatsApp Gateway & RBAC-Scoped Employee Outbox

-- 1. Phone normalization helper (E.164, defaults 10-digit numbers to +91)
CREATE OR REPLACE FUNCTION public.normalize_whatsapp_number(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = 'public'
AS $$
DECLARE
  v_clean text;
  v_digits text;
BEGIN
  IF p_raw IS NULL OR trim(p_raw) = '' THEN
    RETURN NULL;
  END IF;

  v_clean := regexp_replace(trim(p_raw), '[\s\-\(\)]', '', 'g');

  IF v_clean ~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN v_clean;
  END IF;

  v_digits := regexp_replace(v_clean, '[^0-9]', '', 'g');

  IF v_digits ~ '^0[6-9][0-9]{9}$' THEN
    RETURN '+91' || substr(v_digits, 2);
  END IF;

  IF v_digits ~ '^[6-9][0-9]{9}$' THEN
    RETURN '+91' || v_digits;
  END IF;

  IF v_digits ~ '^[1-9][0-9]{10,14}$' THEN
    RETURN '+' || v_digits;
  END IF;

  RETURN NULL;
END;
$$;

-- 2. Employee WhatsApp fields on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS whatsapp_number text,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.profiles_normalize_whatsapp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_norm text;
BEGIN
  IF NEW.whatsapp_number IS NOT NULL AND trim(NEW.whatsapp_number) <> '' THEN
    v_norm := public.normalize_whatsapp_number(NEW.whatsapp_number);
    IF v_norm IS NULL THEN
      RAISE EXCEPTION 'Invalid WhatsApp number. Enter 10-digit mobile or E.164 format like +919876543210';
    END IF;
    NEW.whatsapp_number := v_norm;
  ELSE
    NEW.whatsapp_number := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_normalize_whatsapp ON public.profiles;
CREATE TRIGGER trg_profiles_normalize_whatsapp
  BEFORE INSERT OR UPDATE OF whatsapp_number ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_normalize_whatsapp();

-- 3. Extend notification_preferences for WhatsApp toggles
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS whatsapp_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS whatsapp_assignments boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS whatsapp_documents boolean NOT NULL DEFAULT true;

-- 4. Single-session WhatsApp Gateway State table
CREATE TABLE IF NOT EXISTS public.whatsapp_gateway_state (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  status text NOT NULL DEFAULT 'disconnected'
    CHECK (status IN ('disconnected', 'qr_ready', 'connecting', 'connected', 'error')),
  qr_data_url text,
  connected_phone text,
  connected_name text,
  session_client_id text NOT NULL DEFAULT 'adruva-main',
  logout_requested boolean NOT NULL DEFAULT false,
  reconnect_requested boolean NOT NULL DEFAULT false,
  last_heartbeat_at timestamptz,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.whatsapp_gateway_state (id, status)
VALUES (1, 'disconnected')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.whatsapp_gateway_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners and admins can view whatsapp gateway state" ON public.whatsapp_gateway_state;
CREATE POLICY "Owners and admins can view whatsapp gateway state"
  ON public.whatsapp_gateway_state FOR SELECT TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

DROP POLICY IF EXISTS "Owners and admins can update whatsapp gateway state" ON public.whatsapp_gateway_state;
CREATE POLICY "Owners and admins can update whatsapp gateway state"
  ON public.whatsapp_gateway_state FOR UPDATE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role))
  WITH CHECK (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

-- 5. Durable WhatsApp Outbox table
CREATE TABLE IF NOT EXISTS public.whatsapp_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid REFERENCES public.notifications(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  phone text NOT NULL,
  event_type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  entity_url text,
  dedup_key text UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  error_message text,
  external_message_id text,
  scheduled_for timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS whatsapp_outbox_pending_idx
  ON public.whatsapp_outbox (status, scheduled_for)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS whatsapp_outbox_user_created_idx
  ON public.whatsapp_outbox (user_id, created_at DESC);

ALTER TABLE public.whatsapp_outbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners and admins can view whatsapp outbox" ON public.whatsapp_outbox;
CREATE POLICY "Owners and admins can view whatsapp outbox"
  ON public.whatsapp_outbox FOR SELECT TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

-- 6. Automatically enqueue WhatsApp notification on public.notifications insert
CREATE OR REPLACE FUNCTION public.enqueue_whatsapp_from_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_status public.user_status;
  v_phone text;
  v_opt_in boolean;
  v_pref record;
  v_whatsapp_enabled boolean := true;
  v_assignments boolean := true;
  v_documents boolean := true;
  v_due_today boolean := true;
  v_due_tomorrow boolean := true;
  v_overdue boolean := true;
  v_entity_url text := NULL;
BEGIN
  SELECT status, public.normalize_whatsapp_number(whatsapp_number), whatsapp_opt_in
  INTO v_status, v_phone, v_opt_in
  FROM public.profiles
  WHERE id = NEW.user_id;

  IF NOT FOUND OR v_status <> 'active'::public.user_status OR NOT COALESCE(v_opt_in, false) OR v_phone IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT whatsapp_enabled, whatsapp_assignments, whatsapp_documents, due_today, due_tomorrow, overdue
  INTO v_pref
  FROM public.notification_preferences
  WHERE user_id = NEW.user_id;

  IF FOUND THEN
    v_whatsapp_enabled := COALESCE(v_pref.whatsapp_enabled, true);
    v_assignments := COALESCE(v_pref.whatsapp_assignments, true);
    v_documents := COALESCE(v_pref.whatsapp_documents, true);
    v_due_today := COALESCE(v_pref.due_today, true);
    v_due_tomorrow := COALESCE(v_pref.due_tomorrow, true);
    v_overdue := COALESCE(v_pref.overdue, true);
  END IF;

  IF NOT v_whatsapp_enabled THEN
    RETURN NEW;
  END IF;

  IF NEW.type = 'assignment' AND NOT v_assignments THEN
    RETURN NEW;
  ELSIF NEW.type = 'document' AND NOT v_documents THEN
    RETURN NEW;
  ELSIF NEW.type = 'due_today' AND NOT v_due_today THEN
    RETURN NEW;
  ELSIF NEW.type = 'due_tomorrow' AND NOT v_due_tomorrow THEN
    RETURN NEW;
  ELSIF NEW.type = 'overdue' AND NOT v_overdue THEN
    RETURN NEW;
  END IF;

  IF NEW.task_id IS NOT NULL AND NEW.type IN ('assignment', 'overdue', 'due_today', 'due_tomorrow') THEN
    v_entity_url := '/tasks';
  ELSIF NEW.type IN ('lead_won', 'client_created') THEN
    v_entity_url := '/clients';
  END IF;

  INSERT INTO public.whatsapp_outbox (
    notification_id,
    user_id,
    phone,
    event_type,
    title,
    message,
    entity_url,
    dedup_key
  ) VALUES (
    NEW.id,
    NEW.user_id,
    v_phone,
    NEW.type,
    NEW.title,
    NEW.message,
    v_entity_url,
    'notif:' || NEW.id::text
  )
  ON CONFLICT (dedup_key) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_enqueue_whatsapp ON public.notifications;
CREATE TRIGGER trg_notifications_enqueue_whatsapp
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_whatsapp_from_notification();

-- 7. Notify authorized entity owner when a CRM document is uploaded
CREATE OR REPLACE FUNCTION public.notify_owner_on_document_upload()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_owner_id uuid := NULL;
  v_entity_label text := NULL;
  v_resource text := NULL;
BEGIN
  IF NEW.entity_type = 'lead' THEN
    SELECT assigned_to, name INTO v_owner_id, v_entity_label
    FROM public.leads WHERE id = NEW.entity_id;
    v_resource := 'leads';
  ELSIF NEW.entity_type = 'meeting' THEN
    SELECT assigned_to, name INTO v_owner_id, v_entity_label
    FROM public.leads WHERE id = NEW.entity_id;
    v_resource := 'meetings';
  ELSIF NEW.entity_type = 'client' THEN
    SELECT assigned_manager, client_name INTO v_owner_id, v_entity_label
    FROM public.clients WHERE id = NEW.entity_id;
    v_resource := 'clients';
  ELSIF NEW.entity_type = 'task' THEN
    SELECT assigned_to, task_title INTO v_owner_id, v_entity_label
    FROM public.tasks WHERE id = NEW.entity_id;
    v_resource := 'tasks';
  ELSIF NEW.entity_type = 'invoice' THEN
    SELECT c.assigned_manager, i.invoice_number INTO v_owner_id, v_entity_label
    FROM public.invoices i
    LEFT JOIN public.clients c ON c.id = i.client_id
    WHERE i.id = NEW.entity_id;
    v_resource := 'invoices';
  END IF;

  IF v_owner_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.uploaded_by IS NOT NULL AND v_owner_id = NEW.uploaded_by THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_crm_permission(v_owner_id, v_resource, 'read') THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (
    user_id,
    task_id,
    type,
    title,
    message,
    notification_date
  ) VALUES (
    v_owner_id,
    CASE WHEN NEW.entity_type = 'task' THEN NEW.entity_id ELSE NULL END,
    'document',
    'Document uploaded: ' || COALESCE(NEW.file_name, 'File'),
    COALESCE(NEW.file_name, 'A document') || ' was attached to ' || COALESCE(v_entity_label, NEW.entity_type) || '.',
    ((now() AT TIME ZONE 'Asia/Kolkata')::date)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_documents_notify_owner ON public.crm_documents;
CREATE TRIGGER trg_crm_documents_notify_owner
  AFTER INSERT ON public.crm_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_owner_on_document_upload();

-- 8. Atomic outbox batch claim RPC for the Node WhatsApp Gateway
CREATE OR REPLACE FUNCTION public.claim_whatsapp_outbox_batch(p_limit integer DEFAULT 5)
RETURNS SETOF public.whatsapp_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT id
    FROM public.whatsapp_outbox
    WHERE (
      (status = 'pending' AND scheduled_for <= now())
      OR (status = 'processing' AND locked_at < now() - interval '3 minutes')
    )
      AND attempts < max_attempts
    ORDER BY scheduled_for ASC, created_at ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 5), 25))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.whatsapp_outbox w
  SET status = 'processing',
      attempts = w.attempts + 1,
      locked_at = now()
  FROM picked
  WHERE w.id = picked.id
  RETURNING w.*;
END;
$$;

-- Restrict batch claim RPC to service_role only (not regular authenticated users)
REVOKE ALL ON FUNCTION public.claim_whatsapp_outbox_batch(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_whatsapp_outbox_batch(integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_outbox_batch(integer) TO service_role;
