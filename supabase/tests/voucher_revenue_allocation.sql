BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT extensions.plan(9);

INSERT INTO public.stores (
  id, name, booking_enabled, booking_confirmation_mode, timezone
) VALUES (
  '96000000-0000-0000-0000-000000000001',
  '票券營收分攤測試店家',
  TRUE,
  'auto',
  'Asia/Taipei'
);

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
  '96100000-0000-0000-0000-000000000001',
  'voucher-revenue-admin@example.test',
  '{"full_name":"票券營收管理員","bookr_invitation":true}'::JSONB
);

INSERT INTO public.users (id, email, full_name, role, store_id)
VALUES (
  '96100000-0000-0000-0000-000000000001',
  'voucher-revenue-admin@example.test',
  '票券營收管理員',
  'admin'::public.user_role,
  '96000000-0000-0000-0000-000000000001'
);

INSERT INTO public.clients (id, full_name, phone, store_id)
VALUES (
  '96200000-0000-0000-0000-000000000001',
  '票券營收客戶',
  '0960000001',
  '96000000-0000-0000-0000-000000000001'
);

INSERT INTO public.services (id, name, duration_minutes, price, active, store_id)
VALUES (
  '96300000-0000-0000-0000-000000000001',
  '分攤測試課程',
  60,
  1500,
  TRUE,
  '96000000-0000-0000-0000-000000000001'
);

INSERT INTO public.practitioners (id, full_name, color, active, store_id)
VALUES (
  '96400000-0000-0000-0000-000000000001',
  '分攤測試老師',
  '#84CC16',
  TRUE,
  '96000000-0000-0000-0000-000000000001'
);

INSERT INTO public.client_vouchers (
  id,
  store_id,
  client_id,
  sale_number,
  product_name_snapshot,
  product_description_snapshot,
  paid_amount,
  payment_method,
  purchased_on,
  expires_on,
  status
) VALUES (
  '96500000-0000-0000-0000-000000000001',
  '96000000-0000-0000-0000-000000000001',
  '96200000-0000-0000-0000-000000000001',
  'REVENUE-ALLOC-001',
  '三堂分攤測試券',
  '測試非整除分攤',
  1001,
  'cash',
  CURRENT_DATE - 365,
  CURRENT_DATE + 365,
  'active'
);

INSERT INTO public.client_voucher_items (
  id,
  store_id,
  client_voucher_id,
  service_id,
  service_name_snapshot,
  total_quantity,
  adjustment_quantity,
  reserved_quantity,
  used_quantity
) VALUES (
  '96600000-0000-0000-0000-000000000001',
  '96000000-0000-0000-0000-000000000001',
  '96500000-0000-0000-0000-000000000001',
  '96300000-0000-0000-0000-000000000001',
  '分攤測試課程',
  3,
  0,
  0,
  0
);

INSERT INTO public.bookings (
  id,
  client_id,
  practitioner_id,
  service_id,
  start_time,
  end_time,
  price,
  status,
  notes,
  store_id,
  source,
  client_line_id
) VALUES
  (
    '96700000-0000-0000-0000-000000000001',
    '96200000-0000-0000-0000-000000000001',
    '96400000-0000-0000-0000-000000000001',
    '96300000-0000-0000-0000-000000000001',
    DATE_TRUNC('month', NOW()) + INTERVAL '2 days 09 hours',
    DATE_TRUNC('month', NOW()) + INTERVAL '2 days 10 hours',
    1500,
    'confirmed',
    '分攤測試預約一',
    '96000000-0000-0000-0000-000000000001',
    'line',
    'U96000000000000000000000000000001'
  ),
  (
    '96700000-0000-0000-0000-000000000002',
    '96200000-0000-0000-0000-000000000001',
    '96400000-0000-0000-0000-000000000001',
    '96300000-0000-0000-0000-000000000001',
    DATE_TRUNC('month', NOW()) + INTERVAL '3 days 09 hours',
    DATE_TRUNC('month', NOW()) + INTERVAL '3 days 10 hours',
    1500,
    'confirmed',
    '分攤測試預約二',
    '96000000-0000-0000-0000-000000000001',
    'line',
    'U96000000000000000000000000000001'
  ),
  (
    '96700000-0000-0000-0000-000000000003',
    '96200000-0000-0000-0000-000000000001',
    '96400000-0000-0000-0000-000000000001',
    '96300000-0000-0000-0000-000000000001',
    DATE_TRUNC('month', NOW()) + INTERVAL '4 days 09 hours',
    DATE_TRUNC('month', NOW()) + INTERVAL '4 days 10 hours',
    1500,
    'confirmed',
    '分攤測試預約三',
    '96000000-0000-0000-0000-000000000001',
    'line',
    'U96000000000000000000000000000001'
  );

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.voucher_redemptions
    WHERE client_voucher_item_id = '96600000-0000-0000-0000-000000000001'
      AND status = 'reserved'
  ),
  3::BIGINT,
  '三筆預約會建立三筆待核銷關聯'
);

SELECT extensions.is(
  (
    SELECT price
    FROM public.bookings
    WHERE id = '96700000-0000-0000-0000-000000000001'
  ),
  333,
  '套用商品券的預約金額按票券總額除以總堂數分攤'
);

UPDATE public.bookings
SET status = 'completed'::public.booking_status
WHERE id = '96700000-0000-0000-0000-000000000001';

SELECT extensions.is(
  (
    SELECT recognized_amount
    FROM public.voucher_redemptions
    WHERE booking_id = '96700000-0000-0000-0000-000000000001'
  ),
  333,
  '第一堂按票券實收總價取整數商'
);

UPDATE public.bookings
SET status = 'completed'::public.booking_status
WHERE id = '96700000-0000-0000-0000-000000000002';

SELECT extensions.is(
  (
    SELECT recognized_amount
    FROM public.voucher_redemptions
    WHERE booking_id = '96700000-0000-0000-0000-000000000002'
  ),
  333,
  '第二堂維持整數商分攤'
);

UPDATE public.bookings
SET status = 'completed'::public.booking_status
WHERE id = '96700000-0000-0000-0000-000000000003';

SELECT extensions.is(
  (
    SELECT recognized_amount
    FROM public.voucher_redemptions
    WHERE booking_id = '96700000-0000-0000-0000-000000000003'
  ),
  335,
  '最後一堂補上零頭，避免總額誤差'
);

SELECT extensions.is(
  (
    SELECT price
    FROM public.bookings
    WHERE id = '96700000-0000-0000-0000-000000000003'
  ),
  335,
  '最後一堂預約金額同步補上分攤零頭'
);

SELECT extensions.is(
  (
    SELECT SUM(recognized_amount)
    FROM public.voucher_redemptions
    WHERE client_voucher_item_id = '96600000-0000-0000-0000-000000000001'
      AND status = 'redeemed'
  ),
  1001::BIGINT,
  '所有核銷堂數加總等於票券實收總價'
);

SELECT SET_CONFIG(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"96100000-0000-0000-0000-000000000001"}',
  TRUE
);
SET LOCAL ROLE authenticated;

SELECT extensions.is(
  (
    SELECT month_revenue
    FROM public.get_dashboard_kpi()
  ),
  1001::BIGINT,
  '數據總覽只認列商品券分攤後的核銷營收'
);

SELECT extensions.is(
  (
    SELECT total_spent
    FROM public.client_stats
    WHERE id = '96200000-0000-0000-0000-000000000001'
  ),
  1001::BIGINT,
  '客戶總消費與數據總覽採用相同認列金額'
);

RESET ROLE;

SELECT * FROM extensions.finish();

ROLLBACK;
