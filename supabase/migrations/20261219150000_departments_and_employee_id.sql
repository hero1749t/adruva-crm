-- Departments (A-J, max 10), Sub-Departments (01-10, max 10 per department),
-- and Immutable 4-part Continuous Employee IDs (e.g., 2026A010001)

-- 1. Financial Year helper (Indian Apr-Mar FY start year in Asia/Kolkata)
CREATE OR REPLACE FUNCTION public.get_financial_year_start(p_ts timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
STABLE
SET search_path = 'public'
AS $$
DECLARE
  v_local_date date := (COALESCE(p_ts, now()) AT TIME ZONE 'Asia/Kolkata')::date;
  v_year integer := EXTRACT(YEAR FROM v_local_date)::integer;
  v_month integer := EXTRACT(MONTH FROM v_local_date)::integer;
BEGIN
  IF v_month >= 4 THEN
    RETURN v_year;
  END IF;
  RETURN v_year - 1;
END;
$$;

-- 2. Departments table (max 10 departments, auto-coded A..J by creation order)
CREATE TABLE IF NOT EXISTS public.crm_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-J]$'),
  sort_index smallint NOT NULL UNIQUE CHECK (sort_index BETWEEN 0 AND 9),
  description text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_departments_name_lower_idx
  ON public.crm_departments (lower(trim(name)));

ALTER TABLE public.crm_departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view departments" ON public.crm_departments;
CREATE POLICY "Authenticated users can view departments"
  ON public.crm_departments FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Owners and admins can insert departments" ON public.crm_departments;
CREATE POLICY "Owners and admins can insert departments"
  ON public.crm_departments FOR INSERT TO authenticated
  WITH CHECK (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

DROP POLICY IF EXISTS "Owners and admins can update departments" ON public.crm_departments;
CREATE POLICY "Owners and admins can update departments"
  ON public.crm_departments FOR UPDATE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role))
  WITH CHECK (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

DROP POLICY IF EXISTS "Owners and admins can delete departments" ON public.crm_departments;
CREATE POLICY "Owners and admins can delete departments"
  ON public.crm_departments FOR DELETE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

CREATE OR REPLACE FUNCTION public.crm_departments_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_slot smallint;
BEGIN
  NEW.name := trim(COALESCE(NEW.name, ''));
  IF NEW.name = '' THEN
    RAISE EXCEPTION 'Department name is required';
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtext('crm_departments_code_lock'));

    SELECT gs::smallint INTO v_slot
    FROM generate_series(0, 9) AS gs
    WHERE NOT EXISTS (
      SELECT 1 FROM public.crm_departments d WHERE d.sort_index = gs
    )
    ORDER BY gs ASC
    LIMIT 1;

    IF v_slot IS NULL THEN
      RAISE EXCEPTION 'Maximum 10 departments allowed (A–J)';
    END IF;

    NEW.sort_index := v_slot;
    NEW.code := chr(65 + v_slot);
    NEW.updated_at := now();
  ELSE
    NEW.sort_index := OLD.sort_index;
    NEW.code := OLD.code;
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_departments_before_write ON public.crm_departments;
CREATE TRIGGER trg_crm_departments_before_write
  BEFORE INSERT OR UPDATE ON public.crm_departments
  FOR EACH ROW
  EXECUTE FUNCTION public.crm_departments_before_write();

-- 3. Sub-Departments table (max 10 per department, auto-coded 01..10)
CREATE TABLE IF NOT EXISTS public.crm_sub_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES public.crm_departments(id) ON DELETE RESTRICT,
  name text NOT NULL,
  code text NOT NULL CHECK (code ~ '^(0[1-9]|10)$'),
  sort_index smallint NOT NULL CHECK (sort_index BETWEEN 1 AND 10),
  description text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (department_id, code),
  UNIQUE (department_id, sort_index)
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_sub_departments_name_lower_idx
  ON public.crm_sub_departments (department_id, lower(trim(name)));

ALTER TABLE public.crm_sub_departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view sub-departments" ON public.crm_sub_departments;
CREATE POLICY "Authenticated users can view sub-departments"
  ON public.crm_sub_departments FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Owners and admins can insert sub-departments" ON public.crm_sub_departments;
