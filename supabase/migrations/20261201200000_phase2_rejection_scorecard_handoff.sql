-- Phase 2: Rejection 5-point criteria, scraped lead fields, 5-point SQL gate, 21-point scorecard, and 8-point client handoff

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS rejection_reasons text[],
  ADD COLUMN IF NOT EXISTS rejection_notes text,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS website_url text,
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS primary_offer text,
  ADD COLUMN IF NOT EXISTS public_trigger text,
  ADD COLUMN IF NOT EXISTS observations text,
  ADD COLUMN IF NOT EXISTS sales_reviewed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sales_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS sql_gate_pain boolean,
  ADD COLUMN IF NOT EXISTS sql_gate_fit boolean,
  ADD COLUMN IF NOT EXISTS sql_gate_authority boolean,
  ADD COLUMN IF NOT EXISTS sql_gate_timeline boolean,
  ADD COLUMN IF NOT EXISTS sql_gate_budget boolean,
  ADD COLUMN IF NOT EXISTS scorecard_pain integer,
  ADD COLUMN IF NOT EXISTS scorecard_fit integer,
  ADD COLUMN IF NOT EXISTS scorecard_buyer integer,
  ADD COLUMN IF NOT EXISTS scorecard_timeline integer,
  ADD COLUMN IF NOT EXISTS scorecard_budget integer,
  ADD COLUMN IF NOT EXISTS scorecard_competitive integer,
  ADD COLUMN IF NOT EXISTS scorecard_total integer,
  ADD COLUMN IF NOT EXISTS scorecard_needs_owner_approval boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS converted_client_id uuid;

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS source_lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS handoff_dossier jsonb;

CREATE INDEX IF NOT EXISTS idx_leads_status_rejected ON public.leads(status) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_clients_source_lead_id ON public.clients(source_lead_id);
