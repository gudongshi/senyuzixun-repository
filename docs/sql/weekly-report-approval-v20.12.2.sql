-- ============================================================
-- v20.12.2 周报多级自定义审批链
-- 在 Supabase SQL Editor 中执行（建议先备份 weekly_reports）
-- ============================================================

-- ------------------------------------------------------------
-- 1. 新增 approval_chain JSONB
--    节点结构：[{ "id": "1", "name": "张三", "status": "pending" }, ...]
--    status 取值：pending / approved / rejected
-- ------------------------------------------------------------
ALTER TABLE public.weekly_reports
  ADD COLUMN IF NOT EXISTS approval_chain JSONB NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.weekly_reports.approval_chain IS
  'v20.12.2 多级审批链：按顺序存储审批人及节点状态；approver_id 始终指向当前待审批人';

-- ------------------------------------------------------------
-- 2. 历史数据回填：把原来的单级 approver_id 包装成一条审批链
--    （已通过/已驳回记录保留各自最终状态，便于「我的周报」展示）
-- ------------------------------------------------------------
UPDATE public.weekly_reports AS wr
SET approval_chain = jsonb_build_array(
  jsonb_build_object(
    'id', wr.approver_id,
    'name', COALESCE(u.name, ''),
    'status', CASE
      WHEN wr.approval_status = 'approved' THEN 'approved'
      WHEN wr.approval_status = 'rejected' THEN 'rejected'
      ELSE 'pending'
    END,
    'actedAt', wr.approved_at
  )
)
FROM public.sys_users AS u
WHERE wr.approver_id IS NOT NULL
  AND wr.approver_id = u.id::text
  AND (wr.approval_chain IS NULL OR wr.approval_chain = '[]'::jsonb);

-- 审批人已不在 sys_users 中的历史记录，用空姓名兜底
UPDATE public.weekly_reports AS wr
SET approval_chain = jsonb_build_array(
  jsonb_build_object(
    'id', wr.approver_id,
    'name', '',
    'status', CASE
      WHEN wr.approval_status = 'approved' THEN 'approved'
      WHEN wr.approval_status = 'rejected' THEN 'rejected'
      ELSE 'pending'
    END,
    'actedAt', wr.approved_at
  )
)
WHERE wr.approver_id IS NOT NULL
  AND (wr.approval_chain IS NULL OR wr.approval_chain = '[]'::jsonb);

-- ------------------------------------------------------------
-- 3. 索引：审批链包含查询 / 当前审批人待办查询
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_weekly_reports_approval_chain
  ON public.weekly_reports USING GIN (approval_chain);

CREATE INDEX IF NOT EXISTS idx_weekly_reports_approver_status
  ON public.weekly_reports (approver_id, approval_status, report_date DESC);

-- ------------------------------------------------------------
-- 4. 校验（执行后应返回 approval_chain 列 + 若干已回填记录）
-- ------------------------------------------------------------
SELECT column_name, data_type, column_default, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'weekly_reports'
  AND column_name = 'approval_chain';

SELECT id, approval_status, approver_id, approval_chain
FROM public.weekly_reports
WHERE approver_id IS NOT NULL
ORDER BY id DESC
LIMIT 10;
