BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT extensions.plan(41);

-- ============================================================
-- 結構檢查：SECURITY DEFINER、RPC 白名單、GRANT、RLS
-- ============================================================

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT (
        COALESCE(p.proconfig, ARRAY[]::TEXT[])
          @> ARRAY['search_path=""']
      )
  ),
  0::BIGINT,
  '所有 SECURITY DEFINER 函式都有空 search_path'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  8::BIGINT,
  'anon 只有八支公開 RPC'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
      AND p.proname <> ALL (ARRAY[
        'get_store_by_code',
        'get_store_by_slug',
        'get_public_booking_catalog',
        'get_public_store_closures',
        'get_public_store_closure_windows',
        'get_available_slots',
        'create_booking_public',
        'validate_invitation_token'
      ])
  ),
  'anon RPC 全部位於公開白名單'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
    59::BIGINT,
  'authenticated 只有五十九支必要 RPC／輔助函式'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND p.proname <> ALL (ARRAY[
        'get_store_by_code',
        'get_store_by_slug',
        'get_public_booking_catalog',
        'get_public_store_closures',
        'get_public_store_closure_windows',
        'get_available_slots',
        'create_booking_public',
        'validate_invitation_token',
        'current_store_id',
        'get_current_store_id',
        'is_admin',
        'current_practitioner_id',
        'upsert_booking',
        'search_clients',
        'get_client_bookings',
        'get_dashboard_kpi',
        'get_practitioner_stats',
        'get_service_stats',
        'get_daily_stats',
        'save_store_closure',
        'save_store_closure_window',
        'preview_store_closure_window_conflicts',
        'archive_store_closure',
        'manage_store_line_connection',
        'get_store_line_messaging_status',
        'save_voucher_product',
        'archive_voucher_product',
        'sell_voucher_product',
        'void_client_voucher',
        'adjust_client_voucher_item',
        'import_client_voucher_opening_balance',
        'set_booking_voucher',
        'upsert_booking_with_voucher',
        'create_recurring_bookings_with_voucher',
        'cancel_booking_scope',
        'reopen_completed_booking',
        'mark_in_app_notification_read',
        'mark_all_in_app_notifications_read',
        'save_line_rich_menu_draft',
        'queue_line_rich_menu_publication',
        'preview_practitioner_schedule_conflicts',
        'save_practitioner_weekly_schedule',
        'save_practitioner_leave',
        'save_practitioner_leave_window',
        'delete_practitioner_leave',
        'preview_practitioner_leave_conflicts',
        'preview_practitioner_leave_window_conflicts',
        'upsert_booking_with_voucher_admin_override',
        'create_recurring_bookings_with_voucher_admin_override',
        'is_platform_admin',
        'platform_list_stores',
        'platform_create_store',
        'platform_get_store_overview',
        'list_my_store_memberships',
        'get_current_user_profile',
        'set_active_store'
        ,'save_line_welcome_offer'
        ,'archive_line_welcome_offer'
        ,'redeem_line_offer'
      ])
  ),
  'authenticated RPC 全部位於白名單'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('service_role', p.oid, 'EXECUTE')
  ),
    29::BIGINT,
  'service_role 只有邀請、LINE 預約、Messaging Worker、圖文選單與店家成員必要 RPC'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND p.proname <> ALL (ARRAY[
        'validate_invitation_token',
        'claim_member_invitation',
        'release_member_invitation_claim',
        'complete_member_invitation',
        'reactivate_member_invitation',
        'claim_invitation_email_send',
        'finish_invitation_email_send',
        'create_line_booking',
        'configure_store_line_messaging',
        'enqueue_line_reminders',
        'claim_line_notification_jobs',
        'complete_line_notification_job',
        'retry_line_notification_job',
        'skip_line_notification_job',
        'enqueue_line_test_notification',
        'get_line_customer_center',
        'get_line_webhook_config',
        'record_line_webhook_event',
        'claim_line_rich_menu_publication',
        'get_line_rich_menu_insight_job',
        'complete_line_rich_menu_publication',
        'fail_line_rich_menu_publication',
        'upsert_line_rich_menu_daily_metric'
        ,'list_my_store_memberships'
        ,'get_current_user_profile'
        ,'get_user_profile_for_user'
        ,'set_active_store'
        ,'complete_member_invitation_membership'
        ,'grant_line_welcome_offers'
      ])
  ),
  'service_role RPC 全部位於後端工作白名單'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'upsert_booking',
        'search_clients',
        'get_client_bookings'
      ])
      AND NOT p.prosecdef
  ),
  2::BIGINT,
  '兩支後台查詢 RPC 使用 SECURITY INVOKER，寫入 RPC 另做管理員檢查'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = ANY (ARRAY[
        'stores',
        'users',
        'practitioners',
        'clients',
        'services',
        'bookings',
        'notification_settings',
        'notification_templates',
        'pending_invitations',
        'practitioner_blocks',
        'practitioner_leaves',
        'practitioner_services',
        'audit_logs',
        'store_channel_connections',
        'customer_channel_identities',
        'line_notification_outbox',
        'voucher_products',
        'voucher_product_items',
        'client_vouchers',
        'client_voucher_items',
        'voucher_redemptions',
        'voucher_ledger',
        'booking_recurrence_series',
        'line_rich_menu_sets',
        'line_rich_menu_publications',
        'line_rich_menu_daily_metrics',
        'platform_admins',
        'store_provisioning',
        'platform_audit_logs'
        ,'line_welcome_offers'
        ,'line_offer_grants'
      ])
      AND c.relrowsecurity
  ),
  31::BIGINT,
  '三十一張核心資料表全部啟用 RLS'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND policyname = ANY (ARRAY[
        'users_store_isolation',
        'practitioners_store_isolation',
        'clients_store_isolation',
        'services_store_isolation',
        'bookings_admin_all',
        'allow_all_authenticated',
        'member_view_bookings',
        'authenticated can manage blocks'
      ])
  ),
  0::BIGINT,
  '可能繞過角色限制的舊 permissive policies 已移除'
);

