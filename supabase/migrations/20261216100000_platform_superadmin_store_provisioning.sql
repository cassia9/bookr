-- ============================================================
-- 平台超級後台：店家建立、第一位管理員邀請與跨店唯讀支援
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS platform_admins_active_idx
  ON public.platform_admins (active, email);

CREATE TABLE IF NOT EXISTS public.store_provisioning (
  id UUID PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  store_id UUID NOT NULL UNIQUE REFERENCES public.stores(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'setup', 'ready', 'suspended')),
  first_admin_email TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS store_provisioning_status_idx
  ON public.store_provisioning (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.platform_audit_logs (
  id UUID PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS platform_audit_logs_store_created_idx
  ON public.platform_audit_logs (store_id, created_at DESC);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_provisioning ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.platform_admins, public.store_provisioning, public.platform_audit_logs
  FROM PUBLIC, anon, authenticated;

-- 所有平台資料只能透過下方 SECURITY DEFINER 函數存取，避免前端直接跨租戶查詢。
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins
    WHERE user_id = auth.uid()
      AND active = TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_list_stores()
RETURNS TABLE (
  id UUID,
  name TEXT,
  store_code TEXT,
  booking_enabled BOOLEAN,
  created_at TIMESTAMPTZ,
  provisioning_status TEXT,
  first_admin_email TEXT,
  admin_count BIGINT,
  pending_invitation_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.name,
    s.store_code,
    s.booking_enabled,
    s.created_at,
    COALESCE(sp.status, 'ready') AS provisioning_status,
    sp.first_admin_email,
    (
      SELECT COUNT(*)
      FROM public.users u
      WHERE u.store_id = s.id
        AND u.role = 'admin'
        AND u.deleted_at IS NULL
    ) AS admin_count,
    (
      SELECT COUNT(*)
      FROM public.pending_invitations pi
      WHERE pi.store_id = s.id
        AND pi.role = 'admin'
        AND pi.accepted_at IS NULL
        AND pi.expires_at > NOW()
    ) AS pending_invitation_count
  FROM public.stores s
  LEFT JOIN public.store_provisioning sp ON sp.store_id = s.id
  ORDER BY s.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.platform_list_stores() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_list_stores() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_create_store(
  p_name TEXT,
  p_admin_email TEXT,
  p_admin_name TEXT,
  p_address TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_invitation public.pending_invitations%ROWTYPE;
  v_name TEXT := BTRIM(p_name);
  v_email TEXT := LOWER(BTRIM(p_admin_email));
  v_admin_name TEXT := BTRIM(p_admin_name);
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF v_name = '' OR LENGTH(v_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_STORE_NAME' USING ERRCODE = '22023';
  END IF;

  IF v_admin_name = '' OR LENGTH(v_admin_name) > 100 THEN
    RAISE EXCEPTION 'INVALID_ADMIN_NAME' USING ERRCODE = '22023';
  END IF;

  IF v_email = '' OR LENGTH(v_email) > 320
    OR v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'INVALID_ADMIN_EMAIL' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.stores
    WHERE LOWER(BTRIM(name)) = LOWER(v_name)
  ) THEN
    RAISE EXCEPTION 'STORE_NAME_EXISTS' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.stores (name, address, phone)
  VALUES (v_name, NULLIF(BTRIM(p_address), ''), NULLIF(BTRIM(p_phone), ''))
  RETURNING * INTO v_store;

  INSERT INTO public.notification_settings (store_id)
  VALUES (v_store.id)
  ON CONFLICT (store_id) DO NOTHING;

  INSERT INTO public.notification_templates (store_id, type, content)
  VALUES
    (v_store.id, 'booking_confirmed', E'您好！您的預約已確認。\n期待您的到來！'),
    (v_store.id, 'reminder', E'提醒您即將到來的預約，請準時到來 😊'),
    (v_store.id, 'post_session_review', E'感謝您今天的到來！歡迎留下您的評價 🙏'),
    (v_store.id, 'post_session_tips', E'課程結束後記得多補充水分，讓身體好好恢復 💧')
  ON CONFLICT (store_id, type) DO NOTHING;

  INSERT INTO public.pending_invitations (
    store_id, email, role, created_by, expires_at
  )
  VALUES (
    v_store.id, v_email, 'admin', auth.uid(), NOW() + INTERVAL '72 hours'
  )
  RETURNING * INTO v_invitation;

  INSERT INTO public.store_provisioning (
    store_id, status, first_admin_email, created_by
  )
  VALUES (v_store.id, 'invited', v_email, auth.uid());

  INSERT INTO public.platform_audit_logs (actor_user_id, action, store_id, metadata)
  VALUES (
    auth.uid(),
    'STORE_CREATED',
    v_store.id,
    jsonb_build_object('store_name', v_store.name, 'admin_email', v_email)
  );

  RETURN jsonb_build_object(
    'store_id', v_store.id,
    'store_name', v_store.name,
    'store_code', v_store.store_code,
    'invitation_token', v_invitation.token,
    'invitation_expires_at', v_invitation.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.platform_create_store(TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_create_store(TEXT, TEXT, TEXT, TEXT, TEXT)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_get_store_overview(p_store_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_result JSONB;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'PLATFORM_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STORE_NOT_FOUND' USING ERRCODE = '22023';
  END IF;

  v_result := jsonb_build_object(
    'store', jsonb_build_object(
      'id', v_store.id,
      'name', v_store.name,
      'store_code', v_store.store_code,
      'booking_enabled', v_store.booking_enabled,
      'created_at', v_store.created_at
    ),
    'counts', jsonb_build_object(
      'admins', (SELECT COUNT(*) FROM public.users WHERE store_id = p_store_id AND role = 'admin' AND deleted_at IS NULL),
      'members', (SELECT COUNT(*) FROM public.users WHERE store_id = p_store_id AND role = 'member' AND deleted_at IS NULL),
      'practitioners', (SELECT COUNT(*) FROM public.practitioners WHERE store_id = p_store_id AND active = TRUE AND deleted_at IS NULL),
      'services', (SELECT COUNT(*) FROM public.services WHERE store_id = p_store_id AND active = TRUE AND deleted_at IS NULL),
      'clients', (SELECT COUNT(*) FROM public.clients WHERE store_id = p_store_id AND deleted_at IS NULL),
      'bookings', (SELECT COUNT(*) FROM public.bookings WHERE store_id = p_store_id AND deleted_at IS NULL)
    ),
    'provisioning', (
      SELECT jsonb_build_object('status', status, 'first_admin_email', first_admin_email, 'updated_at', updated_at)
      FROM public.store_provisioning
      WHERE store_id = p_store_id
    )
  );

  INSERT INTO public.platform_audit_logs (actor_user_id, action, store_id, metadata)
  VALUES (auth.uid(), 'STORE_SUPPORT_VIEWED', p_store_id, '{}'::jsonb);

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.platform_get_store_overview(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_get_store_overview(UUID) TO authenticated;

COMMENT ON TABLE public.platform_admins IS '平台層超級管理員；不等同於店家 users.role = admin';
COMMENT ON TABLE public.platform_audit_logs IS '跨店建立與唯讀支援操作的稽核紀錄，不保存邀請 token';

COMMIT;
