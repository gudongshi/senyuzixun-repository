import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
// @ts-ignore - Vite 原生支持 JSON 导入
import mapRaw from '../../mock/mapData.json';
import type {
  DashboardCeoMetrics,
  DashboardPagination,
  DashboardProject,
  OverallRiskLike,
} from './types';

const MAP_DATA = mapRaw as unknown as {
  count: number;
  amountTotalWan: number;
  data: Array<{
    id: string;
    clientName: string;
    contractName: string;
    contractAmountWan: number;
    district: string;
    projectStatus: string;
    health: '健康' | '关注' | '风险';
  }>;
};

const HEALTH_COLORS: Record<string, string> = {
  健康: '#34d399',
  关注: '#fbbf24',
  风险: '#fb7185',
};

function formatWan(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return '0';
  if (Math.abs(amount) >= 1e8) return `${(amount / 1e8).toFixed(2)}亿`;
  return `${Math.round(amount / 1e4).toLocaleString('zh-CN')}万`;
}

function statusDot(status?: string | null): string {
  if (status === '进行中') return 'bg-emerald-400';
  if (status === '已结项') return 'bg-cyan-400';
  if (status === '暂停') return 'bg-amber-400';
  return 'bg-slate-500';
}

/* ============================================================
   项目模式 · 左侧上半：项目总表
   ============================================================ */
interface ProjectTablePanelProps {
  projects: DashboardProject[];
  projectsLoading: boolean;
  projectsError: string | null;
  pagination: DashboardPagination;
  onProjectClick: (project: DashboardProject) => void;
  onRefreshProjects: () => void;
  onProjectPageChange: (page: number) => void;
}

