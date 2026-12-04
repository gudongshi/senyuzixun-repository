import { useRealtimeTasks } from '../hooks/useRealtimeTasks';
import { useTaskMilestones } from '../hooks/useTaskMilestones';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, Filter, X, Trophy, AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import TaskDetailDrawer from './TaskDetailDrawer';
import HoverChartCard from './HoverChartCard';

interface Task {
  id: string;
  '任务名称': string;
  '当前进度(%)'?: number;
  '状态': string;
  '风险等级'?: string;
  '责任人'?: string;
  '任务分类'?: string;
  '所属项目'?: string;
  '计划开始时间'?: string;
  '计划结束时间'?: string;
  '实际开始时间'?: string;
  '实际结束时间'?: string;
  '备注'?: string;
  created_at: string;
}

interface FilterOptions {
  responsible: string[];
  category: string[];
  project: string[];
  status: string[];
  riskLevel: string[];
}

// ============================================================
// v18.7 大屏排序：优先 AI 评分，缺失时按风险等级兜底
// ============================================================
const RISK_WEIGHT: Record<string, number> = {
  '低风险': 1, '低': 1, '绿灯': 1,
  '中风险': 2, '中': 2, '黄灯': 2,
  '高风险': 3, '高': 3, '红灯': 3, '极高风险': 4,
};

