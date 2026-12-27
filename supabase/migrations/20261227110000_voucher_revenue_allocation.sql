-- ============================================================
-- 商品券營收按堂數分攤
--
-- 商品券預約時不認列營收；核銷時依票券實收總價與原始總堂數
-- 計算本堂認列金額，並將最後一堂的零頭補差，確保各堂加總
-- 恰好等於票券實收總價。
-- ============================================================

BEGIN;

ALTER TABLE public.voucher_redemptions
  ADD COLUMN IF NOT EXISTS recognized_amount INTEGER;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'voucher_redemptions_recognized_amount_check'
      AND conrelid = 'public.voucher_redemptions'::regclass
  ) THEN
    ALTER TABLE public.voucher_redemptions
      ADD CONSTRAINT voucher_redemptions_recognized_amount_check
      CHECK (recognized_amount IS NULL OR recognized_amount >= 0);
  END IF;
END
$migration$;

CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_booking_status
  ON public.voucher_redemptions (booking_id, status, redeemed_at DESC);

COMMENT ON COLUMN public.voucher_redemptions.recognized_amount IS
  '核銷時依票券實收總價分攤的本堂認列營收；預約或釋放時為 NULL';

-- 將既有已核銷資料補上快照。歷史資料採核銷時間排序；若尚未全部核銷，
-- 先以整數商分攤，最後一堂核銷時再補上剩餘零頭。
WITH voucher_totals AS (
  SELECT
    client_voucher_id,
    SUM(total_quantity)::INTEGER AS total_quantity
  FROM public.client_voucher_items
  GROUP BY client_voucher_id
),
ranked_redemptions AS (
  SELECT
    redemption.id,
    voucher.paid_amount,
    totals.total_quantity,
    ROW_NUMBER() OVER (
      PARTITION BY voucher.id
      ORDER BY redemption.redeemed_at ASC, redemption.created_at ASC, redemption.id ASC
    )::INTEGER AS redemption_number
  FROM public.voucher_redemptions AS redemption
  JOIN public.client_voucher_items AS item
    ON item.id = redemption.client_voucher_item_id
  JOIN public.client_vouchers AS voucher
    ON voucher.id = item.client_voucher_id
  JOIN voucher_totals AS totals
    ON totals.client_voucher_id = voucher.id
  WHERE redemption.status = 'redeemed'
),
allocated AS (
  SELECT
    id,
    CASE
      WHEN total_quantity <= 0 OR redemption_number > total_quantity THEN 0
      WHEN redemption_number = total_quantity THEN GREATEST(
        paid_amount
          - FLOOR(paid_amount::NUMERIC / total_quantity)
            * (total_quantity - 1),
        0
      )::INTEGER
      ELSE FLOOR(paid_amount::NUMERIC / total_quantity)::INTEGER
    END AS recognized_amount
  FROM ranked_redemptions
)
UPDATE public.voucher_redemptions AS redemption
SET recognized_amount = allocated.recognized_amount
FROM allocated
WHERE redemption.id = allocated.id
  AND redemption.recognized_amount IS NULL;

