import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { GitBranch, RefreshCw, ShieldAlert, X } from 'lucide-react';

interface TaskRow {
  id: number | string;
  '任务名称'?: string;
  '任务分类'?: string;
  '状态'?: string;
  '风险等级'?: string;
  '当前进度(%)'?: number | string;
  '所属项目'?: string;
  project_id?: number | string | null;
  risk_score?: number | string;
  __org?: string;
}

type StatusKey = '未开始' | '进行中' | '已完成' | '已暂停' | '已取消';

interface GraphNode {
  id: string;
  name: string;
  value: number;
  x: number;
  y: number;
  symbolSize: number;
  itemStyle: { color: string; shadowBlur?: number; shadowColor?: string };
  label?: Record<string, unknown>;
  tooltip?: { show?: boolean };
  silent?: boolean;
  __kind: 'center' | 'status' | 'category';
  __color: string;
}

interface GraphLink {
  source: string;
  target: string;
  lineStyle?: Record<string, unknown>;
}

const STATUS_ORDER: StatusKey[] = ['未开始', '进行中', '已完成', '已暂停', '已取消'];

const STATUS_COLORS: Record<StatusKey, string> = {
  未开始: '#64748b',
  进行中: '#22d3ee',
  已完成: '#34d399',
  已暂停: '#fbbf24',
  已取消: '#94a3b8',
};

const CATEGORY_COLORS = ['#a78bfa', '#60a5fa', '#f472b6', '#facc15', '#2dd4bf'];

const FALLBACK_TASKS: TaskRow[] = [
  { id: 'mock-1', '任务名称': '滨海新区项目前期策划', '任务分类': '前期咨询', '状态': '进行中', '风险等级': '低风险', '当前进度(%)': 62, risk_score: 28, __org: '森宇' },
  { id: 'mock-2', '任务名称': '全过程造价控制', '任务分类': '造价咨询', '状态': '进行中', '风险等级': '中风险', '当前进度(%)': 48, risk_score: 55, __org: '森宇' },
  { id: 'mock-3', '任务名称': '合同结算审核', '任务分类': '合同管理', '状态': '已完成', '风险等级': '低风险', '当前进度(%)': 100, risk_score: 12, __org: '森宇' },
  { id: 'mock-4', '任务名称': '现场进度复核', '任务分类': '项目管理', '状态': '未开始', '风险等级': '低风险', '当前进度(%)': 0, risk_score: 18, __org: '森宇' },
  { id: 'mock-5', '任务名称': '风险专项排查', '任务分类': '风控', '状态': '进行中', '风险等级': '高风险', '当前进度(%)': 35, risk_score: 82, __org: '风控中心' },
  { id: 'mock-6', '任务名称': '资金回款跟踪', '任务分类': '财务', '状态': '进行中', '风险等级': '高风险', '当前进度(%)': 28, risk_score: 78, __org: '风控中心' },
  { id: 'mock-7', '任务名称': '档案归档检查', '任务分类': '综合管理', '状态': '已完成', '风险等级': '低风险', '当前进度(%)': 100, risk_score: 10, __org: '森宇' },
  { id: 'mock-8', '任务名称': '招标文件复核', '任务分类': '招标代理', '状态': '已暂停', '风险等级': '中风险', '当前进度(%)': 42, risk_score: 61, __org: '森宇' },
  { id: 'mock-9', '任务名称': '监理月报审核', '任务分类': '项目管理', '状态': '进行中', '风险等级': '低风险', '当前进度(%)': 71, risk_score: 22, __org: '森宇' },
  { id: 'mock-10', '任务名称': '客户满意度回访', '任务分类': '客户管理', '状态': '已完成', '风险等级': '低风险', '当前进度(%)': 100, risk_score: 8, __org: '森宇' },
  { id: 'mock-11', '任务名称': '合同条款法律审查', '任务分类': '法务', '状态': '进行中', '风险等级': '中风险', '当前进度(%)': 53, risk_score: 58, __org: '风控中心' },
  { id: 'mock-12', '任务名称': '季度经营分析', '任务分类': '财务', '状态': '未开始', '风险等级': '低风险', '当前进度(%)': 0, risk_score: 15, __org: '森宇' },
];

