-- ============================================================
-- v20.17.1 清理 E2E 遗留测试模板
-- 说明：仅删除名称匹配、已停用（is_active=false）且
--       没有任何审批实例引用的测试模板，不影响正式模板。
-- 执行方式：复制到 Supabase SQL Editor 中执行（执行前可先用 SELECT 核对）。
-- ============================================================

-- 1) 先核对将被删除的记录（可选）
-- SELECT id, name, business_type, is_active, created_at
-- FROM approval_flows
-- WHERE name LIKE '设计器模板%' AND is_active = false
--   AND NOT EXISTS (SELECT 1 FROM approval_requests WHERE flow_id = approval_flows.id);

-- 2) 安全删除
DELETE FROM approval_flows
WHERE name LIKE '设计器模板%' AND is_active = false
  AND NOT EXISTS (SELECT 1 FROM approval_requests WHERE flow_id = approval_flows.id);

-- 3) 可选：补充清理 [E2E] 前缀的遗留停用模板（同样要求无任何审批实例引用）
-- DELETE FROM approval_flows
-- WHERE name LIKE '[E2E] 设计器模板%' AND is_active = false
--   AND NOT EXISTS (SELECT 1 FROM approval_requests WHERE flow_id = approval_flows.id);
