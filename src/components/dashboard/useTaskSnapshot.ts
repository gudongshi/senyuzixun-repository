import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TaskRow, TaskStats, TaskStatusKey } from './types';

const STATUS_ORDER: TaskStatusKey[] = [
  '未开始',
  '进行中',
  '已完成',
  '已暂停',
  '已取消',
];

const FALLBACK_TASKS: TaskRow[] = [
  { id: 'mock-1', '任务名称': '滨海新区项目前期策划', '任务分类': '前期咨询', '状态': '进行中', '风险等级': '低风险', '当前进度(%)': 62, risk_score: 28, __org: '森宇', created_at: '2026-12-02T09:00:00Z' },
  { id: 'mock-2', '任务名称': '全过程造价控制', '任务分类': '造价咨询', '状态': '进行中', '风险等级': '中风险', '当前进度(%)': 48, risk_score: 55, __org: '森宇', created_at: '2026-12-01T09:00:00Z' },
  { id: 'mock-3', '任务名称': '合同结算审核', '任务分类': '合同管理', '状态': '已完成', '风险等级': '低风险', '当前进度(%)': 100, risk_score: 12, __org: '森宇', created_at: '2026-11-18T09:00:00Z' },
  { id: 'mock-4', '任务名称': '现场进度复核', '任务分类': '项目管理', '状态': '未开始', '风险等级': '低风险', '当前进度(%)': 0, risk_score: 18, __org: '森宇', created_at: '2026-12-04T09:00:00Z' },
  { id: 'mock-5', '任务名称': '风险专项排查', '任务分类': '风控', '状态': '进行中', '风险等级': '高风险', '当前进度(%)': 35, risk_score: 82, __org: '风控中心', created_at: '2026-12-03T09:00:00Z' },
  { id: 'mock-6', '任务名称': '资金回款跟踪', '任务分类': '财务', '状态': '进行中', '风险等级': '高风险', '当前进度(%)': 28, risk_score: 78, __org: '风控中心', created_at: '2026-12-05T09:00:00Z' },
  { id: 'mock-7', '任务名称': '档案归档检查', '任务分类': '综合管理', '状态': '已完成', '风险等级': '低风险', '当前进度(%)': 100, risk_score: 10, __org: '森宇', created_at: '2026-11-12T09:00:00Z' },
  { id: 'mock-8', '任务名称': '招标文件复核', '任务分类': '招标代理', '状态': '已暂停', '风险等级': '中风险', '当前进度(%)': 42, risk_score: 61, __org: '森宇', created_at: '2026-11-28T09:00:00Z' },
  { id: 'mock-9', '任务名称': '监理月报审核', '任务分类': '项目管理', '状态': '进行中', '风险等级': '低风险', '当前进度(%)': 71, risk_score: 22, __org: '森宇', created_at: '2026-12-06T09:00:00Z' },
  { id: 'mock-10', '任务名称': '客户满意度回访', '任务分类': '客户管理', '状态': '已完成', '风险等级': '低风险', '当前进度(%)': 100, risk_score: 8, __org: '森宇', created_at: '2026-11-20T09:00:00Z' },
  { id: 'mock-11', '任务名称': '合同条款法律审查', '任务分类': '法务', '状态': '进行中', '风险等级': '中风险', '当前进度(%)': 53, risk_score: 58, __org: '风控中心', created_at: '2026-12-02T09:00:00Z' },
  { id: 'mock-12', '任务名称': '季度经营分析', '任务分类': '财务', '状态': '未开始', '风险等级': '低风险', '当前进度(%)': 0, risk_score: 15, __org: '森宇', created_at: '2026-12-07T09:00:00Z' },
];

export function normalizeTaskStatus(raw: string | undefined): TaskStatusKey {
  const text = String(raw || '').trim();
  if (!text) return '未开始';
  if (text.includes('完成') || text.includes('结项') || text.includes('交付')) return '已完成';
  if (text.includes('暂停') || text.includes('挂起')) return '已暂停';
  if (text.includes('取消') || text.includes('终止')) return '已取消';
  if (text.includes('进行') || text.includes('执行') || text.includes('启动')) return '进行中';
  return '未开始';
}

