-- 允許已刪除客戶使用同一 LINE 身分重新預約。
--
-- 客戶採軟刪除，舊客戶與歷史預約必須保留；重新預約時建立新的
-- active 客戶與 LINE 身分。插入新身分前先封存仍指向已刪除客戶的
-- 舊身分，避免 partial unique index 阻擋同一 LINE 身分重新建立。

BEGIN;

CREATE OR REPLACE FUNCTION private.archive_stale_line_identity_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.channel = 'line' AND NEW.deleted_at IS NULL THEN
    UPDATE public.customer_channel_identities AS stale_identity
    SET
      deleted_at = NOW(),
      updated_at = NOW()
    FROM public.clients AS deleted_client
    WHERE stale_identity.store_id = NEW.store_id
      AND stale_identity.channel = NEW.channel
      AND stale_identity.provider_account_id = NEW.provider_account_id
      AND stale_identity.provider_user_id = NEW.provider_user_id
      AND stale_identity.deleted_at IS NULL
      AND deleted_client.id = stale_identity.client_id
      AND deleted_client.store_id = stale_identity.store_id
      AND deleted_client.deleted_at IS NOT NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.archive_stale_line_identity_before_insert()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS archive_stale_line_identity_before_insert
  ON public.customer_channel_identities;

CREATE TRIGGER archive_stale_line_identity_before_insert
  BEFORE INSERT ON public.customer_channel_identities
  FOR EACH ROW
  EXECUTE FUNCTION private.archive_stale_line_identity_before_insert();

COMMENT ON FUNCTION private.archive_stale_line_identity_before_insert() IS
  '重新使用已刪除客戶的 LINE 身分時，先封存舊身分以保留歷史並釋放唯一值。';

COMMIT;
