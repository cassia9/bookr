-- ============================================================
-- 商品券預約金額分攤
--
-- 預約套用商品券時，將商品券實收總額按原始總堂數換算為本堂金額，
-- 寫入 bookings.price，讓預約、客戶紀錄與營收快照使用同一個口徑。
-- 完課時由核銷函式寫入 recognized_amount；最後一堂的零頭會同步回本堂。
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.sync_booking_price_from_voucher_redemption()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_list_price INTEGER;
  v_paid_amount INTEGER;
  v_total_quantity INTEGER;
  v_booking_price INTEGER;
BEGIN
  SELECT service.price
  INTO v_list_price
  FROM public.bookings AS booking
  JOIN public.services AS service ON service.id = booking.service_id
  WHERE booking.id = NEW.booking_id;

  IF NEW.status = 'redeemed'
    AND NEW.recognized_amount IS NOT NULL THEN
    v_booking_price := NEW.recognized_amount;
  ELSIF NEW.status = 'reserved' THEN
    SELECT
      voucher.paid_amount,
      COALESCE(SUM(item.total_quantity), 0)::INTEGER
    INTO v_paid_amount, v_total_quantity
    FROM public.client_voucher_items AS item
    JOIN public.client_vouchers AS voucher
      ON voucher.id = item.client_voucher_id
     AND voucher.store_id = item.store_id
    WHERE item.id = NEW.client_voucher_item_id
    GROUP BY voucher.id, voucher.paid_amount;

    v_booking_price := CASE
      WHEN COALESCE(v_total_quantity, 0) > 0
      THEN FLOOR(v_paid_amount::NUMERIC / v_total_quantity)::INTEGER
      ELSE v_list_price
    END;
  ELSE
    v_booking_price := v_list_price;
  END IF;

  UPDATE public.bookings
  SET price = COALESCE(v_booking_price, 0),
      updated_at = NOW()
  WHERE id = NEW.booking_id
    AND price IS DISTINCT FROM COALESCE(v_booking_price, 0);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_booking_price_from_voucher_redemption()
  FROM PUBLIC;

DROP TRIGGER IF EXISTS sync_booking_price_from_voucher_redemption
  ON public.voucher_redemptions;

CREATE TRIGGER sync_booking_price_from_voucher_redemption
  AFTER INSERT OR UPDATE OF status, recognized_amount
  ON public.voucher_redemptions
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_booking_price_from_voucher_redemption();

-- 將已存在的預約補齊同一套金額口徑，避免新舊資料在客戶紀錄中看起來不一致。
UPDATE public.bookings AS booking
SET price = redemption.recognized_amount,
    updated_at = NOW()
FROM public.voucher_redemptions AS redemption
WHERE redemption.booking_id = booking.id
  AND redemption.status = 'redeemed'
  AND redemption.recognized_amount IS NOT NULL
  AND booking.price IS DISTINCT FROM redemption.recognized_amount;

WITH reserved_amounts AS (
  SELECT
    redemption.booking_id,
    FLOOR(voucher.paid_amount::NUMERIC / NULLIF(SUM(item.total_quantity), 0))::INTEGER AS amount
  FROM public.voucher_redemptions AS redemption
  JOIN public.client_voucher_items AS selected_item
    ON selected_item.id = redemption.client_voucher_item_id
  JOIN public.client_vouchers AS voucher
    ON voucher.id = selected_item.client_voucher_id
   AND voucher.store_id = selected_item.store_id
  JOIN public.client_voucher_items AS item
    ON item.client_voucher_id = voucher.id
  WHERE redemption.status = 'reserved'
  GROUP BY redemption.booking_id, voucher.id, voucher.paid_amount
)
UPDATE public.bookings AS booking
SET price = reserved.amount,
    updated_at = NOW()
FROM reserved_amounts AS reserved
WHERE reserved.booking_id = booking.id
  AND reserved.amount IS NOT NULL
  AND booking.price IS DISTINCT FROM reserved.amount;

COMMENT ON FUNCTION private.sync_booking_price_from_voucher_redemption()
  IS '套用商品券時將實收總額按原始總堂數寫入預約金額；完課最後一堂同步零頭。';

COMMIT;
