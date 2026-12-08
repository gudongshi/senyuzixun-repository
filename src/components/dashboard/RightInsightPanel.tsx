import { AlertTriangle, ChevronRight, ShieldAlert } from 'lucide-react';
// @ts-ignore - Vite 原生支持 JSON 导入
import mapRaw from '../../mock/mapData.json';
import type { DashboardCeoMetrics, DashboardProject } from './LeftCommandPanel';

interface RiskAlertLike {
  type: 'task' | 'project';
  id: number;
  name: string;
  issue: string;
  level: string;
}

interface OverallRiskLike {
  score: number;
  level: string;
  totalTasks: number;
  highRiskTasks: number;
  totalProjects: number;
  highRiskProjects: number;
}

interface MockRiskItem {
  id: string;
  type: 'project';
  name: string;
  issue: string;
  level: 'high';
  mock: true;
}

type RiskItem = RiskAlertLike | MockRiskItem;

interface RightInsightPanelProps {
  ceoMetrics: DashboardCeoMetrics;
  overallRisk: OverallRiskLike | null;
  projects: DashboardProject[];
  riskAlerts: RiskAlertLike[];
  onAlertClick: (alert: RiskAlertLike) => void;
  onRiskClick: (type: 'task' | 'project', filter: 'high' | 'all') => void;
}

