-- 平台管理員初始化與受信任的後端工作需要 service_role 存取平台表。
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.platform_admins, public.store_provisioning, public.platform_audit_logs
  TO service_role;