CREATE OR REPLACE FUNCTION private.get_booking_revenue_amount(
  p_booking_id UUID,
  p_list_price INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN COALESCE(
    (
      SELECT redemption.recognized_amount
      FROM public.voucher_redemptions AS redemption
      WHERE redemption.booking_id = p_booking_id
        AND redemption.status = 'redeemed'
      ORDER BY redemption.redeemed_at DESC NULLS LAST,
               redemption.created_at DESC,
               redemption.id DESC
      LIMIT 1
    ),
    p_list_price
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_booking_revenue_amount(UUID, INTEGER)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_booking_revenue_amount(UUID, INTEGER)
  TO authenticated;

CREATE OR REPLACE FUNCTION private.redeem_booking_voucher(p_booking_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_redemption public.voucher_redemptions%ROWTYPE;
  v_item public.client_voucher_items%ROWTYPE;
  v_voucher public.client_vouchers%ROWTYPE;
  v_available INTEGER;
  v_total_quantity INTEGER;
  v_redeemed_count INTEGER;
  v_redeemed_amount INTEGER;
  v_unit_amount INTEGER;
  v_recognized_amount INTEGER;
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

  SELECT voucher.*
  INTO v_voucher
  FROM public.client_vouchers AS voucher
  WHERE voucher.id = v_item.client_voucher_id
    AND voucher.store_id = v_item.store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_NOT_FOUND' USING ERRCODE = 'P0001';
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
    AND item.used_quantity < item.total_quantity + item.adjustment_quantity
  RETURNING item.* INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VOUCHER_BALANCE_INSUFFICIENT' USING ERRCODE = 'P0001';
  END IF;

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
    '預約核銷時正式扣堂並認列分攤營收',
    (SELECT auth.uid())
  );

  RETURN TRUE;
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
    released_at = NULL,
    recognized_amount = NULL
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
    '撤銷誤標完課，堂數恢復為未使用並清除本次營收認列',
    (SELECT auth.uid())
  );

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_dashboard_kpi(
  p_tz TEXT DEFAULT 'Asia/Taipei'
)
RETURNS TABLE (
  today_bookings BIGINT,
  today_completed BIGINT,
  month_bookings BIGINT,
  month_completed BIGINT,
  month_revenue BIGINT,
  pending_count BIGINT,
  prev_month_bookings BIGINT,
  prev_month_revenue BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH ctx AS (
    SELECT public.current_store_id() AS store_id
    WHERE public.is_admin()
  ),
  bounds AS (
    SELECT
      DATE_TRUNC('day', NOW() AT TIME ZONE p_tz)::TIMESTAMP AT TIME ZONE p_tz AS today_start,
      (DATE_TRUNC('day', NOW() AT TIME ZONE p_tz) + INTERVAL '1 day')::TIMESTAMP AT TIME ZONE p_tz AS today_end,
      DATE_TRUNC('month', NOW() AT TIME ZONE p_tz)::TIMESTAMP AT TIME ZONE p_tz AS month_start,
      (DATE_TRUNC('month', NOW() AT TIME ZONE p_tz) + INTERVAL '1 month')::TIMESTAMP AT TIME ZONE p_tz AS month_end,
      DATE_TRUNC('month', NOW() AT TIME ZONE p_tz - INTERVAL '1 month')::TIMESTAMP AT TIME ZONE p_tz AS previous_start,
      DATE_TRUNC('month', NOW() AT TIME ZONE p_tz)::TIMESTAMP AT TIME ZONE p_tz AS previous_end
  )
  SELECT
    COUNT(*) FILTER (
      WHERE b.start_time >= x.today_start
        AND b.start_time < x.today_end
        AND b.status <> 'cancelled'::public.booking_status
    ),
    COUNT(*) FILTER (
      WHERE b.start_time >= x.today_start
        AND b.start_time < x.today_end
        AND b.status = 'completed'::public.booking_status
    ),
    COUNT(*) FILTER (
      WHERE b.start_time >= x.month_start
        AND b.start_time < x.month_end
        AND b.status <> 'cancelled'::public.booking_status
    ),
    COUNT(*) FILTER (
      WHERE b.start_time >= x.month_start
        AND b.start_time < x.month_end
        AND b.status = 'completed'::public.booking_status
    ),
    COALESCE(SUM(private.get_booking_revenue_amount(b.id, b.price)) FILTER (
      WHERE b.start_time >= x.month_start
        AND b.start_time < x.month_end
        AND b.status = 'completed'::public.booking_status
    ), 0)::BIGINT,
    COUNT(*) FILTER (WHERE b.status = 'pending'::public.booking_status),
    COUNT(*) FILTER (
      WHERE b.start_time >= x.previous_start
        AND b.start_time < x.previous_end
        AND b.status <> 'cancelled'::public.booking_status
    ),
    COALESCE(SUM(private.get_booking_revenue_amount(b.id, b.price)) FILTER (
      WHERE b.start_time >= x.previous_start
        AND b.start_time < x.previous_end
        AND b.status = 'completed'::public.booking_status
    ), 0)::BIGINT
  FROM public.bookings AS b
  CROSS JOIN bounds AS x
  CROSS JOIN ctx
  WHERE b.store_id = ctx.store_id
    AND b.deleted_at IS NULL
$$;

CREATE OR REPLACE FUNCTION public.get_practitioner_stats(
  p_start DATE,
  p_end DATE,
  p_tz TEXT DEFAULT 'Asia/Taipei'
)
RETURNS TABLE (
  practitioner_id UUID,
  full_name TEXT,
  color TEXT,
  booking_count BIGINT,
  completed_count BIGINT,
  revenue BIGINT,
  completion_rate NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH ctx AS (
    SELECT public.current_store_id() AS store_id
    WHERE public.is_admin()
  ),
  bounds AS (
    SELECT
      p_start::TIMESTAMP AT TIME ZONE p_tz AS range_start,
      (p_end + 1)::TIMESTAMP AT TIME ZONE p_tz AS range_end
  ),
  booking_aggregate AS (
    SELECT
      b.practitioner_id,
      COUNT(*) FILTER (WHERE b.status <> 'cancelled'::public.booking_status) AS booking_count,
      COUNT(*) FILTER (WHERE b.status = 'completed'::public.booking_status) AS completed_count,
      COALESCE(SUM(private.get_booking_revenue_amount(b.id, b.price)) FILTER (
        WHERE b.status = 'completed'::public.booking_status
      ), 0) AS revenue
    FROM public.bookings AS b
    CROSS JOIN bounds AS x
    CROSS JOIN ctx
    WHERE b.store_id = ctx.store_id
      AND b.deleted_at IS NULL
      AND b.start_time >= x.range_start
      AND b.start_time < x.range_end
    GROUP BY b.practitioner_id
  )
  SELECT
    p.id,
    p.full_name,
    p.color,
    COALESCE(a.booking_count, 0),
    COALESCE(a.completed_count, 0),
    COALESCE(a.revenue, 0)::BIGINT,
    CASE
      WHEN COALESCE(a.booking_count, 0) = 0 THEN 0
      ELSE ROUND(
        COALESCE(a.completed_count, 0)::NUMERIC
          / a.booking_count::NUMERIC * 100,
        1
      )
    END
  FROM public.practitioners AS p
  CROSS JOIN ctx
  LEFT JOIN booking_aggregate AS a ON a.practitioner_id = p.id
  WHERE p.store_id = ctx.store_id
    AND p.active = TRUE
    AND p.deleted_at IS NULL
  ORDER BY revenue DESC, completed_count DESC
$$;

CREATE OR REPLACE FUNCTION public.get_service_stats(
  p_start DATE,
  p_end DATE,
  p_tz TEXT DEFAULT 'Asia/Taipei'
)
RETURNS TABLE (
  service_id UUID,
  service_name TEXT,
  booking_count BIGINT,
  revenue BIGINT,
  avg_price NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH ctx AS (
    SELECT public.current_store_id() AS store_id
    WHERE public.is_admin()
  ),
  bounds AS (
    SELECT
      p_start::TIMESTAMP AT TIME ZONE p_tz AS range_start,
      (p_end + 1)::TIMESTAMP AT TIME ZONE p_tz AS range_end
  ),
  booking_aggregate AS (
    SELECT
      b.service_id,
      COUNT(*) FILTER (WHERE b.status <> 'cancelled'::public.booking_status) AS booking_count,
      COALESCE(SUM(private.get_booking_revenue_amount(b.id, b.price)) FILTER (
        WHERE b.status = 'completed'::public.booking_status
      ), 0) AS revenue,
      ROUND(AVG(private.get_booking_revenue_amount(b.id, b.price)) FILTER (
        WHERE b.status = 'completed'::public.booking_status
      ), 0) AS avg_price
    FROM public.bookings AS b
    CROSS JOIN bounds AS x
    CROSS JOIN ctx
    WHERE b.store_id = ctx.store_id
      AND b.deleted_at IS NULL
      AND b.start_time >= x.range_start
      AND b.start_time < x.range_end
    GROUP BY b.service_id
  )
  SELECT
    s.id,
    s.name,
    a.booking_count,
    a.revenue::BIGINT,
    COALESCE(a.avg_price, 0)
  FROM booking_aggregate AS a
  JOIN public.services AS s ON s.id = a.service_id
  CROSS JOIN ctx
  WHERE s.store_id = ctx.store_id
    AND s.deleted_at IS NULL
  ORDER BY a.booking_count DESC
  LIMIT 5
$$;

CREATE OR REPLACE FUNCTION public.get_daily_stats(
  p_start DATE,
  p_end DATE,
  p_tz TEXT DEFAULT 'Asia/Taipei'
)
RETURNS TABLE (
  stat_date DATE,
  booking_count BIGINT,
  completed_count BIGINT,
  revenue BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH ctx AS (
    SELECT public.current_store_id() AS store_id
    WHERE public.is_admin()
  ),
  bounds AS (
    SELECT
      p_start::TIMESTAMP AT TIME ZONE p_tz AS range_start,
      (p_end + 1)::TIMESTAMP AT TIME ZONE p_tz AS range_end
  ),
  dates AS (
    SELECT GENERATE_SERIES(p_start, p_end, INTERVAL '1 day')::DATE AS stat_date
  ),
  booking_aggregate AS (
    SELECT
      (b.start_time AT TIME ZONE p_tz)::DATE AS stat_date,
      COUNT(*) FILTER (WHERE b.status <> 'cancelled'::public.booking_status) AS booking_count,
      COUNT(*) FILTER (WHERE b.status = 'completed'::public.booking_status) AS completed_count,
      COALESCE(SUM(private.get_booking_revenue_amount(b.id, b.price)) FILTER (
        WHERE b.status = 'completed'::public.booking_status
      ), 0) AS revenue
    FROM public.bookings AS b
    CROSS JOIN bounds AS x
    CROSS JOIN ctx
    WHERE b.store_id = ctx.store_id
      AND b.deleted_at IS NULL
      AND b.start_time >= x.range_start
      AND b.start_time < x.range_end
    GROUP BY (b.start_time AT TIME ZONE p_tz)::DATE
  )
  SELECT
    d.stat_date,
    COALESCE(a.booking_count, 0)::BIGINT,
    COALESCE(a.completed_count, 0)::BIGINT,
    COALESCE(a.revenue, 0)::BIGINT
  FROM dates AS d
  CROSS JOIN ctx
  LEFT JOIN booking_aggregate AS a ON a.stat_date = d.stat_date
  ORDER BY d.stat_date
$$;

-- 客戶列表的總消費與平均消費也採用相同認列規則，避免與數據總覽不一致。
-- 部分既有環境的 client_stats 曾以不同欄位順序建立，直接 CREATE OR REPLACE
-- 會被 PostgreSQL 拒絕（cannot change name of view column）。先重建 View，
-- 確保欄位順序一致，再恢復 API 角色的讀取權限。
DROP VIEW IF EXISTS public.client_stats;

CREATE VIEW public.client_stats
WITH (security_invoker = true) AS
SELECT
  c.id,
  c.store_id,
  c.full_name,
  c.phone,
  c.email,
  c.notes,
  c.created_at,
  c.updated_at,
  COUNT(b.id)                                                     AS booking_count,
  COUNT(b.id) FILTER (WHERE b.status = 'completed')               AS completed_count,
  COUNT(b.id) FILTER (WHERE b.status = 'cancelled')               AS cancelled_count,
  COALESCE(
    SUM(private.get_booking_revenue_amount(b.id, b.price))
      FILTER (WHERE b.status = 'completed'), 0
  )                                                               AS total_spent,
  CASE
    WHEN COUNT(b.id) FILTER (WHERE b.status = 'completed') > 0
    THEN ROUND(
      COALESCE(
        SUM(private.get_booking_revenue_amount(b.id, b.price))
          FILTER (WHERE b.status = 'completed'), 0
      )::NUMERIC
      / COUNT(b.id) FILTER (WHERE b.status = 'completed')
    )
    ELSE 0
  END                                                             AS avg_spent,
  MIN(b.start_time)                                               AS first_booking_at,
  MAX(b.start_time)                                               AS last_booking_at,
  COUNT(b.id) FILTER (
    WHERE b.status IN ('pending', 'confirmed')
      AND b.start_time > NOW()
  )                                                               AS upcoming_count,
  c.gender
FROM public.clients AS c
LEFT JOIN public.bookings AS b
  ON b.client_id = c.id
WHERE c.deleted_at IS NULL
GROUP BY c.id;

GRANT SELECT ON TABLE public.client_stats TO authenticated;

COMMENT ON FUNCTION private.get_booking_revenue_amount(UUID, INTEGER)
  IS '回傳單筆預約的認列營收；已核銷商品券使用分攤金額，其他預約使用課程牌價';

COMMIT;
