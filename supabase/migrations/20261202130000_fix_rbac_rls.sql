-- Align database RBAC helper and RLS policies with custom_roles and system roles

-- 1. Backfill missing meetings / rejectedLeads keys in system custom_roles rows
UPDATE public.custom_roles
SET permissions = jsonb_set(
  jsonb_set(
    permissions,
    '{meetings}',
    COALESCE(permissions -> 'meetings', permissions -> 'leads', '{"access":"view","read":true,"create":false,"update":false,"delete":false}'::jsonb),
    true
  ),
  '{rejectedLeads}',
  COALESCE(permissions -> 'rejectedLeads', permissions -> 'leads', '{"access":"view","read":true,"create":false,"update":false,"delete":false}'::jsonb),
  true
)
WHERE is_system = true;

-- Ensure Admin system role explicitly has customFields edit access aligned with /custom-fields & CustomFieldsSection
UPDATE public.custom_roles
SET permissions = jsonb_set(
  permissions,
  '{customFields}',
  '{"access":"edit","read":true,"create":true,"update":true,"delete":false}'::jsonb,
  true
)
WHERE is_system = true AND lower(name) = 'admin';

-- 2. Central permission evaluator backed by custom_roles (with system role fallback when custom_role_id is NULL)
CREATE OR REPLACE FUNCTION public.has_crm_permission(
  p_user_id uuid,
  p_resource text,
  p_action text DEFAULT 'read'
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_role public.user_role;
  v_status public.user_status;
  v_custom_role_id uuid;
  v_perms jsonb;
  v_res jsonb;
  v_action text;
  v_access text;
  v_flag text;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT role, status, custom_role_id
  INTO v_role, v_status, v_custom_role_id
  FROM public.profiles
  WHERE id = p_user_id;

  IF NOT FOUND OR v_status <> 'active'::public.user_status THEN
    RETURN false;
  END IF;

  IF v_role = 'owner'::public.user_role THEN
    RETURN true;
  END IF;

  IF v_custom_role_id IS NOT NULL THEN
    SELECT permissions INTO v_perms FROM public.custom_roles WHERE id = v_custom_role_id;
  END IF;

  IF v_perms IS NULL THEN
    SELECT permissions
    INTO v_perms
    FROM public.custom_roles
    WHERE is_system = true
      AND lower(name) = CASE v_role
        WHEN 'admin'::public.user_role THEN 'admin'
        WHEN 'task_manager'::public.user_role THEN 'task manager'
        ELSE 'team'
      END
    LIMIT 1;
  END IF;

  IF v_perms IS NULL THEN
    RETURN false;
  END IF;

  v_res := v_perms -> p_resource;
  IF v_res IS NULL AND p_resource IN ('meetings', 'rejectedLeads') THEN
    v_res := v_perms -> 'leads';
  END IF;
  IF v_res IS NULL THEN
    RETURN false;
  END IF;

  v_action := CASE lower(COALESCE(p_action, 'read'))
    WHEN 'view' THEN 'read'
    WHEN 'export' THEN 'read'
    WHEN 'read' THEN 'read'
    WHEN 'create' THEN 'create'
    WHEN 'invite' THEN 'create'
    WHEN 'update' THEN 'update'
    WHEN 'edit' THEN 'update'
    WHEN 'manage' THEN 'update'
    WHEN 'delete' THEN 'delete'
    WHEN 'full' THEN 'delete'
    ELSE lower(COALESCE(p_action, 'read'))
  END;

  v_flag := v_res ->> v_action;
  IF v_flag IN ('true', 'false') THEN
    RETURN v_flag::boolean;
  END IF;

  v_access := lower(COALESCE(v_res ->> 'access', 'none'));
  IF v_action = 'read' THEN
    RETURN v_access IN ('view', 'edit', 'full');
  ELSIF v_action IN ('create', 'update') THEN
    RETURN v_access IN ('edit', 'full');
  ELSIF v_action = 'delete' THEN
    RETURN v_access = 'full';
  END IF;

  RETURN false;
END;
$function$;

-- 3. Fix profiles policies (remove empty admin_users dependency so Owners can manage team roles & visibility)
DROP POLICY IF EXISTS "Admins read all profiles" ON public.profiles;
DROP POLICY IF EXISTS "Admins update all profiles" ON public.profiles;
DROP POLICY IF EXISTS "Owners read own profile" ON public.profiles;
DROP POLICY IF EXISTS "Owners update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Public read restaurant data" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users can view profiles" ON public.profiles;
DROP POLICY IF EXISTS "Owners and admins can insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Owners can update any profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

CREATE POLICY "Authenticated users can view profiles"
  ON public.profiles FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Owners and admins can insert profiles"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (
    (public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role]))
    OR public.has_crm_permission(auth.uid(), 'team', 'create')
    OR (auth.uid() = id)
  );

