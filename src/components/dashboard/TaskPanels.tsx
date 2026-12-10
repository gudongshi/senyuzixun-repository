import {
  AlertTriangle,
  ArrowDown,
  ChevronRight,
  ShieldAlert,
  Trophy,
  Video,
} from 'lucide-react';
import type { RiskAlertLike, TaskRow, TaskStats, TaskStatusKey } from './types';
import { isHighRiskTask, taskRiskScore } from './useTaskSnapshot';

const STATUS_ORDER: TaskStatusKey[] = [
  '未开始',
  '进行中',
  '已完成',
  '已暂停',
  '已取消',
];

const STATUS_COLORS: Record<TaskStatusKey, string> = {
  未开始: '#64748b',
  进行中: '#22d3ee',
  已完成: '#34d399',
  已暂停: '#fbbf24',
  已取消: '#94a3b8',
};

function riskMeta(task: TaskRow): { label: string; className: string } {
  const level = String(task['风险等级'] || '');
  if (level.includes('极高')) {
    return { label: '极高', className: 'bg-red-500/20 text-red-300 border-red-500/40' };
  }
  if (level.includes('高') || isHighRiskTask(task)) {
    return { label: '高', className: 'bg-red-500/15 text-red-300 border-red-500/30' };
  }
  if (level.includes('中')) {
    return { label: '中', className: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
  }
  return { label: '低', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
}

/* ============================================================
   任务模式 · 左侧上半：核心态势（任务指标）
   ============================================================ */
interface TaskCoreSituationPanelProps {
  stats: TaskStats;
  isLoading: boolean;
  isFallback: boolean;
  onOpenMeeting: () => void;
}

export function TaskCoreSituationPanel({
  stats,
  isLoading,
  isFallback,
  onOpenMeeting,
}: TaskCoreSituationPanelProps) {
  const cards = [
    {
      key: 'inProgress',
      label: '进行中任务',
      value: stats.inProgress,
      color: '#22d3ee',
      trend: [30, 44, 38, 56, 62, 58, 71],
    },
    {
      key: 'monthly',
      label: '本月新增任务',
      value: stats.thisMonthNew,
      color: '#a78bfa',
      trend: [18, 26, 34, 30, 44, 52, 61],
    },
    {
      key: 'highRisk',
      label: '高风险任务',
      value: stats.highRisk,
      color: '#fb7185',
      trend: [66, 60, 54, 58, 45, 40, 34],
    },
    {
      key: 'independent',
      label: '独立任务',
      value: stats.independent,
      color: '#fbbf24',
      trend: [42, 48, 44, 52, 56, 63, 68],
    },
  ];

  return (
    <section className="w-full min-w-0 max-w-full shrink-0 rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2.5 backdrop-blur-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-4 w-1 shrink-0 rounded-sm bg-gradient-to-b from-blue-600 to-cyan-300 shadow-[0_0_10px_rgba(0,242,255,0.7)]" />
          <h2 className="truncate text-sm font-semibold text-cyan-300">核心态势</h2>
          <span className="inline-flex items-center gap-1 text-[9px] text-emerald-400/80">
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
            {isLoading ? '同步中' : '实时'}
          </span>
          {isFallback && (
            <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[8px] text-amber-300">
              Mock 数据
            </span>
          )}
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
        {cards.map((card) => (
          <div
            key={card.key}
            className="relative overflow-hidden rounded-xl border border-cyan-500/10 bg-gradient-to-b from-slate-900/70 to-slate-950/20 px-2 py-1.5"
          >
            <div
              className="absolute -right-3 -top-3 size-12 rounded-full opacity-20 blur-xl"
              style={{ background: card.color }}
            />
            <div
              className="relative text-2xl font-extrabold leading-none"
              style={{ color: card.color, textShadow: `0 0 16px ${card.color}55` }}
            >
              {card.value}
            </div>
            <div className="relative mt-1 truncate text-[10px] text-slate-400">
              {card.label}
            </div>
            <div className="relative mt-1 flex h-2.5 items-end gap-[2px]">
              {card.trend.map((value, index) => (
                <span
                  key={`${card.key}-${index}`}
                  className="flex-1 rounded-sm"
                  style={{
                    height: `${value}%`,
                    background: card.color,
                    opacity: 0.18 + index * 0.1,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-2 flex items-center justify-between rounded-lg border border-cyan-500/10 bg-slate-950/40 px-2 py-1 text-[9px] text-slate-500">
        <span>
          任务总数 <b className="text-slate-200">{stats.total}</b>
        </span>
        <span>
          已完成 <b className="text-emerald-300">{stats.completed}</b>
        </span>
        <span>
          完成率 <b className="text-amber-300">{stats.completionRate}%</b>
        </span>
      </div>
    </section>
  );
}

/* ============================================================
   任务模式 · 左侧下半：任务总表
   ============================================================ */
interface TaskTablePanelProps {
  tasks: TaskRow[];
  isLoading: boolean;
  isFallback: boolean;
  onTaskClick: (task: TaskRow) => void;
}

function TaskRowButton({
  task,
  onTaskClick,
  variant = 'normal',
}: {
  task: TaskRow;
  onTaskClick: (task: TaskRow) => void;
  variant?: 'top' | 'bottom' | 'normal';
}) {
  const risk = riskMeta(task);
  const isTop = variant === 'top';
  const isBottom = variant === 'bottom';

  return (
    <button
      type="button"
      onClick={() => onTaskClick(task)}
      className={`grid w-full grid-cols-[minmax(0,1fr)_58px_42px] items-center border-b px-1 py-1 text-left transition-colors ${
        isTop
          ? 'border-emerald-400/25 bg-emerald-500/10 hover:bg-emerald-500/15'
          : isBottom
            ? 'border-slate-600/25 bg-slate-950/50 opacity-80 hover:bg-slate-900/70'
            : 'border-slate-700/15 hover:bg-cyan-500/5'
      }`}
    >
      <span className="min-w-0 pr-1">
        {isTop && (
          <span className="mb-0.5 inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1 py-0.5 text-[7px] font-bold tracking-wider text-emerald-300">
            <Trophy size={8} />
            TOP · 最高风险
          </span>
        )}
        {isBottom && (
          <span className="mb-0.5 inline-flex items-center gap-1 rounded bg-slate-700/40 px-1 py-0.5 text-[7px] font-bold tracking-wider text-slate-400">
            <ArrowDown size={8} />
            BOTTOM · 最低风险
          </span>
        )}
        <span
          className="block truncate text-[10px] text-slate-200"
          title={task['任务名称'] || ''}
        >
          {task['任务名称'] || '未命名任务'}
        </span>
        <span className="block truncate text-[8px] text-slate-500">
          {task['责任人'] || '未分配'} · {task['所属项目'] || '独立任务'}
        </span>
      </span>

      <span className="truncate text-center text-[9px] text-slate-400">
        {task['状态'] || '未开始'}
      </span>

      <span className="flex justify-end">
        <span
          className={`inline-flex rounded border px-1 py-0.5 text-[8px] ${risk.className}`}
        >
          {risk.label}
        </span>
      </span>
    </button>
  );
}

export function TaskTablePanel({
  tasks,
  isLoading,
  isFallback,
  onTaskClick,
}: TaskTablePanelProps) {
  const sorted = [...tasks].sort((a, b) => {
    const statusWeight = (task: TaskRow) => {
      const status = String(task['状态'] || '');
      if (status.includes('进行')) return 3;
      if (status.includes('未开始') || status.includes('待办')) return 2;
      if (status.includes('暂停')) return 1;
      return 0;
    };
    return (
      taskRiskScore(b) - taskRiskScore(a) ||
      statusWeight(b) - statusWeight(a)
    );
  });

  // >3 条：TOP / BOTTOM 固定，中间无缝滚动
  // <=3 条：全部静态展示，不滚动
  const canSplit = sorted.length > 3;
  const topTask = canSplit ? sorted[0] : null;
  const bottomTask = canSplit ? sorted[sorted.length - 1] : null;
  const scrollTasks = canSplit ? sorted.slice(1, -1) : [];

  const autoScroll = canSplit && scrollTasks.length > 0;
  const scrollRows = autoScroll ? [...scrollTasks, ...scrollTasks] : scrollTasks;

  const independentCount = sorted.filter(
    (task) => !task['所属项目'] && !task.project_id,
  ).length;

  return (
    <section className="flex w-full min-w-0 max-w-full min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-2.5 backdrop-blur-sm">
      {/* 固定表头 */}
      <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-3.5 w-1 shrink-0 rounded-sm bg-gradient-to-b from-violet-500 to-cyan-300 shadow-[0_0_8px_rgba(167,139,250,0.6)]" />
          <h2 className="truncate text-sm font-semibold text-cyan-300">任务总表</h2>
          <span className="text-[9px] text-slate-500">{sorted.length} 条</span>
        </div>
        {isFallback && (
          <span className="shrink-0 rounded-full border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[8px] text-amber-300">
            Mock
          </span>
        )}
      </div>

      {isLoading && sorted.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center text-[10px] text-slate-400">
          正在加载任务...
        </div>
      ) : sorted.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center text-[10px] text-slate-500">
          暂无任务数据
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* 固定列头 */}
          <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_58px_42px] border-b border-cyan-500/10 bg-slate-950/90 px-1 py-1 text-[9px] text-slate-400 backdrop-blur">
            <span>任务 / 责任人</span>
            <span className="text-center">状态</span>
            <span className="text-right">风险</span>
          </div>

          {canSplit ? (
            <>
              {/* 固定 TOP：最高风险 */}
              <div className="shrink-0">
                {topTask && (
                  <TaskRowButton
                    task={topTask}
                    onTaskClick={onTaskClick}
                    variant="top"
                  />
                )}
              </div>

              {/* 中间无缝滚动：只复制 scrollTasks，不复制 TOP/BOTTOM */}
              <div className="min-h-0 flex-1 overflow-hidden">
                <div
                  className={autoScroll ? 'auto-scroll-rows' : ''}
                  style={
                    autoScroll
                      ? { animationDuration: `${Math.max(scrollTasks.length, 1) * 2.4}s` }
                      : undefined
                  }
                >
                  {scrollRows.map((task, index) => (
                    <TaskRowButton
                      key={`${task.id}-${index}`}
                      task={task}
                      onTaskClick={onTaskClick}
                    />
                  ))}
                </div>
              </div>

              {/* 固定 BOTTOM：最低风险 */}
              <div className="shrink-0">
                {bottomTask && (
                  <TaskRowButton
                    task={bottomTask}
                    onTaskClick={onTaskClick}
                    variant="bottom"
                  />
                )}
              </div>
            </>
          ) : (
            /* <=3 条：全部静态展示，不滚动 */
            <div className="min-h-0 flex-1 overflow-y-auto">
              {sorted.map((task) => (
                <TaskRowButton
                  key={task.id}
                  task={task}
                  onTaskClick={onTaskClick}
                />
              ))}
            </div>
          )}

          {/* 固定表尾 */}
          <div className="mt-1.5 flex shrink-0 items-center justify-between border-t border-slate-700/20 pt-1.5 text-[9px] text-slate-500">
            <span>共 {sorted.length} 个任务</span>
            <span>
              独立 <b className="text-violet-300">{independentCount}</b>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

/* ============================================================
   任务模式 · 右侧上半：任务状态分布环形图
   ============================================================ */
interface TaskStatusRingPanelProps {
  stats: TaskStats;
}

export function TaskStatusRingPanel({ stats }: TaskStatusRingPanelProps) {
  const activeStatuses = STATUS_ORDER.filter((status) => stats.statusCounts[status] > 0);
  const total = Math.max(1, stats.total);
  let cursor = 0;
  const segments = activeStatuses.map((status) => {
    const count = stats.statusCounts[status];
    const pct = (count / total) * 100;
    const start = cursor;
    cursor += pct;
    return {
      status,
      count,
      pct: Math.round(pct),
      color: STATUS_COLORS[status],
      start,
      end: cursor,
    };
  });

  const ringBackground =
    segments.length > 0
      ? `conic-gradient(${segments
          .map((segment) => `${segment.color} ${segment.start}% ${segment.end}%`)
          .join(', ')})`
      : 'conic-gradient(#1e293b 0% 100%)';

  return (
    <section className="flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/35 p-3 backdrop-blur-sm">
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-3.5 w-1 shrink-0 rounded-sm bg-gradient-to-b from-cyan-400 to-violet-500 shadow-[0_0_8px_rgba(34,211,238,0.6)]" />
          <h2 className="truncate text-sm font-semibold text-cyan-300">任务状态分布</h2>
        </div>
        <span className="shrink-0 text-[9px] text-slate-500">共 {stats.total}</span>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <div
          className="relative flex size-28 shrink-0 items-center justify-center rounded-full"
          style={{
            background: ringBackground,
            filter: 'drop-shadow(0 0 14px rgba(34,211,238,0.16))',
          }}
        >
          <div className="flex size-[82px] flex-col items-center justify-center rounded-full border border-cyan-500/15 bg-slate-950">
            <span className="text-2xl font-extrabold leading-none text-cyan-300">
              {stats.total}
            </span>
            <span className="mt-0.5 text-[8px] text-slate-500">任务</span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          {segments.length > 0 ? (
            segments.map((segment) => (
              <div key={segment.status} className="flex items-center gap-1.5 text-[10px]">
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ background: segment.color }}
                />
                <span className="min-w-0 flex-1 truncate text-slate-400">{segment.status}</span>
                <span className="shrink-0 font-semibold text-slate-200">{segment.count}</span>
                <span className="w-7 shrink-0 text-right text-slate-500">{segment.pct}%</span>
              </div>
            ))
          ) : (
            <span className="text-[10px] text-slate-500">暂无任务状态数据</span>
          )}
        </div>
      </div>

      <div className="mt-auto shrink-0 border-t border-slate-700/25 pt-2">
        <div className="mb-1 flex items-center justify-between text-[9px] text-slate-500">
          <span>整体完成率</span>
          <span className="text-emerald-300">{stats.completionRate}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-700/60">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 shadow-[0_0_10px_rgba(52,211,153,0.6)]"
            style={{ width: `${stats.completionRate}%` }}
          />
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   任务模式 · 右侧下半：任务风险播报
   ============================================================ */
interface TaskRiskPanelProps {
  tasks: TaskRow[];
  riskAlerts: RiskAlertLike[];
  stats: TaskStats;
  onTaskClick: (task: TaskRow) => void;
  onOpenHighRisk: () => void;
}

export function TaskRiskPanel({
  tasks,
  riskAlerts,
  stats,
  onTaskClick,
  onOpenHighRisk,
}: TaskRiskPanelProps) {
  const taskAlerts = riskAlerts.filter((alert) => {
    if (alert.type !== 'task') return false;
    return !/(AI 分析暂时不可用|暂无|未知|未评估)/.test(String(alert.issue || ''));
  });
  const highRiskTasks = tasks.filter(isHighRiskTask).slice(0, 8);

  const riskList: Array<{
    key: string;
    name: string;
    issue: string;
    level: string;
    task?: TaskRow;
  }> = [
    ...highRiskTasks.map((task) => ({
      key: `task-${task.id}`,
      name: task['任务名称'] || '未命名任务',
      issue: `${task['状态'] || '未开始'} · 进度 ${task['当前进度(%)'] ?? 0}%`,
      level: riskMeta(task).label,
      task,
    })),
    ...taskAlerts.slice(0, 4).map((alert) => ({
      key: `alert-${alert.id}-${alert.name}`,
      name: alert.name,
      issue: alert.issue,
      level: '高',
    })),
  ].slice(0, 8);

  const autoScroll = riskList.length > 4;
  const rows = autoScroll ? [...riskList, ...riskList] : riskList;

  return (
    <section className="flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-red-500/20 bg-gradient-to-br from-red-950/30 via-slate-900/40 to-slate-950/20 p-2.5">
      <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="relative flex size-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-red-500" />
          </span>
          <h2 className="truncate text-sm font-semibold text-red-300">任务风险播报</h2>
        </div>
        <ShieldAlert size={14} className="shrink-0 text-red-400" />
      </div>

      <div className="mb-1.5 grid shrink-0 grid-cols-2 gap-1.5">
        <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-2 py-1">
          <div className="text-[9px] text-red-300/60">高风险任务</div>
          <div className="text-lg font-extrabold leading-none text-red-300">
            {stats.highRisk}
          </div>
        </div>
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2 py-1">
          <div className="text-[9px] text-amber-300/60">进行中</div>
          <div className="text-lg font-extrabold leading-none text-amber-300">
            {stats.inProgress}
          </div>
        </div>
      </div>

      <div className={`min-h-0 flex-1 ${autoScroll ? 'overflow-hidden' : 'overflow-auto'}`}>
        <div
          className={autoScroll ? 'auto-scroll-rows' : ''}
          style={autoScroll ? { animationDuration: `${Math.max(riskList.length, 1) * 4}s` } : undefined}
        >
          {rows.length > 0 ? (
            rows.map((item, index) => (
              <button
                key={`${item.key}-${index}`}
                type="button"
                onClick={() => {
                  if (item.task) onTaskClick(item.task);
                  else onOpenHighRisk();
                }}
                className="mb-1 flex w-full items-start gap-1.5 rounded-lg border border-transparent px-1.5 py-1 text-left transition-colors hover:border-red-500/20 hover:bg-red-500/5"
              >
                <AlertTriangle size={11} className="mt-0.5 shrink-0 text-red-400" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1">
                    <span className="truncate text-[10px] font-semibold text-red-200">
                      {item.name}
                    </span>
                    <span className="shrink-0 rounded bg-red-500/15 px-1 py-0.5 text-[8px] text-red-300">
                      风险 {item.level}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[9px] text-slate-400">
                    {item.issue}
                  </span>
                </span>
              </button>
            ))
          ) : (
            <div className="flex h-full items-center justify-center text-[10px] text-slate-500">
              暂无任务风险
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenHighRisk}
        className="mt-1 flex shrink-0 items-center justify-center gap-1 rounded-lg border border-red-500/25 bg-red-500/5 py-1 text-[10px] text-red-300 transition-colors hover:bg-red-500/10"
      >
        查看高风险任务
        <ChevronRight size={11} />
      </button>
    </section>
  );
}