SELECT extensions.is(
  (
    SELECT COUNT(DISTINCT table_name)
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND grantee = 'anon'
      AND privilege_type = 'SELECT'
  ),
  0::BIGINT,
  'anon 不可直接 SELECT 公開預約資料表'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND grantee = 'anon'
      AND table_name = ANY (ARRAY['stores', 'services', 'practitioners'])
  ),
  'anon 對店家、課程與從業人員都沒有直接資料表權限'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND grantee = 'anon'
      AND privilege_type <> 'SELECT'
  ),
  'anon 沒有任何資料寫入權限'
);

SELECT extensions.ok(
  has_column_privilege('authenticated', 'public.users', 'full_name', 'UPDATE'),
  '登入用戶可更新自己的姓名欄位'
);

SELECT extensions.ok(
  NOT has_column_privilege('authenticated', 'public.users', 'role', 'UPDATE'),
  '登入用戶不可更新自己的角色欄位'
);

SELECT extensions.ok(
  NOT has_column_privilege('authenticated', 'public.users', 'store_id', 'UPDATE'),
  '登入用戶不可更新自己的店家欄位'
);

SELECT extensions.ok(
  to_regprocedure('public.get_booking_confirmation(uuid)') IS NULL,
  '未使用且洩露電話的公開確認 RPC 已移除'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'get_dashboard_kpi',
        'get_practitioner_stats',
        'get_service_stats',
        'get_daily_stats'
      ])
      AND pg_catalog.pg_get_functiondef(p.oid) LIKE '%public.is_admin()%'
  ),
  4::BIGINT,
  '四支統計 RPC 全部包含管理員檢查'
);

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'get_store_by_code',
        'get_store_by_slug',
        'get_public_booking_catalog',
        'get_available_slots',
        'create_booking_public',
        'create_line_booking'
      ])
      AND p.prosecdef
      AND COALESCE(p.proconfig, ARRAY[]::TEXT[])
        @> ARRAY['search_path=""']
  ),
  6::BIGINT,
  '公開目錄、查詢與兩支預約 RPC 均為固定安全路徑的 SECURITY DEFINER'
);

SELECT extensions.ok(
  NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'set_updated_at',
        'handle_new_auth_user',
        'audit_member_events',
        'generate_store_code',
        'update_clients_updated_at',
        'update_users_updated_at'
      ])
      AND (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
        OR has_function_privilege('service_role', p.oid, 'EXECUTE')
      )
  ),
  '觸發器函式不可由 API 角色直接執行'
);