CREATE POLICY "Owners can update any profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (public.get_user_role(auth.uid()) = 'owner'::public.user_role)
  WITH CHECK (public.get_user_role(auth.uid()) = 'owner'::public.user_role);

CREATE POLICY "Admins can update non-owner profiles"
  ON public.profiles FOR UPDATE TO authenticated
  USING (
    (public.get_user_role(auth.uid()) = 'admin'::public.user_role OR public.has_crm_permission(auth.uid(), 'team', 'update'))
    AND role <> 'owner'::public.user_role
  )
  WITH CHECK (
    (public.get_user_role(auth.uid()) = 'admin'::public.user_role OR public.has_crm_permission(auth.uid(), 'team', 'update'))
    AND role <> 'owner'::public.user_role
  );

CREATE OR REPLACE FUNCTION public.own_profile_fields_unchanged(
  p_id uuid,
  p_role public.user_role,
  p_status public.user_status,
  p_custom_role_id uuid,
  p_can_view_unassigned boolean
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_id
      AND p.role = p_role
      AND p.status = p_status
      AND p.custom_role_id IS NOT DISTINCT FROM p_custom_role_id
      AND p.can_view_unassigned = p_can_view_unassigned
  );
$function$;

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (
    (auth.uid() = id)
    AND public.own_profile_fields_unchanged(auth.uid(), role, status, custom_role_id, can_view_unassigned)
  );

-- 4. Update custom_roles policies so custom roles with roles:update can also manage non-system roles alongside owner
DROP POLICY IF EXISTS "Owners can manage custom roles" ON public.custom_roles;
CREATE POLICY "Owners can manage custom roles"
  ON public.custom_roles FOR ALL TO authenticated
  USING (public.get_user_role(auth.uid()) = 'owner'::public.user_role OR public.has_crm_permission(auth.uid(), 'roles', 'update'))
  WITH CHECK (public.get_user_role(auth.uid()) = 'owner'::public.user_role OR public.has_crm_permission(auth.uid(), 'roles', 'update'));

-- 5. Align leads policies with custom_roles + system roles
DROP POLICY IF EXISTS "Authenticated users can view leads" ON public.leads;
DROP POLICY IF EXISTS "Team members can view leads" ON public.leads;
DROP POLICY IF EXISTS "Owners and admins can manage leads" ON public.leads;
DROP POLICY IF EXISTS "Only Owner can delete leads" ON public.leads;
DROP POLICY IF EXISTS "Owner and Admin can insert leads" ON public.leads;
DROP POLICY IF EXISTS "Users can update leads based on role" ON public.leads;
DROP POLICY IF EXISTS "Users can view leads based on role" ON public.leads;

CREATE POLICY "Users can view leads based on role"
  ON public.leads FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'leads', 'read')
    OR public.has_crm_permission(auth.uid(), 'meetings', 'read')
    OR public.has_crm_permission(auth.uid(), 'rejectedLeads', 'read')
    OR (assigned_to = auth.uid())
  );

CREATE POLICY "Users can insert leads based on role"
  ON public.leads FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'leads', 'create')
  );

