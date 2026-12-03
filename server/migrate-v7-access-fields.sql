-- ============================================================
-- v18.5: 权限模块精简 — 新增使用权限字段 + 数据修正
--
-- 在 Supabase SQL Editor 中执行本文件。
-- 执行后需重启 Node 后端，并让相关用户重新登录（权限写入 JWT）。
-- ============================================================

-- ── 1. 新增字段 ──
ALTER TABLE sys_users
  ADD COLUMN IF NOT EXISTS can_access_print   BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_access_invoice BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_view_kb        BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS can_edit_kb        BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN sys_users.can_access_print   IS '打印分摊使用权限';
COMMENT ON COLUMN sys_users.can_access_invoice IS '发票管理使用权限';
COMMENT ON COLUMN sys_users.can_view_kb        IS '知识库查看权限';
COMMENT ON COLUMN sys_users.can_edit_kb        IS '知识库编辑权限';

-- ── 2. 数据修正：赵莘（普通号）与赵莘（企业）──
-- 先确认将被更新的账号（建议先执行这条 SELECT 核对）：
-- SELECT id, name, user_id, role FROM sys_users
-- WHERE name IN ('赵莘', '赵莘（普通号）', '赵莘（企业）');

UPDATE sys_users
SET
  can_admin_contract = TRUE,
  can_admin_kb       = TRUE,
  can_access_print   = TRUE,
  can_access_invoice = TRUE,
  can_view_kb        = TRUE,
  can_edit_kb        = TRUE,
  can_view_contract  = TRUE,
  can_edit_contract  = TRUE
WHERE name IN ('赵莘', '赵莘（普通号）', '赵莘（企业）');

-- 预期影响 2 行（若库里普通号就叫「赵莘」，则不会命中「赵莘（普通号）」）。
