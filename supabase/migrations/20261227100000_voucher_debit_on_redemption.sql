-- ============================================================
-- 商品券改為核銷時扣堂
--
-- 預約只記錄套用的商品券，不再保留堂數；
-- 已使用與剩餘堂數的變動只發生在核銷（完課／未到場）時。
-- ============================================================

BEGIN;

-- 舊流程可能留下預約保留堂數；新流程不再把它算入餘額。
-- 保留既有不可覆寫帳本，僅將目前快照歸零，讓未核銷預約回到未使用狀態。
UPDATE public.client_voucher_items
SET reserved_quantity = 0,
    updated_at = NOW()
WHERE reserved_quantity <> 0;

CREATE OR REPLACE FUNCTION private.reserve_voucher_for_booking(
  p_booking_id UUID,
  p_preferred_item_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking RECORD;
  v_item RECORD;
  v_redemption_id UUID;
BEGIN
  SELECT
    booking.id,
    booking.store_id,
    booking.client_id,
    booking.service_id,
    booking.start_time,
    booking.status,
    booking.source,
    store.timezone
  INTO v_booking
  FROM public.bookings AS booking
  JOIN public.stores AS store ON store.id = booking.store_id
  WHERE booking.id = p_booking_id
    AND booking.deleted_at IS NULL
  FOR UPDATE OF booking;

  IF NOT FOUND OR v_booking.status NOT IN (
    'pending'::public.booking_status,
    'confirmed'::public.booking_status
  ) THEN
    RETURN NULL;
  END IF;

  -- 匿名網頁預約僅憑電話識別，不得自動動用客戶商品券。
  IF COALESCE(v_booking.source, 'web') <> 'line'
    AND (SELECT auth.uid()) IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT redemption.id
  INTO v_redemption_id
  FROM public.voucher_redemptions AS redemption
  WHERE redemption.booking_id = v_booking.id
    AND redemption.status IN ('reserved', 'redeemed')
  LIMIT 1;

  IF v_redemption_id IS NOT NULL THEN
    RETURN v_redemption_id;
  END IF;

  -- 只檢查尚未使用的額度；建立預約不會改動任何堂數欄位。
  SELECT
    item.id
  INTO v_item
  FROM public.client_voucher_items AS item
  JOIN public.client_vouchers AS voucher
    ON voucher.id = item.client_voucher_id
   AND voucher.store_id = item.store_id
  WHERE item.store_id = v_booking.store_id
    AND voucher.client_id = v_booking.client_id
    AND item.service_id = v_booking.service_id
    AND voucher.status = 'active'
    AND voucher.purchased_on <= (
      v_booking.start_time AT TIME ZONE COALESCE(v_booking.timezone, 'Asia/Taipei')
    )::DATE
    AND (
      voucher.expires_on IS NULL
      OR voucher.expires_on >= (
        v_booking.start_time AT TIME ZONE COALESCE(v_booking.timezone, 'Asia/Taipei')
      )::DATE
    )
    AND item.used_quantity < item.total_quantity + item.adjustment_quantity
    AND (p_preferred_item_id IS NULL OR item.id = p_preferred_item_id)
  ORDER BY
    voucher.expires_on ASC NULLS LAST,
    voucher.purchased_on ASC,
    voucher.created_at ASC,
    item.id ASC
  FOR UPDATE OF item
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.voucher_redemptions (
    store_id, booking_id, client_voucher_item_id
  ) VALUES (
    v_booking.store_id, v_booking.id, v_item.id
  )
  RETURNING id INTO v_redemption_id;

  RETURN v_redemption_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.release_booking_voucher(p_booking_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_redemption public.voucher_redemptions%ROWTYPE;
BEGIN
  SELECT redemption.*
  INTO v_redemption
  FROM public.voucher_redemptions AS redemption
  WHERE redemption.booking_id = p_booking_id
    AND redemption.status = 'reserved'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  -- 新流程沒有預約保留額度，取消只解除預約與商品券的關聯。
  UPDATE public.voucher_redemptions
  SET status = 'released', released_at = NOW()
  WHERE id = v_redemption.id;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION private.redeem_booking_voucher(p_booking_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_redemption public.voucher_redemptions%ROWTYPE;
  v_item public.client_voucher_items%ROWTYPE;
  v_available INTEGER;
BEGIN
  SELECT redemption.*
  INTO v_redemption
  FROM public.voucher_redemptions AS redemption
  WHERE redemption.booking_id = p_booking_id
    AND redemption.status = 'reserved'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  SELECT item.*
  INTO v_item
  FROM public.client_voucher_items AS item
  WHERE item.id = v_redemption.client_voucher_item_id
    AND item.store_id = v_redemption.store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_ITEM_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.client_voucher_items AS item
  SET used_quantity = item.used_quantity + 1
  WHERE item.id = v_item.id
    AND item.used_quantity < item.total_quantity + item.adjustment_quantity
  RETURNING item.* INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_BALANCE_INSUFFICIENT' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.voucher_redemptions
  SET status = 'redeemed', redeemed_at = NOW()
  WHERE id = v_redemption.id;

  v_available := v_item.total_quantity + v_item.adjustment_quantity
    - v_item.used_quantity;

  INSERT INTO public.voucher_ledger (
    store_id,
    client_voucher_item_id,
    redemption_id,
    booking_id,
    action,
    quantity,
    available_after,
    reserved_after,
    used_after,
    reason,
    actor_user_id
  ) VALUES (
    v_redemption.store_id,
    v_item.id,
    v_redemption.id,
    p_booking_id,
    'redeemed',
    1,
    v_available,
    0,
    v_item.used_quantity,
    '預約核銷時正式扣堂',
    (SELECT auth.uid())
  );

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_client_voucher_item(
  p_client_voucher_item_id UUID,
  p_quantity_delta INTEGER,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store_id UUID := public.current_store_id();
  v_item public.client_voucher_items%ROWTYPE;
  v_available INTEGER;
BEGIN
  IF (SELECT auth.uid()) IS NULL
    OR v_store_id IS NULL
    OR NOT public.is_admin() THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'FORBIDDEN');
  END IF;

  IF p_quantity_delta IS NULL OR p_quantity_delta = 0
    OR NULLIF(BTRIM(COALESCE(p_reason, '')), '') IS NULL
    OR CHAR_LENGTH(p_reason) > 1000 THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INVALID_ADJUSTMENT');
  END IF;

  UPDATE public.client_voucher_items AS item
  SET adjustment_quantity = item.adjustment_quantity + p_quantity_delta
  FROM public.client_vouchers AS voucher
  WHERE item.id = p_client_voucher_item_id
    AND item.store_id = v_store_id
    AND voucher.id = item.client_voucher_id
    AND voucher.store_id = item.store_id
    AND voucher.status = 'active'
    AND item.total_quantity + item.adjustment_quantity + p_quantity_delta
      >= item.used_quantity
  RETURNING item.* INTO v_item;

  IF NOT FOUND THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INSUFFICIENT_OR_INVALID_BALANCE');
  END IF;

  v_available := v_item.total_quantity + v_item.adjustment_quantity
    - v_item.used_quantity;

  INSERT INTO public.voucher_ledger (
    store_id,
    client_voucher_item_id,
    action,
    quantity,
    available_after,
    reserved_after,
    used_after,
    reason,
    actor_user_id
  ) VALUES (
    v_store_id,
    v_item.id,
    'adjusted',
    ABS(p_quantity_delta),
    v_available,
    0,
    v_item.used_quantity,
    CONCAT(
      CASE WHEN p_quantity_delta > 0 THEN '增加 ' ELSE '扣除 ' END,
      ABS(p_quantity_delta), ' 堂：', BTRIM(p_reason)
    ),
    (SELECT auth.uid())
  );

  INSERT INTO public.audit_logs (
    user_id, action, table_name, record_id, new_values, store_id
  ) VALUES (
    (SELECT auth.uid()),
    'voucher_balance_adjusted',
    'client_voucher_items',
    v_item.id,
    JSONB_BUILD_OBJECT(
      'quantity_delta', p_quantity_delta,
      'available_after', v_available,
      'reason', BTRIM(p_reason)
    ),
    v_store_id
  );

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'id', v_item.id,
    'available_quantity', v_available,
    'reserved_quantity', 0,
    'used_quantity', v_item.used_quantity
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.restore_redeemed_booking_voucher(
  p_booking_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_redemption public.voucher_redemptions%ROWTYPE;
  v_item public.client_voucher_items%ROWTYPE;
  v_available INTEGER;
BEGIN
  SELECT redemption.*
  INTO v_redemption
  FROM public.voucher_redemptions AS redemption
  WHERE redemption.booking_id = p_booking_id
    AND redemption.status = 'redeemed'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  UPDATE public.client_voucher_items AS item
  SET used_quantity = item.used_quantity - 1
  WHERE item.id = v_redemption.client_voucher_item_id
    AND item.used_quantity > 0
  RETURNING item.* INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_REDEEMED_BALANCE_INCONSISTENT';
  END IF;

  UPDATE public.voucher_redemptions
  SET
    status = 'reserved',
    reserved_at = NOW(),
    redeemed_at = NULL,
    released_at = NULL
  WHERE id = v_redemption.id;

  v_available := v_item.total_quantity + v_item.adjustment_quantity
    - v_item.used_quantity;

  INSERT INTO public.voucher_ledger (
    store_id,
    client_voucher_item_id,
    redemption_id,
    booking_id,
    action,
    quantity,
    available_after,
    reserved_after,
    used_after,
    reason,
    actor_user_id
  ) VALUES (
    v_redemption.store_id,
    v_item.id,
    v_redemption.id,
    p_booking_id,
    'restored',
    1,
    v_available,
    0,
    v_item.used_quantity,
    '撤銷誤標完課，堂數恢復為未使用',
    (SELECT auth.uid())
  );

  RETURN TRUE;
END;
$$;

-- 客戶中心的可用堂數只由總堂數減已使用堂數計算。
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
BEGIN
  IF p_store_id IS NULL
    OR p_provider_account_id IS NULL
    OR p_provider_user_id IS NULL
    OR BTRIM(p_provider_account_id) !~ '^[0-9]{5,32}$'
    OR BTRIM(p_provider_user_id) !~ '^U[0-9a-fA-F]{32}$'
  THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INVALID_INPUT');
  END IF;

  SELECT
    store.id,
    store.name,
    store.logo_url,
    store.address,
    store.phone,
    store.timezone,
    identity.client_id,
    client.full_name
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
    SELECT
      booking.start_time,
      JSONB_BUILD_OBJECT(
        'id', booking.id,
        'startTime', booking.start_time,
        'endTime', booking.end_time,
        'status', booking.status,
        'service', JSONB_BUILD_OBJECT(
          'id', service.id,
          'name', service.name,
          'durationMinutes', service.duration_minutes
        ),
        'practitioner', JSONB_BUILD_OBJECT(
          'id', practitioner.id,
          'name', practitioner.full_name
        ),
        'voucher', redemption.payload
      ) AS payload
    FROM public.bookings AS booking
    JOIN public.services AS service
      ON service.id = booking.service_id
     AND service.store_id = booking.store_id
    JOIN public.practitioners AS practitioner
      ON practitioner.id = booking.practitioner_id
     AND practitioner.store_id = booking.store_id
    LEFT JOIN LATERAL (
      SELECT JSONB_BUILD_OBJECT(
        'status', voucher_redemption.status,
        'productName', voucher.product_name_snapshot,
        'serviceName', voucher_item.service_name_snapshot
      ) AS payload
      FROM public.voucher_redemptions AS voucher_redemption
      JOIN public.client_voucher_items AS voucher_item
        ON voucher_item.id = voucher_redemption.client_voucher_item_id
       AND voucher_item.store_id = voucher_redemption.store_id
      JOIN public.client_vouchers AS voucher
        ON voucher.id = voucher_item.client_voucher_id
       AND voucher.store_id = voucher_item.store_id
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
    SELECT
      voucher.purchased_on,
      JSONB_BUILD_OBJECT(
        'id', voucher.id,
        'saleNumber', voucher.sale_number,
        'productName', voucher.product_name_snapshot,
        'description', voucher.product_description_snapshot,
        'purchasedOn', voucher.purchased_on,
        'expiresOn', voucher.expires_on,
        'status', voucher.status,
        'items', COALESCE((
          SELECT JSONB_AGG(
            JSONB_BUILD_OBJECT(
              'id', item.id,
              'serviceId', item.service_id,
              'serviceName', item.service_name_snapshot,
              'totalQuantity', item.total_quantity + item.adjustment_quantity,
              'availableQuantity', item.total_quantity + item.adjustment_quantity
                - item.used_quantity,
              'reservedQuantity', 0,
              'usedQuantity', item.used_quantity
            )
            ORDER BY item.created_at, item.id
          )
          FROM public.client_voucher_items AS item
          WHERE item.client_voucher_id = voucher.id
            AND item.store_id = voucher.store_id
        ), '[]'::JSONB)
      ) AS payload
    FROM public.client_vouchers AS voucher
    WHERE voucher.store_id = p_store_id
      AND voucher.client_id = v_store.client_id
    ORDER BY voucher.purchased_on DESC, voucher.created_at DESC
    LIMIT 100
  ) AS entry;

  SELECT client.id, client.full_name
  INTO v_client
  FROM public.clients AS client
  WHERE client.id = v_store.client_id;

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'store', JSONB_BUILD_OBJECT(
      'id', v_store.id,
      'name', v_store.name,
      'logoUrl', v_store.logo_url,
      'address', v_store.address,
      'phone', v_store.phone,
      'timezone', v_store.timezone
    ),
    'client', JSONB_BUILD_OBJECT(
      'id', v_client.id,
      'name', v_client.full_name
    ),
    'bookings', v_bookings,
    'vouchers', v_vouchers
  );
END;
$$;

COMMENT ON FUNCTION private.reserve_voucher_for_booking(UUID, UUID)
  IS '預約只建立商品券關聯，不保留堂數；商品券於核銷時才扣除。';
COMMENT ON FUNCTION private.release_booking_voucher(UUID)
  IS '取消預約時解除商品券關聯，不產生堂數釋放異動。';
COMMENT ON FUNCTION private.redeem_booking_voucher(UUID)
  IS '預約核銷時原子扣除一堂商品券，並寫入不可覆寫帳本。';
COMMENT ON FUNCTION public.get_line_customer_center(UUID, TEXT, TEXT)
  IS '僅供 Edge Function 在驗證 LINE ID token 後讀取客戶資料；可用堂數為總堂數減已使用堂數。';

-- LINE 通知卡片同樣只顯示核銷後的剩餘堂數，不扣除預約中的關聯。
CREATE OR REPLACE FUNCTION public.claim_line_notification_jobs(
  p_limit INTEGER DEFAULT 20
)
RETURNS TABLE (
  job_id UUID,
  store_id UUID,
  booking_id UUID,
  event_type public.notification_type,
  idempotency_key TEXT,
  attempt_count INTEGER,
  channel_access_token TEXT,
  provider_user_id TEXT,
  friend_status TEXT,
  template_content TEXT,
  customer_name TEXT,
  service_name TEXT,
  practitioner_name TEXT,
  start_time TIMESTAMPTZ,
  booking_status public.booking_status,
  store_name TEXT,
  store_timezone TEXT,
  voucher_product_name TEXT,
  voucher_service_remaining INTEGER,
  recurrence_count INTEGER
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH picked AS (
    SELECT candidate.id
    FROM public.line_notification_outbox AS candidate
    WHERE (
        candidate.status IN ('pending', 'retry')
        AND candidate.available_at <= NOW()
      )
      OR (
        candidate.status = 'processing'
        AND candidate.locked_at < NOW() - INTERVAL '10 minutes'
      )
    ORDER BY candidate.available_at, candidate.created_at
    LIMIT LEAST(GREATEST(p_limit, 1), 100)
    FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.line_notification_outbox AS job
    SET
      status = 'processing',
      locked_at = NOW(),
      attempt_count = job.attempt_count + 1,
      error_code = NULL,
      http_status = NULL,
      updated_at = NOW()
    FROM picked
    WHERE job.id = picked.id
    RETURNING job.*
  )
  SELECT
    claimed.id,
    claimed.store_id,
    claimed.booking_id,
    claimed.event_type,
    claimed.idempotency_key,
    claimed.attempt_count,
    access_secret.decrypted_secret,
    identity.provider_user_id,
    identity.friend_status,
    CASE
      WHEN claimed.event_type = 'test'::public.notification_type
        THEN claimed.payload_snapshot ->> 'message'
      ELSE template.content
    END,
    NULLIF(BTRIM(identity.display_name), ''),
    service.name,
    practitioner.full_name,
    booking.start_time,
    booking.status,
    store.name,
    store.timezone,
    voucher_usage.product_name,
    voucher_usage.available_quantity,
    CASE
      WHEN (claimed.payload_snapshot ->> 'recurrence_count') ~ '^[0-9]+$'
        THEN (claimed.payload_snapshot ->> 'recurrence_count')::INTEGER
      ELSE NULL
    END
  FROM claimed
  LEFT JOIN private.store_line_messaging_credentials AS credential
    ON credential.store_id = claimed.store_id
    AND credential.connection_id = claimed.connection_id
    AND credential.status = 'active'
    AND credential.disconnected_at IS NULL
  LEFT JOIN vault.decrypted_secrets AS access_secret
    ON access_secret.id = credential.access_token_secret_id
  LEFT JOIN public.customer_channel_identities AS identity
    ON identity.id = claimed.identity_id
    AND identity.store_id = claimed.store_id
    AND identity.deleted_at IS NULL
  LEFT JOIN public.bookings AS booking
    ON booking.id = claimed.booking_id
    AND booking.store_id = claimed.store_id
    AND booking.deleted_at IS NULL
  LEFT JOIN public.services AS service
    ON service.id = booking.service_id
    AND service.store_id = claimed.store_id
  LEFT JOIN public.practitioners AS practitioner
    ON practitioner.id = booking.practitioner_id
    AND practitioner.store_id = claimed.store_id
  LEFT JOIN LATERAL (
    SELECT
      voucher.product_name_snapshot AS product_name,
      voucher_item.total_quantity + voucher_item.adjustment_quantity
        - voucher_item.used_quantity
        AS available_quantity
    FROM public.voucher_redemptions AS redemption
    JOIN public.client_voucher_items AS voucher_item
      ON voucher_item.id = redemption.client_voucher_item_id
      AND voucher_item.store_id = redemption.store_id
    JOIN public.client_vouchers AS voucher
      ON voucher.id = voucher_item.client_voucher_id
      AND voucher.store_id = voucher_item.store_id
    WHERE redemption.booking_id = claimed.booking_id
      AND redemption.status IN ('reserved', 'redeemed')
    ORDER BY redemption.created_at DESC
    LIMIT 1
  ) AS voucher_usage ON TRUE
  JOIN public.stores AS store
    ON store.id = claimed.store_id
  LEFT JOIN public.notification_templates AS template
    ON template.store_id = claimed.store_id
    AND template.type = claimed.event_type;
$$;

COMMIT;
