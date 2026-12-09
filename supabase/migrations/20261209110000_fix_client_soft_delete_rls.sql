-- 修正客戶軟刪除的 RLS 政策。
--
-- 部分環境仍保留早期 clients 政策；政策以 OR 組合時，舊政策會讓
-- 管理員更新 deleted_at 的結果不一致。這裡先清除 clients 的全部歷史
-- 政策，再建立唯一且明確的管理員讀寫與成員唯讀政策。

BEGIN;

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

DO $migration$
DECLARE
  policy_record RECORD;
BEGIN
  FOR policy_record IN
    SELECT policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'clients'
  LOOP
    EXECUTE FORMAT(
      'DROP POLICY IF EXISTS %I ON public.clients',
      policy_record.policyname
    );
  END LOOP;
END
$migration$;

-- 管理員可讀取同店客戶（包含軟刪除資料）。前台使用的 client_stats
-- View 仍以 deleted_at IS NULL 過濾，保留列表隱藏與歷史稽核需求；
-- 同時避免 UPDATE 將 deleted_at 設值時被 SELECT policy 擋下。
CREATE POLICY "select_admin_clients"
  ON public.clients FOR SELECT TO authenticated
  USING (
    store_id = (SELECT public.current_store_id())
    AND (SELECT public.is_admin())
  );

CREATE POLICY "select_member_clients"
  ON public.clients FOR SELECT TO authenticated
  USING (
    store_id = (SELECT public.current_store_id())
    AND deleted_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.bookings AS b
      WHERE b.client_id = clients.id
        AND b.store_id = clients.store_id
        AND b.practitioner_id = (SELECT public.current_practitioner_id())
        AND b.deleted_at IS NULL
    )
  );

CREATE POLICY "insert_admin_clients"
  ON public.clients FOR INSERT TO authenticated
  WITH CHECK (
    store_id = (SELECT public.current_store_id())
    AND (SELECT public.is_admin())
    AND deleted_at IS NULL
  );

CREATE POLICY "update_admin_clients"
  ON public.clients FOR UPDATE TO authenticated
  USING (
    store_id = (SELECT public.current_store_id())
    AND (SELECT public.is_admin())
    AND deleted_at IS NULL
  )
  WITH CHECK (
    store_id = (SELECT public.current_store_id())
    AND (SELECT public.is_admin())
  );

COMMIT;
