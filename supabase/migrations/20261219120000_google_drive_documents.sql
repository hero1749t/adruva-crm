-- Unified CRM Documents & Google Drive folder metadata

CREATE TABLE IF NOT EXISTS public.crm_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('lead', 'meeting', 'client', 'task', 'invoice', 'general')),
  entity_id uuid,
  entity_name text,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'general',
  filter_tags text[] NOT NULL DEFAULT '{}'::text[],
  file_name text NOT NULL,
  original_file_name text NOT NULL,
  mime_type text NOT NULL DEFAULT 'application/pdf',
  file_size bigint,
  storage_provider text NOT NULL DEFAULT 'google_drive' CHECK (storage_provider IN ('google_drive', 'r2', 'supabase')),
  storage_path text NOT NULL,
  drive_file_id text,
  drive_folder_id text,
  drive_folder_path text,
  drive_web_view_link text,
  drive_download_link text,
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_documents_entity ON public.crm_documents(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_crm_documents_lead_id ON public.crm_documents(lead_id);
CREATE INDEX IF NOT EXISTS idx_crm_documents_client_id ON public.crm_documents(client_id);
CREATE INDEX IF NOT EXISTS idx_crm_documents_task_id ON public.crm_documents(task_id);
CREATE INDEX IF NOT EXISTS idx_crm_documents_invoice_id ON public.crm_documents(invoice_id);
CREATE INDEX IF NOT EXISTS idx_crm_documents_category ON public.crm_documents(category);
CREATE INDEX IF NOT EXISTS idx_crm_documents_provider ON public.crm_documents(storage_provider);
CREATE INDEX IF NOT EXISTS idx_crm_documents_created_at ON public.crm_documents(created_at DESC);

ALTER TABLE public.crm_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view crm documents based on role" ON public.crm_documents;
CREATE POLICY "Users can view crm documents based on role"
  ON public.crm_documents FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR uploaded_by = auth.uid()
    OR (entity_type IN ('lead', 'meeting') AND (
      public.has_crm_permission(auth.uid(), 'leads', 'read')
      OR public.has_crm_permission(auth.uid(), 'meetings', 'read')
      OR lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid())
    ))
    OR (entity_type = 'client' AND (
      public.has_crm_permission(auth.uid(), 'clients', 'read')
      OR client_id IN (SELECT id FROM public.clients WHERE assigned_manager = auth.uid())
    ))
    OR (entity_type = 'task' AND (
      public.has_crm_permission(auth.uid(), 'tasks', 'read')
      OR task_id IN (SELECT id FROM public.tasks WHERE assigned_to = auth.uid())
    ))
    OR (entity_type = 'invoice' AND (
      public.has_crm_permission(auth.uid(), 'invoices', 'read')
      OR public.has_crm_permission(auth.uid(), 'payments', 'read')
      OR client_id IN (SELECT id FROM public.clients WHERE assigned_manager = auth.uid())
    ))
    OR entity_type = 'general'
  );

DROP POLICY IF EXISTS "Users can insert crm documents based on role" ON public.crm_documents;
CREATE POLICY "Users can insert crm documents based on role"
  ON public.crm_documents FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR (
      (uploaded_by IS NULL OR uploaded_by = auth.uid())
      AND (
        (entity_type IN ('lead', 'meeting') AND (
          public.has_crm_permission(auth.uid(), 'leads', 'update')
          OR public.has_crm_permission(auth.uid(), 'meetings', 'create')
          OR lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid())
        ))
        OR (entity_type = 'client' AND (
          public.has_crm_permission(auth.uid(), 'clients', 'update')
          OR client_id IN (SELECT id FROM public.clients WHERE assigned_manager = auth.uid())
        ))
        OR (entity_type = 'task' AND (
          public.has_crm_permission(auth.uid(), 'tasks', 'update')
          OR task_id IN (SELECT id FROM public.tasks WHERE assigned_to = auth.uid())
        ))
        OR (entity_type = 'invoice' AND (
          public.has_crm_permission(auth.uid(), 'invoices', 'update')
          OR public.has_crm_permission(auth.uid(), 'payments', 'update')
        ))
        OR entity_type = 'general'
      )
    )
  );

DROP POLICY IF EXISTS "Users can update crm documents based on role" ON public.crm_documents;
CREATE POLICY "Users can update crm documents based on role"
  ON public.crm_documents FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR uploaded_by = auth.uid()
  );

DROP POLICY IF EXISTS "Users can delete crm documents based on role" ON public.crm_documents;
CREATE POLICY "Users can delete crm documents based on role"
  ON public.crm_documents FOR DELETE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR uploaded_by = auth.uid()
    OR (entity_type IN ('lead', 'meeting') AND (
      public.has_crm_permission(auth.uid(), 'leads', 'delete')
      OR public.has_crm_permission(auth.uid(), 'meetings', 'delete')
    ))
    OR (entity_type = 'client' AND public.has_crm_permission(auth.uid(), 'clients', 'delete'))
    OR (entity_type = 'task' AND public.has_crm_permission(auth.uid(), 'tasks', 'delete'))
    OR (entity_type = 'invoice' AND public.has_crm_permission(auth.uid(), 'invoices', 'delete'))
  );

-- Google Drive folder ID cache for fast deduplicated folder routing
CREATE TABLE IF NOT EXISTS public.drive_folder_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  root_folder_id text NOT NULL,
  folder_path text NOT NULL,
  drive_folder_id text NOT NULL,
  drive_folder_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (root_folder_id, folder_path)
);

ALTER TABLE public.drive_folder_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view drive folder cache" ON public.drive_folder_cache;
CREATE POLICY "Authenticated users can view drive folder cache"
  ON public.drive_folder_cache FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated users can manage drive folder cache" ON public.drive_folder_cache;
CREATE POLICY "Authenticated users can manage drive folder cache"
  ON public.drive_folder_cache FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- General CRM documents storage bucket (fallback when Google Drive / R2 is unavailable)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'crm-documents',
  'crm-documents',
  false,
  26214400,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/plain',
    'image/png',
    'image/jpeg',
    'image/webp'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Authenticated users can upload crm documents" ON storage.objects;
CREATE POLICY "Authenticated users can upload crm documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'crm-documents');

DROP POLICY IF EXISTS "Authenticated users can read crm documents" ON storage.objects;
CREATE POLICY "Authenticated users can read crm documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'crm-documents');

DROP POLICY IF EXISTS "Authenticated users can delete crm documents" ON storage.objects;
CREATE POLICY "Authenticated users can delete crm documents"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'crm-documents');
