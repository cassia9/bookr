BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT extensions.plan(16);

INSERT INTO public.stores (
  id, name, booking_enabled, booking_confirmation_mode, timezone,
  line_login_channel_id
) VALUES (
  'b0000000-0000-0000-0000-000000000001',
  '商品券生命週期測試店家', TRUE, 'auto', 'Asia/Taipei', '3999999002'
);

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
  'b1000000-0000-0000-0000-000000000001',
  'voucher-lifecycle-admin@example.test',
  '{"full_name":"商品券生命週期測試管理員","bookr_invitation":true}'::JSONB
);

INSERT INTO public.users (id, email, full_name, role, store_id)
VALUES (
  'b1000000-0000-0000-0000-000000000001',
  'voucher-lifecycle-admin@example.test',
  '商品券生命週期測試管理員',
  'admin'::public.user_role,
  'b0000000-0000-0000-0000-000000000001'
);

INSERT INTO public.clients (id, full_name, phone, store_id)
VALUES (
  'b2000000-0000-0000-0000-000000000001',
  '商品券生命週期客戶', '0918000002',
  'b0000000-0000-0000-0000-000000000001'
);

INSERT INTO public.services (id, name, duration_minutes, price, active, store_id)
VALUES (
  'b3000000-0000-0000-0000-000000000001',
  '生命週期測試課程', 60, 1500, TRUE,
  'b0000000-0000-0000-0000-000000000001'
);

INSERT INTO public.practitioners (id, full_name, color, active, store_id)
VALUES (
  'b4000000-0000-0000-0000-000000000001',
  '生命週期測試老師', '#84CC16', TRUE,
  'b0000000-0000-0000-0000-000000000001'
);

SELECT SET_CONFIG(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"b1000000-0000-0000-0000-000000000001"}',
  TRUE
);
SET LOCAL ROLE authenticated;

SELECT extensions.ok(
  (
    public.save_voucher_product(
      NULL,
      '生命週期測試券',
      NULL,
      1500,
      365,
      TRUE,
      '[{"service_id":"b3000000-0000-0000-0000-000000000001","quantity":1}]'::JSONB
    ) ->> 'ok'
  )::BOOLEAN,
  '建立生命週期測試券方案'
);

SELECT extensions.ok(
  (
    public.sell_voucher_product(
      (SELECT id FROM public.voucher_products WHERE name = '生命週期測試券'),
      'b2000000-0000-0000-0000-000000000001',
      CURRENT_DATE,
      NULL,
      'cash',
      NULL
    ) ->> 'ok'
  )::BOOLEAN,
  '建立生命週期測試客戶商品券'
);

SELECT extensions.is(
  public.upsert_booking_with_voucher(
    NULL,
    'b2000000-0000-0000-0000-000000000001',
    'b4000000-0000-0000-0000-000000000001',
    'b3000000-0000-0000-0000-000000000001',
    DATE_TRUNC('day', NOW()) + INTERVAL '3 days 9 hours',
    DATE_TRUNC('day', NOW()) + INTERVAL '3 days 10 hours',
    0,
    '生命週期預約',
    'b0000000-0000-0000-0000-000000000001',
    NULL,
    'auto',
    NULL
  ) ->> 'voucher_mode',
  'auto',
  '建立預約時自動套用商品券'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.voucher_redemptions
    WHERE booking_id = (SELECT id FROM public.bookings WHERE notes = '生命週期預約')
      AND status = 'reserved'
  ),
  1::BIGINT,
  '預約套用後保持待核銷關聯'
);

SELECT extensions.ok(
  (
    public.upsert_booking_with_voucher(
      (SELECT id FROM public.bookings WHERE notes = '生命週期預約'),
      'b2000000-0000-0000-0000-000000000001',
      'b4000000-0000-0000-0000-000000000001',
      'b3000000-0000-0000-0000-000000000001',
      DATE_TRUNC('day', NOW()) + INTERVAL '3 days 10 hours',
      DATE_TRUNC('day', NOW()) + INTERVAL '3 days 11 hours',
      0,
      '生命週期預約已調整時間',
      'b0000000-0000-0000-0000-000000000001',
      NULL,
      'auto',
      NULL
    ) ->> 'ok'
  )::BOOLEAN,
  '修改時間時維持原商品券套用'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.voucher_redemptions
    WHERE booking_id = (SELECT id FROM public.bookings WHERE notes = '生命週期預約已調整時間')
  ),
  1::BIGINT,
  '修改預約不重建商品券紀錄'
);

