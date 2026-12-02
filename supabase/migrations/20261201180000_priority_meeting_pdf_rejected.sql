-- Add 'rejected' status to lead_status enum
ALTER TYPE public.lead_status ADD VALUE IF NOT EXISTS 'rejected';

-- Migrate historical audit_booked / audit_done leads to in_progress
UPDATE public.leads
SET status = 'in_progress'
WHERE status IN ('audit_booked', 'audit_done');

-- Add priority_tier and Meeting workflow columns to leads
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS priority_tier text,
  ADD COLUMN IF NOT EXISTS moved_to_meeting boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS moved_to_meeting_at timestamptz,
  ADD COLUMN IF NOT EXISTS meeting_at timestamptz,
  ADD COLUMN IF NOT EXISTS meeting_notes text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leads_priority_tier_check'
  ) THEN
    ALTER TABLE public.leads
      ADD CONSTRAINT leads_priority_tier_check
      CHECK (priority_tier IS NULL OR priority_tier IN ('A1','A2','A3','B1','B2','B3','C1','C2','C3'));
  END IF;
END $$;

-- Lead PDF attachments table
CREATE TABLE IF NOT EXISTS public.lead_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  file_path text NOT NULL,
  file_size bigint,
  mime_type text NOT NULL DEFAULT 'application/pdf',
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lead_attachments_lead_id ON public.lead_attachments(lead_id);

ALTER TABLE public.lead_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view lead attachments" ON public.lead_attachments;
CREATE POLICY "Authenticated users can view lead attachments"
  ON public.lead_attachments FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated users can insert lead attachments" ON public.lead_attachments;
CREATE POLICY "Authenticated users can insert lead attachments"
  ON public.lead_attachments FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can delete lead attachments" ON public.lead_attachments;
CREATE POLICY "Authenticated users can delete lead attachments"
  ON public.lead_attachments FOR DELETE TO authenticated USING (true);

-- Storage bucket for lead PDFs
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('lead-pdfs', 'lead-pdfs', false, 20971520, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE SET allowed_mime_types = ARRAY['application/pdf'], file_size_limit = 20971520;

DROP POLICY IF EXISTS "Authenticated users can upload lead PDFs" ON storage.objects;
CREATE POLICY "Authenticated users can upload lead PDFs"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'lead-pdfs');

DROP POLICY IF EXISTS "Authenticated users can read lead PDFs" ON storage.objects;
CREATE POLICY "Authenticated users can read lead PDFs"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'lead-pdfs');

DROP POLICY IF EXISTS "Authenticated users can delete lead PDFs" ON storage.objects;
CREATE POLICY "Authenticated users can delete lead PDFs"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'lead-pdfs');
