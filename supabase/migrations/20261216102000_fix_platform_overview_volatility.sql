-- 支援摘要會寫入平台稽核紀錄，因此必須標記為可寫入的 VOLATILE 函數。
ALTER FUNCTION public.platform_get_store_overview(UUID) VOLATILE;
