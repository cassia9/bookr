-- 第一位店家管理員完成邀請後，更新平台初始化狀態。
CREATE OR REPLACE FUNCTION public.mark_store_provisioning_setup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.role = 'admin' THEN
    UPDATE public.store_provisioning
    SET status = CASE WHEN status = 'invited' THEN 'setup' ELSE status END,
        updated_at = NOW()
    WHERE store_id = NEW.store_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_mark_store_provisioning_setup ON public.users;
CREATE TRIGGER users_mark_store_provisioning_setup
  AFTER INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.mark_store_provisioning_setup();

REVOKE ALL ON FUNCTION public.mark_store_provisioning_setup() FROM PUBLIC, anon, authenticated;