export function ProjectTablePanel({
  projects,
  projectsLoading,
  projectsError,
  pagination,
  onProjectClick,
  onRefreshProjects,
  onProjectPageChange,
}: ProjectTablePanelProps) {
  const autoScroll = !projectsLoading && projects.length > 5;
  const tableRows = autoScroll ? [...projects, ...projects] : projects;

  return (
    <section
      data-testid="dashboard-project-table"
      className="flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2.5 backdrop-blur-sm"
    >
      <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-3.5 w-1 shrink-0 rounded-sm bg-gradient-to-b from-blue-600 to-cyan-300 shadow-[0_0_8px_rgba(0,242,255,0.6)]" />
          <h2 className="truncate text-sm font-semibold text-cyan-300">项目总表</h2>
          <span className="text-[9px] text-slate-500">{pagination.total} 个</span>
        </div>
        <button
          type="button"
          onClick={onRefreshProjects}
          disabled={projectsLoading}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-cyan-500/25 px-1.5 py-0.5 text-[10px] text-cyan-400 transition-colors hover:bg-cyan-500/10 disabled:opacity-50"
        >
          <RefreshCw size={10} className={projectsLoading ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>

      {projectsLoading ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-cyan-400" />
          <span className="ml-2 text-xs text-slate-400">加载中...</span>
        </div>
      ) : projects.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-slate-500">
          {projectsError || pagination.total > 0 ? (
            <>
              <AlertTriangle className="mb-1.5 size-6 text-amber-500" />
              <p className="px-3 text-center text-[11px] text-amber-400/90">
                {projectsError || `接口返回共 ${pagination.total} 个项目，但明细为空`}
              </p>
              <button
                type="button"
                onClick={onRefreshProjects}
                className="mt-2 rounded-lg border border-cyan-500/30 px-2 py-0.5 text-[10px] text-cyan-400 hover:bg-cyan-500/10"
              >
                重新加载
              </button>
            </>
          ) : (
            <>
              <Building2 className="mb-1.5 size-6 text-slate-600" />
              <p className="text-xs">暂无项目数据</p>
            </>
          )}
        </div>
      ) : (
        <>
          <div className={`min-h-0 flex-1 ${autoScroll ? 'overflow-hidden' : 'overflow-auto'}`}>
            <table className="w-full table-fixed text-xs">
              <thead className="sticky top-0 z-10 bg-slate-950/90 backdrop-blur">
                <tr className="border-b border-cyan-500/10 text-[10px] text-slate-400">
                  <th className="w-[50%] py-1.5 pr-1.5 text-left font-medium">项目名称</th>
                  <th className="w-[22%] px-1 py-1.5 text-left font-medium">负责人</th>
                  <th className="w-[28%] py-1.5 pl-1 text-left font-medium">进度</th>
                </tr>
              </thead>
              <tbody
                className={autoScroll ? 'auto-scroll-rows' : ''}
                style={autoScroll ? { animationDuration: `${projects.length * 3}s` } : undefined}
              >
                {tableRows.map((project, index) => (
                  <tr
                    key={`${project.id}-${index}`}
                    data-project-id={project.id}
                    tabIndex={0}
                    aria-label={`查看项目详情：${project.projectName || '未命名项目'}`}
                    title="点击查看项目详情"
                    onClick={() => onProjectClick(project)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onProjectClick(project);
                      }
                    }}
                    className="cursor-pointer border-b border-slate-700/20 transition-colors hover:bg-cyan-500/5 focus-visible:bg-cyan-500/10 focus-visible:outline-none"
                  >
                    <td className="py-1.5 pr-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className={`size-1.5 shrink-0 rounded-full ${statusDot(project.projectStatus)}`} />
                        <span
                          className="truncate text-[11px] text-slate-200"
                          title={project.projectName || ''}
                        >
                          {project.projectName || '-'}
                        </span>
                      </span>
                    </td>
                    <td className="px-1 py-1.5">
                      <span
                        className="block truncate text-[10px] text-slate-400"
                        title={project.projectLeader || ''}
                      >
                        {project.projectLeader || '-'}
                      </span>
                    </td>
                    <td className="py-1.5 pl-1">
                      <div className="flex items-center gap-1">
                        <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-600/50">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-600 shadow-[0_0_8px_rgba(0,242,255,0.5)]"
                            style={{ width: `${project.currentProgress ?? 0}%` }}
                          />
                        </div>
                        <span className="w-7 shrink-0 text-right text-[10px] text-cyan-400">
                          {project.currentProgress ?? 0}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-1.5 flex shrink-0 items-center justify-between border-t border-blue-900/20 pt-1.5">
            <span className="text-[10px] text-slate-500">共 {pagination.total} 个项目</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onProjectPageChange(pagination.page - 1)}
                disabled={pagination.page <= 1}
                className="rounded border border-slate-600/50 p-0.5 text-slate-400 transition-colors hover:border-cyan-500/50 hover:text-cyan-400 disabled:cursor-not-allowed disabled:opacity-30"
                aria-label="上一页"
              >
                <ChevronLeft size={13} />
              </button>
              <span className="text-[10px] text-slate-400">
                {pagination.page} / {pagination.totalPages || 1}
              </span>
              <button
                type="button"
                onClick={() => onProjectPageChange(pagination.page + 1)}
                disabled={pagination.page >= pagination.totalPages}
                className="rounded border border-slate-600/50 p-0.5 text-slate-400 transition-colors hover:border-cyan-500/50 hover:text-cyan-400 disabled:cursor-not-allowed disabled:opacity-30"
                aria-label="下一页"
              >
                <ChevronRight size={13} />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/* ============================================================
   项目模式 · 左侧下半：合同全景滚动表（/api/dashboard/contracts-panorama）
   ============================================================ */
type PanoramaHealth = '健康' | '关注' | '风险';

interface ContractPanoramaRow {
  id: string | number;
  clientName: string;
  contractName: string;
  contractAmountWan: number;
  district: string;
  projectStatus: string;
  health: PanoramaHealth;
}

interface ContractPanoramaMeta {
  count: number;
  amountTotalWan: number;
  year: number | null;
  isFallback: boolean;
}

const FALLBACK_PANORAMA_ROWS: ContractPanoramaRow[] = MAP_DATA.data.map((item) => ({
  id: item.id,
  clientName: item.clientName,
  contractName: item.contractName,
  contractAmountWan: item.contractAmountWan,
  district: item.district,
  projectStatus: item.projectStatus,
  health: item.health,
}));

function isPanoramaHealth(value: unknown): value is PanoramaHealth {
  return value === '健康' || value === '关注' || value === '风险';
}

export function ContractPanoramaPanel() {
  const [rows, setRows] = useState<ContractPanoramaRow[]>(FALLBACK_PANORAMA_ROWS);
  const [meta, setMeta] = useState<ContractPanoramaMeta>({
    count: MAP_DATA.count,
    amountTotalWan: MAP_DATA.amountTotalWan,
    year: 2026,
    isFallback: true,
  });

  useEffect(() => {
    let cancelled = false;

    const loadPanorama = async () => {
      try {
        const resp = await fetch('/api/dashboard/contracts-panorama?year=2026');
        const result = await resp.json().catch(() => null);

        if (!resp.ok || !result?.success || !Array.isArray(result.data)) return;

        const nextRows: ContractPanoramaRow[] = result.data
          .map((row: any) => ({
            id: row.id,
            clientName: String(row.clientName || '未填写甲方'),
            contractName: String(row.contractName || ''),
            contractAmountWan: Number(row.contractAmountWan) || 0,
            district: String(row.district || '未标注区域'),
            projectStatus: String(row.projectStatus || '状态未知'),
            health: isPanoramaHealth(row.health) ? row.health : '关注',
          }))
          .filter((row: ContractPanoramaRow) => row.contractName);

        if (cancelled || nextRows.length === 0) return;

        const amountTotalWan = Number(result.meta?.amountTotalWan);
        setRows(nextRows);
        setMeta({
          count: Number(result.meta?.count) || nextRows.length,
          amountTotalWan: Number.isFinite(amountTotalWan)
            ? amountTotalWan
            : nextRows.reduce((sum, row) => sum + row.contractAmountWan, 0),
          year: result.meta?.year ?? null,
          isFallback: false,
        });
      } catch {
        // 接口异常时保留 mapData 兜底数据，投屏不空白
      }
    };

    void loadPanorama();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      data-testid="dashboard-contract-panorama"
      className="flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2.5 backdrop-blur-sm"
    >
      <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-3.5 w-1 shrink-0 rounded-sm bg-gradient-to-b from-violet-500 to-cyan-300 shadow-[0_0_8px_rgba(167,139,250,0.6)]" />
          <h2 className="truncate text-sm font-semibold text-cyan-300">合同全景滚动表</h2>
        </div>
        <span
          className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[8px] ${
            meta.isFallback
              ? 'border-amber-500/20 bg-amber-500/10 text-amber-300'
              : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {meta.isFallback ? '兜底' : '实时'} · {meta.count} 条
        </span>
      </div>

      <div className="mb-1 flex shrink-0 items-center justify-between text-[9px] text-slate-500">
        <span>
          {meta.year ? `${meta.year} 合同 · 按金额排序` : '合同金额 TOP20 · 按金额排序'}
        </span>
        <span className="text-amber-300/80">¥{formatWan(meta.amountTotalWan * 10000)}</span>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <table className="w-full table-fixed text-[10px]">
          <thead className="sticky top-0 z-10 bg-slate-950/90 backdrop-blur">
            <tr className="border-b border-cyan-500/10 text-[9px] text-slate-400">
              <th className="w-[42%] py-1 pr-1 text-left font-medium">客户 / 合同</th>
              <th className="w-[22%] px-1 py-1 text-right font-medium">金额</th>
              <th className="w-[18%] px-1 py-1 text-left font-medium">区域</th>
              <th className="w-[18%] py-1 pl-1 text-left font-medium">状态</th>
            </tr>
          </thead>
          <tbody
            className="auto-scroll-rows"
            style={{ animationDuration: `${Math.max(rows.length, 1) * 2.2}s` }}
          >
            {[...rows, ...rows].map((item, index) => (
              <tr
                key={`${item.id}-${index}`}
                className="border-b border-slate-700/15"
              >
                <td className="py-1 pr-1">
                  <span className="block truncate text-slate-200" title={item.clientName}>
                    {item.clientName}
                  </span>
                  <span className="block truncate text-[8px] text-slate-500" title={item.contractName}>
                    {item.contractName}
                  </span>
                </td>
                <td className="px-1 py-1 text-right font-semibold text-amber-300/90">
                  {item.contractAmountWan}万
                </td>
                <td className="px-1 py-1">
                  <span className="block truncate text-slate-400">{item.district}</span>
                </td>
                <td className="py-1 pl-1">
                  <span className="flex items-center gap-1">
                    <span
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ background: HEALTH_COLORS[item.health] }}
                    />
                    <span className="truncate text-slate-400">{item.projectStatus}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ============================================================
   项目模式 · 右侧上半：CEO 驾驶舱 / 整体资金盘
   ============================================================ */
interface ProjectFundsPanelProps {
  ceoMetrics: DashboardCeoMetrics;
  analysisWarnings: string[];
  analysisWarningProjectCount: number;
}

export function ProjectFundsPanel({
  ceoMetrics,
  analysisWarnings,
  analysisWarningProjectCount,
}: ProjectFundsPanelProps) {
  return (
    <section
      data-testid="dashboard-project-funds"
      className="flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-900/20 via-slate-900/45 to-slate-950/20 p-3"
    >
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-3.5 w-1 shrink-0 rounded-sm bg-gradient-to-b from-emerald-400 to-cyan-300 shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
          <h2 className="truncate text-sm font-semibold text-cyan-300">CEO 驾驶舱</h2>
          <span className="hidden truncate text-[9px] text-emerald-300/70 2xl:inline">
            整体资金盘 · 预估利润
          </span>
          {ceoMetrics.isMock && (
            <span className="shrink-0 rounded-full border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[8px] text-amber-300">
              演示
            </span>
          )}
        </div>
        <TrendingUp size={14} className="shrink-0 text-emerald-400" />
      </div>

      <div className="mt-2 flex shrink-0 items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-2xl font-extrabold leading-none text-emerald-300 glow-emerald 2xl:text-4xl">
            ¥{formatWan(ceoMetrics.profitAmount)}
          </div>
          <div className="mt-1 text-[10px] text-slate-400">
            利润率{' '}
            <span className="text-sm font-bold text-emerald-300">
              {ceoMetrics.profitRate.toFixed(1)}%
            </span>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[9px] text-slate-500">资金回笼率 · 现金流</div>
          <div className="text-xl font-extrabold text-amber-300 2xl:text-2xl">
            {ceoMetrics.collectionRate.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="mt-2 shrink-0 space-y-1.5">
        <div>
          <div className="mb-0.5 flex justify-between text-[9px] text-slate-500">
            <span>利润率</span>
            <span className="text-emerald-300/70">目标利润率</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-700/60">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-blue-500 shadow-[0_0_12px_rgba(52,211,153,0.5)]"
              style={{ width: `${Math.min(100, Math.max(0, ceoMetrics.profitRate))}%` }}
            />
          </div>
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-[9px] text-slate-500">
            <span>回款率</span>
            <span className="text-amber-300">{ceoMetrics.collectionRate.toFixed(1)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-700/60">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 shadow-[0_0_12px_rgba(251,191,36,0.5)]"
              style={{ width: `${Math.min(100, Math.max(0, ceoMetrics.collectionRate))}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-auto grid shrink-0 grid-cols-2 gap-1.5 pt-2 text-[10px]">
        <div className="rounded-lg border border-emerald-500/15 bg-slate-950/40 px-2 py-1">
          <div className="text-[8px] text-slate-500">合同额</div>
          <div className="font-semibold text-slate-200">{formatWan(ceoMetrics.contractAmount)}</div>
        </div>
        <div className="rounded-lg border border-cyan-500/15 bg-slate-950/40 px-2 py-1">
          <div className="text-[8px] text-slate-500">目标成本</div>
          <div className="font-semibold text-slate-200">{formatWan(ceoMetrics.targetCost)}</div>
        </div>
        <div className="rounded-lg border border-amber-500/15 bg-slate-950/40 px-2 py-1">
          <div className="text-[8px] text-slate-500">已回款</div>
          <div className="font-semibold text-amber-300">{formatWan(ceoMetrics.receivedAmount)}</div>
        </div>
        <div className="rounded-lg border border-red-500/15 bg-slate-950/40 px-2 py-1">
          <div className="text-[8px] text-slate-500">未回款</div>
          <div className="font-semibold text-red-300/90">{formatWan(ceoMetrics.unreceivedAmount)}</div>
        </div>
      </div>

      {analysisWarnings.length > 0 && (
        <div className="mt-2 flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-1.5 py-1 text-[9px] text-amber-300">
          <AlertTriangle size={10} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{analysisWarnings[0]}</span>
          {analysisWarningProjectCount > 1 && (
            <span className="shrink-0 text-amber-400/70">
              涉及 {analysisWarningProjectCount} 个项目
            </span>
          )}
        </div>
      )}
    </section>
  );
}

/* ============================================================
   项目模式 · 右侧下半：全盘项目健康度
   ============================================================ */
interface ProjectHealthPanelProps {
  ceoMetrics: DashboardCeoMetrics;
  overallRisk: OverallRiskLike | null;
  projects: DashboardProject[];
  onRiskClick: (type: 'task' | 'project', filter: 'high' | 'all') => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ProjectHealthPanel({
  ceoMetrics,
  overallRisk,
  projects,
  onRiskClick,
}: ProjectHealthPanelProps) {
  const total = Math.max(
    1,
    ceoMetrics.totalProjects || overallRisk?.totalProjects || projects.length || 1,
  );
  const healthy = clamp(ceoMetrics.healthyProjects, 0, total);
  const delayed = clamp(ceoMetrics.delayedProjects, 0, Math.max(0, total - healthy));
  const risky = Math.max(0, total - healthy - delayed);
  const healthyPct = Math.round((healthy / total) * 100);
  const delayedPct = Math.round((delayed / total) * 100);

  const lowProgressProjects = [...projects]
    .sort((a, b) => (a.currentProgress ?? 0) - (b.currentProgress ?? 0))
    .slice(0, 4);

  return (
    <section
      data-testid="dashboard-project-health"
      className="flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-3 backdrop-blur-sm"
    >
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-3.5 w-1 shrink-0 rounded-sm bg-gradient-to-b from-cyan-400 to-blue-600 shadow-[0_0_8px_rgba(0,242,255,0.6)]" />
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

      <div className="flex shrink-0 items-center gap-3">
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

      <div className="mt-2 min-h-0 flex-1 border-t border-slate-700/25 pt-2">
        <div className="mb-1 flex items-center justify-between text-[9px] text-slate-500">
          <span>进度靠后项目</span>
          <ShieldAlert size={10} className="text-amber-400/70" />
        </div>
        <div className="space-y-1">
          {lowProgressProjects.length > 0 ? (
            lowProgressProjects.map((project) => (
              <div key={project.id} className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[10px] text-slate-300">
                  {project.projectName || '未命名项目'}
                </span>
                <div className="h-1 w-14 overflow-hidden rounded-full bg-slate-700/60">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-600"
                    style={{ width: `${project.currentProgress ?? 0}%` }}
                  />
                </div>
                <span className="w-7 shrink-0 text-right text-[9px] text-cyan-400">
                  {project.currentProgress ?? 0}%
                </span>
              </div>
            ))
          ) : (
            <div className="py-2 text-center text-[10px] text-slate-500">暂无项目数据</div>
          )}
        </div>
      </div>
    </section>
  );
}
