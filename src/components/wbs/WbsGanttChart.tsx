import { useEffect, useMemo, useRef } from 'react';
import * as echarts from 'echarts';
import type { WbsNode, WbsTreeNode } from '../../utils/wbsTree';

interface WbsGanttChartProps {
  tree: WbsTreeNode[];
}

interface GanttRow {
  node: WbsNode;
  depth: number;
  label: string;
  plannedStart: number | null;
  plannedEnd: number | null;
  actualStart: number | null;
  actualEnd: number | null;
}

const PLAN_COLOR = '#93c5fd'; // 浅蓝：计划工期
const ACTUAL_COLOR = '#1d4ed8'; // 深蓝：实际进度

function parseDate(value?: string | null): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!match) return null;

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function startOfToday(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function formatDate(ms: number | null): string {
  if (ms === null) return '—';
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[char] || char;
  });
}

/**
 * 将 WBS 树按先序展开为甘特图行。
 * 只保留填写了计划/实际日期的节点；缩进通过全角空格体现在 Y 轴标签上。
 */
function buildGanttRows(tree: WbsTreeNode[]): GanttRow[] {
  const today = startOfToday();
  const rows: GanttRow[] = [];

  const walk = (nodes: WbsTreeNode[], depth: number) => {
    for (const node of nodes) {
      const plannedStart = parseDate(node.planned_start_date);
      const plannedEnd = parseDate(node.planned_end_date) ?? plannedStart;

      const actualStart = parseDate(node.actual_start_date);
      let actualEnd = parseDate(node.actual_end_date);
      if (actualEnd === null && actualStart !== null) {
        // 未填实际结束日期时，实际进度条一直画到今天
        actualEnd = today;
      }
      if (actualStart !== null && actualEnd !== null) {
        actualEnd = Math.max(actualEnd, actualStart);
      }

      if (plannedStart !== null || actualStart !== null) {
        rows.push({
          node,
          depth,
          label: `${'　'.repeat(depth)}${node.node_name || `节点 ${node.id}`}`,
          plannedStart,
          plannedEnd,
          actualStart,
          actualEnd,
        });
      }

      if (node.children.length > 0) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(tree, 0);
  return rows;
}

/**
 * WBS 甘特图（ECharts custom series）
 *
 * - X 轴：日期时间轴
 * - Y 轴：WBS 节点名称（按树层级缩进）
 * - 浅蓝条：planned_start_date → planned_end_date
 * - 深蓝条：actual_start_date → actual_end_date（未填结束日期则画到今天），叠加在计划条上
 */
export default function WbsGanttChart({ tree }: WbsGanttChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const rows = useMemo(() => buildGanttRows(tree), [tree]);
  const chartHeight = Math.max(260, rows.length * 34 + 72);

  const option = useMemo<any>(() => {
    // 数据维度：0=开始时间，1=结束时间，2=Y 轴分类下标，3=节点行数据（供 tooltip 使用）
    const plannedData = rows.flatMap((row, index) =>
      row.plannedStart !== null
        ? [[row.plannedStart, row.plannedEnd ?? row.plannedStart, index, row]]
        : [],
    );
    const actualData = rows.flatMap((row, index) =>
      row.actualStart !== null
        ? [[row.actualStart, row.actualEnd ?? row.actualStart, index, row]]
        : [],
    );

    const renderBar =
      (heightRatio: number, fill: string, opacity: number, stroke?: string) =>
      (_params: any, api: any) => {
        const start = Number(api.value(0));
        const end = Number(api.value(1));
        const categoryIndex = Number(api.value(2));

        const startPoint = api.coord([start, categoryIndex]);
        const endPoint = api.coord([end, categoryIndex]);
        const bandHeight = api.size([0, 1])[1] || 24;
        const height = Math.max(6, bandHeight * heightRatio);
        const width = Math.max(2, endPoint[0] - startPoint[0]);

        return {
          type: 'rect',
          shape: {
            x: startPoint[0],
            y: startPoint[1] - height / 2,
            width,
            height,
            r: Math.min(3, height / 2),
          },
          style: {
            fill,
            opacity,
            stroke: stroke || 'transparent',
            lineWidth: stroke ? 1 : 0,
          },
        };
      };

    return {
      color: [PLAN_COLOR, ACTUAL_COLOR],
      animation: false,
      legend: {
        top: 2,
        right: 8,
        itemWidth: 10,
        itemHeight: 8,
        textStyle: { fontSize: 10, color: '#475569' },
        data: ['计划工期', '实际进度'],
      },
      grid: {
        left: 186,
        right: 24,
        top: 30,
        bottom: 24,
        containLabel: false,
      },
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(15,23,42,0.96)',
        borderColor: 'rgba(59,130,246,0.45)',
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { color: '#e2e8f0', fontSize: 11 },
        formatter: (params: any) => {
          const row: GanttRow | undefined = params?.data?.[3];
          if (!row) return params?.name || '';

          const node = row.node;
          const weight = Number(node.planned_weight ?? 0);
          const progress = Number(node.actual_progress ?? 0);

          return `
            <div style="font-weight:600;font-size:12px;margin-bottom:4px;color:#f8fafc;">
              ${escapeHtml(node.node_name)}
            </div>
            <div>计划：${formatDate(row.plannedStart)} ~ ${formatDate(row.plannedEnd)}</div>
            <div>实际：${formatDate(row.actualStart)} ~ ${formatDate(row.actualEnd)}</div>
            <div>权重：${escapeHtml(Number.isInteger(weight) ? weight : weight.toFixed(2))}　进度：${progress.toFixed(0)}%</div>
            <div>状态：${escapeHtml(node.status || '未开始')}</div>
          `;
        },
      },
      xAxis: {
        type: 'time',
        boundaryGap: ['4%', '4%'],
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisTick: { show: false },
        axisLabel: {
          color: '#64748b',
          fontSize: 10,
          hideOverlap: true,
          formatter: (value: number) => {
            const date = new Date(value);
            return `${date.getMonth() + 1}/${date.getDate()}`;
          },
        },
        splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((row) => row.label),
        inverse: true,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#e2e8f0' } },
        axisLabel: {
          color: '#334155',
          fontSize: 10,
          width: 172,
          overflow: 'truncate',
        },
        splitLine: { lineStyle: { color: '#f1f5f9' } },
      },
      series: [
        {
          name: '计划工期',
          type: 'custom',
          renderItem: renderBar(0.52, PLAN_COLOR, 0.95),
          itemStyle: { color: PLAN_COLOR },
          encode: { x: [0, 1], y: 2 },
          data: plannedData,
        },
        {
          name: '实际进度',
          type: 'custom',
          renderItem: renderBar(0.24, ACTUAL_COLOR, 1, '#1e40af'),
          itemStyle: { color: ACTUAL_COLOR },
          encode: { x: [0, 1], y: 2 },
          data: actualData,
          z: 3,
        },
      ],
    };
  }, [rows]);

  useEffect(() => {
    if (!containerRef.current) return;

    const chart = echarts.init(containerRef.current, undefined, {
      renderer: 'canvas',
    });
    chartRef.current = chart;

    if (import.meta.env.DEV) {
      (window as any).__senyuWbsGantt = chart;
    }

    const resize = () => chart.resize();
    const observer = new ResizeObserver(resize);
    observer.observe(containerRef.current);
    window.addEventListener('resize', resize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
      chart.dispose();
      chartRef.current = null;
      if (import.meta.env.DEV) {
        delete (window as any).__senyuWbsGantt;
      }
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, true);
    chartRef.current?.resize();
  }, [option, chartHeight]);

  return (
    <div className="relative w-full">
      <div
        ref={containerRef}
        data-testid="wbs-gantt-chart"
        className="w-full"
        style={{ height: chartHeight }}
      />
      {rows.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg bg-white/90 text-center">
          <p className="text-xs text-slate-500">
            暂无已排期节点，请先为 WBS 节点填写计划开始 / 结束日期
          </p>
          <p className="mt-1 text-[10px] text-slate-400">
            只有填写了日期字段的节点才会在甘特图中显示（最小刻度：1 天）
          </p>
        </div>
      )}
    </div>
  );
}
