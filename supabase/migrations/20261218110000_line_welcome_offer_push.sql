-- ============================================================
-- LINE 新好友禮：Webhook 推送所需的伺服器端憑證與重試資料
-- ============================================================

-- Webhook Edge Function 只在伺服器端讀取 Vault 解密值，前端角色不可執行此 RPC。
DROP FUNCTION IF EXISTS public.get_line_webhook_config(UUID);

CREATE FUNCTION public.get_line_webhook_config(
  p_connection_id UUID
)
RETURNS TABLE (
  store_id UUID,
  connection_id UUID,
  channel_secret TEXT,
  login_channel_id TEXT,
  channel_access_token TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    credential.store_id,
    credential.connection_id,
    channel_secret.decrypted_secret,
    connection.login_channel_id,
    access_secret.decrypted_secret
  FROM private.store_line_messaging_credentials AS credential
  JOIN public.store_channel_connections AS connection
    ON connection.id = credential.connection_id
   AND connection.store_id = credential.store_id
   AND connection.status = 'active'
   AND connection.disconnected_at IS NULL
  JOIN vault.decrypted_secrets AS channel_secret
    ON channel_secret.id = credential.channel_secret_secret_id
  JOIN vault.decrypted_secrets AS access_secret
    ON access_secret.id = credential.access_token_secret_id
  WHERE credential.connection_id = p_connection_id
    AND credential.status = 'active'
    AND credential.disconnected_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.get_line_webhook_config(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_line_webhook_config(UUID)
  TO service_role;

-- 重送同一 follow 事件時，回傳既有可用券碼，讓 LINE API 的重試仍能補送歡迎訊息。
CREATE OR REPLACE FUNCTION public.record_line_webhook_event(
  p_connection_id UUID,
  p_webhook_event_id TEXT,
  p_event_type TEXT,
  p_provider_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_store_id UUID;
  v_login_channel_id TEXT;
  v_identity_id UUID;
  v_client_id UUID;
  v_inserted INTEGER;
  v_updated INTEGER := 0;
  v_grants JSONB := '[]'::JSONB;
BEGIN
  IF p_event_type NOT IN ('follow', 'unfollow')
     OR CHAR_LENGTH(COALESCE(p_webhook_event_id, '')) NOT BETWEEN 1 AND 255
     OR CHAR_LENGTH(COALESCE(p_provider_user_id, '')) NOT BETWEEN 1 AND 255 THEN
    RAISE EXCEPTION 'INVALID_LINE_WEBHOOK_EVENT' USING ERRCODE = '22023';
  END IF;

  SELECT connection.store_id, connection.login_channel_id
  INTO v_store_id, v_login_channel_id
  FROM public.store_channel_connections AS connection
  JOIN private.store_line_messaging_credentials AS credential
    ON credential.connection_id = connection.id
   AND credential.store_id = connection.store_id
   AND credential.status = 'active'
  WHERE connection.id = p_connection_id
    AND connection.status = 'active'
    AND connection.disconnected_at IS NULL;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'ACTIVE_LINE_CONNECTION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO private.line_webhook_events (
    store_id, connection_id, webhook_event_id, event_type, provider_user_id
  ) VALUES (
    v_store_id, p_connection_id, p_webhook_event_id, p_event_type, p_provider_user_id
  )
  ON CONFLICT (connection_id, webhook_event_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 1 THEN
    SELECT identity.id, identity.client_id
    INTO v_identity_id, v_client_id
    FROM public.customer_channel_identities AS identity
    WHERE identity.store_id = v_store_id
      AND identity.channel = 'line'
      AND identity.provider_account_id = v_login_channel_id
      AND identity.provider_user_id = p_provider_user_id
      AND identity.deleted_at IS NULL
    LIMIT 1;

    UPDATE public.customer_channel_identities
    SET
      friend_status = CASE WHEN p_event_type = 'follow' THEN 'friend' ELSE 'not_friend' END,
      notifications_reachable = (p_event_type = 'follow'),
      friend_status_updated_at = NOW(),
      updated_at = NOW()
    WHERE store_id = v_store_id
      AND channel = 'line'
      AND provider_account_id = v_login_channel_id
      AND provider_user_id = p_provider_user_id
      AND deleted_at IS NULL;

    GET DIAGNOSTICS v_updated = ROW_COUNT;
  END IF;

  IF p_event_type = 'follow' THEN
    v_grants := public.grant_line_welcome_offers(
      v_store_id,
      v_login_channel_id,
      p_provider_user_id,
      v_client_id,
      v_identity_id
    )->'grants';
  END IF;

  RETURN JSONB_BUILD_OBJECT(
    'ok', TRUE,
    'duplicate', v_inserted = 0,
    'identities_updated', v_updated,
    'welcome_grants', COALESCE(v_grants, '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_line_webhook_event(UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_line_webhook_event(UUID, TEXT, TEXT, TEXT)
  TO service_role;
