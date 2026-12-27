-- ============================================================
-- 取消／未到場不解除商品券套用
--
-- 新規則：只有使用者明確選擇「不使用商品券」時，才將套用關聯標記為 released。
-- 取消或未到場不會核銷，也不會新增釋放紀錄；原套用關聯保留，供日後修正預約時沿用。
-- ============================================================

BEGIN;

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

  -- 取消／刪除不核銷，也不產生 released 紀錄；只有明確選擇不使用時才解除。
  IF NEW.deleted_at IS NOT NULL
    OR NEW.status = 'cancelled'::public.booking_status THEN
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

COMMENT ON FUNCTION private.sync_booking_voucher() IS
  '僅在已完課時核銷商品券；未到場與取消不扣券、不產生釋放紀錄，編輯預約不自動解除套用。';

COMMIT;