CREATE POLICY "Users can update leads based on role"
  ON public.leads FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'leads', 'update')
    OR public.has_crm_permission(auth.uid(), 'meetings', 'update')
    OR public.has_crm_permission(auth.uid(), 'rejectedLeads', 'update')
    OR (assigned_to = auth.uid())
  )
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'leads', 'update')
    OR public.has_crm_permission(auth.uid(), 'meetings', 'update')
    OR public.has_crm_permission(auth.uid(), 'rejectedLeads', 'update')
    OR (assigned_to = auth.uid())
  );

CREATE POLICY "Users can delete leads based on role"
  ON public.leads FOR DELETE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = 'owner'::public.user_role
    OR public.has_crm_permission(auth.uid(), 'leads', 'delete')
  );

-- 6. Tighten lead_attachments policies
DROP POLICY IF EXISTS "Authenticated users can delete lead attachments" ON public.lead_attachments;
DROP POLICY IF EXISTS "Authenticated users can insert lead attachments" ON public.lead_attachments;
DROP POLICY IF EXISTS "Authenticated users can view lead attachments" ON public.lead_attachments;

CREATE POLICY "Users can view lead attachments based on role"
  ON public.lead_attachments FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'meetings', 'read')
    OR public.has_crm_permission(auth.uid(), 'leads', 'read')
    OR (lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  );

CREATE POLICY "Users can insert lead attachments based on role"
  ON public.lead_attachments FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'meetings', 'create')
    OR public.has_crm_permission(auth.uid(), 'leads', 'update')
    OR (lead_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid()))
  );

CREATE POLICY "Users can delete lead attachments based on role"
  ON public.lead_attachments FOR DELETE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'meetings', 'delete')
    OR public.has_crm_permission(auth.uid(), 'leads', 'delete')
    OR (uploaded_by = auth.uid())
  );

-- 7. Align clients policies
DROP POLICY IF EXISTS "Authenticated users can view clients" ON public.clients;
DROP POLICY IF EXISTS "Owners and admins can manage clients" ON public.clients;
DROP POLICY IF EXISTS "Owner and Admin can insert clients" ON public.clients;
DROP POLICY IF EXISTS "Owner and Admin can update clients" ON public.clients;
DROP POLICY IF EXISTS "Users can view clients based on role" ON public.clients;

CREATE POLICY "Users can view clients based on role"
  ON public.clients FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'clients', 'read')
    OR public.has_crm_permission(auth.uid(), 'invoices', 'read')
    OR (assigned_manager = auth.uid())
  );

CREATE POLICY "Users can insert clients based on role"
  ON public.clients FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'clients', 'create')
    OR public.has_crm_permission(auth.uid(), 'meetings', 'update')
  );

CREATE POLICY "Users can update clients based on role"
  ON public.clients FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'clients', 'update')
    OR (assigned_manager = auth.uid())
  )
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'clients', 'update')
    OR (assigned_manager = auth.uid())
  );

CREATE POLICY "Users can delete clients based on role"
  ON public.clients FOR DELETE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = 'owner'::public.user_role
    OR public.has_crm_permission(auth.uid(), 'clients', 'delete')
  );

-- 8. Align tasks policies
DROP POLICY IF EXISTS "Authenticated users can view tasks" ON public.tasks;
DROP POLICY IF EXISTS "Owners and admins can manage tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can view tasks" ON public.tasks;
DROP POLICY IF EXISTS "Owner and Admin can delete tasks" ON public.tasks;
DROP POLICY IF EXISTS "Owner and Admin can insert tasks" ON public.tasks;
DROP POLICY IF EXISTS "Users can update tasks based on role" ON public.tasks;
DROP POLICY IF EXISTS "Users can view tasks based on role" ON public.tasks;

CREATE POLICY "Users can view tasks based on role"
  ON public.tasks FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'read')
    OR (assigned_to = auth.uid())
  );

CREATE POLICY "Users can insert tasks based on role"
  ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'create')
  );

CREATE POLICY "Users can update tasks based on role"
  ON public.tasks FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'update')
    OR (assigned_to = auth.uid())
  )
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'update')
    OR (assigned_to = auth.uid())
  );

CREATE POLICY "Users can delete tasks based on role"
  ON public.tasks FOR DELETE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'tasks', 'delete')
  );

