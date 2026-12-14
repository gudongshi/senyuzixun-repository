import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

interface DailyBrief {
  content: string;
  generatedAt?: string | null;
}

function formatGeneratedAt(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * v20.14.0：大屏顶部 AI 今日核心态势简报横幅
 * - 自动读取 system_config.daily_brief
 * - 支持手动触发重新生成
 */
export default function AiDailyBrief() {
  const [brief, setBrief] = useState<DailyBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const loadBrief = useCallback(async (signal?: AbortSignal) => {
    try {
      const resp = await fetch('/api/dashboard/daily-brief', { signal });
      const json = await resp.json();
      if (resp.ok && json.success && json.data?.content) {
        setBrief({
          content: String(json.data.content),
          generatedAt: json.data.generatedAt || null,
        });
      } else {
        setBrief(null);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setBrief(null);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadBrief(controller.signal);
    return () => controller.abort();
  }, [loadBrief]);

  const handleRegenerate = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      const resp = await fetch('/api/dashboard/generate-brief-now', {
        method: 'POST',
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || '简报生成失败');
      }
      const content = String(json.data?.content || '').trim();
      if (content) {
        setBrief({
          content,
          generatedAt: json.data?.generatedAt || new Date().toISOString(),
        });
      }
      toast.success('今日核心态势简报已更新');
    } catch (err: any) {
      toast.error(err?.message || '简报生成失败');
    } finally {
      setGenerating(false);
    }
  };

  const content = brief?.content || '';
  const generatedAtText = formatGeneratedAt(brief?.generatedAt);

  return (
    <div
      data-testid="ai-daily-brief"
      className="relative mx-2 mt-2 overflow-hidden rounded-xl border border-cyan-400/30 bg-gradient-to-r from-slate-950 via-slate-900 to-blue-950 px-3 py-2.5 shadow-[0_0_24px_rgba(34,211,238,0.12)] md:mx-3 md:mt-3"
    >
      {/* 微光背景 */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(34,211,238,0.18),transparent_55%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />

      <div className="relative flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
        <div className="flex shrink-0 items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/10 text-lg shadow-[0_0_14px_rgba(34,211,238,0.35)]">
            🤖
          </span>
          <span className="whitespace-nowrap text-[11px] font-semibold tracking-wide text-cyan-300">
            AI 今日核心态势简报
          </span>
        </div>

        <p
          className={`min-w-0 flex-1 whitespace-pre-wrap text-xs leading-relaxed md:text-sm ${
            content ? 'text-slate-100' : 'text-slate-400'
          }`}
        >
          {loading
            ? '正在加载今日简报...'
            : content ||
              'AI 正在分析集团数据，请稍候或点击重新生成'}
        </p>

        <div className="flex shrink-0 items-center gap-2 self-end md:self-center">
          {generatedAtText && (
            <span
              data-testid="ai-daily-brief-time"
              className="whitespace-nowrap text-[10px] text-slate-500"
            >
              生成时间：{generatedAtText}
            </span>
          )}
          <button
            type="button"
            data-testid="ai-daily-brief-regenerate"
            onClick={handleRegenerate}
            disabled={generating}
            title="重新生成 AI 每日简报"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {generating && <Loader2 className="size-3 animate-spin" />}
            {generating ? '生成中...' : '✨ 重新生成'}
          </button>
        </div>
      </div>
    </div>
  );
}