const MAP_RISKS = (mapRaw as any).data
  .filter((item: any) => item.health === '风险')
  .slice(0, 5)
  .map((item: any): MockRiskItem => ({
    id: item.id,
    type: 'project',
    name: item.clientName,
    issue: `${item.contractName} · 健康度 ${item.healthScore}`,
    level: 'high',
    mock: true,
  }));

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function percent(value: number, total: number): number {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

export default function RightInsightPanel({
  ceoMetrics,
  overallRisk,
  projects,
  riskAlerts,
  onAlertClick,
  onRiskClick,
}: RightInsightPanelProps) {
  const total = Math.max(
    1,
    ceoMetrics.totalProjects || overallRisk?.totalProjects || projects.length || 1,
  );
  const healthy = clamp(ceoMetrics.healthyProjects, 0, total);
  const delayed = clamp(ceoMetrics.delayedProjects, 0, Math.max(0, total - healthy));
  const risky = Math.max(0, total - healthy - delayed);

  const healthyPct = percent(healthy, total);
  const delayedPct = percent(delayed, total);
  const riskyPct = Math.max(0, 100 - healthyPct - delayedPct);

  const meaningfulAlerts = riskAlerts.filter((alert) => {
    const issue = String(alert.issue || '');
    return !/(AI 分析暂时不可用|暂无|未知|未评估)/.test(issue);
  });

  const fallbackRisks: RiskItem[] =
    meaningfulAlerts.length > 0
      ? meaningfulAlerts
      : MAP_RISKS.length > 0
        ? MAP_RISKS
        : [
            {
              id: 'mock-generic-risk',
              type: 'project',
              name: '重点项目风险池',
              issue: '当前暂无实时风险明细，请点击查看高风险项目',
              level: 'high',
              mock: true,
            },
          ];

  const visibleRisks = fallbackRisks.slice(0, 8);
  const autoScroll = visibleRisks.length > 4;
  const riskRows = autoScroll ? [...visibleRisks, ...visibleRisks] : visibleRisks;

  const handleRiskItemClick = (item: RiskItem) => {
    if ('mock' in item && item.mock) {
      onRiskClick('project', 'high');
      return;
    }
    onAlertClick(item as RiskAlertLike);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {/* 全盘项目健康度 */}
      <section className="shrink-0 rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2.5 backdrop-blur-sm">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="h-4 w-1 shrink-0 rounded-sm bg-gradient-to-b from-cyan-400 to-blue-600 shadow-[0_0_10px_rgba(0,242,255,0.6)]" />
            <h2 className="truncate text-sm font-semibold text-cyan-300">
              全盘项目健康度 · 加权进度
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onRiskClick('project', 'high')}
            className="flex shrink-0 items-center gap-0.5 rounded-lg border border-red-500/25 px-1.5 py-0.5 text-[9px] text-red-300 transition-colors hover:bg-red-500/10"
          >
            高风险 {overallRisk?.highRiskProjects ?? risky}
            <ChevronRight size={10} />
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div
            className="relative flex size-24 shrink-0 items-center justify-center rounded-full"
            style={{
              background: `conic-gradient(
                #34d399 0% ${healthyPct}%,
                #fbbf24 ${healthyPct}% ${healthyPct + delayedPct}%,
                #fb7185 ${healthyPct + delayedPct}% 100%
              )`,
              filter: 'drop-shadow(0 0 14px rgba(34,211,238,0.18))',
            }}
          >
            <div className="flex size-[74px] flex-col items-center justify-center rounded-full border border-cyan-500/15 bg-slate-950">
              <span className="text-xl font-extrabold leading-none text-cyan-300">
                {ceoMetrics.avgProgress.toFixed(1)}%
              </span>
              <span className="mt-0.5 text-[8px] text-slate-500">加权进度</span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="flex items-center gap-1 text-emerald-300">
                <span className="size-1.5 rounded-full bg-emerald-400" />
                健康
              </span>
              <span className="font-semibold text-emerald-300">
                {healthy} <span className="text-slate-500">/ {total}</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="flex items-center gap-1 text-amber-300">
                <span className="size-1.5 rounded-full bg-amber-400" />
                关注
              </span>
              <span className="font-semibold text-amber-300">
                {delayed} <span className="text-slate-500">/ {total}</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="flex items-center gap-1 text-red-300">
                <span className="size-1.5 rounded-full bg-red-400" />
                风险
              </span>
              <span className="font-semibold text-red-300">
                {risky} <span className="text-slate-500">/ {total}</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-700/30 pt-1 text-[9px] text-slate-500">
              <span>按合同金额加权</span>
              <span className="text-cyan-400/80">实时</span>
            </div>
          </div>
        </div>
      </section>

      {/* 核心风险播报 */}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-red-500/20 bg-gradient-to-br from-red-950/30 via-slate-900/40 to-slate-950/20 p-2.5">
        <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="relative flex size-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-red-500" />
            </span>
            <h2 className="truncate text-sm font-semibold text-red-300">核心风险播报</h2>
          </div>
          <ShieldAlert size={14} className="shrink-0 text-red-400" />
        </div>

        <div className="mb-1.5 grid shrink-0 grid-cols-2 gap-1.5">
          <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-2 py-1">
            <div className="text-[9px] text-red-300/60">高风险项目</div>
            <div className="text-lg font-extrabold leading-none text-red-300">
              {overallRisk?.highRiskProjects ?? risky}
            </div>
          </div>
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2 py-1">
            <div className="text-[9px] text-amber-300/60">高风险任务</div>
            <div className="text-lg font-extrabold leading-none text-amber-300">
              {overallRisk?.highRiskTasks ?? 0}
            </div>
          </div>
        </div>

        <div className={`min-h-0 flex-1 ${autoScroll ? 'overflow-hidden' : 'overflow-auto'}`}>
          <div
            className={autoScroll ? 'auto-scroll-rows' : ''}
            style={autoScroll ? { animationDuration: `${visibleRisks.length * 4}s` } : undefined}
          >
            {riskRows.map((item, index) => (
              <button
                key={`${item.id}-${index}`}
                type="button"
                onClick={() => handleRiskItemClick(item)}
                className="mb-1 flex w-full items-start gap-1.5 rounded-lg border border-transparent px-1.5 py-1 text-left transition-colors hover:border-red-500/20 hover:bg-red-500/5"
              >
                <AlertTriangle size={11} className="mt-0.5 shrink-0 text-red-400" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1">
                    <span className="truncate text-[10px] font-semibold text-red-200">
                      {item.name}
                    </span>
                    <span className="shrink-0 rounded bg-slate-800/80 px-1 py-0.5 text-[8px] text-slate-400">
                      {item.type === 'task' ? '任务' : '项目'}
                    </span>
                    {'mock' in item && item.mock && (
                      <span className="shrink-0 rounded bg-amber-500/10 px-1 py-0.5 text-[8px] text-amber-300/80">
                        Mock
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-[9px] text-slate-400">
                    {item.issue}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onRiskClick('project', 'high')}
          className="mt-1 flex shrink-0 items-center justify-center gap-1 rounded-lg border border-red-500/25 bg-red-500/5 py-1 text-[10px] text-red-300 transition-colors hover:bg-red-500/10"
        >
          查看全部高风险项目
          <ChevronRight size={11} />
        </button>
      </section>
    </div>
  );
}