function normalizeStatus(raw: string | undefined): StatusKey {
  const text = String(raw || '').trim();
  if (!text) return '未开始';
  if (text.includes('完成') || text.includes('结项') || text.includes('交付')) return '已完成';
  if (text.includes('暂停') || text.includes('挂起')) return '已暂停';
  if (text.includes('取消') || text.includes('终止')) return '已取消';
  if (text.includes('进行') || text.includes('执行') || text.includes('启动')) return '进行中';
  return '未开始';
}

function isHighRisk(task: TaskRow): boolean {
  const level = String(task['风险等级'] || '');
  const score = Number(task.risk_score ?? 0);
  return level.includes('高') || (!Number.isNaN(score) && score >= 70);
}

function polar(radius: number, angleDeg: number) {
  const angle = (angleDeg * Math.PI) / 180;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
  };
}

export default function CenterTaskChart() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFallback, setIsFallback] = useState(false);
  const [selected, setSelected] = useState<GraphNode | null>(null);

  const loadTasks = async (signal?: AbortSignal) => {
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

      const merged = responses.flat();
      if (merged.length > 0) {
        setTasks(merged);
        setIsFallback(false);
      } else {
        setTasks(FALLBACK_TASKS);
        setIsFallback(true);
      }
    } finally {
      setIsLoading(false);
    }
  };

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
  }, []);

  const stats = useMemo(() => {
    const total = tasks.length;
    const statusCounts: Record<StatusKey, number> = {
      未开始: 0,
      进行中: 0,
      已完成: 0,
      已暂停: 0,
      已取消: 0,
    };

    for (const task of tasks) {
      statusCounts[normalizeStatus(task['状态'])] += 1;
    }

    const highRisk = tasks.filter(isHighRisk).length;
    const completed = statusCounts['已完成'];
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const independent = tasks.filter((task) => {
      const projectName = String(task['所属项目'] || '').trim();
      const projectId = task.project_id;
      return !projectName && (projectId === null || projectId === undefined || projectId === '');
    }).length;

    const categoryCounts = new Map<string, number>();
    for (const task of tasks) {
      const category = String(task['任务分类'] || '未分类').trim() || '未分类';
      categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
    }

    const categories = [...categoryCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return {
      total,
      statusCounts,
      highRisk,
      completed,
      completionRate,
      independent,
      categories,
    };
  }, [tasks]);

  const graph = useMemo(() => {
    const nodes: GraphNode[] = [];
    const links: GraphLink[] = [];
    const maxStatusCount = Math.max(1, ...Object.values(stats.statusCounts));

    nodes.push({
      id: 'center',
      name: '任务总览',
      value: stats.total,
      x: 0,
      y: 0,
      symbolSize: 112,
      itemStyle: {
        color: '#0891b2',
        shadowBlur: 34,
        shadowColor: 'rgba(34,211,238,0.55)',
      },
      label: {
        fontSize: 17,
        fontWeight: 'bold',
        color: '#ecfeff',
        formatter: `任务总览\n{value|${stats.total}}`,
        rich: {
          value: {
            fontSize: 28,
            fontWeight: 'bold',
            color: '#67e8f9',
            lineHeight: 32,
          },
        },
      },
      __kind: 'center',
      __color: '#22d3ee',
    });

    const activeStatuses = STATUS_ORDER.filter(
      (status) => stats.statusCounts[status] > 0,
    );
    const statuses = activeStatuses.length > 0 ? activeStatuses : ['未开始'];
    const statusAngleStep = 360 / statuses.length;

    statuses.forEach((status, index) => {
      const count = stats.statusCounts[status];
      const { x, y } = polar(172, -90 + index * statusAngleStep);
      const size = 52 + Math.max(0, count / maxStatusCount) * 40;
      const color = STATUS_COLORS[status];
      nodes.push({
        id: `status-${status}`,
        name: status,
        value: count,
        x,
        y,
        symbolSize: size,
        itemStyle: {
          color,
          shadowBlur: 18,
          shadowColor: `${color}88`,
        },
        label: {
          formatter: `${status}\n{count|${count}}`,
          rich: {
            count: {
              fontSize: 17,
              fontWeight: 'bold',
              color: '#f8fafc',
            },
          },
        },
        __kind: 'status',
        __color: color,
      });
      links.push({
        source: 'center',
        target: `status-${status}`,
        lineStyle: { color: `${color}66`, width: 1.6 },
      });
    });

    const categoryAngleStep = stats.categories.length > 0
      ? 360 / stats.categories.length
      : 360;
    const maxCategoryCount = Math.max(
      1,
      ...stats.categories.map(([, count]) => count),
    );

    stats.categories.forEach(([name, count], index) => {
      const { x, y } = polar(318, -90 + 36 + index * categoryAngleStep);
      const color = CATEGORY_COLORS[index % CATEGORY_COLORS.length];
      const size = 40 + Math.max(0, count / maxCategoryCount) * 28;
      nodes.push({
        id: `category-${index}`,
        name,
        value: count,
        x,
        y,
        symbolSize: size,
        itemStyle: {
          color,
          shadowBlur: 14,
          shadowColor: `${color}77`,
        },
        label: {
          formatter: `${name}\n{count|${count}}`,
          rich: {
            count: {
              fontSize: 14,
              fontWeight: 'bold',
              color: '#f8fafc',
            },
          },
        },
        __kind: 'category',
        __color: color,
      });
      links.push({
        source: 'center',
        target: `category-${index}`,
        lineStyle: { color: `${color}44`, width: 1.2 },
      });
    });

    return { nodes, links };
  }, [stats]);

  const option = useMemo(
    () => ({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: 'rgba(2, 12, 27, 0.95)',
        borderColor: 'rgba(34, 211, 238, 0.35)',
        textStyle: { color: '#dbeafe', fontSize: 12 },
        formatter: (params: any) => {
          if (params.dataType === 'edge') return '';
          const node = params.data as GraphNode;
          if (!node) return '';
          return `
            <div style="font-size:12px;color:#94a3b8;">${
              node.__kind === 'center'
                ? '任务总览'
                : node.__kind === 'status'
                  ? '任务状态'
                  : '任务分类'
            }</div>
            <div style="font-size:14px;font-weight:700;color:${node.__color};margin-top:2px;">
              ${node.name} · ${node.value} 个任务
            </div>
          `;
        },
      },
      series: [
        {
          type: 'graph',
          layout: 'force',
          data: graph.nodes,
          links: graph.links,
          roam: true,
          zoom: 0.95,
          scaleLimit: { min: 0.55, max: 2.6 },
          force: {
            initLayout: 'circular',
            repulsion: 560,
            gravity: 0.18,
            friction: 0.62,
            edgeLength: [100, 170],
            layoutAnimation: false,
          },
          symbol: 'circle',
          edgeSymbol: ['none', 'none'],
          lineStyle: {
            color: 'rgba(34,211,238,0.18)',
            width: 1.2,
            curveness: 0.12,
          },
          label: {
            show: true,
            position: 'inside',
            color: '#e2e8f0',
            fontSize: 11,
            lineHeight: 15,
            formatter: (params: any) => {
              const node = params.data as GraphNode;
              if (node.__kind === 'center') return node.label?.formatter as string;
              return `${node.name}\n${node.value}`;
            },
          },
          emphasis: {
            focus: 'adjacency',
            scale: 1.18,
            label: { show: true },
            lineStyle: { width: 3, opacity: 0.9 },
          },
          blur: {
            itemStyle: { opacity: 0.35 },
            lineStyle: { opacity: 0.1 },
          },
          animationDuration: 1200,
          animationEasingUpdate: 'quinticInOut',
        },
      ],
    }),
    [graph],
  );

  useEffect(() => {
    if (!containerRef.current) return;

    const chart = echarts.init(containerRef.current, undefined, {
      renderer: 'canvas',
    });
    chartRef.current = chart;

    chart.on('click', (params: any) => {
      if (params?.dataType === 'node' && params?.data?.id) {
        setSelected(params.data as GraphNode);
      }
    });

    const resize = () => chart.resize();
    const observer = new ResizeObserver(resize);
    observer.observe(containerRef.current);
    window.addEventListener('resize', resize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option as any, true);
  }, [option]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/30 backdrop-blur-sm">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-cyan-500/10 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-violet-500/25 bg-violet-500/10 text-violet-300">
            <GitBranch size={17} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-cyan-300">
              任务作战拓扑
            </h2>
            <p className="truncate text-[10px] text-slate-500">
              森宇 + 风控中心 · 节点大小 = 任务数量
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isFallback && (
            <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-300">
              Mock 数据
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadTasks()}
            disabled={isLoading}
            className="flex items-center gap-1 rounded-lg border border-cyan-500/25 px-2 py-1 text-[10px] text-cyan-300 transition-colors hover:bg-cyan-500/10 disabled:opacity-50"
          >
            <RefreshCw size={11} className={isLoading ? 'animate-spin' : ''} />
            刷新
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute left-1/2 top-1/2 size-[46%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.10),transparent_68%)]" />
          <div className="map-radar-sweep absolute inset-0 opacity-40" />
        </div>

        <div ref={containerRef} className="absolute inset-0 z-10" />

        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-1.5">
          <div className="rounded-lg border border-cyan-500/20 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">任务总数</div>
            <div className="text-sm font-bold text-cyan-300">{stats.total}</div>
          </div>
          <div className="rounded-lg border border-emerald-500/20 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">已完成</div>
            <div className="text-sm font-bold text-emerald-300">{stats.completed}</div>
          </div>
          <div className="rounded-lg border border-amber-500/20 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">完成率</div>
            <div className="text-sm font-bold text-amber-300">{stats.completionRate}%</div>
          </div>
          <div className="rounded-lg border border-red-500/25 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">高风险</div>
            <div className="text-sm font-bold text-red-300">{stats.highRisk}</div>
          </div>
          <div className="rounded-lg border border-violet-500/25 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">独立任务</div>
            <div className="text-sm font-bold text-violet-300">{stats.independent}</div>
          </div>
        </div>

        {isLoading && tasks.length === 0 && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/40">
            <div className="flex items-center gap-2 rounded-lg border border-cyan-500/20 bg-slate-900/80 px-3 py-2 text-xs text-cyan-300">
              <RefreshCw size={13} className="animate-spin" />
              正在聚合任务数据...
            </div>
          </div>
        )}

        {selected && (
          <div className="absolute bottom-3 left-3 z-30 w-[min(280px,calc(100%-24px))] rounded-xl border border-cyan-500/30 bg-slate-950/95 p-3 shadow-2xl shadow-cyan-950/50 backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500">
                  {selected.__kind === 'center'
                    ? '任务总览'
                    : selected.__kind === 'status'
                      ? '任务状态'
                      : '任务分类'}
                </div>
                <div
                  className="truncate text-sm font-semibold"
                  style={{ color: selected.__color }}
                >
                  {selected.name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
                aria-label="关闭任务节点信息"
              >
                <X size={13} />
              </button>
            </div>
            <div className="mt-2 flex items-end gap-2">
              <span className="text-3xl font-extrabold text-cyan-300">
                {selected.value}
              </span>
              <span className="pb-1 text-[10px] text-slate-500">个任务</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${stats.total > 0 ? Math.min(100, (selected.value / stats.total) * 100) : 0}%`,
                  background: selected.__color,
                }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-cyan-500/10 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {STATUS_ORDER.filter((status) => stats.statusCounts[status] > 0).map((status) => (
            <span key={status} className="flex items-center gap-1 text-[10px] text-slate-400">
              <span
                className="size-1.5 rounded-full"
                style={{ background: STATUS_COLORS[status] }}
              />
              {status} {stats.statusCounts[status]}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-2.5 text-[10px] text-slate-500">
          <span>独立任务 {stats.independent}</span>
          <span className="flex items-center gap-1">
            <ShieldAlert size={11} className="text-red-400/80" />
            高风险任务 {stats.highRisk}
          </span>
        </div>
      </div>
    </div>
  );
}
