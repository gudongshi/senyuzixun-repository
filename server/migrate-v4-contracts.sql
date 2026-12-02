-- ═══════════════════════════════════════════════════════════════════
--  迁移脚本 v4：合同台账全面重构（增列 + 子表补齐 + 文件费表）
--  执行方式：在 Supabase SQL Editor 中全选 → Run
--  幂等安全：多次执行结果一致
-- ═══════════════════════════════════════════════════════════════════

BEGIN;

-- ═══════════════════════════════════════════════════════════════════
--  1. contracts 主表补列
-- ═══════════════════════════════════════════════════════════════════

-- 1.1 编号与标识
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='contract_full_code') THEN
    ALTER TABLE contracts ADD COLUMN contract_full_code TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='total_word_data') THEN
    ALTER TABLE contracts ADD COLUMN total_word_data TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='total_sequence') THEN
    ALTER TABLE contracts ADD COLUMN total_sequence TEXT;
  END IF;
END $$;

-- 1.2 金额补充
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='amount_contract') THEN
    ALTER TABLE contracts ADD COLUMN amount_contract NUMERIC(16,2) DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='investment_amount') THEN
    ALTER TABLE contracts ADD COLUMN investment_amount NUMERIC(16,2) DEFAULT 0;
  END IF;
END $$;

-- 1.3 合作单位
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='cooperating_unit') THEN
    ALTER TABLE contracts ADD COLUMN cooperating_unit TEXT;
  END IF;
END $$;

-- 1.4 项目规模与区域
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='project_scale') THEN
    ALTER TABLE contracts ADD COLUMN project_scale TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='project_area') THEN
    ALTER TABLE contracts ADD COLUMN project_area TEXT;
  END IF;
END $$;

-- 1.5 部门/类型/模式
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='contract_department') THEN
    ALTER TABLE contracts ADD COLUMN contract_department TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='contract_type') THEN
    ALTER TABLE contracts ADD COLUMN contract_type TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='contract_mode') THEN
    ALTER TABLE contracts ADD COLUMN contract_mode TEXT;
  END IF;
END $$;

-- 1.6 有效期
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='validity_period') THEN
    ALTER TABLE contracts ADD COLUMN validity_period TEXT;
  END IF;
END $$;

-- 1.7 服务内容 & 条款（大文本）
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='service_content') THEN
    ALTER TABLE contracts ADD COLUMN service_content TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='payment_terms') THEN
    ALTER TABLE contracts ADD COLUMN payment_terms TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='settlement_terms') THEN
    ALTER TABLE contracts ADD COLUMN settlement_terms TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='key_terms') THEN
    ALTER TABLE contracts ADD COLUMN key_terms TEXT;
  END IF;
END $$;

-- 1.8 创建人
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contracts' AND column_name='creator') THEN
    ALTER TABLE contracts ADD COLUMN creator TEXT;
  END IF;
END $$;

-- ═══════════════════════════════════════════════════════════════════
--  2. contract_supplements 补充协议表补列
-- ═══════════════════════════════════════════════════════════════════
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_supplements' AND column_name='project_name') THEN
    ALTER TABLE contract_supplements ADD COLUMN project_name TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_supplements' AND column_name='contract_code') THEN
    ALTER TABLE contract_supplements ADD COLUMN contract_code TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_supplements' AND column_name='client_name') THEN
    ALTER TABLE contract_supplements ADD COLUMN client_name TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_supplements' AND column_name='total_investment') THEN
    ALTER TABLE contract_supplements ADD COLUMN total_investment NUMERIC(16,2) DEFAULT 0;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_supplements' AND column_name='scale') THEN
    ALTER TABLE contract_supplements ADD COLUMN scale TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_supplements' AND column_name='validity_period') THEN
    ALTER TABLE contract_supplements ADD COLUMN validity_period TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_supplements' AND column_name='remark') THEN
    ALTER TABLE contract_supplements ADD COLUMN remark TEXT;
  END IF;
END $$;

-- ═══════════════════════════════════════════════════════════════════
--  3. contract_payables 应付款表补列
-- ═══════════════════════════════════════════════════════════════════
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_payables' AND column_name='invoice_content') THEN
    ALTER TABLE contract_payables ADD COLUMN invoice_content TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_payables' AND column_name='invoice_info') THEN
    ALTER TABLE contract_payables ADD COLUMN invoice_info TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_payables' AND column_name='expected_payment_date') THEN
    ALTER TABLE contract_payables ADD COLUMN expected_payment_date DATE;
  END IF;
END $$;

-- ═══════════════════════════════════════════════════════════════════
--  4. contract_receivables 应收款表补列
-- ═══════════════════════════════════════════════════════════════════
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_receivables' AND column_name='invoice_content') THEN
    ALTER TABLE contract_receivables ADD COLUMN invoice_content TEXT;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='contract_receivables' AND column_name='client_name') THEN
    ALTER TABLE contract_receivables ADD COLUMN client_name TEXT;
  END IF;
END $$;

-- ═══════════════════════════════════════════════════════════════════
--  5. 新建 contract_file_fees 文件费记录表
-- ═══════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS contract_file_fees (
  id               BIGSERIAL PRIMARY KEY,
  contract_code    TEXT,
  company_name     TEXT,
  invoice_info     TEXT,
  invoice_date     DATE,
  invoice_amount   NUMERIC(16,2) DEFAULT 0,
  receive_date     DATE,
  receive_amount   NUMERIC(16,2) DEFAULT 0,
  remark           TEXT,
  creator          TEXT,
  business_line    TEXT,
  department       TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_file_fees_contract_code ON contract_file_fees(contract_code);

-- updated_at 触发器 for file_fees
DROP TRIGGER IF EXISTS trg_file_fees_updated_at ON contract_file_fees;
CREATE TRIGGER trg_file_fees_updated_at
  BEFORE UPDATE ON contract_file_fees
  FOR EACH ROW EXECUTE FUNCTION update_contracts_updated_at();

-- ═══════════════════════════════════════════════════════════════════
--  6. contracts.contract_code 添加 UNIQUE 约束（支持 upsert）
-- ═══════════════════════════════════════════════════════════════════
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_contracts_contract_code') THEN
    ALTER TABLE contracts ADD CONSTRAINT uq_contracts_contract_code UNIQUE (contract_code);
  END IF;
END $$;

COMMIT;

-- ═══════════════════════════════════════════════════════════════════
--  验证查询
-- ═══════════════════════════════════════════════════════════════════
SELECT 'contracts' AS tbl, count(*) AS row_count FROM contracts;
SELECT 'contract_receivables' AS tbl, count(*) FROM contract_receivables;
SELECT 'contract_supplements' AS tbl, count(*) FROM contract_supplements;
SELECT 'contract_payables' AS tbl, count(*) FROM contract_payables;
SELECT 'contract_file_fees' AS tbl, count(*) FROM contract_file_fees;

SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_name IN ('contracts','contract_receivables','contract_supplements','contract_payables','contract_file_fees')
ORDER BY table_name, ordinal_position;