-- 9. Align invoices policies
DROP POLICY IF EXISTS "Authenticated users can view invoices" ON public.invoices;
DROP POLICY IF EXISTS "Owners and admins can manage invoices" ON public.invoices;
DROP POLICY IF EXISTS "Owner and Admin can insert invoices" ON public.invoices;
DROP POLICY IF EXISTS "Owner and Admin can update invoices" ON public.invoices;
DROP POLICY IF EXISTS "Owner can delete invoices" ON public.invoices;
DROP POLICY IF EXISTS "Users can view invoices based on role" ON public.invoices;

CREATE POLICY "Users can view invoices based on role"
  ON public.invoices FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'invoices', 'read')
    OR public.has_crm_permission(auth.uid(), 'payments', 'read')
    OR (client_id IN (SELECT id FROM public.clients WHERE assigned_manager = auth.uid()))
  );

CREATE POLICY "Users can insert invoices based on role"
  ON public.invoices FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'invoices', 'create')
    OR public.has_crm_permission(auth.uid(), 'payments', 'create')
  );

CREATE POLICY "Users can update invoices based on role"
  ON public.invoices FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'invoices', 'update')
    OR public.has_crm_permission(auth.uid(), 'payments', 'update')
  )
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'invoices', 'update')
    OR public.has_crm_permission(auth.uid(), 'payments', 'update')
  );

CREATE POLICY "Users can delete invoices based on role"
  ON public.invoices FOR DELETE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = 'owner'::public.user_role
    OR public.has_crm_permission(auth.uid(), 'invoices', 'delete')
    OR public.has_crm_permission(auth.uid(), 'payments', 'delete')
  );

-- 10. Align custom_field_definitions & custom_field_values write policies with custom_roles
DROP POLICY IF EXISTS "Admins can manage field definitions" ON public.custom_field_definitions;
DROP POLICY IF EXISTS "Owners can manage field definitions" ON public.custom_field_definitions;
CREATE POLICY "Managers can manage field definitions"
  ON public.custom_field_definitions FOR ALL TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'customFields', 'update')
  )
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR public.has_crm_permission(auth.uid(), 'customFields', 'update')
  );

DROP POLICY IF EXISTS "Authenticated can view field values" ON public.custom_field_values;
DROP POLICY IF EXISTS "Users can insert field values" ON public.custom_field_values;
DROP POLICY IF EXISTS "Users can update field values" ON public.custom_field_values;

CREATE POLICY "Authenticated can view field values"
  ON public.custom_field_values FOR SELECT TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR (entity_type = 'lead' AND (public.has_crm_permission(auth.uid(), 'leads', 'read') OR entity_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid())))
    OR (entity_type = 'client' AND (public.has_crm_permission(auth.uid(), 'clients', 'read') OR entity_id IN (SELECT id FROM public.clients WHERE assigned_manager = auth.uid())))
  );

CREATE POLICY "Users can insert field values"
  ON public.custom_field_values FOR INSERT TO authenticated
  WITH CHECK (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR (entity_type = 'lead' AND (public.has_crm_permission(auth.uid(), 'leads', 'create') OR public.has_crm_permission(auth.uid(), 'leads', 'update') OR entity_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid())))
    OR (entity_type = 'client' AND (public.has_crm_permission(auth.uid(), 'clients', 'create') OR public.has_crm_permission(auth.uid(), 'clients', 'update') OR entity_id IN (SELECT id FROM public.clients WHERE assigned_manager = auth.uid())))
  );

CREATE POLICY "Users can update field values"
  ON public.custom_field_values FOR UPDATE TO authenticated
  USING (
    public.get_user_role(auth.uid()) = ANY (ARRAY['owner'::public.user_role, 'admin'::public.user_role])
    OR (entity_type = 'lead' AND (public.has_crm_permission(auth.uid(), 'leads', 'update') OR entity_id IN (SELECT id FROM public.leads WHERE assigned_to = auth.uid())))
    OR (entity_type = 'client' AND (public.has_crm_permission(auth.uid(), 'clients', 'update') OR entity_id IN (SELECT id FROM public.clients WHERE assigned_manager = auth.uid())))
  );