CREATE POLICY "Owners and admins can insert sub-departments"
  ON public.crm_sub_departments FOR INSERT TO authenticated
  WITH CHECK (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

DROP POLICY IF EXISTS "Owners and admins can update sub-departments" ON public.crm_sub_departments;
CREATE POLICY "Owners and admins can update sub-departments"
  ON public.crm_sub_departments FOR UPDATE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role))
  WITH CHECK (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

DROP POLICY IF EXISTS "Owners and admins can delete sub-departments" ON public.crm_sub_departments;
CREATE POLICY "Owners and admins can delete sub-departments"
  ON public.crm_sub_departments FOR DELETE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('owner'::public.user_role, 'admin'::public.user_role));

CREATE OR REPLACE FUNCTION public.crm_sub_departments_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_slot smallint;
BEGIN
  NEW.name := trim(COALESCE(NEW.name, ''));
  IF NEW.name = '' THEN
    RAISE EXCEPTION 'Sub-department name is required';
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtext('crm_sub_departments:' || NEW.department_id::text));

    SELECT gs::smallint INTO v_slot
    FROM generate_series(1, 10) AS gs
    WHERE NOT EXISTS (
      SELECT 1 FROM public.crm_sub_departments sd
      WHERE sd.department_id = NEW.department_id AND sd.sort_index = gs
    )
    ORDER BY gs ASC
    LIMIT 1;

    IF v_slot IS NULL THEN
      RAISE EXCEPTION 'Maximum 10 sub-departments allowed per department (01–10)';
    END IF;

    NEW.sort_index := v_slot;
    NEW.code := LPAD(v_slot::text, 2, '0');
    NEW.updated_at := now();
  ELSE
    NEW.department_id := OLD.department_id;
    NEW.sort_index := OLD.sort_index;
    NEW.code := OLD.code;
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_sub_departments_before_write ON public.crm_sub_departments;
CREATE TRIGGER trg_crm_sub_departments_before_write
  BEFORE INSERT OR UPDATE ON public.crm_sub_departments
  FOR EACH ROW
  EXECUTE FUNCTION public.crm_sub_departments_before_write();