export function taskRiskScore(task: TaskRow): number {
  const level = String(task['风险等级'] || '');
  const rawScore = Number(task.risk_score ?? 0);
  const levelBonus = level.includes('极高')
    ? 30
    : level.includes('高')
      ? 20
      : level.includes('中')
        ? 10
        : 0;
  return (Number.isFinite(rawScore) ? rawScore : 0) + levelBonus;
}

export function isHighRiskTask(task: TaskRow): boolean {
  const level = String(task['风险等级'] || '');
  const score = Number(task.risk_score ?? 0);
  return level.includes('高') || (!Number.isNaN(score) && score >= 70);
}

function computeStats(tasks: TaskRow[]): TaskStats {
  const total = tasks.length;
  const statusCounts: Record<TaskStatusKey, number> = {
    未开始: 0,
    进行中: 0,
    已完成: 0,
    已暂停: 0,
    已取消: 0,
  };

  for (const task of tasks) {
    statusCounts[normalizeTaskStatus(task['状态'])] += 1;
  }

  const highRisk = tasks.filter(isHighRiskTask).length;
  const completed = statusCounts['已完成'];
  const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

  const independent = tasks.filter((task) => {
    const projectName = String(task['所属项目'] || '').trim();
    const projectId = task.project_id;
    return !projectName && (projectId === null || projectId === undefined || projectId === '');
  }).length;

  const now = new Date();
  const thisMonthNew = tasks.filter((task) => {
    if (!task.created_at) return false;
    const created = new Date(task.created_at);
    return (
      !Number.isNaN(created.getTime()) &&
      created.getFullYear() === now.getFullYear() &&
      created.getMonth() === now.getMonth()
    );
  }).length;

  const categoryCounts = new Map<string, number>();
  for (const task of tasks) {
    const category = String(task['任务分类'] || '未分类').trim() || '未分类';
    categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
  }

  const categories = [...categoryCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const topRiskTasks = [...tasks]
    .sort((a, b) => taskRiskScore(b) - taskRiskScore(a))
    .slice(0, 12);

  return {
    total,
    statusCounts,
    highRisk,
    completed,
    completionRate,
    independent,
    thisMonthNew,
    inProgress: statusCounts['进行中'],
    categories,
    topRiskTasks,
  };
}

export function useTaskSnapshot() {
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFallback, setIsFallback] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    // StrictMode 下 effect 会 mount → cleanup → mount，
    // 这里必须在每次 effect 执行时重置为 true，否则第二次 mount 后数据永远不落库。
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadTasks = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const responses = await Promise.all(
        ['森宇', '风控中心'].map(async (organization) => {
          try {
            const resp = await fetch(
              `/api/tasks?page=1&limit=100&organization=${encodeURIComponent(organization)}`,
              { signal },
            );
            if (!resp.ok) return [];
            const json = await resp.json();
            if (!json?.success || !Array.isArray(json.data)) return [];
            return json.data.map((item: TaskRow) => ({
              ...item,
              __org: organization,
            }));
          } catch {
            return [];
          }
        }),
      );

      if (!mountedRef.current || signal?.aborted) return;

      const merged = responses.flat();
      if (merged.length > 0) {
        setTasks(merged);
        setIsFallback(false);
      } else {
        setTasks(FALLBACK_TASKS);
        setIsFallback(true);
      }
    } finally {
      if (mountedRef.current && !signal?.aborted) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadTasks(controller.signal);
    const timer = setInterval(() => {
      void loadTasks();
    }, 60_000);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [loadTasks]);

  const stats = useMemo(() => computeStats(tasks), [tasks]);

  return {
    tasks,
    stats,
    isLoading,
    isFallback,
    refresh: loadTasks,
    statusOrder: STATUS_ORDER,
  };
}
