-- =====================================================================
-- supervision-v21.0.0.sql
-- 森宇监理业务系统一期 A：项目团队/权限 + 项目资料中心 建表与种子
--
-- ⚠️ 执行方式：请指挥官在 Supabase SQL Editor 中执行本文件全部语句。
-- ⚠️ 本版本只新增表/索引/种子，不修改 projects / tasks / contracts 等现有表数据。
-- ⚠️ 脚本可重复执行（IF NOT EXISTS / ON CONFLICT DO NOTHING）。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. 通用 updated_at 触发器函数
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION update_supervision_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- 1. project_members — 项目团队成员与角色（支持一人多角色）
--    sys_user_id 引用 sys_users.id（稳定 ID），role_code 由后端集中配置校验
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS project_members (
  id            BIGSERIAL PRIMARY KEY,
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sys_user_id   BIGINT  NOT NULL REFERENCES sys_users(id) ON DELETE CASCADE,
  role_code     TEXT    NOT NULL,
  created_by    TEXT,
  created_by_name TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  project_members IS '监理/项目团队成员与角色（v21.0.0）；同一项目同一用户同一角色唯一';
COMMENT ON COLUMN project_members.project_id IS '关联 projects.id';
COMMENT ON COLUMN project_members.sys_user_id IS '关联 sys_users.id（稳定用户 ID）';
COMMENT ON COLUMN project_members.role_code IS '角色编码：project_lead / project_manager / chief_supervisor / supervisor_rep / professional_supervisor / safety_supervisor / site_supervisor / document_controller / company_management';
COMMENT ON COLUMN project_members.created_by IS '创建人标识（sys_users.id / user_id）';
COMMENT ON COLUMN project_members.created_by_name IS '创建人姓名快照';

CREATE UNIQUE INDEX IF NOT EXISTS uq_project_members_project_user_role
  ON project_members (project_id, sys_user_id, role_code);
CREATE INDEX IF NOT EXISTS idx_project_members_project_id
  ON project_members (project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_sys_user_id
  ON project_members (sys_user_id);

-- ---------------------------------------------------------------------
-- 2. supervision_doc_categories — 资料分类 / 文档类型树（父子、排序、启用）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS supervision_doc_categories (
  id          BIGSERIAL PRIMARY KEY,
  parent_id   BIGINT REFERENCES supervision_doc_categories(id) ON DELETE SET NULL,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  supervision_doc_categories IS '项目资料分类 / 文档类型树（v21.0.0）';
COMMENT ON COLUMN supervision_doc_categories.parent_id IS '父分类 ID，NULL 为顶级分类';
COMMENT ON COLUMN supervision_doc_categories.code IS '分类稳定编码（唯一，用于编号建议/种子幂等）';
COMMENT ON COLUMN supervision_doc_categories.is_active IS '是否启用';

CREATE INDEX IF NOT EXISTS idx_supervision_doc_categories_parent_id
  ON supervision_doc_categories (parent_id);
CREATE INDEX IF NOT EXISTS idx_supervision_doc_categories_sort_order
  ON supervision_doc_categories (sort_order, id);

DROP TRIGGER IF EXISTS trigger_supervision_doc_categories_updated_at ON supervision_doc_categories;
CREATE TRIGGER trigger_supervision_doc_categories_updated_at
  BEFORE UPDATE ON supervision_doc_categories
  FOR EACH ROW EXECUTE FUNCTION update_supervision_updated_at();

-- ---------------------------------------------------------------------
-- 3. supervision_doc_templates — 管理员维护的资料模板库
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS supervision_doc_templates (
  id               BIGSERIAL PRIMARY KEY,
  category_id      BIGINT REFERENCES supervision_doc_categories(id) ON DELETE SET NULL,
  name             TEXT NOT NULL,
  form_code        TEXT,
  version          TEXT NOT NULL DEFAULT 'v1.0',
  file_name        TEXT NOT NULL,
  file_type        TEXT,
  file_size        BIGINT NOT NULL DEFAULT 0,
  oss_key          TEXT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  uploaded_by      TEXT,
  uploaded_by_name TEXT,
  remark           TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  supervision_doc_templates IS '监理资料模板库（v21.0.0，管理员维护）';
COMMENT ON COLUMN supervision_doc_templates.form_code IS '表单代号（手工维护，后续接入正式编号规则）';
COMMENT ON COLUMN supervision_doc_templates.version IS '模板版本文本（如 v1.0）';
COMMENT ON COLUMN supervision_doc_templates.oss_key IS '私有 OSS 对象 Key（只通过后端签名访问）';
COMMENT ON COLUMN supervision_doc_templates.is_active IS '是否启用';

CREATE INDEX IF NOT EXISTS idx_supervision_doc_templates_category_id
  ON supervision_doc_templates (category_id);
CREATE INDEX IF NOT EXISTS idx_supervision_doc_templates_is_active
  ON supervision_doc_templates (is_active);
CREATE UNIQUE INDEX IF NOT EXISTS uq_supervision_doc_templates_oss_key
  ON supervision_doc_templates (oss_key);

DROP TRIGGER IF EXISTS trigger_supervision_doc_templates_updated_at ON supervision_doc_templates;
CREATE TRIGGER trigger_supervision_doc_templates_updated_at
  BEFORE UPDATE ON supervision_doc_templates
  FOR EACH ROW EXECUTE FUNCTION update_supervision_updated_at();

-- ---------------------------------------------------------------------
-- 4. supervision_documents — 项目资料主档
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS supervision_documents (
  id              BIGSERIAL PRIMARY KEY,
  project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category_id     BIGINT REFERENCES supervision_doc_categories(id) ON DELETE SET NULL,
  title           TEXT NOT NULL,
  doc_number      TEXT,
  doc_date        DATE,
  status          TEXT NOT NULL DEFAULT '草稿',
  remark          TEXT,
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE,
  created_by      TEXT,
  created_by_name TEXT,
  updated_by      TEXT,
  updated_by_name TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  supervision_documents IS '监理项目资料主档（v21.0.0）；删除采用 is_deleted 软删除以保留版本与审计';
COMMENT ON COLUMN supervision_documents.doc_number IS '资料编号（先支持手工输入/自动建议，正式编号规则后续接入）';
COMMENT ON COLUMN supervision_documents.status IS '资料状态：草稿 / 已生效 / 已归档 / 作废';
COMMENT ON COLUMN supervision_documents.is_deleted IS '是否已删除（软删除）';

CREATE INDEX IF NOT EXISTS idx_supervision_documents_project_id
  ON supervision_documents (project_id, is_deleted);
CREATE INDEX IF NOT EXISTS idx_supervision_documents_category_id
  ON supervision_documents (category_id);
CREATE INDEX IF NOT EXISTS idx_supervision_documents_doc_number
  ON supervision_documents (doc_number);
CREATE INDEX IF NOT EXISTS idx_supervision_documents_created_at
  ON supervision_documents (created_at DESC);

DROP TRIGGER IF EXISTS trigger_supervision_documents_updated_at ON supervision_documents;
CREATE TRIGGER trigger_supervision_documents_updated_at
  BEFORE UPDATE ON supervision_documents
  FOR EACH ROW EXECUTE FUNCTION update_supervision_updated_at();

-- ---------------------------------------------------------------------
-- 5. supervision_document_versions — 资料文件版本（旧版本永久保留，不覆盖）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS supervision_document_versions (
  id               BIGSERIAL PRIMARY KEY,
  document_id      BIGINT NOT NULL REFERENCES supervision_documents(id) ON DELETE CASCADE,
  version_no       INTEGER NOT NULL,
  file_name        TEXT NOT NULL,
  file_type        TEXT,
  file_size        BIGINT NOT NULL DEFAULT 0,
  oss_key          TEXT NOT NULL,
  change_note      TEXT,
  uploaded_by      TEXT,
  uploaded_by_name TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  supervision_document_versions IS '监理资料文件版本（v21.0.0）；每次新增版本写入新 OSS Key，不覆盖旧文件';
COMMENT ON COLUMN supervision_document_versions.version_no IS '版本号，从 1 递增';
COMMENT ON COLUMN supervision_document_versions.oss_key IS '私有 OSS 对象 Key（不覆盖，仅后端签名访问）';

CREATE UNIQUE INDEX IF NOT EXISTS uq_supervision_document_versions_doc_version
  ON supervision_document_versions (document_id, version_no);
CREATE UNIQUE INDEX IF NOT EXISTS uq_supervision_document_versions_oss_key
  ON supervision_document_versions (oss_key);
CREATE INDEX IF NOT EXISTS idx_supervision_document_versions_document_id
  ON supervision_document_versions (document_id);

-- ---------------------------------------------------------------------
-- 6. 分类种子（顶级分类 + 文档类型；ON CONFLICT(code) DO NOTHING 保证幂等）
-- ---------------------------------------------------------------------
INSERT INTO supervision_doc_categories (code, name, parent_id, sort_order) VALUES
  ('contract_init', '合同/立项资料', NULL, 10),
  ('start_prep',    '开工准备',     NULL, 20),
  ('daily',         '日常监理',     NULL, 30),
  ('acceptance',    '验收资料',     NULL, 40),
  ('archive',       '归档移交',     NULL, 50)
ON CONFLICT (code) DO NOTHING;

INSERT INTO supervision_doc_categories (code, name, parent_id, sort_order)
SELECT v.code, v.name, p.id, v.sort_order
FROM (VALUES
  ('supervision_contract',        '监理合同',             'contract_init', 110),
  ('supervision_plan',            '监理规划/细则',        'contract_init', 120),
  ('director_appointment',        '总监任命书',           'contract_init', 130),
  ('personnel_qualification',     '进场人员资格',         'contract_init', 140),
  ('project_initiation',          '立项资料',             'contract_init', 150),
  ('start_order',                 '开工令',               'start_prep',    210),
  ('construction_org_review',     '施工组织设计报审',     'start_prep',    220),
  ('first_site_meeting',          '第一次工地会议',       'start_prep',    230),
  ('supervision_briefing',        '监理交底',             'start_prep',    240),
  ('meeting_minutes',             '会议纪要',             'daily',         310),
  ('supervision_log',             '监理日志',             'daily',         320),
  ('safety_supervision_log',      '安全监理日志',         'daily',         330),
  ('side_station_record',         '旁站记录',             'daily',         340),
  ('notice_reply',                '通知单及回复',         'daily',         350),
  ('rectification_ledger',        '整改台账',             'daily',         360),
  ('design_issue_ledger',         '设计问题整改台账',     'daily',         370),
  ('weekly_monthly_report',       '监理周报/月报',        'daily',         380),
  ('concealed_acceptance',        '隐蔽工程验收记录',     'acceptance',    410),
  ('inspection_batch',            '检验批验收记录',       'acceptance',    420),
  ('subitem_acceptance',          '分项/分部验收记录',    'acceptance',    430),
  ('quality_assessment',          '质量评估报告',         'acceptance',    440),
  ('completion_acceptance',       '竣工验收资料',         'acceptance',    450),
  ('handover_list',               '移交清单',             'archive',       510),
  ('supervision_summary',         '监理工作总结',         'archive',       520),
  ('archive_catalog',             '归档目录',             'archive',       530)
) AS v(code, name, parent_code, sort_order)
JOIN supervision_doc_categories p ON p.code = v.parent_code
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------
-- 7. RLS 与权限收紧（v21.0.0 审查返工）
--    - 启用 RLS，且不为 anon/authenticated 建任何 policy：它们无法直接访问这 5 张表
--    - 收回 anon/authenticated 全部表/序列权限，仅授予 service_role
--    - 后端新路由只通过 service_role（SUPABASE_SERVICE_ROLE_KEY）访问
--    - 可重复执行
-- ---------------------------------------------------------------------
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervision_doc_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervision_doc_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervision_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervision_document_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.project_members, public.supervision_doc_categories, public.supervision_doc_templates, public.supervision_documents, public.supervision_document_versions FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON SEQUENCE public.project_members_id_seq, public.supervision_doc_categories_id_seq, public.supervision_doc_templates_id_seq, public.supervision_documents_id_seq, public.supervision_document_versions_id_seq FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_members, public.supervision_doc_categories, public.supervision_doc_templates, public.supervision_documents, public.supervision_document_versions TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.project_members_id_seq, public.supervision_doc_categories_id_seq, public.supervision_doc_templates_id_seq, public.supervision_documents_id_seq, public.supervision_document_versions_id_seq TO service_role;