-- 4. Atomic monotonic sequence counter for Employee IDs (prevents reuse after delete)
CREATE TABLE IF NOT EXISTS public.employee_id_counters (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_seq integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.employee_id_counters ENABLE ROW LEVEL SECURITY;

INSERT INTO public.employee_id_counters (id, last_seq)
VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

-- 5. Add department_id, sub_department_id, and immutable UNIQUE employee_id on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.crm_departments(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS sub_department_id uuid REFERENCES public.crm_sub_departments(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS employee_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_employee_id_key'
  ) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_employee_id_key UNIQUE (employee_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS profiles_department_id_idx ON public.profiles (department_id);
CREATE INDEX IF NOT EXISTS profiles_sub_department_id_idx ON public.profiles (sub_department_id);

-- 6. Trigger on profiles to validate dept/sub-dept link and assign immutable employee_id once
CREATE OR REPLACE FUNCTION public.profiles_sync_employee_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_dept_code text;
  v_sub_dept_id uuid;
  v_sub_code text;
  v_fy integer;
  v_seq integer;
BEGIN
  -- Validate department & sub-department relationship
  IF NEW.sub_department_id IS NOT NULL THEN
    SELECT sd.department_id, sd.code
    INTO v_sub_dept_id, v_sub_code
    FROM public.crm_sub_departments sd
    WHERE sd.id = NEW.sub_department_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid sub-department';
    END IF;

    IF NEW.department_id IS NULL THEN
      NEW.department_id := v_sub_dept_id;
    ELSIF NEW.department_id <> v_sub_dept_id THEN
      RAISE EXCEPTION 'Sub-department does not belong to the selected department';
    END IF;
  END IF;

  IF NEW.department_id IS NOT NULL THEN
    SELECT d.code INTO v_dept_code
    FROM public.crm_departments d
    WHERE d.id = NEW.department_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid department';
    END IF;
  END IF;

  -- Preserve existing employee_id permanently once assigned (immutable & idempotent)
  IF TG_OP = 'UPDATE' AND OLD.employee_id IS NOT NULL THEN
    NEW.employee_id := OLD.employee_id;
    RETURN NEW;
  END IF;

  -- Generate 4-part continuous employee_id (FY + Dept(A-J) + SubDept(01-10) + 4-digit seq)
  IF NEW.employee_id IS NULL AND NEW.department_id IS NOT NULL AND NEW.sub_department_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('employee_id_sequence_lock'));

    v_fy := public.get_financial_year_start(now());

    INSERT INTO public.employee_id_counters (id, last_seq, updated_at)
    VALUES (1, 1, now())
    ON CONFLICT (id) DO UPDATE
    SET last_seq = public.employee_id_counters.last_seq + 1,
        updated_at = now()
    RETURNING last_seq INTO v_seq;

    IF v_seq > 9999 THEN
      RAISE EXCEPTION 'Employee sequence limit (9999) reached';
    END IF;

    NEW.employee_id := v_fy::text || v_dept_code || v_sub_code || LPAD(v_seq::text, 4, '0');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_sync_employee_id ON public.profiles;
CREATE TRIGGER trg_profiles_sync_employee_id
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_sync_employee_id();

-- 7. Update create_team_member RPC (allow owner & admin, support dept/sub-dept/custom role)
DROP FUNCTION IF EXISTS public.create_team_member(text, text, text, public.user_role);
DROP FUNCTION IF EXISTS public.create_team_member(text, text, text, public.user_role, uuid, uuid, uuid);

CREATE OR REPLACE FUNCTION public.create_team_member(
  p_name text,
  p_email text,
  p_password text,
  p_role public.user_role,
  p_department_id uuid DEFAULT NULL,
  p_sub_department_id uuid DEFAULT NULL,
  p_custom_role_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions'
AS $$
DECLARE
  v_user_id uuid := gen_random_uuid();
  v_email text := lower(trim(p_email));
  v_name text := trim(p_name);
  v_role public.user_role := p_role;
  v_now timestamptz := now();
BEGIN
  IF public.get_user_role(auth.uid()) NOT IN ('owner'::public.user_role, 'admin'::public.user_role) THEN
    RAISE EXCEPTION 'Only owners and admins can create team members';
  END IF;

  IF v_name IS NULL OR v_name = '' THEN
    RAISE EXCEPTION 'Name is required';
  END IF;

  IF v_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Email is required';
  END IF;

  IF length(p_password) < 8 THEN
    RAISE EXCEPTION 'Password must be at least 8 characters';
  END IF;

  IF v_role NOT IN ('admin'::public.user_role, 'team'::public.user_role, 'task_manager'::public.user_role) THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  IF p_department_id IS NOT NULL AND p_sub_department_id IS NULL THEN
    RAISE EXCEPTION 'Sub-department is required when department is selected';
  END IF;

  IF p_sub_department_id IS NOT NULL AND p_department_id IS NULL THEN
    RAISE EXCEPTION 'Department is required when sub-department is selected';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'A user with this email already exists';
  END IF;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    invited_at, confirmation_token, recovery_token, email_change_token_new,
    email_change, email_change_token_current, email_change_confirm_status,
    reauthentication_token, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, is_sso_user, is_anonymous
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    crypt(p_password, gen_salt('bf')),
    v_now,
    NULL,
    '',
    '',
    '',
    '',
    '',
    0,
    '',
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
    jsonb_build_object('name', v_name, 'email', v_email, 'role', v_role),
    v_now,
    v_now,
    false,
    false
  );

  INSERT INTO auth.identities (
    user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    v_user_id,
    v_user_id::text,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email',
    v_now,
    v_now,
    v_now
  );

  INSERT INTO public.profiles (
    id, name, email, role, status, custom_role_id, can_view_unassigned, department_id, sub_department_id
  ) VALUES (
    v_user_id, v_name, v_email, v_role, 'active'::public.user_status,
    p_custom_role_id, false, p_department_id, p_sub_department_id
  )
  ON CONFLICT (id) DO UPDATE
  SET name = excluded.name,
      email = excluded.email,
      role = excluded.role,
      status = excluded.status,
      custom_role_id = excluded.custom_role_id,
      department_id = excluded.department_id,
      sub_department_id = excluded.sub_department_id;

  RETURN v_user_id;
END;
$$;

-- 8. Idempotent RPC for assigning/updating a member's department & sub-department
CREATE OR REPLACE FUNCTION public.assign_employee_department(
  p_user_id uuid,
  p_department_id uuid,
  p_sub_department_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_emp_id text;
BEGIN
  IF public.get_user_role(auth.uid()) NOT IN ('owner'::public.user_role, 'admin'::public.user_role) THEN
    RAISE EXCEPTION 'Only owners and admins can assign departments';
  END IF;

  IF p_user_id IS NULL OR p_department_id IS NULL OR p_sub_department_id IS NULL THEN
    RAISE EXCEPTION 'User, department, and sub-department are all required';
  END IF;

  UPDATE public.profiles
  SET department_id = p_department_id,
      sub_department_id = p_sub_department_id,
      updated_at = now()
  WHERE id = p_user_id
  RETURNING employee_id INTO v_emp_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team member not found';
  END IF;

  RETURN v_emp_id;
END;
$$;