/** 读取任务上的 AI 评分（不同数据源字段名不一致时逐个尝试） */
function getTaskAiScore(task: any): number | null {
  const scoreKeys = ['aiScore', 'ai_score', 'AI评分', 'AI 评分', 'aiAnalysisScore', 'analysisScore'];
  for (const key of scoreKeys) {
    const n = Number(task?.[key]);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** 排序权重越小越好：AI 评分优先（分数越高越好），否则按风险等级 */
function compareTaskQuality(a: Task, b: Task): number {
  const sa = getTaskAiScore(a);
  const sb = getTaskAiScore(b);
  if (sa !== null && sb !== null && sa !== sb) return sb - sa;

  const ra = RISK_WEIGHT[a['风险等级'] || ''] ?? 2;
  const rb = RISK_WEIGHT[b['风险等级'] || ''] ?? 2;
  return ra - rb;
}

export default function TaskList({
  onTaskClick,
  reserveRightSpace = false,
}: {
  onTaskClick?: (task: Task) => void;
  /** 为右下角悬浮 AI 球预留空间，避免遮挡任务行 */
  reserveRightSpace?: boolean;
}) {
  const [organization, setOrganization] = useState<'森宇' | '风控中心'>('森宇');
  const tableName = organization === '风控中心' ? 'tasks_center' : 'tasks';
  const { tasks: realtimeTasks, loading: realtimeLoading } = useRealtimeTasks(tableName);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [hoveredTask, setHoveredTask] = useState<Task | null>(null);
  const [hoverPosition, setHoverPosition] = useState({ x: 0, y: 0 });
  const [hoverTimer, setHoverTimer] = useState<NodeJS.Timeout | null>(null);

  // 在调用 useTaskMilestones 之前添加日志
  console.log('🟢 hoveredTask:', hoveredTask);
  const taskId = hoveredTask?.id || null;
  console.log('🟢 使用 taskId:', taskId);
  const { milestones: hoverMilestones } = useTaskMilestones(taskId);

  // ---- 筛选状态 ----
  const [filters, setFilters] = useState({
    search: '',
    status: '',
    riskLevel: '',
    responsible: '',
    category: '',
    project: '',
    startDate: '',
    endDate: '',
  });
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    responsible: [],
    category: [],
    project: [],
    status: [],
    riskLevel: [],
  });
  const [filteredTasks, setFilteredTasks] = useState<Task[]>([]);
  const [filteredLoading, setFilteredLoading] = useState(false);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 0 });

  // 判断是否有筛选条件
  const hasFilters = !!(
    filters.search ||
    filters.status ||
    filters.riskLevel ||
    filters.responsible ||
    filters.category ||
    filters.project ||
    filters.startDate ||
    filters.endDate
  );

  // 只有存在筛选条件时才使用 API 数据，否则使用实时数据（支持双表 Realtime）
  const useApiData = hasFilters;
  const tasks = useApiData ? filteredTasks : realtimeTasks;
  const loading = useApiData ? filteredLoading : realtimeLoading;

  // ---- 高级筛选抽屉 ----
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  // ---- 大屏排序：最好置顶 / 最差置底 / 中间滚动 ----
  const rankedTasks = useMemo(
    () => [...tasks].sort(compareTaskQuality),
    [tasks]
  );
  const bestTask = rankedTasks.length > 0 ? rankedTasks[0] : null;
  const worstTask = rankedTasks.length > 1 ? rankedTasks[rankedTasks.length - 1] : null;
  const middleTasks = rankedTasks.slice(
    1,
    worstTask ? rankedTasks.length - 1 : rankedTasks.length
  );
  const middleAutoScroll = middleTasks.length > 2;

  const handleTaskClick = (task: Task) => {
    if (onTaskClick) {
      onTaskClick(task);
      return;
    }
    setSelectedTask(task);
    setDrawerOpen(true);
  };

  const handleCloseDrawer = () => {
    setDrawerOpen(false);
    setSelectedTask(null);
  };

  const handleMouseEnter = (task: Task, event: React.MouseEvent) => {
    console.log('🔍 任务对象:', task);
    console.log('🔍 task.id:', task.id);
    const timer = setTimeout(() => {
      setHoveredTask(task);
      setHoverPosition({ x: event.clientX, y: event.clientY });
    }, 500);
    setHoverTimer(timer);
  };

  const handleMouseLeave = () => {
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      setHoverTimer(null);
    }
    setHoveredTask(null);
  };

  // ---- 动态提取下拉选项 ----
  const fetchFilterOptions = useCallback(async (org: string) => {
    try {
      console.log(`📋 获取筛选选项: organization=${org}`);
      const resp = await fetch(`/api/tasks/options?organization=${encodeURIComponent(org)}`);
      const result = await resp.json();
      if (result.success) {
        setFilterOptions(result.data);
        console.log(`✅ 下拉选项加载成功: 责任人 ${result.data.responsible.length} 个, 分类 ${result.data.category.length} 个`);
      }
    } catch (err) {
      console.error('❌ 获取下拉选项失败:', err);
    }
  }, []);

  // 组件挂载 + 组织切换时获取下拉选项
  useEffect(() => {
    fetchFilterOptions(organization);
  }, [organization, fetchFilterOptions]);

  // ---- 筛选数据请求 ----
  const fetchFilteredTasks = useCallback(async () => {
    setFilteredLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('organization', organization);
      if (filters.search) params.set('search', filters.search);
      if (filters.status) params.set('status', filters.status);
      if (filters.riskLevel) params.set('riskLevel', filters.riskLevel);
      if (filters.responsible) params.set('responsible', filters.responsible);
      if (filters.category) params.set('category', filters.category);
      if (filters.project) params.set('project', filters.project);
      if (filters.startDate) params.set('startDate', filters.startDate);
      if (filters.endDate) params.set('endDate', filters.endDate);
      params.set('page', String(pagination.page));
      params.set('limit', '20');

      console.log(`📋 筛选任务: organization=${organization}`, filters);
      const resp = await fetch(`/api/tasks?${params.toString()}`);
      const result = await resp.json();
      if (result.success) {
        setFilteredTasks(result.data);
        setPagination(prev => ({
          ...prev,
          total: result.pagination.total,
          totalPages: result.pagination.totalPages,
        }));
        console.log(`✅ 筛选结果: ${result.data.length} 条，共 ${result.pagination.total} 条`);
      }
    } catch (err) {
      console.error('❌ 筛选任务失败:', err);
    } finally {
      setFilteredLoading(false);
    }
  }, [filters, organization, pagination.page]);

  // 筛选条件变化时自动请求
  useEffect(() => {
    if (hasFilters) {
      // 重置到第 1 页
      setPagination(prev => ({ ...prev, page: 1 }));
      fetchFilteredTasks();
    }
  }, [
    filters.search,
    filters.status,
    filters.riskLevel,
    filters.responsible,
    filters.category,
    filters.project,
    filters.startDate,
    filters.endDate,
  ]);

  // 分页变化时请求（包含从第 2 页回到第 1 页）
  useEffect(() => {
    if (hasFilters) {
      fetchFilteredTasks();
    }
  }, [pagination.page]);

  // 组织切换时，主动刷新数据（非森宇组织通过 API 刷新）
  useEffect(() => {
    if (organization !== '森宇') {
      console.log(`🔄 组织切换为 ${organization}，主动刷新数据`);
      setPagination(prev => ({ ...prev, page: 1 }));
      fetchFilteredTasks();
    }
  }, [organization]);

  // 定时轮询兜底（仅风控中心 + 无筛选条件时生效）
  useEffect(() => {
    if (organization !== '风控中心') return;
    if (hasFilters) return;

    console.log('🔄 启动风控中心定时轮询 (10s)');
    const interval = setInterval(() => {
      fetchFilteredTasks();
    }, 10000);

    return () => {
      console.log('🔄 停止风控中心定时轮询');
      clearInterval(interval);
    };
  }, [organization, hasFilters, fetchFilteredTasks]);

  // ---- 筛选控件变更处理 ----
  const handleFilterChange = (field: string, value: string) => {
    setFilters(prev => ({ ...prev, [field]: value }));
  };

  const handleResetFilters = () => {
    console.log('🔄 重置筛选条件');
    setFilters({
      search: '',
      status: '',
      riskLevel: '',
      responsible: '',
      category: '',
      project: '',
      startDate: '',
      endDate: '',
    });
    setPagination({ page: 1, total: 0, totalPages: 0 });
  };

  const handleRefresh = () => {
    console.log('🔄 手动刷新任务列表');
    setPagination(prev => ({ ...prev, page: 1 }));
    fetchFilteredTasks();
  };

  if (loading && tasks.length === 0) {
    return (
      <div className="h-full flex flex-col rounded-2xl bg-slate-900/30 border border-cyan-500/10 p-3 overflow-hidden">
        <h3 className="text-lg font-semibold text-cyan-300 flex items-center gap-2">
          <span className="w-1.5 h-5 bg-gradient-to-b from-blue-600 to-cyan-300 rounded-sm shadow-[0_0_10px_rgba(0,242,255,0.7)]"></span>
          任务总表
        </h3>
        <div className="flex-1 flex items-center justify-center">
          <RefreshCw className="size-5 animate-spin text-cyan-400" />
          <span className="ml-2 text-sm text-slate-400">加载任务中...</span>
        </div>
      </div>
    );
  }

  const getRiskLevelClass = (riskLevel: string | undefined) => {
    if (!riskLevel) return 'bg-gray-500/20 text-gray-300';
    if (riskLevel === '红灯' || riskLevel === '高风险' || riskLevel === '高') {
      return 'bg-red-500/20 text-red-300';
    }
    if (riskLevel === '黄灯' || riskLevel === '中风险' || riskLevel === '中') {
      return 'bg-yellow-500/20 text-yellow-300';
    }
    return 'bg-green-500/20 text-green-300';
  };

  const drawerInputClass =
    'w-full bg-slate-800 border border-cyan-500/15 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-cyan-400/50 transition-colors';

  // 单行任务渲染：置顶/普通/置底三种视觉
  const renderTaskRow = (task: Task, variant: 'best' | 'worst' | 'normal') => {
    const progress = task['当前进度(%)'] ?? 0;
    const risk = task['风险等级'] || '';
    const isBest = variant === 'best';
    const isWorst = variant === 'worst';

    return (
      <div
        onClick={() => handleTaskClick(task)}
        onMouseEnter={(e) => handleMouseEnter(task, e)}
        onMouseLeave={handleMouseLeave}
        className={`mb-1.5 flex h-14 items-center gap-2 rounded-lg border px-2.5 cursor-pointer transition-colors ${
          isBest
            ? 'border-emerald-400/40 bg-emerald-500/10 hover:bg-emerald-500/15 shadow-[0_0_14px_rgba(52,211,153,0.12)]'
            : isWorst
              ? 'border-red-500/40 bg-red-500/10 hover:bg-red-500/15 shadow-[0_0_14px_rgba(239,68,68,0.12)]'
              : 'border-cyan-500/5 bg-slate-950/30 hover:bg-cyan-500/10'
        }`}
      >
        <div className={`size-6 shrink-0 rounded-full flex items-center justify-center ${
          isBest
            ? 'bg-emerald-500/20 text-emerald-300'
            : isWorst
              ? 'bg-red-500/20 text-red-300'
              : 'bg-slate-700/40 text-cyan-500/70'
        }`}>
          {isBest ? <Trophy size={13} /> : isWorst ? <AlertTriangle size={13} /> : <span className="text-[10px]">●</span>}
        </div>

        <div className="flex-1 min-w-0">
          <div className="truncate text-sm font-medium text-slate-200">{task['任务名称']}</div>
          <div className="truncate text-[11px] text-slate-500">
            {task['所属项目'] || '未关联项目'} · {task['责任人'] || '未分配'}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <div className="h-1 flex-1 min-w-0 rounded-full bg-slate-700/70">
              <div
                className={`h-1 rounded-full ${
                  isWorst
                    ? 'bg-gradient-to-r from-red-500 to-amber-400'
                    : 'bg-gradient-to-r from-cyan-500 to-blue-500'
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>
            <span className="shrink-0 text-[10px] text-cyan-400/80">{progress}%</span>
          </div>
        </div>

        <span className={`shrink-0 max-w-[56px] truncate rounded-full px-1.5 py-0.5 text-[10px] ${getRiskLevelClass(risk)}`}>
          {risk || '未设置'}
        </span>
        {isBest && <span className="shrink-0 text-[10px] font-semibold text-emerald-300">最佳</span>}
        {isWorst && <span className="shrink-0 text-[10px] font-semibold text-red-300">最差</span>}
      </div>
    );
  };

  return (
    <>
      <div className={`h-full flex flex-col rounded-2xl bg-slate-900/30 border border-cyan-500/10 p-3 overflow-hidden ${reserveRightSpace ? 'pr-20' : ''}`}>
        <div className="shrink-0 flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-lg font-semibold text-cyan-300 flex items-center gap-2 whitespace-nowrap">
              <span className="w-1.5 h-5 bg-gradient-to-b from-blue-600 to-cyan-300 rounded-sm shadow-[0_0_10px_rgba(0,242,255,0.7)]"></span>
              任务总表
            </h3>
            <span className="text-xs text-slate-500 whitespace-nowrap">{organization} · {pagination.total || tasks.length} 条</span>
            {hasFilters && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/20 whitespace-nowrap">
                筛选中
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setFilterDrawerOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/25 text-cyan-300 text-xs hover:bg-cyan-500/10 transition-colors"
            >
              <Filter size={13} />
              高级筛选
            </button>
            <button
              onClick={handleRefresh}
              disabled={loading}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/25 text-cyan-300 text-xs hover:bg-cyan-500/10 transition-colors disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              刷新
            </button>
          </div>
        </div>

        {/* 置顶：最佳任务 */}
        {bestTask && (
          <div className="shrink-0">
            {renderTaskRow(bestTask, 'best')}
          </div>
        )}

        {/* 中间区域：自动向上滚动，悬停暂停 */}
        <div className="flex-1 min-h-0 overflow-hidden relative scroll-fade-y">
          {middleTasks.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500">
              <AlertTriangle className="size-6 mb-1.5 text-slate-600" />
              <p className="text-sm">{tasks.length === 0 ? (hasFilters ? '没有匹配的任务' : '暂无任务数据') : '暂无更多任务'}</p>
            </div>
          ) : (
            <div
              className={middleAutoScroll ? 'auto-scroll-rows' : ''}
              style={middleAutoScroll ? { animationDuration: `${middleTasks.length * 3}s` } : undefined}
            >
              {(middleAutoScroll ? [...middleTasks, ...middleTasks] : middleTasks).map((task, idx) =>
                renderTaskRow(task, 'normal', `${task.id}-${idx}`)
              )}
            </div>
          )}
        </div>

        {/* 置底：最差任务 */}
        {worstTask && (
          <div className="shrink-0">
            {renderTaskRow(worstTask, 'worst')}
          </div>
        )}
      </div>

      {/* ═══ 高级筛选抽屉（Portal 到 body，避免被大屏 stacking context 压住）═══ */}
      {filterDrawerOpen && createPortal(
        <div className="fixed inset-0 z-[10000]" role="dialog" aria-label="高级筛选">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setFilterDrawerOpen(false)}
          />
          <aside className="absolute right-0 top-0 h-full w-[420px] max-w-[92vw] bg-slate-900 border-l border-cyan-500/20 shadow-2xl shadow-cyan-900/30 flex flex-col">
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-cyan-500/15">
              <div className="flex items-center gap-2">
                <Filter size={18} className="text-cyan-400" />
                <h3 className="text-lg font-semibold text-cyan-200">高级筛选</h3>
              </div>
              <button
                onClick={() => setFilterDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                aria-label="关闭高级筛选"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">组织</label>
                <select
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value as '森宇' | '风控中心')}
                  className={drawerInputClass}
                >
                  <option value="森宇">森宇</option>
                  <option value="风控中心">风控中心</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-500 mb-1">任务名称</label>
                <input
                  type="text"
                  placeholder="🔍 任务名称..."
                  value={filters.search}
                  onChange={(e) => handleFilterChange('search', e.target.value)}
                  className={drawerInputClass}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">状态</label>
                  <select value={filters.status} onChange={(e) => handleFilterChange('status', e.target.value)} className={drawerInputClass}>
                    <option value="">全部状态</option>
                    {filterOptions.status.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">风险等级</label>
                  <select value={filters.riskLevel} onChange={(e) => handleFilterChange('riskLevel', e.target.value)} className={drawerInputClass}>
                    <option value="">全部风险</option>
                    {filterOptions.riskLevel.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">责任人</label>
                  <select value={filters.responsible} onChange={(e) => handleFilterChange('responsible', e.target.value)} className={drawerInputClass}>
                    <option value="">全部责任人</option>
                    {filterOptions.responsible.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">任务分类</label>
                  <select value={filters.category} onChange={(e) => handleFilterChange('category', e.target.value)} className={drawerInputClass}>
                    <option value="">全部分类</option>
                    {filterOptions.category.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 mb-1">所属项目</label>
                <select value={filters.project} onChange={(e) => handleFilterChange('project', e.target.value)} className={drawerInputClass}>
                  <option value="">全部项目</option>
                  {filterOptions.project.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">计划结束（起）</label>
                  <input type="date" value={filters.startDate} onChange={(e) => handleFilterChange('startDate', e.target.value)} className={drawerInputClass} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">计划结束（止）</label>
                  <input type="date" value={filters.endDate} onChange={(e) => handleFilterChange('endDate', e.target.value)} className={drawerInputClass} />
                </div>
              </div>

              {useApiData && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between pt-3 border-t border-cyan-500/10">
                  <span className="text-xs text-slate-500">第 {pagination.page} / {pagination.totalPages} 页 · 共 {pagination.total} 条</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setPagination(p => ({ ...p, page: Math.max(1, p.page - 1) }))}
                      disabled={pagination.page <= 1}
                      className="p-1 rounded border border-slate-600/50 text-slate-400 hover:text-cyan-300 disabled:opacity-30"
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <button
                      onClick={() => setPagination(p => ({ ...p, page: Math.min(p.totalPages, p.page + 1) }))}
                      disabled={pagination.page >= pagination.totalPages}
                      className="p-1 rounded border border-slate-600/50 text-slate-400 hover:text-cyan-300 disabled:opacity-30"
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-t border-cyan-500/15">
              <button
                onClick={handleResetFilters}
                className="px-3 py-1.5 rounded-lg border border-red-500/30 text-red-400 text-sm hover:bg-red-500/10"
              >
                重置
              </button>
              <button
                onClick={() => setFilterDrawerOpen(false)}
                className="px-4 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 text-sm hover:bg-cyan-500/25"
              >
                完成
              </button>
            </div>
          </aside>
        </div>,
        document.body
      )}

      {/* 悬停浮窗 */}
      <HoverChartCard
        task={hoveredTask}
        milestones={hoverMilestones}
        visible={hoveredTask !== null}
        position={hoverPosition}
      />

      {/* 任务详情抽屉（仅当无外部 onTaskClick 时使用内部抽屉） */}
      {!onTaskClick && (
        <TaskDetailDrawer
          open={drawerOpen}
          onClose={handleCloseDrawer}
          task={selectedTask}
        />
      )}
    </>
  );
}