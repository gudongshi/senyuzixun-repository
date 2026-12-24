import {
  AlertTriangle,
  Building2,
  ChevronRight,
  FileText,
  TrendingUp,
} from 'lucide-react';
import type {
  DashboardCeoMetrics,
  DashboardProject,
  OverallRiskLike,
  RiskAlertLike,
} from './types';

interface MobileWorkloadMember {
  name: string;
  taskCount: number;
  loadRate: number;
}

interface MobileWorkload {
  loadRate: number;
  projectCount: number;
  taskCount: number;
  businessPersonnel: number;
  members?: MobileWorkloadMember[];
}

interface MobileDashboardProps {
  /** 本月新增任务数 */
  monthlyNewTasks: number;
  /** 进行中项目数 */
  ongoingProjects: number;
  /** CEO 指标（健康度环图 / 经营大盘使用） */
  ceoMetrics: DashboardCeoMetrics;
  /** 人员负荷率（环图 / 效能预警使用） */
  workloadData: MobileWorkload | null;
  /** 风险预警（底部只取最新 3 条红色预警） */
  riskAlerts: RiskAlertLike[];
  /** 项目列表（重点关注项目 Top 3） */
  projects: DashboardProject[];
  /** 整体风险（效能预警使用） */
  overallRisk?: OverallRiskLike | null;
  /** 点击风险行，复用现有任务/项目详情抽屉 */
  onRiskClick: (alert: RiskAlertLike) => void;
  /** 点击重点项目，打开项目详情 */
  onProjectClick: (project: DashboardProject) => void;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** 金额换算为万元数值（经营大盘三列财务口径） */
function formatWanAmount(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  return Math.round(amount / 1e4).toLocaleString('zh-CN');
}

function parseSnapshot(value: unknown): any {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return null;
}

function progressBarClass(progress: number): string {
  if (progress < 50) return 'bg-gradient-to-r from-red-500 to-orange-400';
  if (progress < 80) return 'bg-gradient-to-r from-amber-400 to-yellow-300';
  return 'bg-gradient-to-r from-cyan-500 to-blue-600';
}

/**
 * 移动端总裁极简看板（v20.10.1）
 *
 * 信息层级：
 * - 本月新增任务 / 进行中项目
 * - 经营大盘（合同总额 / 已回款 / 预估利润率）
 * - 重点关注项目 Top 3（高风险优先，其次合同额）
 * - 整体项目健康度 / 人员负荷率 两个大环图
 * - 效能预警（单人在办任务负荷 > 90% 名单）
 * - 最新 3 条核心风险
 *
 * 不渲染地图、雷达图、跑马灯等重组件；接口缺数据时展示占位文案。
 */
export default function MobileDashboard({
  monthlyNewTasks,
  ongoingProjects,
  ceoMetrics,
  workloadData,
  riskAlerts,
  projects,
  overallRisk,
  onRiskClick,
  onProjectClick,
}: MobileDashboardProps) {
  const totalProjects = Math.max(1, Number(ceoMetrics.totalProjects) || 0);
  const healthy = clamp(Number(ceoMetrics.healthyProjects) || 0, 0, totalProjects);
  const delayed = clamp(
    Number(ceoMetrics.delayedProjects) || 0,
    0,
    Math.max(0, totalProjects - healthy),
  );
  const risky = Math.max(0, totalProjects - healthy - delayed);

  const healthyPct = Math.round((healthy / totalProjects) * 100);
  const delayedPct = Math.round((delayed / totalProjects) * 100);
  const avgProgress = clamp(Number(ceoMetrics.avgProgress) || 0, 0, 100);

  const loadRate = clamp(Number(workloadData?.loadRate) || 0, 0, 100);

  // 后端 /api/risk-alerts 的风险均为 high；兼容“高/红”文案
  const coreRisks = (Array.isArray(riskAlerts) ? riskAlerts : [])
    .filter((alert) => alert.level === 'high' || /高|红/.test(String(alert.level || '')))
    .slice(0, 3);

  // 重点关注项目 Top 3：优先 riskLevel === '高风险'，其次合同额最大
  const focusProjects = (Array.isArray(projects) ? projects : [])
    .filter((project) => project.projectName)
    .map((project) => {
      const ai = parseSnapshot(project.aiAnalysisResult ?? project.ai_analysis_result);
      const riskLevel = String(ai?.riskLevel || '');
      return {
        project,
        riskLevel,
        isHighRisk: riskLevel === '高风险',
        contractAmount: Number(project.contractAmount) || 0,
        progress: clamp(Number(project.currentProgress) || 0, 0, 100),
      };
    })
    .sort(
      (a, b) =>
        Number(b.isHighRisk) - Number(a.isHighRisk) ||
        b.contractAmount - a.contractAmount,
    )
    .slice(0, 3);

  // 效能预警：单人在办任务负荷 > 90% 名单
  const businessPersonnel = Math.max(
    0,
    Number(workloadData?.businessPersonnel) || 0,
  );
  const taskCount = Math.max(0, Number(workloadData?.taskCount) || 0);
  const managedProjects = Math.max(0, Number(workloadData?.projectCount) || 0);
  const perCapitaTasks = businessPersonnel > 0 ? taskCount / businessPersonnel : taskCount;
  const highRiskTasks = Math.max(0, Number(overallRisk?.highRiskTasks) || 0);

  const overloadedMembers = (
    Array.isArray(workloadData?.members) ? workloadData!.members : []
  )
    .filter((member) => Number(member.loadRate) > 90)
    .sort((a, b) => Number(b.loadRate) - Number(a.loadRate));

  const hasSevereOverload = overloadedMembers.some(
    (member) => Number(member.loadRate) >= 120,
  );

  const efficiencyBadge = overloadedMembers.length > 0
    ? hasSevereOverload
      ? { label: '红色预警', className: 'border-red-500/30 bg-red-500/10 text-red-300' }
      : { label: '黄色预警', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' }
    : { label: '健康', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' };

  return (
    <main
      data-testid="mobile-dashboard"
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-24 pt-3"
    >
      <div className="space-y-4">
        {/* 标题 */}
        <div className="flex items-end justify-between px-1">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-white">
              总裁极简看板
            </h1>
            <p className="mt-1 text-xs text-slate-500">关键指标 · 实时概览</p>
          </div>
          <span className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 text-[10px] font-medium text-cyan-300">
            实时
          </span>
        </div>

        {/* 顶部两个核心指标 */}
        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/15 via-slate-900/80 to-slate-950 p-4 shadow-lg shadow-cyan-950/20">
            <div className="flex items-center gap-2 text-cyan-300">
              <FileText size={16} className="shrink-0" />
              <span className="text-xs font-medium">本月新增任务</span>
            </div>
            <div
              data-testid="mobile-new-tasks-value"
              className="mt-3 text-4xl font-extrabold leading-none text-white"
            >
              {Number.isFinite(monthlyNewTasks) ? monthlyNewTasks : 0}
            </div>
            <div className="mt-2 text-[11px] text-slate-400">本月累计新增</div>
          </div>

          <div className="rounded-3xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/15 via-slate-900/80 to-slate-950 p-4 shadow-lg shadow-emerald-950/20">
            <div className="flex items-center gap-2 text-emerald-300">
              <Building2 size={16} className="shrink-0" />
              <span className="text-xs font-medium">进行中项目</span>
            </div>
            <div
              data-testid="mobile-ongoing-value"
              className="mt-3 text-4xl font-extrabold leading-none text-white"
            >
              {Number.isFinite(ongoingProjects) ? ongoingProjects : 0}
            </div>
            <div className="mt-2 text-[11px] text-slate-400">当前在执行项目</div>
          </div>
        </section>

        {/* 经营大盘：顶部指标下方的长条形卡片（三列核心财务数据） */}
        <section
          data-testid="mobile-business-overview"
          className="rounded-3xl border border-amber-500/15 bg-gradient-to-r from-amber-950/35 via-slate-900/80 to-slate-950 p-4 shadow-xl shadow-amber-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp size={15} className="text-amber-300" />
              <h2 className="text-sm font-bold text-white">经营大盘</h2>
            </div>
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-300">
              财务口径
            </span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="min-w-0 rounded-2xl border border-white/5 bg-slate-950/40 px-2.5 py-2">
              <div className="text-[10px] text-slate-400">合同总额（万元）</div>
              <div className="mt-1 truncate text-lg font-extrabold text-white">
                {formatWanAmount(Number(ceoMetrics.contractAmount) || 0)}
              </div>
            </div>
            <div className="min-w-0 rounded-2xl border border-white/5 bg-slate-950/40 px-2.5 py-2">
              <div className="text-[10px] text-slate-400">已回款（万元）</div>
              <div className="mt-1 truncate text-lg font-extrabold text-amber-300">
                {formatWanAmount(Number(ceoMetrics.receivedAmount) || 0)}
              </div>
            </div>
            <div className="min-w-0 rounded-2xl border border-white/5 bg-slate-950/40 px-2.5 py-2">
              <div className="text-[10px] text-slate-400">预估利润率（%）</div>
              <div className="mt-1 truncate text-lg font-extrabold text-emerald-300">
                {formatPercent(Number(ceoMetrics.profitRate) || 0)}%
              </div>
            </div>
          </div>
        </section>

        {/* 重点关注项目 Top 3（经营大盘下方） */}
        <section
          data-testid="mobile-focus-projects"
          className="rounded-3xl border border-violet-500/15 bg-slate-900/70 p-5 shadow-xl shadow-violet-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">重点关注项目</h2>
            <span className="rounded-full bg-violet-500/10 px-2.5 py-1 text-[10px] text-violet-300">
              Top 3
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {focusProjects.length > 0 ? (
              focusProjects.map(({ project, riskLevel, progress }, index) => {
                const riskLabel = riskLevel || '未评级';
                const riskClass = /极高|高/.test(riskLevel)
                  ? 'bg-red-500/15 text-red-300'
                  : /中/.test(riskLevel)
                    ? 'bg-amber-500/15 text-amber-300'
                    : riskLevel
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-slate-500/15 text-slate-300';
                return (
                  <button
                    key={project.id}
                    type="button"
                    data-testid="mobile-focus-project"
                    onClick={() => onProjectClick(project)}
                    className="flex w-full items-center gap-2.5 rounded-2xl border border-white/5 bg-slate-950/40 p-3 text-left transition-colors active:bg-violet-500/10"
                  >
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                        index === 0
                          ? 'bg-red-500/15 text-red-300'
                          : index === 1
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-cyan-500/15 text-cyan-300'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-100">
                          {project.projectName || '未命名项目'}
                        </span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] ${riskClass}`}>
                          {riskLabel}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                        负责人：{project.projectLeader || '未指定'}
                      </span>
                      <span className="mt-1.5 flex items-center gap-2">
                        <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-800">
                          <span
                            className={`block h-full rounded-full ${progressBarClass(progress)}`}
                            style={{ width: `${progress}%` }}
                          />
                        </span>
                        <span className="w-9 shrink-0 text-right text-[10px] text-cyan-300">
                          {formatPercent(progress)}%
                        </span>
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-slate-600" />
                  </button>
                );
              })
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-700 px-4 py-6 text-center text-xs text-slate-500">
                暂无项目数据
              </div>
            )}
          </div>
        </section>

        {/* 整体项目健康度 */}
        <section
          data-testid="mobile-health-card"
          className="rounded-3xl border border-cyan-500/15 bg-slate-900/70 p-5 shadow-xl shadow-cyan-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">整体项目健康度</h2>
            <span className="rounded-full bg-cyan-500/10 px-2.5 py-1 text-[10px] text-cyan-300">
              {totalProjects} 个项目
            </span>
          </div>

          <div className="mt-4 flex items-center gap-5">
            <div
              data-testid="mobile-health-ring"
              className="relative flex size-40 shrink-0 items-center justify-center rounded-full"
              style={{
                background: `conic-gradient(
                  #34d399 0% ${healthyPct}%,
                  #fbbf24 ${healthyPct}% ${healthyPct + delayedPct}%,
                  #fb7185 ${healthyPct + delayedPct}% 100%
                )`,
              }}
            >
              <div className="flex size-[124px] flex-col items-center justify-center rounded-full bg-slate-950 ring-1 ring-white/5">
                <span className="text-3xl font-extrabold leading-none text-cyan-300">
                  {formatPercent(avgProgress)}%
                </span>
                <span className="mt-1.5 text-[11px] text-slate-400">加权进度</span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm text-emerald-300">
                  <span className="size-2 rounded-full bg-emerald-400" />
                  健康
                </span>
                <span className="text-sm font-bold text-emerald-300">{healthy}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm text-amber-300">
                  <span className="size-2 rounded-full bg-amber-400" />
                  关注
                </span>
                <span className="text-sm font-bold text-amber-300">{delayed}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm text-red-300">
                  <span className="size-2 rounded-full bg-red-400" />
                  风险
                </span>
                <span className="text-sm font-bold text-red-300">{risky}</span>
              </div>
            </div>
          </div>
        </section>

        {/* 人员负荷率 */}
        <section
          data-testid="mobile-workload-card"
          className="rounded-3xl border border-blue-500/15 bg-slate-900/70 p-5 shadow-xl shadow-blue-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">人员负荷率</h2>
            <span className="rounded-full bg-blue-500/10 px-2.5 py-1 text-[10px] text-blue-300">
              业务人员
            </span>
          </div>

          <div className="mt-4 flex items-center gap-5">
            <div
              data-testid="mobile-load-ring"
              className="relative flex size-40 shrink-0 items-center justify-center rounded-full"
              style={{
                background: `conic-gradient(
                  #22d3ee 0% ${loadRate}%,
                  rgba(51, 65, 85, 0.75) ${loadRate}% 100%
                )`,
              }}
            >
              <div className="flex size-[124px] flex-col items-center justify-center rounded-full bg-slate-950 ring-1 ring-white/5">
                <span className="text-4xl font-extrabold leading-none text-cyan-300">
                  {formatPercent(loadRate)}%
                </span>
                <span className="mt-1.5 text-[11px] text-slate-400">当前负荷</span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-400">业务人员</span>
                <span className="text-sm font-bold text-slate-200">
                  {workloadData?.businessPersonnel ?? 0} 人
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-400">在管项目</span>
                <span className="text-sm font-bold text-slate-200">
                  {workloadData?.projectCount ?? 0} 个
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-400">任务总量</span>
                <span className="text-sm font-bold text-slate-200">
                  {workloadData?.taskCount ?? 0} 项
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 效能预警 */}
        <section
          data-testid="mobile-efficiency-warning"
          className="rounded-3xl border border-orange-500/15 bg-slate-900/70 p-5 shadow-xl shadow-orange-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">效能预警</h2>
            <span className={`rounded-full border px-2.5 py-1 text-[10px] ${efficiencyBadge.className}`}>
              {efficiencyBadge.label}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white/5 bg-slate-950/50 p-2.5 text-center">
              <div className="text-lg font-extrabold text-cyan-300">
                {formatPercent(loadRate)}%
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">人员负荷</div>
            </div>
            <div className="rounded-2xl border border-white/5 bg-slate-950/50 p-2.5 text-center">
              <div className="text-lg font-extrabold text-amber-300">
                {perCapitaTasks.toFixed(1)}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">人均任务</div>
            </div>
            <div className="rounded-2xl border border-white/5 bg-slate-950/50 p-2.5 text-center">
              <div className="text-lg font-extrabold text-red-300">{highRiskTasks}</div>
              <div className="mt-0.5 text-[10px] text-slate-500">高风险任务</div>
            </div>
          </div>

          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-500">
              <span>人员负荷预警</span>
              <span>基准 10 项在办任务/人</span>
            </div>

            {overloadedMembers.length > 0 ? (
              <div className="space-y-2">
                {overloadedMembers.slice(0, 5).map((member) => {
                  const severe = Number(member.loadRate) >= 120;
                  return (
                    <div
                      key={member.name}
                      data-testid="mobile-overload-member"
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                        severe
                          ? 'border-red-500/30 bg-red-500/10'
                          : 'border-amber-500/30 bg-amber-500/10'
                      }`}
                    >
                      <span
                        className={`truncate text-sm font-semibold ${
                          severe ? 'text-red-200' : 'text-amber-200'
                        }`}
                      >
                        {member.name}
                      </span>
                      <span
                        className={`shrink-0 text-xs font-bold ${
                          severe ? 'text-red-300' : 'text-amber-300'
                        }`}
                      >
                        {formatPercent(Number(member.loadRate) || 0)}% ·{' '}
                        {Number(member.taskCount) || 0} 项
                      </span>
                    </div>
                  );
                })}

                {overloadedMembers.length > 5 && (
                  <div className="text-center text-[10px] text-slate-500">
                    另有 {overloadedMembers.length - 5} 人负荷超过 90%
                  </div>
                )}
              </div>
            ) : (
              <div
                data-testid="mobile-team-health"
                className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-sm font-medium text-emerald-300"
              >
                <span className="size-2 rounded-full bg-emerald-400" />
                团队负荷健康
              </div>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
            <span>在管项目 {managedProjects} 个</span>
            <span>业务人员 {businessPersonnel} 人</span>
          </div>
        </section>

        {/* 最新 3 条核心风险 */}
        <section
          data-testid="mobile-risk-card"
          className="rounded-3xl border border-red-500/20 bg-slate-900/70 p-5 shadow-xl shadow-red-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">核心风险</h2>
            <span className="rounded-full bg-red-500/10 px-2.5 py-1 text-[10px] text-red-300">
              最新 3 条
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {coreRisks.length > 0 ? (
              coreRisks.map((alert, index) => (
                <button
                  key={`${alert.type}-${alert.id}-${index}`}
                  type="button"
                  data-testid="mobile-risk-item"
                  onClick={() => onRiskClick(alert)}
                  className="flex w-full items-start gap-2.5 rounded-2xl border border-red-500/15 bg-red-500/5 p-3 text-left transition-colors active:bg-red-500/10"
                >
                  <AlertTriangle
                    size={16}
                    className="mt-0.5 shrink-0 text-red-400"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-red-100">
                        {alert.name || '未命名'}
                      </span>
                      <span className="shrink-0 rounded bg-red-500/15 px-1.5 py-0.5 text-[9px] text-red-300">
                        高风险
                      </span>
                    </span>
                    <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-slate-400">
                      {alert.issue || '暂无风险描述'}
                    </span>
                  </span>
                  <ChevronRight size={16} className="mt-0.5 shrink-0 text-slate-600" />
                </button>
              ))
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-700 px-4 py-6 text-center text-xs text-slate-500">
                暂无高风险预警
              </div>
            )}
          </div>
        </section>

        <p className="pt-1 text-center text-[10px] text-slate-600">
          森宇集团 · 总裁极简看板 · 实时同步
        </p>
      </div>
    </main>
  );
}
