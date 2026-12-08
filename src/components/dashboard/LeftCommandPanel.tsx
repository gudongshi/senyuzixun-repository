import {
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  TrendingUp,
  Video,
  Wallet,
} from 'lucide-react';

export interface DashboardKpi {
  label: string;
  value: string | number;
  key: string;
}

export interface DashboardProject {
  id: number;
  projectName: string | null;
  projectLeader?: string | null;
  currentProgress?: number | null;
  projectStatus?: string | null;
  contractAmount?: number | null;
}

export interface DashboardPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DashboardCeoMetrics {
  profitAmount: number;
  profitRate: number;
  contractAmount: number;
  targetCost: number;
  avgProgress: number;
  healthyProjects: number;
  delayedProjects: number;
  totalProjects: number;
  receivedAmount: number;
  receivableAmount: number;
  unreceivedAmount: number;
  collectionRate: number;
  isMock: boolean;
}

interface LeftCommandPanelProps {
  kpis: DashboardKpi[];
  ceoMetrics: DashboardCeoMetrics;
  projects: DashboardProject[];
  projectsLoading: boolean;
  projectsError: string | null;
  pagination: DashboardPagination;
  analysisWarnings: string[];
  analysisWarningProjectCount: number;
  onProjectClick: (project: DashboardProject) => void;
  onRefreshProjects: () => void;
  onProjectPageChange: (page: number) => void;
  onOpenMeeting: () => void;
}

const KPI_META: Record<
  string,
  { color: string; glow: string; trend: number[] }
