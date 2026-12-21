-- ============================================================
-- 票券管理：體驗券可不綁課程，並預留標籤發送模式
-- ============================================================

ALTER TABLE public.line_welcome_offers
  ADD COLUMN IF NOT EXISTS delivery_mode TEXT NOT NULL DEFAULT 'follow';

UPDATE public.line_welcome_offers
SET delivery_mode = CASE WHEN send_on_follow THEN 'follow' ELSE 'tag' END
WHERE delivery_mode IS DISTINCT FROM CASE WHEN send_on_follow THEN 'follow' ELSE 'tag' END;

ALTER TABLE public.line_welcome_offers
  DROP CONSTRAINT IF EXISTS line_welcome_offers_semantics_check,
  ADD CONSTRAINT line_welcome_offers_delivery_mode_check
    CHECK (delivery_mode IN ('follow', 'tag')),
  ADD CONSTRAINT line_welcome_offers_semantics_check
    CHECK (
      (offer_type = 'experience' AND discount_type = 'free_service')
      OR
      (offer_type = 'coupon' AND discount_type IN ('percent', 'fixed'))
    );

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
     OR (p_offer_type = 'experience' AND p_discount_type <> 'free_service')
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
      active, send_on_follow, delivery_mode, created_by
    ) VALUES (
      v_store_id, BTRIM(p_name), p_offer_type, BTRIM(p_title),
      NULLIF(BTRIM(p_description), ''), p_discount_type, p_discount_value,
      p_service_id, p_validity_days, p_starts_on, p_ends_on, p_active,
      COALESCE(p_send_on_follow, FALSE),
      CASE WHEN COALESCE(p_send_on_follow, FALSE) THEN 'follow' ELSE 'tag' END,
      (SELECT auth.uid())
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
      send_on_follow = COALESCE(p_send_on_follow, FALSE),
      delivery_mode = CASE WHEN COALESCE(p_send_on_follow, FALSE) THEN 'follow' ELSE 'tag' END,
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
    AND offer.delivery_mode = 'follow'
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

REVOKE ALL ON FUNCTION public.save_line_welcome_offer(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, UUID, INTEGER, DATE, DATE, BOOLEAN, BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_line_welcome_offer(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, UUID, INTEGER, DATE, DATE, BOOLEAN, BOOLEAN)
  TO authenticated;

REVOKE ALL ON FUNCTION public.grant_line_welcome_offers(UUID, TEXT, TEXT, UUID, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.grant_line_welcome_offers(UUID, TEXT, TEXT, UUID, UUID)
  TO service_role;

COMMENT ON COLUMN public.line_welcome_offers.delivery_mode IS 'follow 代表新加入好友自動發放；tag 預留給未來標籤發送。';
