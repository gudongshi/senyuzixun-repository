import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Megaphone, Newspaper } from 'lucide-react';
import {
  TICKER_ITEMS,
  type TickerItem,
  type TickerType,
} from '../../mock/tickerData';

const FEED_REFRESH_INTERVAL = 5 * 60 * 1000;
const FEED_TIMEOUT = 8000;

function isTickerItem(value: unknown): value is TickerItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === 'string' &&
    (item.type === 'risk' || item.type === 'notice' || item.type === 'news') &&
    typeof item.label === 'string' &&
    typeof item.text === 'string' &&
    typeof item.time === 'string'
  );
}

const TYPE_META: Record<
  TickerType,
  {
    labelClass: string;
    textClass: string;
    dotClass: string;
    icon: typeof AlertTriangle;
  }
> = {
  risk: {
    labelClass: 'bg-red-500/20 text-red-300 border-red-500/40',
    textClass: 'text-red-100/90',
    dotClass: 'bg-red-400',
    icon: AlertTriangle,
  },
  notice: {
    labelClass: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
    textClass: 'text-amber-100/90',
    dotClass: 'bg-amber-300',
    icon: Megaphone,
  },
  news: {
    labelClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40',
    textClass: 'text-cyan-100/90',
    dotClass: 'bg-cyan-300',
    icon: Newspaper,
  },
};

interface BottomTickerProps {
  /** 接口不可用时的兜底数据；默认使用本地 Mock */
  items?: TickerItem[];
  /** v20.8.1：点击带业务实体关联的风险预警时下钻详情 */
  onEntityClick?: (item: TickerItem) => void;
}

function TickerEntry({
  item,
  onEntityClick,
}: {
  item: TickerItem;
  onEntityClick?: (item: TickerItem) => void;
}) {
  const meta = TYPE_META[item.type];
  const Icon = meta.icon;
  const isHighRisk = item.type === 'risk' && item.level === 'high';
  // v20.8.2：所有风险预警均可点击；无 entity 关联时由上层兜底响应
  const clickable = item.type === 'risk' && !!onEntityClick;

  const content = (
    <>
      <span
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.labelClass} ${
          isHighRisk ? 'animate-pulse' : ''
        }`}
      >
        <Icon size={10} />
        {item.label}
      </span>
      <span className={`text-[12px] ${meta.textClass}`}>{item.text}</span>
      <span className="text-[10px] text-slate-500">{item.time}</span>
      <span className={`h-3 w-px ${meta.dotClass} opacity-30`} />
    </>
  );

  if (clickable) {
    return (
      <button
        type="button"
        onClick={() => onEntityClick?.(item)}
        data-ticker-risk={item.id}
        data-entity-type={item.entityType}
        data-entity-id={item.entityId}
        aria-label={`查看风险详情：${item.text}`}
        title="点击查看风险详情"
        className="relative z-10 flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap px-5 text-left transition-colors hover:bg-red-500/10 focus-visible:bg-red-500/10 focus-visible:outline-none"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-2 px-5 whitespace-nowrap">
      {content}
    </div>
  );
}

/**
 * 底部通栏跑马灯
 *
 * 数据来源：
 * - 默认请求 GET /api/dashboard/realtime-feed 动态聚合风险 / 公告 / 新闻
 * - 请求失败、超时或返回为空时，降级使用本地 Mock（TICKER_ITEMS）
 *
 * 性能要点：
 * - 纯 CSS keyframes 无限滚动，无 JS 定时器
 * - 内容复制两份，translateX(-50%) 实现无缝衔接
 * - hover 暂停，便于投屏时人工查看
 */
export default function BottomTicker({
  items: fallbackItems = TICKER_ITEMS,
  onEntityClick,
}: BottomTickerProps) {
  const [items, setItems] = useState<TickerItem[]>(fallbackItems);
  const activeRequestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadFeed = async () => {
      activeRequestRef.current?.abort();
      const controller = new AbortController();
      activeRequestRef.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), FEED_TIMEOUT);

      try {
        const resp = await fetch('/api/dashboard/realtime-feed', {
          signal: controller.signal,
          credentials: 'same-origin',
        });
        const result = await resp.json().catch(() => null);

        if (!resp.ok || !result?.success || !Array.isArray(result.data)) return;

        const nextItems = result.data.filter(isTickerItem);
        if (!cancelled && nextItems.length > 0) {
          setItems(nextItems);
        }
      } catch {
        // 保持当前数据（默认 Mock），大屏不因接口异常而空白
      } finally {
        window.clearTimeout(timeout);
      }
    };

    void loadFeed();
    const timer = window.setInterval(loadFeed, FEED_REFRESH_INTERVAL);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      activeRequestRef.current?.abort();
    };
  }, []);

  const loopItems = items.length > 0 ? items : fallbackItems;
  const duration = Math.max(42, loopItems.length * 7);

  return (
    <footer className="relative z-10 flex h-10 w-full max-w-full shrink-0 items-center overflow-hidden border-t border-cyan-500/20 bg-slate-950/90">
      <div className="relative z-10 flex h-full shrink-0 items-center gap-2 border-r border-cyan-500/25 bg-gradient-to-r from-cyan-950/80 to-slate-950/80 px-3 md:px-4">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
        </span>
        <span className="text-[11px] font-bold tracking-[0.18em] text-cyan-300">
          森宇快讯
        </span>
      </div>

      <div className="ticker-mask relative min-w-0 flex-1 overflow-hidden">
        <div
          className="ticker-track flex w-max items-center"
          style={{ animationDuration: `${duration}s` }}
        >
          {[0, 1].map((copy) => (
            <div
              key={copy}
              className="flex items-center"
              aria-hidden={copy === 1}
            >
              {loopItems.map((item) => (
                <TickerEntry
                  key={`${copy}-${item.id}`}
                  item={item}
                  onEntityClick={onEntityClick}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="relative z-10 hidden h-full shrink-0 items-center border-l border-cyan-500/20 bg-slate-950/90 px-3 text-[10px] tracking-widest text-cyan-500/70 md:flex">
        SENYU · 2026
      </div>
    </footer>
  );
}