-- ============================================================
-- 行為檢查：建立兩家店、管理員與一般成員測試資料
-- ============================================================

-- 本測試會在結尾 ROLLBACK；先暫時移除與固定測試 UUID 衝突的本地 QA 預約，
-- 避免非空本地資料庫造成重複鍵或筆數誤判。
DELETE FROM public.voucher_ledger
WHERE booking_id IN (
  SELECT id
  FROM public.bookings
  WHERE service_id IN (
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000002'
  )
  OR practitioner_id IN (
    '20000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000003'
  )
);

DELETE FROM public.voucher_redemptions
WHERE booking_id IN (
  SELECT id
  FROM public.bookings
  WHERE service_id IN (
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000002'
  )
  OR practitioner_id IN (
    '20000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000003'
  )
);

DELETE FROM public.bookings
WHERE service_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002'
)
OR practitioner_id IN (
  '20000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000002',
  '20000000-0000-0000-0000-000000000003'
);

INSERT INTO public.stores (id, name, store_code)
VALUES (
  '00000000-0000-0000-0000-000000000002',
  '測試店家二',
  'test-store-two'
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  store_code = EXCLUDED.store_code;

INSERT INTO public.services (
  id, name, duration_minutes, price, active, store_id
) VALUES
  (
    '10000000-0000-0000-0000-000000000001',
    '店家一課程', 60, 1000, TRUE,
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '10000000-0000-0000-0000-000000000002',
    '店家二課程', 60, 1200, TRUE,
    '00000000-0000-0000-0000-000000000002'
  )
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  duration_minutes = EXCLUDED.duration_minutes,
  price = EXCLUDED.price,
  active = EXCLUDED.active,
  store_id = EXCLUDED.store_id,
  deleted_at = NULL;

INSERT INTO public.practitioners (
  id, full_name, color, active, store_id
) VALUES
  (
    '20000000-0000-0000-0000-000000000001',
    '店家一成員老師', '#111111', TRUE,
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '20000000-0000-0000-0000-000000000002',
    '店家一其他老師', '#222222', TRUE,
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '20000000-0000-0000-0000-000000000003',
    '店家二成員老師', '#333333', TRUE,
    '00000000-0000-0000-0000-000000000002'
  )
ON CONFLICT (id) DO UPDATE
SET
  full_name = EXCLUDED.full_name,
  color = EXCLUDED.color,
  active = EXCLUDED.active,
  store_id = EXCLUDED.store_id,
  deleted_at = NULL;

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES
  (
    '50000000-0000-0000-0000-000000000001',
    'member-one@example.test',
    '{"full_name":"店家一成員"}'::JSONB
  ),
  (
    '50000000-0000-0000-0000-000000000002',
    'admin-one@example.test',
    '{"full_name":"店家一管理員"}'::JSONB
  ),
  (
    '50000000-0000-0000-0000-000000000003',
    'member-two@example.test',
    '{"full_name":"店家二成員"}'::JSONB
  );

UPDATE public.users
SET
  store_id = '00000000-0000-0000-0000-000000000001',
  role = 'member'::public.user_role,
  practitioner_id = '20000000-0000-0000-0000-000000000001'
WHERE id = '50000000-0000-0000-0000-000000000001';

UPDATE public.users
SET
  store_id = '00000000-0000-0000-0000-000000000001',
  role = 'admin'::public.user_role,
  practitioner_id = NULL
WHERE id = '50000000-0000-0000-0000-000000000002';

UPDATE public.users
SET
  store_id = '00000000-0000-0000-0000-000000000002',
  role = 'member'::public.user_role,
  practitioner_id = '20000000-0000-0000-0000-000000000003'
WHERE id = '50000000-0000-0000-0000-000000000003';

INSERT INTO public.clients (id, full_name, phone, store_id)
VALUES
  (
    '30000000-0000-0000-0000-000000000001',
    '店家一客戶甲', '0900000001',
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '30000000-0000-0000-0000-000000000002',
    '店家一客戶乙', '0900000002',
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '30000000-0000-0000-0000-000000000003',
    '店家二客戶', '0900000003',
    '00000000-0000-0000-0000-000000000002'
  );

INSERT INTO public.bookings (
  id,
  client_id,
  practitioner_id,
  service_id,
  start_time,
  end_time,
  status,
  price,
  store_id
) VALUES
  (
    '40000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    DATE_TRUNC('month', NOW()) + INTERVAL '5 days 9 hours',
    DATE_TRUNC('month', NOW()) + INTERVAL '5 days 10 hours',
    'confirmed'::public.booking_status,
    1000,
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '40000000-0000-0000-0000-000000000002',
    '30000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000001',
    DATE_TRUNC('month', NOW()) + INTERVAL '6 days 9 hours',
    DATE_TRUNC('month', NOW()) + INTERVAL '6 days 10 hours',
    'confirmed'::public.booking_status,
    1000,
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '40000000-0000-0000-0000-000000000003',
    '30000000-0000-0000-0000-000000000003',
    '20000000-0000-0000-0000-000000000003',
    '10000000-0000-0000-0000-000000000002',
    DATE_TRUNC('month', NOW()) + INTERVAL '5 days 11 hours',
    DATE_TRUNC('month', NOW()) + INTERVAL '5 days 12 hours',
    'confirmed'::public.booking_status,
    1200,
    '00000000-0000-0000-0000-000000000002'
  );

INSERT INTO public.pending_invitations (
  id,
  email,
  role,
  token,
  store_id,
  created_by,
  expires_at
) VALUES
  (
    '60000000-0000-0000-0000-000000000001',
    'delete-invitation@example.test',
    'member'::public.user_role,
    '70000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    NOW() + INTERVAL '1 day'
  ),
  (
    '60000000-0000-0000-0000-000000000002',
    'send-invitation@example.test',
    'member'::public.user_role,
    '70000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    NOW() + INTERVAL '1 day'
  );

-- 店家一一般成員：只能看到自己的預約及其客戶。
SELECT SET_CONFIG(
  'request.jwt.claims',
  '{"sub":"50000000-0000-0000-0000-000000000001","role":"authenticated"}',
  TRUE
);
SET LOCAL ROLE authenticated;

SELECT extensions.is(
  (SELECT COUNT(*) FROM public.bookings),
  1::BIGINT,
  '一般成員只能看到自己的預約'
);

SELECT extensions.is(
  (SELECT COUNT(*) FROM public.clients),
  1::BIGINT,
  '一般成員只能看到自己預約關聯的客戶'
);

SELECT extensions.is(
  (SELECT month_bookings FROM public.get_dashboard_kpi()),
  0::BIGINT,
  '一般成員無法取得店家營運統計'
);

SELECT extensions.is(
  (
    public.upsert_booking(
      NULL,
      '30000000-0000-0000-0000-000000000001',
      '20000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000001',
      DATE_TRUNC('month', NOW()) + INTERVAL '7 days 9 hours',
      DATE_TRUNC('month', NOW()) + INTERVAL '7 days 10 hours',
      0,
      'member should not write',
      '00000000-0000-0000-0000-000000000001',
      1000
    ) ->> 'error'
  ),
  'FORBIDDEN',
  '一般成員不可透過 upsert_booking 寫入預約'
);

RESET ROLE;

-- 店家一管理員：能看到同店全部預約及統計，但看不到店家二。
SELECT SET_CONFIG(
  'request.jwt.claims',
  '{"sub":"50000000-0000-0000-0000-000000000002","role":"authenticated"}',
  TRUE
);
SET LOCAL ROLE authenticated;

SELECT extensions.is(
  (SELECT COUNT(*) FROM public.bookings),
  2::BIGINT,
  '管理員能看到自己店家的全部預約'
);

SELECT extensions.is(
  (SELECT month_bookings FROM public.get_dashboard_kpi()),
  2::BIGINT,
  '管理員能取得自己店家的營運統計'
);

SELECT extensions.lives_ok(
  $$
    UPDATE public.bookings
    SET notes = 'admin update test'
    WHERE id = '40000000-0000-0000-0000-000000000001'
  $$,
  '管理員可更新自己店家的預約'
);

SELECT extensions.lives_ok(
  $$
    UPDATE public.clients
    SET deleted_at = NOW()
    WHERE id = '30000000-0000-0000-0000-000000000002'
  $$,
  '管理員可將自己店家的客戶標記為已刪除'
);

SELECT extensions.is(
  (SELECT COUNT(*) FROM public.client_stats),
  1::BIGINT,
  '軟刪除客戶不會出現在客戶列表 View'
);

SELECT extensions.lives_ok(
  $$
    DELETE FROM public.pending_invitations
    WHERE id = '60000000-0000-0000-0000-000000000001'
  $$,
  '管理員仍可刪除自己店家的邀請'
);

RESET ROLE;

-- 店家二成員：店家隔離後只看得到店家二自己的預約。
SELECT SET_CONFIG(
  'request.jwt.claims',
  '{"sub":"50000000-0000-0000-0000-000000000003","role":"authenticated"}',
  TRUE
);
SET LOCAL ROLE authenticated;

SELECT extensions.is(
  (SELECT COUNT(*) FROM public.bookings),
  1::BIGINT,
  '不同店家的一般成員無法跨店讀取預約'
);

RESET ROLE;

-- Edge Function 使用的 service_role 仍能執行邀請寄送 claim。
SET LOCAL ROLE service_role;

SELECT extensions.is(
  (
    SELECT COUNT(*)
    FROM public.claim_invitation_email_send(
      '60000000-0000-0000-0000-000000000002',
      '00000000-0000-0000-0000-000000000001'
    )
  ),
  1::BIGINT,
  'service_role 仍可鎖定待寄送邀請'
);

RESET ROLE;

-- 匿名使用者：可查找預約店家，但完全不能直接讀取 bookings。
SELECT SET_CONFIG('request.jwt.claims', '{"role":"anon"}', TRUE);
SET LOCAL ROLE anon;

SELECT extensions.throws_ok(
  $$ SELECT COUNT(*) FROM public.bookings $$,
  '42501',
  'permission denied for table bookings',
  '匿名使用者不可直接讀取 bookings'
);

SELECT extensions.is(
  public.get_store_by_code('test-store-two'),
  '00000000-0000-0000-0000-000000000002'::UUID,
  '匿名預約流程仍可用店家代碼解析店家'
);

SELECT extensions.ok(
  (
    public.create_booking_public(
      '匿名測試客戶',
      '0900000010',
      '10000000-0000-0000-0000-000000000002',
      '20000000-0000-0000-0000-000000000003',
      DATE_TRUNC('day', NOW()) + INTERVAL '10 days 13 hours',
      NULL,
      '00000000-0000-0000-0000-000000000002',
      'web',
      NULL,
      NULL
    ) ->> 'ok'
  )::BOOLEAN,
  '合法的匿名公開預約仍可成功建立'
);

RESET ROLE;

SELECT extensions.is(
  (
    SELECT b.price
    FROM public.bookings AS b
    JOIN public.clients AS c ON c.id = b.client_id
    WHERE c.phone = '0900000010'
    ORDER BY b.created_at DESC
    LIMIT 1
  ),
  1200,
  '匿名公開預約會保存建立當下的服務價格'
);

SET LOCAL ROLE anon;

SELECT extensions.throws_ok(
  $$ SELECT phone FROM public.practitioners LIMIT 1 $$,
  '42501',
  'permission denied for table practitioners',
  '匿名使用者不可直接讀取從業人員電話'
);

SELECT extensions.ok(
  public.get_public_booking_catalog(
    '00000000-0000-0000-0000-000000000001'
  ) IS NOT NULL,
  '匿名預約頁可取得公開目錄'
);

SELECT extensions.ok(
  NOT (
    public.get_public_booking_catalog(
      '00000000-0000-0000-0000-000000000001'
    ) #> '{practitioners,0}'
  ) ? 'phone',
  '公開從業人員資料不包含電話'
);

SELECT extensions.is(
  jsonb_array_length(
    public.get_public_booking_catalog(
      '00000000-0000-0000-0000-000000000001'
    ) -> 'services'
  ),
  1,
  '公開目錄只回傳指定店家的有效課程'
);

SELECT extensions.is(
  public.create_booking_public(
    '跨店測試客戶',
    '0900000011',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003',
    DATE_TRUNC('day', NOW()) + INTERVAL '11 days 13 hours',
    NULL,
    '00000000-0000-0000-0000-000000000002',
    'web',
    NULL,
    NULL
  ) ->> 'error',
  'SERVICE_NOT_FOUND',
  '匿名預約不能混用不同店家的服務與老師'
);

RESET ROLE;

SELECT * FROM extensions.finish();

ROLLBACK;
