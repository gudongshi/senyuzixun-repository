import BottomTicker from './BottomTicker';
import CenterMapChart from './CenterMapChart';
import CenterTaskChart from './CenterTaskChart';
import LeftCommandPanel, {
  type DashboardCeoMetrics,
  type DashboardKpi,
  type DashboardPagination,
  type DashboardProject,
} from './LeftCommandPanel';
import RightInsightPanel from './RightInsightPanel';
import { TICKER_ITEMS } from '../../mock/tickerData';
import type { DashboardCenterMode } from './DashboardHeader';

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

interface DashboardCommandLayoutProps {
  mode: DashboardCenterMode;
  kpis: DashboardKpi[];
  ceoMetrics: DashboardCeoMetrics;
  projects: DashboardProject[];
  projectsLoading: boolean;
  projectsError: string | null;
  projectPagination: DashboardPagination;
  analysisWarnings: string[];
  analysisWarningProjectCount: number;
  riskAlerts: RiskAlertLike[];
  overallRisk: OverallRiskLike | null;
  onProjectClick: (project: DashboardProject) => void;
  onRefreshProjects: () => void;
  onProjectPageChange: (page: number) => void;
  onAlertClick: (alert: RiskAlertLike) => void;
  onRiskClick: (type: 'task' | 'project', filter: 'high' | 'all') => void;
  onOpenMeeting: () => void;
}

/**
 * 大屏核心聚合布局
 *
 * 顶部：Header（Logo / 时间 / 人数 / 项目-任务切换）
 * 中部：左 25% 指标与项目表｜中 50% 地图/任务拓扑｜右 25% 健康度与风险
 * 底部：40px 综合滚动播报
 */
export default function DashboardCommandLayout({
  mode,
  kpis,
  ceoMetrics,
  projects,
  projectsLoading,
  projectsError,
  projectPagination,
  analysisWarnings,
  analysisWarningProjectCount,
  riskAlerts,
  overallRisk,
  onProjectClick,
  onRefreshProjects,
  onProjectPageChange,
  onAlertClick,
  onRiskClick,
  onOpenMeeting,
}: DashboardCommandLayoutProps) {
  return (
    <div className="relative z-[1] flex min-h-0 flex-1 flex-col">
      <main className="min-h-0 flex-1 overflow-y-auto p-2 md:p-3 lg:overflow-hidden">
        <div className="grid min-h-0 grid-cols-1 gap-2.5 lg:h-full lg:grid-cols-12 lg:gap-3">
          {/* 左侧 25%：紧凑指标 + 整体资金盘 + 项目总表 */}
          <aside className="order-2 h-[520px] min-h-0 lg:order-1 lg:col-span-3 lg:h-auto">
            <LeftCommandPanel
              kpis={kpis}
              ceoMetrics={ceoMetrics}
              projects={projects}
              projectsLoading={projectsLoading}
              projectsError={projectsError}
              pagination={projectPagination}
              analysisWarnings={analysisWarnings}
              analysisWarningProjectCount={analysisWarningProjectCount}
              onProjectClick={onProjectClick}
              onRefreshProjects={onRefreshProjects}
              onProjectPageChange={onProjectPageChange}
              onOpenMeeting={onOpenMeeting}
            />
          </aside>

          {/* 中间 50%：地图 / 任务拓扑 */}
          <section className="order-1 h-[460px] min-h-0 min-w-0 lg:order-2 lg:col-span-6 lg:h-auto">
            {mode === 'project' ? <CenterMapChart /> : <CenterTaskChart />}
          </section>

          {/* 右侧 25%：健康度 + 核心风险 */}
          <aside className="order-3 h-[460px] min-h-0 lg:col-span-3 lg:h-auto">
            <RightInsightPanel
              ceoMetrics={ceoMetrics}
              overallRisk={overallRisk}
              projects={projects}
              riskAlerts={riskAlerts}
              onAlertClick={onAlertClick}
              onRiskClick={onRiskClick}
            />
          </aside>
        </div>
      </main>

      <BottomTicker items={TICKER_ITEMS} />
    </div>
  );
}
