-- 修正資料庫 linter 警告，不改變公開 API 的參數順序與行為。

-- JSONB_TO_RECORDSET 依 PostgreSQL 規則屬於 STABLE，不應標示為 IMMUTABLE。
ALTER FUNCTION private.is_valid_weekly_schedule_payload(JSONB) STABLE;

-- 遞迴預約的 FOR 整數迴圈會建立區域迴圈變數，移除函式宣告中的同名變數，
-- 避免 shadowing 警告。函式本身仍保留原有迴圈行為。
DO $$
DECLARE
  v_definition TEXT;
BEGIN
  SELECT pg_get_functiondef(
    'public.create_recurring_bookings_with_voucher(uuid,uuid,uuid,timestamptz,timestamptz,integer,integer,uuid,integer,text,uuid,integer,text,uuid)'::REGPROCEDURE
  )
  INTO v_definition;

  v_definition := regexp_replace(
    v_definition,
    'v_index[[:space:]]+integer;[[:space:]]*',
    '',
    1,
    1,
    'i'
  );

  EXECUTE v_definition;
END;
$$;

-- 公開預約保留來源與 LINE 欄位參數以維持既有呼叫簽名；目前內部實作不使用它們。
-- 在函式開頭明確讀取相容參數，避免 linter 將保留參數誤判為遺漏。
DO $$
DECLARE
  v_definition TEXT;
BEGIN
  SELECT pg_get_functiondef(
    'public.create_booking_public_unchecked(text,text,uuid,uuid,timestamptz,text,uuid,text,text,text)'::REGPROCEDURE
  )
  INTO v_definition;

  v_definition := replace(
    v_definition,
    'BEGIN',
    E'BEGIN\n  PERFORM p_source, p_client_line_id, p_client_picture_url;'
  );

  EXECUTE v_definition;
END;
$$;
