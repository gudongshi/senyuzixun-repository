import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { ArrowLeft, MapPin, Radar, X } from 'lucide-react';
// @ts-ignore - Vite 原生支持 JSON 导入
import tianjinGeo from '../../mock/tianjin.geo.json';
// @ts-ignore - Vite 原生支持 JSON 导入
import mapRaw from '../../mock/mapData.json';

type Health = '健康' | '关注' | '风险';
type ProjectStatus = '进行中' | '已结项' | '筹备中' | '暂停';

interface MapPoint {
  id: string;
  contractId: number;
  clientName: string;
  contractName: string;
  contractAmount: number;
  contractAmountWan: number;
  signDate: string | null;
  projectAddress: string;
  district: string;
  lng: number;
  lat: number;
  projectStatus: ProjectStatus;
  health: Health;
  healthScore: number;
  progress: number;
  rank: number;
}

const MAP_DATA = mapRaw as unknown as {
  generatedAt: string;
  count: number;
  amountTotalWan: number;
  disclaimer: string;
  data: MapPoint[];
};

const HEALTH_COLORS: Record<Health, string> = {
  健康: '#34d399',
  关注: '#fbbf24',
  风险: '#fb7185',
};

const HEALTH_GLOWS: Record<Health, string> = {
  健康: 'rgba(52,211,153,0.65)',
  关注: 'rgba(251,191,36,0.65)',
  风险: 'rgba(251,113,133,0.75)',
};

type MapFilter = 'all' | 'ongoing' | 'risk';

const FILTERS: { key: MapFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'ongoing', label: '进行中' },
  { key: 'risk', label: '风险项目' },
];

const HEALTH_LEGEND: Health[] = ['健康', '关注', '风险'];

/** 全市初始视角：正南正北 2D 平面；留出上下边距，避免全貌被裁切 */
const INITIAL_CENTER: [number, number] = [117.32, 39.36];
const INITIAL_ZOOM = 1.02;

/** 区县下钻缩放：小面积区放大更多，大面积区放大更少 */
const DISTRICT_ZOOM: Record<string, number> = {
  和平区: 6.5,
  红桥区: 6.2,
  南开区: 6.0,
  河北区: 5.8,
  河西区: 5.8,
  河东区: 5.5,
  东丽区: 4.2,
  西青区: 3.8,
  津南区: 3.8,
  北辰区: 3.6,
  宁河区: 3.2,
  静海区: 3.0,
  武清区: 2.5,
  宝坻区: 2.5,
  蓟州区: 2.5,
  滨海新区: 2.2,
};

interface DistrictMeta {
  center: [number, number];
  /** 区县 GeoJSON 包围盒的长边（经纬度跨度） */
  span: number;
}

function walkLngLat(
  coords: any,
  visitor: (lng: number, lat: number) => void,
): void {
  if (
    Array.isArray(coords) &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number'
  ) {
    visitor(Number(coords[0]), Number(coords[1]));
    return;
  }
  if (Array.isArray(coords)) {
    coords.forEach((child) => walkLngLat(child, visitor));
  }
}

/** 从 GeoJSON 读取 16 个区县的中心点 + 包围盒 */
const DISTRICT_META: Record<string, DistrictMeta> = {};

(tianjinGeo as any).features?.forEach((feature: any) => {
  const name = feature?.properties?.name;
  const center = feature?.properties?.centroid || feature?.properties?.center;
  if (!name || !Array.isArray(center) || center.length < 2) return;

  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  walkLngLat(feature?.geometry?.coordinates, (lng, lat) => {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  });

  const span = Number.isFinite(minLng)
    ? Math.max(maxLng - minLng, maxLat - minLat)
    : 0.2;

  DISTRICT_META[name] = {
    center: [Number(center[0]), Number(center[1])],
    span,
  };
});

const DISTRICT_CENTERS: Record<string, [number, number]> = {};
Object.entries(DISTRICT_META).forEach(([name, meta]) => {
  DISTRICT_CENTERS[name] = meta.center;
});

/** 字典优先；缺失时按包围盒动态估算（面积越小，zoom 越大） */
function getDistrictZoom(name: string): number {
  const fixed = DISTRICT_ZOOM[name];
  if (fixed) return fixed;

  const span = DISTRICT_META[name]?.span ?? 0.2;
  return Math.max(
    2.2,
    Math.min(7, Number((1.5 / Math.max(span, 0.04)).toFixed(1))),
  );
}

