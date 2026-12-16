-- 多店家帳號：同一 Auth 帳號可擁有多筆店家成員關係，並保存目前工作店家。

BEGIN;

-- users 原本以 Auth user id 為主鍵；改為以 membership_id 識別每一筆店家成員。
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS membership_id UUID DEFAULT uuid_generate_v4();

UPDATE public.users
SET membership_id = uuid_generate_v4()
WHERE membership_id IS NULL;

ALTER TABLE public.users
  ALTER COLUMN membership_id SET NOT NULL;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_created_by_user_id_fkey;

ALTER TABLE public.in_app_notifications
  DROP CONSTRAINT IF EXISTS in_app_notifications_recipient_user_id_fkey;

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_pkey;

ALTER TABLE public.users
  ADD CONSTRAINT users_pkey PRIMARY KEY (membership_id);

CREATE UNIQUE INDEX IF NOT EXISTS users_user_store_unique
  ON public.users (id, store_id);

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_created_by_user_id_fkey
  FOREIGN KEY (created_by_user_id)
  REFERENCES auth.users(id)
  ON DELETE SET NULL;

ALTER TABLE public.in_app_notifications
  ADD CONSTRAINT in_app_notifications_recipient_user_id_fkey
  FOREIGN KEY (recipient_user_id)
  REFERENCES auth.users(id)
  ON DELETE CASCADE;

-- 目前使用者的店家選擇只由受控 RPC 寫入，避免客戶端任意切換到未加入的店家。
CREATE TABLE IF NOT EXISTS public.user_store_context (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);

ALTER TABLE public.user_store_context ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_store_context FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS select_self_user ON public.users;
CREATE POLICY select_self_user
  ON public.users FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    AND store_id = (SELECT public.current_store_id())
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS update_self_user ON public.users;
CREATE POLICY update_self_user
  ON public.users FOR UPDATE TO authenticated
  USING (
    id = (SELECT auth.uid())
    AND store_id = (SELECT public.current_store_id())
    AND deleted_at IS NULL
  )
  WITH CHECK (
    id = (SELECT auth.uid())
    AND store_id = (SELECT public.current_store_id())
    AND deleted_at IS NULL
  );

CREATE OR REPLACE FUNCTION public.current_store_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT context.store_id
      FROM public.user_store_context AS context
      JOIN public.users AS member
        ON member.id = (SELECT auth.uid())
       AND member.store_id = context.store_id
       AND member.deleted_at IS NULL
      WHERE context.user_id = (SELECT auth.uid())
      LIMIT 1
    ),
    (
      SELECT member.store_id
      FROM public.users AS member
      WHERE member.id = (SELECT auth.uid())
        AND member.deleted_at IS NULL
      ORDER BY member.created_at ASC, member.membership_id ASC
      LIMIT 1
    )
  )
$$;

CREATE OR REPLACE FUNCTION public.get_current_store_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.current_store_id()
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((
    SELECT member.role = 'admin'::public.user_role
    FROM public.users AS member
    WHERE member.id = (SELECT auth.uid())
      AND member.store_id = public.current_store_id()
      AND member.deleted_at IS NULL
    LIMIT 1
  ), FALSE)
$$;

