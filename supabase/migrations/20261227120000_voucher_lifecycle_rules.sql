-- ============================================================
-- 商品券生命週期規則
--
-- 1. 只有已完課才核銷；未到場不扣券。
-- 2. 編輯預約時維持原本套用的商品券，不自動解除。
-- 3. 重新開啟已完課預約後，沿用原商品券並恢復可用堂數。
-- 4. 商品券失效時阻擋儲存，避免靜默取消套用。
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.redeem_booking_voucher(p_booking_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_booking RECORD;
  v_redemption public.voucher_redemptions%ROWTYPE;
  v_item public.client_voucher_items%ROWTYPE;
  v_voucher public.client_vouchers%ROWTYPE;
  v_available INTEGER;
  v_total_quantity INTEGER;
  v_redeemed_count INTEGER;
  v_redeemed_amount INTEGER;
  v_unit_amount INTEGER;
  v_recognized_amount INTEGER;
  v_booking_date DATE;
BEGIN
  SELECT
    booking.id,
    booking.store_id,
    booking.client_id,
    booking.service_id,
    booking.start_time,
    store.timezone
  INTO v_booking
  FROM public.bookings AS booking
  JOIN public.stores AS store ON store.id = booking.store_id
  WHERE booking.id = p_booking_id
    AND booking.deleted_at IS NULL
  FOR UPDATE OF booking;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  v_booking_date := (
    v_booking.start_time AT TIME ZONE COALESCE(v_booking.timezone, 'Asia/Taipei')
  )::DATE;

  SELECT redemption.*
  INTO v_redemption
  FROM public.voucher_redemptions AS redemption
  WHERE redemption.booking_id = p_booking_id
    AND redemption.status = 'reserved'
  ORDER BY redemption.created_at DESC, redemption.id DESC
  LIMIT 1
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

  SELECT voucher.*
  INTO v_voucher
  FROM public.client_vouchers AS voucher
  WHERE voucher.id = v_item.client_voucher_id
    AND voucher.store_id = v_item.store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF v_voucher.status <> 'active'
    OR v_voucher.client_id <> v_booking.client_id
    OR v_item.service_id <> v_booking.service_id
    OR v_voucher.purchased_on > v_booking_date
    OR (
      v_voucher.expires_on IS NOT NULL
      AND v_voucher.expires_on < v_booking_date
    ) THEN
    RAISE EXCEPTION 'VOUCHER_NOT_ELIGIBLE_OR_NO_BALANCE' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(SUM(item.total_quantity), 0)::INTEGER
  INTO v_total_quantity
  FROM public.client_voucher_items AS item
  WHERE item.client_voucher_id = v_voucher.id;

  SELECT
    COUNT(*)::INTEGER,
    COALESCE(SUM(redemption.recognized_amount), 0)::INTEGER
  INTO v_redeemed_count, v_redeemed_amount
  FROM public.voucher_redemptions AS redemption
  JOIN public.client_voucher_items AS item
    ON item.id = redemption.client_voucher_item_id
  WHERE item.client_voucher_id = v_voucher.id
    AND redemption.status = 'redeemed';

  v_unit_amount := CASE
    WHEN v_total_quantity > 0 THEN FLOOR(
      v_voucher.paid_amount::NUMERIC / v_total_quantity
    )::INTEGER
    ELSE 0
  END;

  v_recognized_amount := CASE
    WHEN v_total_quantity > 0
      AND v_redeemed_count + 1 >= v_total_quantity
    THEN GREATEST(v_voucher.paid_amount - v_redeemed_amount, 0)
    ELSE v_unit_amount
  END;

  UPDATE public.client_voucher_items AS item
  SET used_quantity = item.used_quantity + 1
  WHERE item.id = v_item.id
    AND item.used_quantity < item.total_quantity + item.adjustment_quantity;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_BALANCE_INSUFFICIENT' USING ERRCODE = 'P0001';
  END IF;

  SELECT item.*
  INTO v_item
  FROM public.client_voucher_items AS item
  WHERE item.id = v_redemption.client_voucher_item_id
  FOR UPDATE;

  UPDATE public.voucher_redemptions
  SET
    status = 'redeemed',
    redeemed_at = NOW(),
    recognized_amount = v_recognized_amount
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
    '預約完課時正式核銷並認列分攤營收',
    (SELECT auth.uid())
  );

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION private.sync_booking_voucher()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NULL
      AND NEW.status IN (
        'pending'::public.booking_status,
        'confirmed'::public.booking_status
      ) THEN
      PERFORM private.reserve_voucher_for_booking(NEW.id);
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL
    OR NEW.status = 'cancelled'::public.booking_status THEN
    PERFORM private.release_booking_voucher(NEW.id);
    RETURN NEW;
  END IF;

  -- 未到場不算核銷；保留原本套用關聯，之後若改成已完課才正式扣券。
  IF NEW.status = 'completed'::public.booking_status THEN
    PERFORM private.redeem_booking_voucher(NEW.id);
    RETURN NEW;
  END IF;

  -- 已完課預約必須先經 reopen_completed_booking 恢復堂數與套用狀態。
  -- 編輯客戶、課程或時間時不自動釋放再重建，避免產生錯誤的釋放狀態。
  IF OLD.status = 'cancelled'::public.booking_status
    AND NEW.status IN (
      'pending'::public.booking_status,
      'confirmed'::public.booking_status
    ) THEN
    PERFORM private.reserve_voucher_for_booking(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_booking_voucher(
  p_booking_id UUID,
  p_use_voucher BOOLEAN,
  p_client_voucher_item_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store_id UUID := public.current_store_id();
  v_booking RECORD;
  v_redemption_id UUID;
  v_current_item_id UUID;
  v_current_is_eligible BOOLEAN;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR v_store_id IS NULL THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'FORBIDDEN');
  END IF;

  IF p_use_voucher IS NULL THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INVALID_INPUT');
  END IF;

  SELECT
    booking.id,
    booking.store_id,
    booking.client_id,
    booking.service_id,
    booking.start_time,
    store.timezone
  INTO v_booking
  FROM public.bookings AS booking
  JOIN public.stores AS store ON store.id = booking.store_id
  WHERE booking.id = p_booking_id
    AND booking.store_id = v_store_id
    AND booking.deleted_at IS NULL
    AND booking.status IN (
      'pending'::public.booking_status,
      'confirmed'::public.booking_status
    )
  FOR UPDATE OF booking;

  IF NOT FOUND THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'BOOKING_NOT_EDITABLE');
  END IF;

  SELECT redemption.id, redemption.client_voucher_item_id
  INTO v_redemption_id, v_current_item_id
  FROM public.voucher_redemptions AS redemption
  WHERE redemption.booking_id = p_booking_id
    AND redemption.status = 'reserved'
  ORDER BY redemption.created_at DESC, redemption.id DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT p_use_voucher THEN
    PERFORM private.release_booking_voucher(p_booking_id);
    RETURN JSONB_BUILD_OBJECT('ok', TRUE, 'redemption_id', NULL);
  END IF;

  IF v_redemption_id IS NOT NULL
    AND (p_client_voucher_item_id IS NULL
      OR p_client_voucher_item_id = v_current_item_id) THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.client_voucher_items AS item
      JOIN public.client_vouchers AS voucher
        ON voucher.id = item.client_voucher_id
       AND voucher.store_id = item.store_id
      WHERE item.id = v_current_item_id
        AND item.store_id = v_booking.store_id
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
    ) INTO v_current_is_eligible;

    IF NOT v_current_is_eligible THEN
      RAISE EXCEPTION 'VOUCHER_NO_LONGER_ELIGIBLE' USING ERRCODE = 'P0001';
    END IF;

    RETURN JSONB_BUILD_OBJECT('ok', TRUE, 'redemption_id', v_redemption_id);
  END IF;

  -- 只有明確改選另一張券時，才解除目前的套用關聯。
  IF v_redemption_id IS NOT NULL THEN
    PERFORM private.release_booking_voucher(p_booking_id);
  END IF;

  v_redemption_id := private.reserve_voucher_for_booking(
    p_booking_id,
    p_client_voucher_item_id
  );

  IF v_redemption_id IS NULL THEN
    RAISE EXCEPTION 'VOUCHER_NOT_ELIGIBLE_OR_NO_BALANCE'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN JSONB_BUILD_OBJECT('ok', TRUE, 'redemption_id', v_redemption_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_booking_with_voucher(
  p_booking_id UUID,
  p_client_id UUID,
  p_practitioner_id UUID,
  p_service_id UUID,
  p_start_time TIMESTAMPTZ,
  p_end_time TIMESTAMPTZ,
  p_buffer_minutes INTEGER DEFAULT 0,
  p_notes TEXT DEFAULT NULL,
  p_store_id UUID DEFAULT '00000000-0000-0000-0000-000000000001',
  p_price INTEGER DEFAULT NULL,
  p_voucher_mode TEXT DEFAULT 'auto',
  p_client_voucher_item_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_booking_result JSONB;
  v_voucher_result JSONB;
  v_booking_id UUID;
  v_error TEXT;
BEGIN
  IF p_voucher_mode NOT IN ('auto', 'specific', 'none')
    OR (p_voucher_mode = 'specific' AND p_client_voucher_item_id IS NULL)
    OR (p_voucher_mode <> 'specific' AND p_client_voucher_item_id IS NOT NULL) THEN
    RETURN JSONB_BUILD_OBJECT('ok', FALSE, 'error', 'INVALID_VOUCHER_SELECTION');
  END IF;

  v_booking_result := public.upsert_booking(
    p_booking_id,
    p_client_id,
    p_practitioner_id,
    p_service_id,
    p_start_time,
    p_end_time,
    p_buffer_minutes,
    p_notes,
    p_store_id,
    p_price
  )::JSONB;

  IF NOT COALESCE((v_booking_result ->> 'ok')::BOOLEAN, FALSE) THEN
    RETURN v_booking_result;
  END IF;

  v_booking_id := (v_booking_result ->> 'id')::UUID;

  IF p_voucher_mode = 'none' THEN
    v_voucher_result := public.set_booking_voucher(v_booking_id, FALSE, NULL);
  ELSIF p_voucher_mode = 'specific' THEN
    v_voucher_result := public.set_booking_voucher(
      v_booking_id,
      TRUE,
      p_client_voucher_item_id
    );
  ELSE
    BEGIN
      v_voucher_result := public.set_booking_voucher(v_booking_id, TRUE, NULL);
    EXCEPTION
      WHEN SQLSTATE 'P0001' THEN
        GET STACKED DIAGNOSTICS v_error = MESSAGE_TEXT;
        IF v_error = 'VOUCHER_NO_LONGER_ELIGIBLE' THEN
          RAISE;
        END IF;

        -- 新預約沒有適用商品券時，仍允許建立單次計價預約。
        v_voucher_result := public.set_booking_voucher(v_booking_id, FALSE, NULL);
    END;
  END IF;

  IF NOT COALESCE((v_voucher_result ->> 'ok')::BOOLEAN, FALSE) THEN
    RAISE EXCEPTION '%', COALESCE(v_voucher_result ->> 'error', 'VOUCHER_SELECTION_FAILED')
      USING ERRCODE = 'P0001';
  END IF;

  RETURN v_booking_result || JSONB_BUILD_OBJECT(
    'voucher_mode', p_voucher_mode,
    'voucher_redemption_id', v_voucher_result ->> 'redemption_id'
  );
END;
$$;

COMMENT ON FUNCTION private.sync_booking_voucher() IS
  '僅在已完課時核銷商品券；未到場不扣券，編輯預約不自動解除套用。';

COMMENT ON FUNCTION public.set_booking_voucher(UUID, BOOLEAN, UUID) IS
  '維持既有商品券套用；只有明確改選或停用時才解除原關聯。';

COMMIT;
