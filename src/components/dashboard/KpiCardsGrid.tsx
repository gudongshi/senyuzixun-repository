import type { DashboardKpi } from './types';

/**
 * v20.28.0：大屏左栏顶部全局 KPI 卡（2×2 紧凑栅格，窄屏 4 列 1 行）
 * 数据直接复用 Dashboard.tsx 已拉取的 kpis（ongoing / newTasks / risk / load）。
 */

const KPI_TRENDS: Record<string, number[]> = {
  ongoing: [12, 14, 13, 16, 15, 18, 17, 20, 22, 21, 24, 24],
  newTasks: [80, 96, 90, 110, 124, 118, 136, 148, 152, 150, 154, 156],
  risk: [42, 39, 36, 34, 31, 29, 28, 26, 25, 24, 24, 23],
  load: [62, 66, 64, 70, 72, 71, 75, 74, 76, 77, 77, 78],
};

const KPI_META: Record<
  string,
  { color: string; glow: string; testKey: string; unit: string }
> = {
  ongoing: {
    color: '#22d3ee',
    glow: 'rgba(34,211,238,0.45)',
    testKey: 'ongoing',
    unit: '个',
  },
  newTasks: {
    color: '#34d399',
    glow: 'rgba(52,211,153,0.45)',
    testKey: 'new-tasks',
    unit: '项',
  },
  risk: {
    color: '#fbbf24',
    glow: 'rgba(251,191,36,0.45)',
    testKey: 'risk',
    unit: '分',
  },
  load: {
    color: '#a78bfa',
    glow: 'rgba(167,139,250,0.45)',
    testKey: 'load',
    unit: '',
  },
};

const KPI_ORDER = ['ongoing', 'newTasks', 'risk', 'load'] as const;

function KpiSparkline({ points, color }: { points: number[]; color: string }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const coords = points.map(
    (p, i) =>
      `${(i / (points.length - 1)) * 100},${26 - ((p - min) / span) * 20}`,
  );
  return (
    <svg
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      className="relative mt-0.5 block h-2.5 w-full"
      aria-hidden="true"
    >
      <polygon points={`0,30 ${coords.join(' ')} 100,30`} fill={color} opacity="0.12" />
      <polyline
        points={coords.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface KpiCardsGridProps {
  kpis: DashboardKpi[];
}

export default function KpiCardsGrid({ kpis }: KpiCardsGridProps) {
  const byKey = new Map(kpis.map((kpi) => [kpi.key, kpi]));

  return (
    <section
      data-testid="dashboard-kpi-grid"
      aria-label="全局核心指标"
      className="shrink-0 rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2 backdrop-blur-sm"
    >
      <div className="grid grid-cols-4 gap-1.5 lg:grid-cols-2">
        {KPI_ORDER.map((key) => {
          const kpi = byKey.get(key);
          if (!kpi) return null;
          const meta = KPI_META[key];
          const trend = KPI_TRENDS[key];
          return (
            <div
              key={key}
              data-testid={`kpi-card-${meta.testKey}`}
              className="relative min-w-0 overflow-hidden rounded-xl border border-cyan-500/10 bg-gradient-to-b from-slate-900/70 to-slate-950/20 px-2 py-1"
            >
              <div
                className="pointer-events-none absolute -right-3 -top-3 size-10 rounded-full opacity-20 blur-xl"
                style={{ background: meta.color }}
              />
              <div
                className="relative truncate text-[10px] leading-3 text-slate-400"
                title={kpi.label}
              >
                {kpi.label}
              </div>
              <div className="relative mt-0.5 flex items-baseline gap-0.5 leading-none">
                <span
                  className="text-lg font-extrabold leading-none tracking-tight"
                  style={{ color: meta.color, textShadow: `0 0 14px ${meta.glow}` }}
                >
                  {kpi.value}
                </span>
                {meta.unit && (
                  <span className="text-[9px] text-slate-500">{meta.unit}</span>
                )}
              </div>
              <KpiSparkline points={trend} color={meta.color} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