echarts.registerMap('senyu-tianjin', tianjinGeo as any);

function formatWan(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return '0';
  if (Math.abs(amount) >= 1e8) return `${(amount / 1e8).toFixed(2)}亿`;
  return `${Math.round(amount / 1e4).toLocaleString('zh-CN')}万`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function CenterMapChart() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [filter, setFilter] = useState<MapFilter>('all');
  const [selected, setSelected] = useState<MapPoint | null>(null);
  const [drill, setDrill] = useState<{
    name: string;
    center: [number, number];
    zoom: number;
  } | null>(null);

  const allPoints = MAP_DATA.data;
  const districtPointCount = drill
    ? allPoints.filter((item) => item.district === drill.name).length
    : 0;

  const filteredPoints = useMemo(() => {
    if (filter === 'ongoing') {
      return allPoints.filter((item) => item.projectStatus === '进行中');
    }
    if (filter === 'risk') {
      return allPoints.filter((item) => item.health === '风险');
    }
    return allPoints;
  }, [allPoints, filter]);

  const stats = useMemo(() => {
    const ongoing = allPoints.filter((item) => item.projectStatus === '进行中').length;
    const risk = allPoints.filter((item) => item.health === '风险').length;
    const attention = allPoints.filter((item) => item.health === '关注').length;
    const healthy = allPoints.filter((item) => item.health === '健康').length;
    return {
      total: allPoints.length,
      ongoing,
      risk,
      attention,
      healthy,
      amountWan: MAP_DATA.amountTotalWan,
    };
  }, [allPoints]);

  const option = useMemo(() => {
    const points = filteredPoints.map((item) => ({
      ...item,
      name: item.clientName,
      value: [item.lng, item.lat, item.contractAmount],
      itemStyle: {
        color: HEALTH_COLORS[item.health],
        shadowBlur: 14,
        shadowColor: HEALTH_GLOWS[item.health],
      },
    }));

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: 'rgba(2, 12, 27, 0.95)',
        borderColor: 'rgba(34, 211, 238, 0.35)',
        borderWidth: 1,
        padding: 10,
        textStyle: { color: '#dbeafe', fontSize: 12 },
        formatter: (params: any) => {
          const point = params.data as MapPoint | undefined;
          if (!point) return '';
          const color = HEALTH_COLORS[point.health] || '#22d3ee';
          return `
            <div style="font-size:13px;font-weight:700;color:#e0f2fe;margin-bottom:5px;max-width:260px;white-space:normal;line-height:1.35;">
              ${escapeHtml(point.clientName)}
            </div>
            <div style="color:#94a3b8;font-size:11px;margin-bottom:6px;max-width:260px;white-space:normal;line-height:1.35;">
              ${escapeHtml(point.contractName)}
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <span>合同额：<b style="color:#67e8f9">¥${escapeHtml(formatWan(point.contractAmount))}</b></span>
              <span>区域：<b style="color:#cbd5e1">${escapeHtml(point.district)}</b></span>
            </div>
            <div style="margin-top:4px;display:flex;gap:10px;flex-wrap:wrap;">
              <span>状态：<b style="color:#e2e8f0">${escapeHtml(point.projectStatus)}</b></span>
              <span>健康度：<b style="color:${color}">${escapeHtml(point.health)} · ${point.healthScore}</b></span>
            </div>
            <div style="margin-top:4px;">进度：<b style="color:#67e8f9">${point.progress}%</b></div>
            <div style="margin-top:6px;color:#64748b;font-size:10px;max-width:260px;white-space:normal;line-height:1.35;">
              ${escapeHtml(point.projectAddress)}
            </div>
          `;
        },
      },
      geo: {
        map: 'senyu-tianjin',
        roam: true,
        center: drill ? drill.center : INITIAL_CENTER,
        zoom: drill ? drill.zoom : INITIAL_ZOOM,
        aspectScale: 1.02,
        layoutCenter: ['50%', '52%'],
        layoutSize: '95%',
        scaleLimit: { min: 0.7, max: 10 },
        itemStyle: {
          areaColor: '#071a33',
          borderColor: 'rgba(34, 211, 238, 0.42)',
          borderWidth: 1,
          shadowColor: 'rgba(0, 242, 255, 0.22)',
          shadowBlur: 18,
        },
        emphasis: {
          itemStyle: {
            areaColor: '#0b2a4a',
            borderColor: 'rgba(103, 232, 249, 0.9)',
            shadowBlur: 24,
          },
          label: {
            show: true,
            color: '#e0f2fe',
            fontSize: 12,
            fontWeight: 'bold',
            textBorderColor: 'rgba(2,12,27,0.9)',
            textBorderWidth: 3,
          },
        },
        select: {
          itemStyle: {
            areaColor: '#0c355e',
            borderColor: 'rgba(103, 232, 249, 1)',
          },
          label: { show: true },
        },
        label: { show: false },
      },
      series: [
        {
          name: '项目分布',
          type: 'effectScatter',
          coordinateSystem: 'geo',
          zlevel: 2,
          data: points,
          symbolSize: (value: number[]) => {
            const amount = Number(value?.[2] || 0);
            return Math.max(7, Math.min(24, Math.sqrt(amount / 10000) * 2.3));
          },
          rippleEffect: {
            brushType: 'stroke',
            scale: 3.8,
            period: 4.2,
          },
          label: {
            show: true,
            position: 'right',
            distance: 4,
            formatter: (params: any) => {
              const point = params.data as MapPoint;
              if (!point || point.rank > 5) return '';
              return point.clientName.length > 9
                ? `${point.clientName.slice(0, 9)}…`
                : point.clientName;
            },
            color: '#dbeafe',
            fontSize: 10,
            textBorderColor: 'rgba(2, 12, 27, 0.92)',
            textBorderWidth: 3,
          },
          emphasis: {
            scale: 1.35,
            label: { show: true },
            itemStyle: { shadowBlur: 22 },
          },
          selectedMode: false,
        },
      ],
    };
  }, [filteredPoints, drill]);

  useEffect(() => {
    if (!containerRef.current) return;

    const chart = echarts.init(containerRef.current, undefined, {
      renderer: 'canvas',
    });
    chartRef.current = chart;

    chart.on('click', (params: any) => {
      // 点击区县区域 → 下钻
      if (
        params?.componentType === 'geo' &&
        params?.name &&
        DISTRICT_CENTERS[params.name]
      ) {
        setDrill({
          name: params.name,
          center: DISTRICT_CENTERS[params.name],
          zoom: getDistrictZoom(params.name),
        });
        setSelected(null);
        return;
      }

      // 点击项目点位 → 查看项目详情
      if (params?.seriesType === 'effectScatter' && params?.data?.id) {
        setSelected(params.data as MapPoint);
      }
    });

    // 仅开发环境暴露，供 E2E 定位区县像素 / 验证下钻
    if (import.meta.env.DEV) {
      (window as any).__senyuMapChart = chart;
      (window as any).__senyuDrillToDistrict = (name: string) => {
        const center = DISTRICT_CENTERS[name];
        if (center) {
          setDrill({ name, center, zoom: getDistrictZoom(name) });
        }
      };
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
        delete (window as any).__senyuMapChart;
        delete (window as any).__senyuDrillToDistrict;
      }
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option as any, true);
  }, [option]);

  useEffect(() => {
    if (selected && !filteredPoints.some((item) => item.id === selected.id)) {
      setSelected(null);
    }
  }, [filteredPoints, selected]);

  return (
    <div
      data-testid="dashboard-center-map"
      className="flex h-full w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-cyan-500/15 bg-slate-900/30 backdrop-blur-sm"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-cyan-500/10 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/10 text-cyan-300">
            <Radar size={17} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-cyan-300">
              天津项目作战地图
            </h2>
            <p className="truncate text-[10px] text-slate-500">
              {drill ? (
                <>
                  当前：
                  <span className="font-semibold text-cyan-200">{drill.name}</span>
                  <span className="mx-1 text-slate-600">·</span>
                  {districtPointCount} 个项目
                  <span className="mx-1 text-slate-600">·</span>
                  已放大 {drill.zoom}x
                </>
              ) : (
                <>
                  2026 合同 Mock · {stats.total} 个项目 · 合同额 ¥
                  {formatWan(MAP_DATA.amountTotalWan * 10000)}
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 rounded-lg border border-cyan-500/15 bg-slate-950/50 p-1">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                filter === item.key
                  ? 'bg-cyan-500/20 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.18)]'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="map-radar-sweep absolute inset-0 opacity-70" />
          <div className="absolute left-1/2 top-1/2 size-[62%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-400/10" />
          <div className="absolute left-1/2 top-1/2 size-[42%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-400/10" />
          <div className="absolute left-1/2 top-1/2 size-[22%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-400/10" />
        </div>

        <div ref={containerRef} className="absolute inset-0 z-10" />

        {drill && (
          <button
            type="button"
            onClick={() => {
              setDrill(null);
              setSelected(null);
            }}
            className="absolute right-3 top-3 z-30 flex items-center gap-1.5 rounded-lg border border-cyan-400/45 bg-slate-950/95 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 shadow-[0_0_20px_rgba(34,211,238,0.28)] backdrop-blur transition-colors hover:bg-cyan-500/15"
          >
            <ArrowLeft size={13} />
            返回全市
          </button>
        )}

        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-1.5">
          <div className="rounded-lg border border-cyan-500/20 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">项目总数</div>
            <div className="text-sm font-bold text-cyan-300">{stats.total}</div>
          </div>
          <div className="rounded-lg border border-emerald-500/20 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">进行中</div>
            <div className="text-sm font-bold text-emerald-300">{stats.ongoing}</div>
          </div>
          <div className="rounded-lg border border-red-500/25 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">风险项目</div>
            <div className="text-sm font-bold text-red-300">{stats.risk}</div>
          </div>
          <div className="rounded-lg border border-amber-500/20 bg-slate-950/70 px-2.5 py-1 backdrop-blur">
            <div className="text-[9px] text-slate-500">合同额</div>
            <div className="text-sm font-bold text-amber-300">¥{formatWan(stats.amountWan * 10000)}</div>
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-2 right-3 z-20 rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-300/80">
          Mock 数据 · 不回写业务表
        </div>

        {selected && (
          <div className="absolute bottom-3 left-3 z-30 w-[min(300px,calc(100%-24px))] rounded-xl border border-cyan-500/30 bg-slate-950/95 p-3 shadow-2xl shadow-cyan-950/50 backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-cyan-200">
                  {selected.clientName}
                </div>
                <div className="mt-0.5 line-clamp-2 text-[10px] text-slate-500">
                  {selected.contractName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
                aria-label="关闭项目信息"
              >
                <X size={13} />
              </button>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
              <div className="rounded bg-slate-900/80 px-2 py-1">
                <div className="text-slate-500">合同额</div>
                <div className="font-semibold text-amber-300">
                  ¥{formatWan(selected.contractAmount)}
                </div>
              </div>
              <div className="rounded bg-slate-900/80 px-2 py-1">
                <div className="text-slate-500">健康度</div>
                <div
                  className="font-semibold"
                  style={{ color: HEALTH_COLORS[selected.health] }}
                >
                  {selected.health} · {selected.healthScore}
                </div>
              </div>
              <div className="rounded bg-slate-900/80 px-2 py-1">
                <div className="text-slate-500">状态</div>
                <div className="font-semibold text-slate-200">{selected.projectStatus}</div>
              </div>
              <div className="rounded bg-slate-900/80 px-2 py-1">
                <div className="text-slate-500">进度</div>
                <div className="font-semibold text-cyan-300">{selected.progress}%</div>
              </div>
            </div>

            <div className="mt-2 flex items-start gap-1.5 text-[10px] text-slate-400">
              <MapPin size={12} className="mt-0.5 shrink-0 text-cyan-400" />
              <span className="line-clamp-2">{selected.projectAddress}</span>
            </div>
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-cyan-500/10 px-3 py-1.5">
        <div className="flex items-center gap-3">
          {HEALTH_LEGEND.map((health) => (
            <span key={health} className="flex items-center gap-1 text-[10px] text-slate-400">
              <span
                className="size-1.5 rounded-full"
                style={{ background: HEALTH_COLORS[health] }}
              />
              {health}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <span className="text-cyan-500/70">点击区县可下钻</span>
          <span>健康 {stats.healthy}</span>
          <span>关注 {stats.attention}</span>
          <span className="text-red-300/80">风险 {stats.risk}</span>
          <span>{MAP_DATA.count} 个合同点</span>
        </div>
      </div>
    </div>
  );
}