UPDATE public.bookings
SET status = 'no_show'::public.booking_status
WHERE notes = '生命週期預約已調整時間';

SELECT extensions.is(
  (
    SELECT item.used_quantity
    FROM public.client_voucher_items AS item
    JOIN public.client_vouchers AS voucher ON voucher.id = item.client_voucher_id
    WHERE voucher.product_name_snapshot = '生命週期測試券'
  ),
  0,
  '未到場不扣商品券'
);

UPDATE public.bookings
SET status = 'completed'::public.booking_status
WHERE notes = '生命週期預約已調整時間';

SELECT extensions.is(
  (
    SELECT item.used_quantity
    FROM public.client_voucher_items AS item
    JOIN public.client_vouchers AS voucher ON voucher.id = item.client_voucher_id
    WHERE voucher.product_name_snapshot = '生命週期測試券'
  ),
  1,
  '已完課才核銷商品券'
);

SELECT extensions.is(
  public.reopen_completed_booking(
    (SELECT id FROM public.bookings WHERE notes = '生命週期預約已調整時間')
  ) ->> 'status',
  'confirmed',
  '重新開啟完課預約後恢復為已確認'
);

SELECT extensions.is(
  (
    SELECT item.used_quantity
    FROM public.client_voucher_items AS item
    JOIN public.client_vouchers AS voucher ON voucher.id = item.client_voucher_id
    WHERE voucher.product_name_snapshot = '生命週期測試券'
  ),
  0,
  '重新開啟完課後恢復未使用堂數'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.voucher_redemptions
    WHERE booking_id = (SELECT id FROM public.bookings WHERE notes = '生命週期預約已調整時間')
      AND status = 'reserved'
  ),
  1::BIGINT,
  '重新開啟後維持原商品券套用'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.voucher_redemptions
    WHERE booking_id = (SELECT id FROM public.bookings WHERE notes = '生命週期預約已調整時間')
      AND status = 'released'
  ),
  0::BIGINT,
  '生命週期內不因修改預約產生釋放狀態'
);

UPDATE public.bookings
SET status = 'cancelled'::public.booking_status
WHERE notes = '生命週期預約已調整時間';

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.voucher_redemptions
    WHERE booking_id = (SELECT id FROM public.bookings WHERE notes = '生命週期預約已調整時間')
      AND status = 'released'
  ),
  0::BIGINT,
  '取消預約不產生 released 狀態'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.voucher_redemptions
    WHERE booking_id = (SELECT id FROM public.bookings WHERE notes = '生命週期預約已調整時間')
      AND status = 'reserved'
  ),
  1::BIGINT,
  '取消預約保留原商品券套用關聯'
);

UPDATE public.bookings
SET status = 'confirmed'::public.booking_status
WHERE notes = '生命週期預約已調整時間';

SELECT extensions.is(
  public.adjust_client_voucher_item(
    (
      SELECT item.id
      FROM public.client_voucher_items AS item
      JOIN public.client_vouchers AS voucher ON voucher.id = item.client_voucher_id
      WHERE voucher.product_name_snapshot = '生命週期測試券'
    ),
    -1,
    '測試商品券歸零'
  ) ->> 'available_quantity',
  '0',
  '人工調整可將未使用堂數歸零'
);

SELECT extensions.throws_ok(
  $$
    SELECT public.upsert_booking_with_voucher(
      (SELECT id FROM public.bookings WHERE notes = '生命週期預約已調整時間'),
      'b2000000-0000-0000-0000-000000000001',
      'b4000000-0000-0000-0000-000000000001',
      'b3000000-0000-0000-0000-000000000001',
      DATE_TRUNC('day', NOW()) + INTERVAL '3 days 12 hours',
      DATE_TRUNC('day', NOW()) + INTERVAL '3 days 13 hours',
      0,
      '商品券失效後不可靜默取消',
      'b0000000-0000-0000-0000-000000000001',
      NULL,
      'auto',
      NULL
    )
  $$,
  'P0001',
  'VOUCHER_NO_LONGER_ELIGIBLE',
  '原商品券失效時阻擋儲存並要求重新選擇'
);

RESET ROLE;

SELECT * FROM extensions.finish();

ROLLBACK;
