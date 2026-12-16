BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT extensions.plan(9);

SELECT extensions.ok(
  EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.users'::REGCLASS
      AND contype = 'p'
      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (membership_id)'
  ),
  'users 以 membership_id 作為成員主鍵'
);

SELECT extensions.ok(
  EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'users'
      AND indexname = 'users_user_store_unique'
  ),
  '同一 Auth 帳號在同一店家只有一筆成員關係'
);

SELECT extensions.ok(
  EXISTS (
    SELECT 1
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename = 'user_store_context'
      AND rowsecurity
  ),
  '目前店家 context 表啟用 RLS'
);

SELECT extensions.ok(
  to_regprocedure('public.list_my_store_memberships()') IS NOT NULL,
  '提供目前帳號的店家成員清單 RPC'
);

SELECT extensions.ok(
  to_regprocedure('public.get_current_user_profile()') IS NOT NULL,
  '提供目前店家 profile RPC'
);

SELECT extensions.ok(
  to_regprocedure('public.set_active_store(uuid)') IS NOT NULL,
  '提供切換目前店家 RPC'
);

SELECT extensions.ok(
  to_regprocedure('public.complete_member_invitation_membership(uuid,uuid,text)') IS NOT NULL,
  '邀請接受流程支援新增跨店成員關係'
);

SELECT extensions.ok(
  has_function_privilege('authenticated', 'public.set_active_store(uuid)', 'EXECUTE'),
  '登入使用者可執行店家切換 RPC'
);

SELECT extensions.ok(
  NOT has_function_privilege('anon', 'public.set_active_store(uuid)', 'EXECUTE'),
  '匿名使用者不可執行店家切換 RPC'
);

SELECT extensions.finish();
ROLLBACK;
