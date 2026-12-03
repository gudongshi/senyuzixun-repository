-- ============================================================
-- v18.3: 管理员细化为「模块管理员」
--
-- 在 Supabase SQL Editor 中执行本文件。
-- 四个字段默认 FALSE，存量用户不会被自动提权。
-- 执行后：被授权模块管理员的用户需重新登录（JWT 中才带上新权限）。
-- ============================================================

ALTER TABLE sys_users
  ADD COLUMN IF NOT EXISTS can_admin_contract BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_admin_print    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_admin_kb       BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_admin_invoice  BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN sys_users.can_admin_contract IS '合同模块管理员：可管理他人的合同查看/编辑权限';
COMMENT ON COLUMN sys_users.can_admin_print    IS '打印分摊模块管理员：可管理打印分摊模块权限';
COMMENT ON COLUMN sys_users.can_admin_kb       IS '知识库模块管理员：可管理知识库模块权限';
COMMENT ON COLUMN sys_users.can_admin_invoice  IS '发票模块管理员：可管理发票模块权限';

-- 可选：如果你希望现有 sys_admin 继续拥有人员权限管理入口，
-- 请按实际业务为其勾选对应模块（不要盲目全开，否则等同于旧的超级管理员）：
-- UPDATE sys_users SET can_admin_contract = TRUE WHERE user_id = '具体钉钉userId';
