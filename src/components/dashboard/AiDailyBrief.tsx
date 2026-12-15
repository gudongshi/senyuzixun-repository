import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, X } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';

interface DailyBrief {
  content: string;
  generatedAt?: string | null;
}

const HUD_AUTO_HIDE_MS = 15000;
const EXIT_ANIMATION_MS = 300;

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
 * v20.14.4：大屏 HUD 悬浮层 · AI 今日核心态势简报
 * - 固定悬浮在顶部，横跨屏幕，左右各留 1rem 边距，毛玻璃 + 发光边框
 * - 宽屏下采用「图标标题 / 正文 / 时间与操作」横向三段布局，正文最多 3 行
 * - 滑入/滑出动画
 * - 15 秒自动收起，鼠标悬停暂停，离开重新计时
 * - 手动关闭后保留右上角「🤖 AI 简报」胶囊入口
 * - 移动端保持安静，不强制悬浮展示
 */
export default function AiDailyBrief() {
  const [brief, setBrief] = useState<DailyBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  // 退出动画播放期间保留 DOM，动画结束后再卸载
  const [isRendered, setIsRendered] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const isMobile = useMediaQuery('(max-width: 767px)');
  const isMobileRef = useRef(isMobile);
  const isHoveringRef = useRef(false);
  const autoHideTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);
  const hasAutoShownRef = useRef(false);

  useEffect(() => {
    isMobileRef.current = isMobile;
  }, [isMobile]);

  const clearAutoHideTimer = useCallback(() => {
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
  }, []);

  const hideBrief = useCallback(
    (immediate = false) => {
      clearAutoHideTimer();
      if (unmountTimerRef.current !== null) {
        window.clearTimeout(unmountTimerRef.current);
        unmountTimerRef.current = null;
      }

      // 关闭时重置悬停标记，避免 DOM 卸载后 onMouseLeave 未触发导致下次无法倒计时
      isHoveringRef.current = false;
      setIsVisible(false);

      if (immediate) {
        setIsRendered(false);
        setIsLeaving(false);
        return;
      }

      // 先播放滑出动画，再卸载悬浮层
      setIsLeaving(true);
      unmountTimerRef.current = window.setTimeout(() => {
        unmountTimerRef.current = null;
        setIsRendered(false);
        setIsLeaving(false);
      }, EXIT_ANIMATION_MS);
    },
    [clearAutoHideTimer],
  );

  const scheduleAutoHide = useCallback(() => {
    clearAutoHideTimer();
    if (isMobileRef.current || isHoveringRef.current) return;

    autoHideTimerRef.current = window.setTimeout(() => {
      autoHideTimerRef.current = null;
      hideBrief();
    }, HUD_AUTO_HIDE_MS);
  }, [clearAutoHideTimer, hideBrief]);

  const pauseAutoHideTimer = useCallback(() => {
    isHoveringRef.current = true;
    clearAutoHideTimer();
  }, [clearAutoHideTimer]);

  const resumeAutoHideTimer = useCallback(() => {
    isHoveringRef.current = false;
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const showBrief = useCallback(() => {
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    setIsLeaving(false);
    setIsRendered(true);
    setIsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const loadBrief = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const resp = await fetch('/api/dashboard/daily-brief', { signal });
        const json = await resp.json();
        if (resp.ok && json.success && json.data?.content) {
          setBrief({
            content: String(json.data.content),
            generatedAt: json.data.generatedAt || null,
          });

          // 大屏刚加载且拿到简报内容 → 自动悬浮展示
          if (!hasAutoShownRef.current && !isMobileRef.current) {
            hasAutoShownRef.current = true;
            showBrief();
          }
        } else {
          setBrief(null);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setBrief(null);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [showBrief],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadBrief(controller.signal);
    return () => {
      controller.abort();
      clearAutoHideTimer();
      if (unmountTimerRef.current !== null) {
        window.clearTimeout(unmountTimerRef.current);
        unmountTimerRef.current = null;
      }
    };
  }, [loadBrief, clearAutoHideTimer]);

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
        hasAutoShownRef.current = true;
        // 生成完毕重新滑出展示，并重新开始 15 秒倒计时
        showBrief();
      }
      toast.success('今日核心态势简报已更新');
    } catch (err: any) {
      toast.error(err?.message || '简报生成失败');
    } finally {
      setGenerating(false);
    }
  };

  // 移动端 / 极简看板保持安静，不强制悬浮展示
  if (isMobile) return null;

  const content = brief?.content || '';
  const generatedAtText = formatGeneratedAt(brief?.generatedAt);

  return (
    <>
      {isRendered && (
        <div
          data-testid="ai-daily-brief-layer"
          className="pointer-events-none fixed left-4 right-4 top-20 z-50"
        >
          <div
            data-testid="ai-daily-brief"
            onMouseEnter={pauseAutoHideTimer}
            onMouseLeave={resumeAutoHideTimer}
            className={`pointer-events-auto relative overflow-hidden rounded-2xl border border-cyan-400/40 bg-slate-950/70 px-4 py-3 shadow-[0_0_35px_rgba(34,211,238,0.28)] backdrop-blur-xl ${
              isLeaving ? 'animate-ai-brief-out' : 'animate-ai-brief-in'
            }`}
          >
            {/* 微光背景 */}
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(34,211,238,0.20),transparent_58%)]" />
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent" />

            <div className="relative flex flex-col gap-3 md:flex-row md:items-center md:gap-4">
              {/* 左侧：图标 + 标题 */}
              <div className="flex shrink-0 items-center gap-2">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-xl shadow-[0_0_16px_rgba(34,211,238,0.38)]">
                  🤖
                </span>
                <p className="whitespace-nowrap text-[11px] font-semibold tracking-wide text-cyan-300">
                  AI 今日核心态势简报
                </p>
              </div>

              {/* 中间：简报正文，宽屏最多 3 行，超长悬停查看全文 */}
              <p
                title={content || undefined}
                className={`min-w-0 text-xs leading-relaxed md:flex-1 md:text-sm md:line-clamp-3 ${
                  content ? 'text-slate-100' : 'text-slate-400'
                }`}
              >
                {loading
                  ? '正在加载今日简报...'
                  : content ||
                    'AI 正在分析集团数据，请稍候或点击重新生成'}
              </p>

              {/* 右侧：生成时间 + 重新生成 + 关闭 */}
              <div className="flex shrink-0 items-center gap-2 md:justify-end">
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
                <button
                  type="button"
                  data-testid="ai-daily-brief-close"
                  onClick={() => hideBrief()}
                  aria-label="关闭 AI 简报"
                  title="关闭"
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 收起后的迷你胶囊入口 */}
      {!loading && !isVisible && !isLeaving && (
        <button
          type="button"
          data-testid="ai-daily-brief-capsule"
          onClick={showBrief}
          title="展开 AI 每日简报"
          className="fixed right-4 top-20 z-40 inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-cyan-200 shadow-[0_0_18px_rgba(34,211,238,0.25)] backdrop-blur-xl transition-all hover:border-cyan-300/70 hover:bg-slate-900/90 md:right-6"
        >
          <span className="text-sm">🤖</span>
          AI 简报
        </button>
      )}
    </>
  );
}