CREATE OR REPLACE FUNCTION public.current_practitioner_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT member.practitioner_id
  FROM public.users AS member
  WHERE member.id = (SELECT auth.uid())
    AND member.store_id = public.current_store_id()
    AND member.deleted_at IS NULL
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- 邀請流程會在交易內建立正確店家成員，避免先產生預設店家資料。
  IF COALESCE(NEW.raw_user_meta_data ->> 'bookr_invitation', '') = 'true' THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.users (id, email, full_name, role, store_id)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(
      NEW.raw_user_meta_data ->> 'full_name',
      NEW.raw_user_meta_data ->> 'name',
      SPLIT_PART(NEW.email, '@', 1)
    ),
    'member'::public.user_role,
    '00000000-0000-0000-0000-000000000001'
  )
  ON CONFLICT (id, store_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_my_store_memberships()
RETURNS TABLE (
  membership_id UUID,
  store_id UUID,
  store_name TEXT,
  role public.user_role,
  full_name TEXT,
  practitioner_id UUID
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    member.membership_id,
    member.store_id,
    store.name,
    member.role,
    member.full_name,
    member.practitioner_id
  FROM public.users AS member
  JOIN public.stores AS store ON store.id = member.store_id
  WHERE member.id = (SELECT auth.uid())
    AND member.deleted_at IS NULL
  ORDER BY LOWER(store.name), member.created_at ASC, member.membership_id ASC
$$;

CREATE OR REPLACE FUNCTION public.get_current_user_profile()
RETURNS TABLE (
  membership_id UUID,
  id UUID,
  email TEXT,
  full_name TEXT,
  role public.user_role,
  practitioner_id UUID,
  store_id UUID,
  store_name TEXT,
  created_at TIMESTAMPTZ,
  invited_by UUID,
  invited_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    member.membership_id,
    member.id,
    member.email,
    member.full_name,
    member.role,
    member.practitioner_id,
    member.store_id,
    store.name,
    member.created_at,
    member.invited_by,
    member.invited_at,
    member.updated_at,
    member.deleted_at
  FROM public.users AS member
  JOIN public.stores AS store ON store.id = member.store_id
  WHERE member.id = (SELECT auth.uid())
    AND member.store_id = public.current_store_id()
    AND member.deleted_at IS NULL
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.get_user_profile_for_user(p_user_id UUID)
RETURNS TABLE (
  membership_id UUID,
  id UUID,
  email TEXT,
  full_name TEXT,
  role public.user_role,
  practitioner_id UUID,
  store_id UUID,
  store_name TEXT,
  created_at TIMESTAMPTZ,
  invited_by UUID,
  invited_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    member.membership_id,
    member.id,
    member.email,
    member.full_name,
    member.role,
    member.practitioner_id,
    member.store_id,
    store.name,
    member.created_at,
    member.invited_by,
    member.invited_at,
    member.updated_at,
    member.deleted_at
  FROM public.users AS member
  JOIN public.stores AS store ON store.id = member.store_id
  WHERE member.id = p_user_id
    AND member.store_id = COALESCE(
      (
        SELECT context.store_id
        FROM public.user_store_context AS context
        JOIN public.users AS context_member
          ON context_member.id = p_user_id
         AND context_member.store_id = context.store_id
         AND context_member.deleted_at IS NULL
        WHERE context.user_id = p_user_id
        LIMIT 1
      ),
      (
        SELECT fallback_member.store_id
        FROM public.users AS fallback_member
        WHERE fallback_member.id = p_user_id
          AND fallback_member.deleted_at IS NULL
        ORDER BY fallback_member.created_at ASC, fallback_member.membership_id ASC
        LIMIT 1
      )
    )
    AND member.deleted_at IS NULL
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.set_active_store(p_store_id UUID)
RETURNS TABLE (
  membership_id UUID,
  id UUID,
  email TEXT,
  full_name TEXT,
  role public.user_role,
  practitioner_id UUID,
  store_id UUID,
  store_name TEXT,
  created_at TIMESTAMPTZ,
  invited_by UUID,
  invited_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := (SELECT auth.uid());
BEGIN
  IF v_user_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.users AS member
    WHERE member.id = v_user_id
      AND member.store_id = p_store_id
      AND member.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Store access denied' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.user_store_context (user_id, store_id, updated_at)
  VALUES (v_user_id, p_store_id, statement_timestamp())
  ON CONFLICT (user_id) DO UPDATE
  SET store_id = EXCLUDED.store_id,
      updated_at = EXCLUDED.updated_at;

  RETURN QUERY SELECT * FROM public.get_current_user_profile();
END;
$$;

-- 邀請接受與成員建立／恢復同一交易完成，避免跨店邀請被錯誤拒絕。
CREATE OR REPLACE FUNCTION public.complete_member_invitation_membership(
  p_invitation_id UUID,
  p_user_id UUID,
  p_full_name TEXT
)
RETURNS TABLE (
  membership_id UUID,
  user_id UUID,
  email TEXT,
  full_name TEXT,
  role public.user_role,
  store_id UUID
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_invitation public.pending_invitations%ROWTYPE;
  v_user public.users%ROWTYPE;
BEGIN
  IF BTRIM(COALESCE(p_full_name, '')) = ''
    OR LENGTH(BTRIM(p_full_name)) > 100 THEN
    RAISE EXCEPTION 'Invalid member name' USING ERRCODE = '22023';
  END IF;

  SELECT invitation.*
  INTO v_invitation
  FROM public.pending_invitations AS invitation
  WHERE invitation.id = p_invitation_id
    AND invitation.accepted_at IS NULL
    AND invitation.processing_at IS NOT NULL
    AND invitation.expires_at > statement_timestamp()
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT member.*
  INTO v_user
  FROM public.users AS member
  WHERE member.id = p_user_id
    AND member.store_id = v_invitation.store_id
  FOR UPDATE;

  IF FOUND AND v_user.deleted_at IS NULL THEN
    RAISE EXCEPTION 'Member already active' USING ERRCODE = '23505';
  ELSIF FOUND THEN
    UPDATE public.users AS member
    SET email = v_invitation.email,
        full_name = BTRIM(p_full_name),
        role = v_invitation.role,
        invited_by = v_invitation.created_by,
        invited_at = statement_timestamp(),
        deleted_at = NULL,
        updated_at = statement_timestamp()
    WHERE member.membership_id = v_user.membership_id
    RETURNING member.* INTO v_user;
  ELSE
    INSERT INTO public.users (
      id, email, full_name, role, store_id, invited_by, invited_at
    )
    VALUES (
      p_user_id,
      v_invitation.email,
      BTRIM(p_full_name),
      v_invitation.role,
      v_invitation.store_id,
      v_invitation.created_by,
      statement_timestamp()
    )
    RETURNING * INTO v_user;
  END IF;

  UPDATE public.pending_invitations AS invitation
  SET accepted_at = statement_timestamp(),
      accepted_user_id = p_user_id,
      processing_at = NULL
  WHERE invitation.id = v_invitation.id
    AND invitation.accepted_at IS NULL
    AND invitation.processing_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation completion failed' USING ERRCODE = '40001';
  END IF;

  RETURN QUERY
  SELECT v_user.membership_id, v_user.id, v_user.email, v_user.full_name,
    v_user.role, v_user.store_id;
END;
$$;

REVOKE ALL PRIVILEGES ON FUNCTION public.list_my_store_memberships() FROM PUBLIC, anon;
REVOKE ALL PRIVILEGES ON FUNCTION public.get_current_user_profile() FROM PUBLIC, anon;
REVOKE ALL PRIVILEGES ON FUNCTION public.get_user_profile_for_user(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.set_active_store(UUID) FROM PUBLIC, anon;
REVOKE ALL PRIVILEGES ON FUNCTION public.complete_member_invitation_membership(UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_my_store_memberships() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_current_user_profile() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_user_profile_for_user(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_active_store(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_member_invitation_membership(UUID, UUID, TEXT) TO service_role;

COMMIT;