> = {
  ongoing: {
    color: '#22d3ee',
    glow: 'rgba(34,211,238,0.35)',
    trend: [38, 52, 47, 64, 72, 68, 81],
  },
  newTasks: {
    color: '#a78bfa',
    glow: 'rgba(167,139,250,0.35)',
    trend: [24, 32, 45, 41, 58, 66, 74],
  },
  risk: {
    color: '#fb7185',
    glow: 'rgba(251,113,133,0.35)',
    trend: [72, 66, 58, 61, 49, 44, 39],
  },
  load: {
    color: '#fbbf24',
    glow: 'rgba(251,191,36,0.35)',
    trend: [50, 58, 62, 69, 64, 72, 78],
  },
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

export default function LeftCommandPanel({
  kpis,
  ceoMetrics,
  projects,
  projectsLoading,
  projectsError,
  pagination,
  analysisWarnings,
  analysisWarningProjectCount,
  onProjectClick,
  onRefreshProjects,
  onProjectPageChange,
  onOpenMeeting,
}: LeftCommandPanelProps) {
  const autoScroll = !projectsLoading && projects.length > 5;
  const tableRows = autoScroll ? [...projects, ...projects] : projects;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {/* 核心态势：紧凑指标卡 */}
      <section className="shrink-0 rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2.5 backdrop-blur-sm">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-4 w-1 shrink-0 rounded-sm bg-gradient-to-b from-blue-600 to-cyan-300 shadow-[0_0_10px_rgba(0,242,255,0.7)]" />
            <h2 className="truncate text-sm font-semibold text-cyan-300">核心态势</h2>
            <span className="inline-flex items-center gap-1 text-[9px] text-emerald-400/80">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
              实时
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenMeeting}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-red-500/30 bg-gradient-to-r from-red-600/80 to-red-500/80 px-2 py-1 text-[10px] font-medium text-white shadow-lg shadow-red-500/20 transition-all hover:from-red-500 hover:to-red-400"
          >
            <Video size={11} />
            连线现场
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {kpis.map((kpi) => {
            const meta = KPI_META[kpi.key] || KPI_META.ongoing;
            return (
              <div
                key={kpi.key}
                className="relative overflow-hidden rounded-xl border border-cyan-500/10 bg-gradient-to-b from-slate-900/70 to-slate-950/20 px-2 py-1.5"
              >
                <div
                  className="absolute -right-3 -top-3 size-12 rounded-full opacity-20 blur-xl"
                  style={{ background: meta.color }}
                />
                <div
                  className="relative text-2xl font-extrabold leading-none tracking-tight"
                  style={{ color: meta.color, textShadow: `0 0 16px ${meta.glow}` }}
                >
                  {kpi.value}
                </div>
                <div className="relative mt-1 truncate text-[10px] text-slate-400">
                  {kpi.label}
                </div>
                <div className="relative mt-1 flex h-2.5 items-end gap-[2px]">
                  {meta.trend.map((value, index) => (
                    <span
                      key={`${kpi.key}-${index}`}
                      className="flex-1 rounded-sm"
                      style={{
                        height: `${value}%`,
                        background: meta.color,
                        opacity: 0.18 + index * 0.1,
                      }}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 整体资金盘 */}
      <section className="shrink-0 rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-900/20 via-slate-900/40 to-slate-950/20 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Wallet size={13} className="shrink-0 text-emerald-400" />
            <span className="truncate text-[11px] font-semibold text-emerald-300/90">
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

        <div className="mt-1 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-3xl font-extrabold leading-none text-emerald-300 glow-emerald">
              ¥{formatWan(ceoMetrics.profitAmount)}
            </div>
            <div className="mt-1 text-[10px] text-slate-400">
              利润率{' '}
              <span className="text-xs font-bold text-emerald-300">
                {ceoMetrics.profitRate.toFixed(1)}%
              </span>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-[9px] text-slate-500">资金回笼率 · 现金流</div>
            <div className="text-lg font-bold text-amber-300">
              {ceoMetrics.collectionRate.toFixed(1)}%
            </div>
          </div>
        </div>

        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-700/60">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-blue-500 shadow-[0_0_12px_rgba(52,211,153,0.5)]"
            style={{
              width: `${Math.min(100, Math.max(0, ceoMetrics.profitRate))}%`,
            }}
          />
        </div>

        <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
          <span className="truncate">合同 {formatWan(ceoMetrics.contractAmount)}</span>
          <span className="truncate">目标成本 {formatWan(ceoMetrics.targetCost)}</span>
          <span className="truncate">已回款 {formatWan(ceoMetrics.receivedAmount)}</span>
          <span className="truncate text-red-300/80">
            未回 {formatWan(ceoMetrics.unreceivedAmount)}
          </span>
        </div>

        {analysisWarnings.length > 0 && (
          <div className="mt-1.5 flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-1.5 py-1 text-[9px] text-amber-300">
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

      {/* 项目总表：内部滚动 */}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2.5 backdrop-blur-sm">
        <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="h-3.5 w-1 shrink-0 rounded-sm bg-gradient-to-b from-blue-600 to-cyan-300 shadow-[0_0_8px_rgba(0,242,255,0.6)]" />
            <h2 className="truncate text-sm font-semibold text-cyan-300">项目总表</h2>
            <span className="text-[9px] text-slate-500">
              {pagination.total} 个
            </span>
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
                    <th className="w-[48%] py-1.5 pr-1.5 text-left font-medium">项目名称</th>
                    <th className="w-[24%] px-1 py-1.5 text-left font-medium">负责人</th>
                    <th className="w-[28%] py-1.5 pl-1 text-left font-medium">进度</th>
                  </tr>
                </thead>
                <tbody
                  className={autoScroll ? 'auto-scroll-rows' : ''}
                  style={
                    autoScroll
                      ? { animationDuration: `${projects.length * 3}s` }
                      : undefined
                  }
                >
                  {tableRows.map((project, index) => (
                    <tr
                      key={`${project.id}-${index}`}
                      onClick={() => onProjectClick(project)}
                      className="cursor-pointer border-b border-slate-700/20 transition-colors hover:bg-cyan-500/5"
                    >
                      <td className="py-1.5 pr-1.5">
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`size-1.5 shrink-0 rounded-full ${statusDot(project.projectStatus)}`}
                          />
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
              <span className="text-[10px] text-slate-500">
                共 {pagination.total} 个项目
              </span>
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
    </div>
  );
}
