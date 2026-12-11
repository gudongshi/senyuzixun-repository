-- ============================================================
-- v20.12.0 周报/月报审批流
-- 在 Supabase SQL Editor 中执行（建议先备份 weekly_reports）
-- ============================================================

-- ------------------------------------------------------------
-- 1. 新周报表 weekly_reports
-- ------------------------------------------------------------
ALTER TABLE public.weekly_reports
  ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approver_id TEXT,
  ADD COLUMN IF NOT EXISTS reject_reason TEXT,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

-- 历史数据统一回填为“已通过”
UPDATE public.weekly_reports
SET approval_status = 'approved'
WHERE approval_status IS NULL;

ALTER TABLE public.weekly_reports
  ALTER COLUMN approval_status SET DEFAULT 'approved';

-- ------------------------------------------------------------
-- 2. 旧周报表 project_weekly_reports（仅做历史兼容）
-- ------------------------------------------------------------
ALTER TABLE public.project_weekly_reports
  ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approver_id TEXT,
  ADD COLUMN IF NOT EXISTS reject_reason TEXT,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

UPDATE public.project_weekly_reports
SET approval_status = 'approved'
WHERE approval_status IS NULL;

ALTER TABLE public.project_weekly_reports
  ALTER COLUMN approval_status SET DEFAULT 'approved';

-- ------------------------------------------------------------
-- 3. 状态约束（可选，但推荐）
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'weekly_reports_approval_status_check'
  ) THEN
    ALTER TABLE public.weekly_reports
      ADD CONSTRAINT weekly_reports_approval_status_check
      CHECK (approval_status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

-- ------------------------------------------------------------
-- 4. 索引：待审批列表 / 项目历史查询
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_weekly_reports_approval_status
  ON public.weekly_reports (approval_status, report_date DESC);

CREATE INDEX IF NOT EXISTS idx_weekly_reports_project_date
  ON public.weekly_reports (project_id, report_date DESC);

-- v20.12.1：审批人精准过滤
CREATE INDEX IF NOT EXISTS idx_weekly_reports_approver_status
  ON public.weekly_reports (approver_id, approval_status, report_date DESC);

-- ------------------------------------------------------------
-- 5. 校验（执行后应返回 4 列）
-- ------------------------------------------------------------
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'weekly_reports'
  AND column_name IN ('approval_status', 'approver_id', 'reject_reason', 'approved_at')
ORDER BY column_name;
