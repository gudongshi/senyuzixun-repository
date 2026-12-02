-- ═══════════════════════════════════════════════════════════════════
--  迁移脚本 v3：市场部合同台账（氚云替代）— 数据库建表
--  执行方式：在 Supabase SQL Editor 中全选 → Run
--  幂等安全：多次执行结果一致
-- ═══════════════════════════════════════════════════════════════════

BEGIN;

-- ═══════════════════════════════════════════════════════════════════
--  任务 1：合同主表 contracts
-- ═══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS contracts (
  id                BIGSERIAL PRIMARY KEY,

  -- 基本信息
  contract_name     TEXT NOT NULL,
  contract_code     TEXT,
  contract_year     INTEGER,

  -- 客户关联（client_id + 冗余 client_name 防丢）
  client_id         BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  client_name       TEXT,

  -- 签约主体
  party_b           TEXT,              -- 乙方（我方签约主体，如"森宇咨询"/"中创蓝德"）
  party_b_manager   TEXT,              -- 乙方负责人
  party_a_manager   TEXT,              -- 甲方负责人

  -- 时间节点
  sign_date         DATE,              -- 签订日期
  receive_date      DATE,              -- 收到合同日期
  effective_date    DATE,              -- 生效日期
  expire_date       DATE,              -- 到期日期

  -- 状态
  status            TEXT,              -- 合同状态（如：履行中/已到期/已终止/已归档）
  settle_status     TEXT,              -- 是否结清（如：未结清/部分结清/已结清）
  payment_type      TEXT,              -- 收付款类型（如：应收/应付/收支并存）

  -- 分类标签（JSONB 数组，支持多选）
  investment_nature JSONB DEFAULT '[]'::jsonb,  -- 投资性质（如：["政府投资","企业自筹"]）
  service_categories JSONB DEFAULT '[]'::jsonb, -- 服务类别（如：["造价咨询","招标代理"]）
  project_domain    JSONB DEFAULT '[]'::jsonb,  -- 项目领域（如：["房建","市政"]）
  project_category  JSONB DEFAULT '[]'::jsonb,  -- 项目分类（如：["新建","改扩建"]）

  -- 金额（各项业务拆分）
  amount_original   NUMERIC(16,2) DEFAULT 0,   -- 合同原始金额
  amount_total      NUMERIC(16,2) DEFAULT 0,   -- 合同总金额（含补充协议后）
  amount_management NUMERIC(16,2) DEFAULT 0,   -- 项目管理
  amount_supervision NUMERIC(16,2) DEFAULT 0,  -- 监理
  amount_tech       NUMERIC(16,2) DEFAULT 0,   -- 技术咨询
  amount_bidding    NUMERIC(16,2) DEFAULT 0,   -- 招标代理
  amount_cost       NUMERIC(16,2) DEFAULT 0,   -- 造价咨询
  amount_appraisal  NUMERIC(16,2) DEFAULT 0,   -- 鉴定

  -- 其他
  keywords          TEXT,              -- 关键词（空格/逗号分隔）
  remarks           TEXT,              -- 备注
  attachment_urls   JSONB DEFAULT '[]'::jsonb, -- 附件 URL 列表

  -- 元数据
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_contracts_client_id      ON contracts(client_id);
CREATE INDEX IF NOT EXISTS idx_contracts_status          ON contracts(status);
CREATE INDEX IF NOT EXISTS idx_contracts_sign_date       ON contracts(sign_date);
CREATE INDEX IF NOT EXISTS idx_contracts_contract_year   ON contracts(contract_year);
CREATE INDEX IF NOT EXISTS idx_contracts_contract_code   ON contracts(contract_code);
CREATE INDEX IF NOT EXISTS idx_contracts_contract_name   ON contracts(contract_name);

-- updated_at 自动更新触发器
DROP TRIGGER IF EXISTS trg_contracts_updated_at ON contracts;
CREATE OR REPLACE FUNCTION update_contracts_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_contracts_updated_at
  BEFORE UPDATE ON contracts
  FOR EACH ROW EXECUTE FUNCTION update_contracts_updated_at();

-- ═══════════════════════════════════════════════════════════════════
--  任务 2：子表
-- ═══════════════════════════════════════════════════════════════════

-- 2.1 应收款表
CREATE TABLE IF NOT EXISTS contract_receivables (
  id              BIGSERIAL PRIMARY KEY,
  contract_id     BIGINT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,

  invoice_date    DATE,              -- 开票日期
  invoice_info    TEXT,              -- 开票信息（发票号/摘要）
  invoice_amount  NUMERIC(16,2) DEFAULT 0,  -- 开票金额

  receive_date    DATE,              -- 收款日期
  receive_amount  NUMERIC(16,2) DEFAULT 0,  -- 收款金额

  department      TEXT,              -- 所属部门
  business_line   TEXT,              -- 业务线
  remark          TEXT,              -- 备注

  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_receivables_contract_id ON contract_receivables(contract_id);

DROP TRIGGER IF EXISTS trg_receivables_updated_at ON contract_receivables;
CREATE TRIGGER trg_receivables_updated_at
  BEFORE UPDATE ON contract_receivables
  FOR EACH ROW EXECUTE FUNCTION update_contracts_updated_at();

-- 2.2 补充协议表
CREATE TABLE IF NOT EXISTS contract_supplements (
  id              BIGSERIAL PRIMARY KEY,
  contract_id     BIGINT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,

  supplement_name TEXT,              -- 协议名称
  sign_date       DATE,              -- 签订日期
  amount          NUMERIC(16,2) DEFAULT 0,   -- 协议金额
  business_line   TEXT,              -- 业务线

  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supplements_contract_id ON contract_supplements(contract_id);

DROP TRIGGER IF EXISTS trg_supplements_updated_at ON contract_supplements;
CREATE TRIGGER trg_supplements_updated_at
  BEFORE UPDATE ON contract_supplements
  FOR EACH ROW EXECUTE FUNCTION update_contracts_updated_at();

-- 2.3 应付款表
CREATE TABLE IF NOT EXISTS contract_payables (
  id               BIGSERIAL PRIMARY KEY,
  contract_id      BIGINT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,

  payment_item     TEXT,              -- 付款项目
  payment_condition TEXT,             -- 付款条件
  payment_ratio    TEXT,              -- 付款比例（如 "30%"）
  amount           NUMERIC(16,2) DEFAULT 0,   -- 应付金额
  paid_amount      NUMERIC(16,2) DEFAULT 0,   -- 已付金额
  remain_amount    NUMERIC(16,2) DEFAULT 0,   -- 剩余应付

  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payables_contract_id ON contract_payables(contract_id);

DROP TRIGGER IF EXISTS trg_payables_updated_at ON contract_payables;
CREATE TRIGGER trg_payables_updated_at
  BEFORE UPDATE ON contract_payables
  FOR EACH ROW EXECUTE FUNCTION update_contracts_updated_at();

-- ═══════════════════════════════════════════════════════════════════
--  任务 3：projects 表增加 contract_id
-- ═══════════════════════════════════════════════════════════════════

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'projects' AND column_name = 'contract_id'
  ) THEN
    ALTER TABLE projects ADD COLUMN contract_id BIGINT;
    CREATE INDEX idx_projects_contract_id ON projects(contract_id);
  END IF;
END $$;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════
--  验证查询
-- ═══════════════════════════════════════════════════════════════════

SELECT 'contracts' AS tbl, count(*) AS row_count FROM contracts;

SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_name IN ('contracts','contract_receivables','contract_supplements','contract_payables')
ORDER BY table_name, ordinal_position;

SELECT column_name, data_type
FROM information_schema.columns
WHERE table_name = 'projects' AND column_name = 'contract_id';