-- ============================================================
-- v20.12.3 周报新增「已退回（returned）」审批状态
-- 在 Supabase SQL Editor 中执行（建议先备份 weekly_reports）
-- ============================================================

-- ------------------------------------------------------------
-- 1. 扩展审批状态约束：pending / approved / rejected / returned
--    v20.12.0 的约束只允许前三种，不更新会导致退回操作 23514 报错
-- ------------------------------------------------------------
ALTER TABLE public.weekly_reports
  DROP CONSTRAINT IF EXISTS weekly_reports_approval_status_check;

ALTER TABLE public.weekly_reports
  ADD CONSTRAINT weekly_reports_approval_status_check
  CHECK (
    approval_status IS NULL
    OR approval_status IN ('pending', 'approved', 'rejected', 'returned')
  );

-- ------------------------------------------------------------
-- 2. 返回页 / 我的周报按状态筛选用到的索引（已存在则跳过）
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_weekly_reports_approver_status
  ON public.weekly_reports (approver_id, approval_status, report_date DESC);

-- ------------------------------------------------------------
-- 3. 校验：约束定义应包含 returned
-- ------------------------------------------------------------
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.weekly_reports'::regclass
  AND conname = 'weekly_reports_approval_status_check';

-- 可选：查看当前各审批状态数量
SELECT approval_status, COUNT(*) AS count
FROM public.weekly_reports
GROUP BY approval_status
ORDER BY approval_status;
