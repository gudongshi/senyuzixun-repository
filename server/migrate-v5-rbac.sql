-- ═══════════════════════════════════════════════════════════════
--  migrate-v5-rbac.sql — 森宇 RBAC 权限系统 建表
--  用法: 在 Supabase SQL Editor 中执行本文件全部语句
-- ═══════════════════════════════════════════════════════════════

-- ── 1. 系统用户表 ──
CREATE TABLE IF NOT EXISTS sys_users (
  id                BIGSERIAL PRIMARY KEY,
  user_id           TEXT UNIQUE NOT NULL,               -- 钉钉 userId（必填）
  union_id          TEXT UNIQUE,                        -- 钉钉 unionId（可空，用于跨应用识别）
  name              TEXT,                                -- 姓名（含"(企业)"后缀）
  department        TEXT,                                -- 部门（从钉钉通讯录同步或手动维护）
  position          TEXT,                                -- 职务/身份（如 总裁、部长、员工）
  role              TEXT NOT NULL DEFAULT 'guest'       -- 系统角色
                    CHECK (role IN ('super_admin', 'sys_admin', 'user', 'guest')),
  status            TEXT NOT NULL DEFAULT 'active'       -- 账号状态
                    CHECK (status IN ('active', 'inactive')),
  can_view_contract BOOLEAN NOT NULL DEFAULT false,      -- 合同查看权限
  can_edit_contract BOOLEAN NOT NULL DEFAULT false,      -- 合同编辑权限
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_sys_users_user_id    ON sys_users (user_id);
CREATE INDEX IF NOT EXISTS idx_sys_users_union_id   ON sys_users (union_id);
CREATE INDEX IF NOT EXISTS idx_sys_users_status     ON sys_users (status);
CREATE INDEX IF NOT EXISTS idx_sys_users_role       ON sys_users (role);
CREATE INDEX IF NOT EXISTS idx_sys_users_department ON sys_users (department);

-- 自动更新 updated_at 的触发器
CREATE OR REPLACE FUNCTION update_sys_users_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_sys_users_updated_at ON sys_users;
CREATE TRIGGER trigger_sys_users_updated_at
  BEFORE UPDATE ON sys_users
  FOR EACH ROW EXECUTE FUNCTION update_sys_users_updated_at();

-- ── 2. 审计日志表 ──
CREATE TABLE IF NOT EXISTS sys_audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  user_id     TEXT,
  union_id    TEXT,
  name        TEXT,
  action      TEXT NOT NULL,                             -- 操作类型（login / logout / view / edit 等）
  target_type TEXT,                                      -- 操作对象类型（contract / document / task 等）
  target_id   TEXT,                                      -- 操作对象 ID
  detail      JSONB DEFAULT '{}',                        -- 操作详情（自由扩展）
  ip_address  TEXT,                                      -- 客户端 IP
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_user_id    ON sys_audit_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_action     ON sys_audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_created_at ON sys_audit_logs (created_at DESC);