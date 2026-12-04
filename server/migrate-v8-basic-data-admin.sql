-- ============================================================
-- v18.8 基础数据管理权限
-- 用途：允许超级管理员把「修改在职人数等基础数据」的能力
--       单独授予 HR / 行政，而无需赋予 sys_admin 全局管理员权限。
-- 执行：Supabase SQL Editor 或 psql
-- ============================================================

ALTER TABLE public.sys_users
  ADD COLUMN IF NOT EXISTS can_admin_basic_data BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.sys_users.can_admin_basic_data IS
  '可修改基础数据配置（在职人数/本月新进人数），仅超级管理员可授予';

-- 可选：历史超级管理员本身通过 role 判断即可，不需要强制回填。
-- UPDATE public.sys_users SET can_admin_basic_data = TRUE WHERE role = 'super_admin';
