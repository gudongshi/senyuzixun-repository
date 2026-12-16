-- ============================================================
-- v20.18.0 审批流分类（两级结构）Phase B-1
-- 1) approval_flows 新增 category 字段 + 白名单约束
-- 2) 旧 5 个模板 category 回填（仅当前为默认 '其他' 时）
-- 3) 分类索引
-- 幂等：可重复执行
-- ============================================================

begin;

-- 1. approval_flows 新增 category 字段
alter table public.approval_flows
  add column if not exists category text not null default '其他';

-- 约束：category 只能是白名单
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'approval_flows_category_check'
  ) then
    alter table public.approval_flows
      add constraint approval_flows_category_check
      check (category in ('行政管理', '人力资源', '项目管理', '采购管理', '财务管理', '其他'));
  end if;
end $$;

-- 2. 旧 5 个模板 category 回填（仅当当前为默认 '其他' 时才回填，避免覆盖用户后改）
update public.approval_flows set category = '采购管理' where business_type = 'reimbursement' and category = '其他';
update public.approval_flows set category = '项目管理' where business_type = 'contract' and category = '其他';
update public.approval_flows set category = '行政管理' where business_type = 'seal' and category = '其他';
update public.approval_flows set category = '人力资源' where business_type = 'leave' and category = '其他';

create index if not exists idx_approval_flows_category
  on public.approval_flows (category, is_active);

NOTIFY pgrst, 'reload schema';

commit;

-- 校验语句（供执行后核对）
-- SELECT id, name, business_type, category, is_active FROM approval_flows ORDER BY id;
