-- ============================================================
-- v20.14.0 AI 今日核心态势简报
-- 不新建表，仅初始化 system_config.daily_brief 记录（可选）
-- 在 Supabase SQL Editor 中执行
-- ============================================================

-- 1. 初始化 daily_brief（已存在则不覆盖）
--    value 结构：{ "content": "简报正文", "generatedAt": "时间戳" }
INSERT INTO public.system_config (key, value, updated_at)
VALUES (
  'daily_brief',
  '{"content":"","generatedAt":null}'::jsonb,
  NOW()
)
ON CONFLICT (key) DO NOTHING;

-- 2. 校验
SELECT id, key, value, updated_at
FROM public.system_config
WHERE key = 'daily_brief';
