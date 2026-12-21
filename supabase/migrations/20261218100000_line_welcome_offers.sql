-- ============================================================
-- LINE 新好友禮／體驗券
--
-- 1. 店家可建立、編輯、封存優惠券或免費體驗券
-- 2. LINE follow 事件建立每位好友的唯一券碼
-- 3. 客戶中心可查看券碼與效期，店家可手動核銷
-- 4. 所有資料以 store_id 隔離，發券 RPC 僅限 service_role
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.line_welcome_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  offer_type TEXT NOT NULL DEFAULT 'coupon',
  title TEXT NOT NULL,
  description TEXT,
  discount_type TEXT NOT NULL DEFAULT 'fixed',
  discount_value INTEGER NOT NULL DEFAULT 0,
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  validity_days INTEGER NOT NULL DEFAULT 30,
  starts_on DATE,
  ends_on DATE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  send_on_follow BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT line_welcome_offers_name_check
    CHECK (CHAR_LENGTH(BTRIM(name)) BETWEEN 1 AND 100),
  CONSTRAINT line_welcome_offers_type_check
    CHECK (offer_type IN ('coupon', 'experience')),
  CONSTRAINT line_welcome_offers_title_check
    CHECK (CHAR_LENGTH(BTRIM(title)) BETWEEN 1 AND 120),
  CONSTRAINT line_welcome_offers_description_check
    CHECK (description IS NULL OR CHAR_LENGTH(description) <= 1000),
  CONSTRAINT line_welcome_offers_discount_type_check
    CHECK (discount_type IN ('percent', 'fixed', 'free_service')),
  CONSTRAINT line_welcome_offers_discount_value_check
    CHECK (discount_value >= 0),
  CONSTRAINT line_welcome_offers_validity_check
    CHECK (validity_days BETWEEN 1 AND 3650),
  CONSTRAINT line_welcome_offers_date_check
    CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT line_welcome_offers_semantics_check
    CHECK (
      (offer_type = 'experience' AND discount_type = 'free_service' AND service_id IS NOT NULL)
      OR
      (offer_type = 'coupon' AND discount_type IN ('percent', 'fixed'))
    ),
  CONSTRAINT line_welcome_offers_percent_check
    CHECK (discount_type <> 'percent' OR discount_value BETWEEN 1 AND 100),
  CONSTRAINT line_welcome_offers_free_service_value_check
    CHECK (discount_type <> 'free_service' OR discount_value = 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_line_welcome_offers_store_name
  ON public.line_welcome_offers (store_id, LOWER(name))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_line_welcome_offers_store_active
  ON public.line_welcome_offers (store_id, active, starts_on, ends_on, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_line_welcome_offers_service
  ON public.line_welcome_offers (service_id)
  WHERE service_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.line_offer_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  offer_id UUID NOT NULL REFERENCES public.line_welcome_offers(id) ON DELETE RESTRICT,
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  identity_id UUID REFERENCES public.customer_channel_identities(id) ON DELETE SET NULL,
  provider_account_id TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  claim_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_on DATE NOT NULL,
  redeemed_at TIMESTAMPTZ,
  redeemed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  redemption_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT line_offer_grants_provider_account_check
    CHECK (CHAR_LENGTH(provider_account_id) BETWEEN 1 AND 100),
  CONSTRAINT line_offer_grants_provider_user_check
    CHECK (provider_user_id ~ '^U[0-9a-fA-F]{32}$'),
  CONSTRAINT line_offer_grants_code_check
    CHECK (claim_code ~ '^BOOKR-[A-Z0-9]{10}$'),
  CONSTRAINT line_offer_grants_status_check
    CHECK (status IN ('available', 'redeemed', 'expired', 'revoked')),
  CONSTRAINT line_offer_grants_redemption_check
    CHECK (
      (status IN ('available', 'expired', 'revoked') AND redeemed_at IS NULL AND redeemed_by IS NULL)
      OR
      (status = 'redeemed' AND redeemed_at IS NOT NULL AND redeemed_by IS NOT NULL)
    ),
  CONSTRAINT line_offer_grants_note_check
    CHECK (redemption_note IS NULL OR CHAR_LENGTH(redemption_note) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_line_offer_grants_identity_offer
  ON public.line_offer_grants (store_id, offer_id, provider_account_id, provider_user_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_line_offer_grants_claim_code
  ON public.line_offer_grants (claim_code);

CREATE INDEX IF NOT EXISTS idx_line_offer_grants_store_status
  ON public.line_offer_grants (store_id, status, expires_on, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_line_offer_grants_client
  ON public.line_offer_grants (store_id, client_id, status, expires_on)
  WHERE client_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_line_offer_grants_identity
  ON public.line_offer_grants (store_id, identity_id)
  WHERE identity_id IS NOT NULL;

DROP TRIGGER IF EXISTS set_line_welcome_offers_updated_at
  ON public.line_welcome_offers;
CREATE TRIGGER set_line_welcome_offers_updated_at
  BEFORE UPDATE ON public.line_welcome_offers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_line_offer_grants_updated_at
  ON public.line_offer_grants;
CREATE TRIGGER set_line_offer_grants_updated_at
  BEFORE UPDATE ON public.line_offer_grants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION private.attach_line_offer_grants_to_identity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.line_offer_grants
  SET
    client_id = NEW.client_id,
    identity_id = NEW.id,
    updated_at = NOW()
  WHERE store_id = NEW.store_id
    AND provider_account_id = NEW.provider_account_id
    AND provider_user_id = NEW.provider_user_id
    AND (client_id IS DISTINCT FROM NEW.client_id OR identity_id IS DISTINCT FROM NEW.id);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attach_line_offer_grants_to_identity
  ON public.customer_channel_identities;
CREATE TRIGGER attach_line_offer_grants_to_identity
  AFTER INSERT OR UPDATE OF client_id, provider_account_id, provider_user_id
  ON public.customer_channel_identities
  FOR EACH ROW EXECUTE FUNCTION private.attach_line_offer_grants_to_identity();

ALTER TABLE public.line_welcome_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.line_offer_grants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS select_store_line_welcome_offers
  ON public.line_welcome_offers;
CREATE POLICY select_store_line_welcome_offers
  ON public.line_welcome_offers FOR SELECT TO authenticated
  USING (store_id = (SELECT public.current_store_id()));

DROP POLICY IF EXISTS manage_admin_line_welcome_offers
  ON public.line_welcome_offers;
CREATE POLICY manage_admin_line_welcome_offers
  ON public.line_welcome_offers FOR ALL TO authenticated
  USING (
    store_id = (SELECT public.current_store_id())
    AND (SELECT public.is_admin())
  )
  WITH CHECK (
    store_id = (SELECT public.current_store_id())
    AND (SELECT public.is_admin())
  );

DROP POLICY IF EXISTS select_store_line_offer_grants
  ON public.line_offer_grants;
CREATE POLICY select_store_line_offer_grants
  ON public.line_offer_grants FOR SELECT TO authenticated
  USING (store_id = (SELECT public.current_store_id()));

REVOKE ALL PRIVILEGES ON TABLE public.line_welcome_offers, public.line_offer_grants
  FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.line_welcome_offers, public.line_offer_grants TO authenticated;

CREATE OR REPLACE FUNCTION public.save_line_welcome_offer(
  p_offer_id UUID,
  p_name TEXT,
  p_offer_type TEXT,
  p_title TEXT,
  p_description TEXT,
  p_discount_type TEXT,
  p_discount_value INTEGER,
  p_service_id UUID,
  p_validity_days INTEGER,
  p_starts_on DATE,
  p_ends_on DATE,
  p_active BOOLEAN,
  p_send_on_follow BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store_id UUID := public.current_store_id();
  v_offer_id UUID;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR v_store_id IS NULL OR NOT public.is_admin() THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'FORBIDDEN');
  END IF;

  IF CHAR_LENGTH(BTRIM(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 100
     OR CHAR_LENGTH(BTRIM(COALESCE(p_title, ''))) NOT BETWEEN 1 AND 120
     OR CHAR_LENGTH(COALESCE(p_description, '')) > 1000
     OR p_offer_type NOT IN ('coupon', 'experience')
     OR p_discount_type NOT IN ('percent', 'fixed', 'free_service')
     OR p_discount_value IS NULL OR p_discount_value < 0
     OR p_validity_days IS NULL OR p_validity_days NOT BETWEEN 1 AND 3650
     OR (p_ends_on IS NOT NULL AND p_starts_on IS NOT NULL AND p_ends_on < p_starts_on)
     OR (p_offer_type = 'experience' AND (p_discount_type <> 'free_service' OR p_service_id IS NULL))
     OR (p_offer_type = 'coupon' AND p_discount_type NOT IN ('percent', 'fixed'))
     OR (p_discount_type = 'percent' AND p_discount_value NOT BETWEEN 1 AND 100)
     OR (p_discount_type = 'free_service' AND p_discount_value <> 0)
  THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INVALID_INPUT');
  END IF;

  IF p_service_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.services AS service
    WHERE service.id = p_service_id AND service.store_id = v_store_id
  ) THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INVALID_SERVICE');
  END IF;

  IF p_offer_id IS NULL THEN
    INSERT INTO public.line_welcome_offers (
      store_id, name, offer_type, title, description, discount_type,
      discount_value, service_id, validity_days, starts_on, ends_on,
      active, send_on_follow, created_by
    ) VALUES (
      v_store_id, BTRIM(p_name), p_offer_type, BTRIM(p_title),
      NULLIF(BTRIM(p_description), ''), p_discount_type, p_discount_value,
      p_service_id, p_validity_days, p_starts_on, p_ends_on, p_active,
      p_send_on_follow, (SELECT auth.uid())
    )
    RETURNING id INTO v_offer_id;
  ELSE
    UPDATE public.line_welcome_offers
    SET
      name = BTRIM(p_name),
      offer_type = p_offer_type,
      title = BTRIM(p_title),
      description = NULLIF(BTRIM(p_description), ''),
      discount_type = p_discount_type,
      discount_value = p_discount_value,
      service_id = p_service_id,
      validity_days = p_validity_days,
      starts_on = p_starts_on,
      ends_on = p_ends_on,
      active = p_active,
      send_on_follow = p_send_on_follow,
      deleted_at = NULL,
      updated_at = NOW()
    WHERE id = p_offer_id
      AND store_id = v_store_id
      AND deleted_at IS NULL
    RETURNING id INTO v_offer_id;

    IF v_offer_id IS NULL THEN
      RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'NOT_FOUND');
    END IF;
  END IF;

  RETURN JSONB_BUILD_OBJECT('ok', TRUE, 'id', v_offer_id);
EXCEPTION
  WHEN unique_violation THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'DUPLICATE_NAME');
END;
$$;

CREATE OR REPLACE FUNCTION public.archive_line_welcome_offer(p_offer_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store_id UUID := public.current_store_id();
  v_updated INTEGER;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR v_store_id IS NULL OR NOT public.is_admin() THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'FORBIDDEN');
  END IF;

  UPDATE public.line_welcome_offers
  SET active = FALSE, deleted_at = NOW(), updated_at = NOW()
  WHERE id = p_offer_id AND store_id = v_store_id AND deleted_at IS NULL;
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN JSONB_BUILD_OBJECT('ok', v_updated = 1, 'error', CASE WHEN v_updated = 1 THEN NULL ELSE 'NOT_FOUND' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.grant_line_welcome_offers(
  p_store_id UUID,
  p_provider_account_id TEXT,
  p_provider_user_id TEXT,
  p_client_id UUID DEFAULT NULL,
  p_identity_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_grants JSONB;
BEGIN
  IF (SELECT auth.role()) <> 'service_role'
     OR p_store_id IS NULL
     OR BTRIM(COALESCE(p_provider_account_id, '')) = ''
     OR BTRIM(COALESCE(p_provider_user_id, '')) !~ '^U[0-9a-fA-F]{32}$'
  THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'FORBIDDEN');
  END IF;

  INSERT INTO public.line_offer_grants (
    store_id, offer_id, client_id, identity_id, provider_account_id,
    provider_user_id, claim_code, expires_on
  )
  SELECT
    p_store_id,
    offer.id,
    p_client_id,
    p_identity_id,
    BTRIM(p_provider_account_id),
    p_provider_user_id,
    'BOOKR-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 10)),
    CURRENT_DATE + offer.validity_days
  FROM public.line_welcome_offers AS offer
  WHERE offer.store_id = p_store_id
    AND offer.active
    AND offer.send_on_follow
    AND offer.deleted_at IS NULL
    AND (offer.starts_on IS NULL OR offer.starts_on <= CURRENT_DATE)
    AND (offer.ends_on IS NULL OR offer.ends_on >= CURRENT_DATE)
  ON CONFLICT (store_id, offer_id, provider_account_id, provider_user_id) DO NOTHING;

  SELECT COALESCE(JSONB_AGG(JSONB_BUILD_OBJECT(
    'id', granted.id,
    'offerId', granted.offer_id,
    'title', offer.title,
    'description', offer.description,
    'offerType', offer.offer_type,
    'discountType', offer.discount_type,
    'discountValue', offer.discount_value,
    'serviceId', offer.service_id,
    'claimCode', granted.claim_code,
    'expiresOn', granted.expires_on,
    'status', granted.status
  ) ORDER BY granted.created_at), '[]'::JSONB)
  INTO v_grants
  FROM public.line_offer_grants AS granted
  JOIN public.line_welcome_offers AS offer ON offer.id = granted.offer_id
  WHERE granted.store_id = p_store_id
    AND granted.provider_account_id = BTRIM(p_provider_account_id)
    AND granted.provider_user_id = p_provider_user_id
    AND granted.status = 'available';

  RETURN JSONB_BUILD_OBJECT('ok', TRUE, 'grants', v_grants);
END;
$$;

CREATE OR REPLACE FUNCTION public.redeem_line_offer(
  p_grant_id UUID,
  p_redemption_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store_id UUID := public.current_store_id();
  v_grant RECORD;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR v_store_id IS NULL THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'FORBIDDEN');
  END IF;

  SELECT granted.*, offer.title
  INTO v_grant
  FROM public.line_offer_grants AS granted
  JOIN public.line_welcome_offers AS offer ON offer.id = granted.offer_id
  WHERE granted.id = p_grant_id AND granted.store_id = v_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'NOT_FOUND');
  END IF;

  IF v_grant.status <> 'available' THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'ALREADY_REDEEMED');
  END IF;

  IF v_grant.expires_on < CURRENT_DATE THEN
    UPDATE public.line_offer_grants SET status = 'expired', updated_at = NOW()
    WHERE id = p_grant_id;
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'EXPIRED');
  END IF;

  UPDATE public.line_offer_grants
  SET
    status = 'redeemed',
    redeemed_at = NOW(),
    redeemed_by = (SELECT auth.uid()),
    redemption_note = NULLIF(BTRIM(p_redemption_note), ''),
    updated_at = NOW()
  WHERE id = p_grant_id;

  RETURN JSONB_BUILD_OBJECT('ok', TRUE, 'claim_code', v_grant.claim_code, 'title', v_grant.title);
END;
$$;

REVOKE ALL ON FUNCTION public.save_line_welcome_offer(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, UUID, INTEGER, DATE, DATE, BOOLEAN, BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.archive_line_welcome_offer(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.grant_line_welcome_offers(UUID, TEXT, TEXT, UUID, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.redeem_line_offer(UUID, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.save_line_welcome_offer(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, UUID, INTEGER, DATE, DATE, BOOLEAN, BOOLEAN)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_line_welcome_offer(UUID)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.grant_line_welcome_offers(UUID, TEXT, TEXT, UUID, UUID)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_line_offer(UUID, TEXT)
  TO authenticated;

COMMENT ON TABLE public.line_welcome_offers IS '店家針對新加入 LINE 好友設定的優惠券或免費體驗券。';
COMMENT ON TABLE public.line_offer_grants IS 'LINE 好友收到的個人券碼與手動核銷狀態；可先以 LINE 身分保存，後續綁定客戶。';

-- follow 事件會先建立待綁定的券；若該好友已存在渠道身分，則直接關聯客戶。
CREATE OR REPLACE FUNCTION public.record_line_webhook_event(
  p_connection_id UUID,
  p_webhook_event_id TEXT,
  p_event_type TEXT,
  p_provider_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store_id UUID;
  v_login_channel_id TEXT;
  v_identity_id UUID;
  v_client_id UUID;
  v_inserted INTEGER;
  v_updated INTEGER := 0;
  v_grants JSONB := '[]'::JSONB;
BEGIN
  IF p_event_type NOT IN ('follow', 'unfollow')
     OR CHAR_LENGTH(COALESCE(p_webhook_event_id, '')) NOT BETWEEN 1 AND 255
     OR CHAR_LENGTH(COALESCE(p_provider_user_id, '')) NOT BETWEEN 1 AND 255 THEN
    RAISE EXCEPTION 'INVALID_LINE_WEBHOOK_EVENT' USING ERRCODE = '22023';
  END IF;

  SELECT connection.store_id, connection.login_channel_id
  INTO v_store_id, v_login_channel_id
  FROM public.store_channel_connections AS connection
  JOIN private.store_line_messaging_credentials AS credential
    ON credential.connection_id = connection.id
   AND credential.store_id = connection.store_id
   AND credential.status = 'active'
  WHERE connection.id = p_connection_id
    AND connection.status = 'active'
    AND connection.disconnected_at IS NULL;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'ACTIVE_LINE_CONNECTION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO private.line_webhook_events (
    store_id, connection_id, webhook_event_id, event_type, provider_user_id
  ) VALUES (
    v_store_id, p_connection_id, p_webhook_event_id, p_event_type, p_provider_user_id
  )
  ON CONFLICT (connection_id, webhook_event_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 1 THEN
    SELECT identity.id, identity.client_id
    INTO v_identity_id, v_client_id
    FROM public.customer_channel_identities AS identity
    WHERE identity.store_id = v_store_id
      AND identity.channel = 'line'
      AND identity.provider_account_id = v_login_channel_id
      AND identity.provider_user_id = p_provider_user_id
      AND identity.deleted_at IS NULL
    LIMIT 1;

    UPDATE public.customer_channel_identities
    SET
      friend_status = CASE WHEN p_event_type = 'follow' THEN 'friend' ELSE 'not_friend' END,
      notifications_reachable = (p_event_type = 'follow'),
      friend_status_updated_at = NOW(),
      updated_at = NOW()
    WHERE store_id = v_store_id
      AND channel = 'line'
      AND provider_account_id = v_login_channel_id
      AND provider_user_id = p_provider_user_id
      AND deleted_at IS NULL;

    GET DIAGNOSTICS v_updated = ROW_COUNT;

    IF p_event_type = 'follow' THEN
      v_grants := public.grant_line_welcome_offers(
        v_store_id,
        v_login_channel_id,
        p_provider_user_id,
        v_client_id,
        v_identity_id
      )->'grants';
    END IF;
  END IF;

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'duplicate', v_inserted = 0,
    'identities_updated', v_updated,
    'welcome_grants', COALESCE(v_grants, '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_line_webhook_event(UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_line_webhook_event(UUID, TEXT, TEXT, TEXT)
  TO service_role;

-- 客戶中心回傳已綁定客戶的 LINE 新好友禮；不回傳內部成本或店家管理欄位。
CREATE OR REPLACE FUNCTION public.get_line_customer_center(
  p_store_id UUID,
  p_provider_account_id TEXT,
  p_provider_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store RECORD;
  v_client RECORD;
  v_bookings JSONB;
  v_vouchers JSONB;
  v_offers JSONB;
BEGIN
  IF p_store_id IS NULL
    OR p_provider_account_id IS NULL
    OR p_provider_user_id IS NULL
    OR BTRIM(p_provider_account_id) !~ '^[0-9]{5,32}$'
    OR BTRIM(p_provider_user_id) !~ '^U[0-9a-fA-F]{32}$'
  THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INVALID_INPUT');
  END IF;

  SELECT store.id, store.name, store.logo_url, store.address, store.phone,
    store.timezone, identity.client_id, client.full_name
  INTO v_store
  FROM public.stores AS store
  JOIN public.customer_channel_identities AS identity
    ON identity.store_id = store.id
   AND identity.channel = 'line'
   AND identity.provider_account_id = BTRIM(p_provider_account_id)
   AND identity.provider_user_id = BTRIM(p_provider_user_id)
   AND identity.deleted_at IS NULL
  JOIN public.clients AS client
    ON client.id = identity.client_id
   AND client.store_id = identity.store_id
   AND client.deleted_at IS NULL
  WHERE store.id = p_store_id
    AND store.line_login_channel_id = BTRIM(p_provider_account_id)
    AND store.booking_enabled
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'IDENTITY_NOT_FOUND');
  END IF;

  SELECT COALESCE(JSONB_AGG(entry.payload ORDER BY entry.start_time DESC), '[]'::JSONB)
  INTO v_bookings
  FROM (
    SELECT booking.start_time,
      JSONB_BUILD_OBJECT(
        'id', booking.id, 'startTime', booking.start_time, 'endTime', booking.end_time,
        'status', booking.status,
        'service', JSONB_BUILD_OBJECT('id', service.id, 'name', service.name, 'durationMinutes', service.duration_minutes),
        'practitioner', JSONB_BUILD_OBJECT('id', practitioner.id, 'name', practitioner.full_name),
        'voucher', redemption.payload
      ) AS payload
    FROM public.bookings AS booking
    JOIN public.services AS service ON service.id = booking.service_id AND service.store_id = booking.store_id
    JOIN public.practitioners AS practitioner ON practitioner.id = booking.practitioner_id AND practitioner.store_id = booking.store_id
    LEFT JOIN LATERAL (
      SELECT JSONB_BUILD_OBJECT(
        'status', voucher_redemption.status,
        'productName', voucher.product_name_snapshot,
        'serviceName', voucher_item.service_name_snapshot
      ) AS payload
      FROM public.voucher_redemptions AS voucher_redemption
      JOIN public.client_voucher_items AS voucher_item ON voucher_item.id = voucher_redemption.client_voucher_item_id AND voucher_item.store_id = voucher_redemption.store_id
      JOIN public.client_vouchers AS voucher ON voucher.id = voucher_item.client_voucher_id AND voucher.store_id = voucher_item.store_id
      WHERE voucher_redemption.booking_id = booking.id
        AND voucher_redemption.status IN ('reserved', 'redeemed')
      ORDER BY voucher_redemption.created_at DESC
      LIMIT 1
    ) AS redemption ON TRUE
    WHERE booking.store_id = p_store_id
      AND booking.client_id = v_store.client_id
      AND booking.deleted_at IS NULL
      AND booking.start_time >= CURRENT_TIMESTAMP - INTERVAL '3 months'
    ORDER BY booking.start_time DESC
    LIMIT 200
  ) AS entry;

  SELECT COALESCE(JSONB_AGG(entry.payload ORDER BY entry.purchased_on DESC), '[]'::JSONB)
  INTO v_vouchers
  FROM (
    SELECT voucher.purchased_on,
      JSONB_BUILD_OBJECT(
        'id', voucher.id, 'saleNumber', voucher.sale_number,
        'productName', voucher.product_name_snapshot,
        'description', voucher.product_description_snapshot,
        'purchasedOn', voucher.purchased_on, 'expiresOn', voucher.expires_on,
        'status', voucher.status,
        'items', COALESCE((
          SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
            'id', item.id, 'serviceId', item.service_id,
            'serviceName', item.service_name_snapshot,
            'totalQuantity', item.total_quantity + item.adjustment_quantity,
            'availableQuantity', item.total_quantity + item.adjustment_quantity - item.reserved_quantity - item.used_quantity,
            'reservedQuantity', item.reserved_quantity, 'usedQuantity', item.used_quantity
          ) ORDER BY item.created_at, item.id)
          FROM public.client_voucher_items AS item
          WHERE item.client_voucher_id = voucher.id AND item.store_id = voucher.store_id
        ), '[]'::JSONB)
      ) AS payload
    FROM public.client_vouchers AS voucher
    WHERE voucher.store_id = p_store_id AND voucher.client_id = v_store.client_id
    ORDER BY voucher.purchased_on DESC, voucher.created_at DESC
    LIMIT 100
  ) AS entry;

  UPDATE public.line_offer_grants
  SET status = 'expired', updated_at = NOW()
  WHERE store_id = p_store_id AND client_id = v_store.client_id
    AND status = 'available' AND expires_on < CURRENT_DATE;

  SELECT COALESCE(JSONB_AGG(entry.payload ORDER BY entry.expires_on, entry.created_at DESC), '[]'::JSONB)
  INTO v_offers
  FROM (
    SELECT granted.expires_on, granted.created_at,
      JSONB_BUILD_OBJECT(
        'id', granted.id, 'title', offer.title, 'description', offer.description,
        'offerType', offer.offer_type, 'discountType', offer.discount_type,
        'discountValue', offer.discount_value, 'serviceId', offer.service_id,
        'claimCode', granted.claim_code, 'expiresOn', granted.expires_on,
        'status', granted.status
      ) AS payload
    FROM public.line_offer_grants AS granted
    JOIN public.line_welcome_offers AS offer ON offer.id = granted.offer_id
    WHERE granted.store_id = p_store_id
      AND granted.client_id = v_store.client_id
      AND granted.status IN ('available', 'redeemed', 'expired')
    ORDER BY granted.expires_on, granted.created_at DESC
    LIMIT 100
  ) AS entry;

  SELECT client.id, client.full_name INTO v_client
  FROM public.clients AS client WHERE client.id = v_store.client_id;

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'store', JSONB_BUILD_OBJECT(
      'id', v_store.id, 'name', v_store.name, 'logoUrl', v_store.logo_url,
      'address', v_store.address, 'phone', v_store.phone, 'timezone', v_store.timezone
    ),
    'client', JSONB_BUILD_OBJECT('id', v_client.id, 'name', v_client.full_name),
    'bookings', v_bookings, 'vouchers', v_vouchers, 'offers', v_offers
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_line_customer_center(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_line_customer_center(UUID, TEXT, TEXT)
  TO service_role;

COMMIT;
