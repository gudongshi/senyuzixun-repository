import AiDailyBrief from './AiDailyBrief';
import BottomTicker from './BottomTicker';
import CenterMapChart from './CenterMapChart';
import CenterTaskChart from './CenterTaskChart';
import KpiCardsGrid from './KpiCardsGrid';
import {
  ContractPanoramaPanel,
  ProjectFundsPanel,
  ProjectHealthPanel,
  ProjectTablePanel,
} from './ProjectPanels';
import {
  TaskCoreSituationPanel,
  TaskRiskPanel,
  TaskStatusRingPanel,
  TaskTablePanel,
} from './TaskPanels';
import { useTaskSnapshot } from './useTaskSnapshot';
import type { DashboardCenterMode } from './DashboardHeader';
import type {
  DashboardCeoMetrics,
  DashboardKpi,
  DashboardPagination,
  DashboardProject,
  OverallRiskLike,
  RiskAlertLike,
  TaskRow,
} from './types';
import type { TickerItem } from '../../mock/tickerData';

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
  onTaskClick: (task: TaskRow) => void;
  /** v20.8.1：跑马灯风险预警下钻（任务/项目详情） */
  onTickerEntityClick?: (item: TickerItem) => void;
}

/**
 * 大屏核心聚合布局（20% / 60% / 20%）
 *
 * project 模式：
 *   左：全局 KPI 卡（v20.28.0） + 项目总表 + 合同全景滚动表（压缩）
 *   中：天津地图（向右偏转 + 阴影）
 *   右：CEO 驾驶舱/整体资金盘 + 全盘项目健康度
 *
 * task 模式：
 *   左：核心态势（任务指标） + 任务总表
 *   中：任务作战拓扑（60%）
 *   右：任务状态分布环形图 + 任务风险播报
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
  onTaskClick,
  onTickerEntityClick,
}: DashboardCommandLayoutProps) {
  const taskSnapshot = useTaskSnapshot();

  const leftPanel =
    mode === 'project' ? (
      <div className="flex h-full min-h-0 flex-col gap-2.5">
        {/* v20.28.0：复用已拉取的 kpis，前置 4 张全局 KPI 卡（2×2 / 窄屏 4×1） */}
        <KpiCardsGrid kpis={kpis} />
        {/* 剩余高度按 3:2 分配：项目总表占主要高度，合同全景缩小 */}
        <div className="min-h-0 flex-[3]">
          <ProjectTablePanel
            projects={projects}
            projectsLoading={projectsLoading}
            projectsError={projectsError}
            pagination={projectPagination}
            onProjectClick={onProjectClick}
            onRefreshProjects={onRefreshProjects}
            onProjectPageChange={onProjectPageChange}
          />
        </div>
        <div className="min-h-0 flex-[2]">
          <ContractPanoramaPanel />
        </div>
      </div>
    ) : (
      <div className="flex h-full min-h-0 flex-col gap-2.5">
        <TaskCoreSituationPanel
          stats={taskSnapshot.stats}
          isLoading={taskSnapshot.isLoading}
          isFallback={taskSnapshot.isFallback}
          onOpenMeeting={onOpenMeeting}
        />
        <TaskTablePanel
          tasks={taskSnapshot.tasks}
          isLoading={taskSnapshot.isLoading}
          isFallback={taskSnapshot.isFallback}
          onTaskClick={onTaskClick}
        />
      </div>
    );

  const rightPanel =
    mode === 'project' ? (
      <div className="flex h-full min-h-0 flex-col gap-2.5">
        <div className="min-h-0 flex-1">
          <ProjectFundsPanel
            ceoMetrics={ceoMetrics}
            analysisWarnings={analysisWarnings}
            analysisWarningProjectCount={analysisWarningProjectCount}
          />
        </div>
        <div className="min-h-0 flex-1">
          <ProjectHealthPanel
            ceoMetrics={ceoMetrics}
            overallRisk={overallRisk}
            projects={projects}
            onRiskClick={onRiskClick}
          />
        </div>
      </div>
    ) : (
      <div className="flex h-full min-h-0 flex-col gap-2.5">
        <div className="min-h-0 flex-1">
          <TaskStatusRingPanel stats={taskSnapshot.stats} />
        </div>
        <div className="min-h-0 flex-1">
          <TaskRiskPanel
            tasks={taskSnapshot.tasks}
            riskAlerts={riskAlerts}
            stats={taskSnapshot.stats}
            onTaskClick={onTaskClick}
            onOpenHighRisk={() => onRiskClick('task', 'high')}
          />
        </div>
      </div>
    );

  return (
    <div className="relative z-[1] flex min-h-0 flex-1 flex-col">
      <main className="min-h-0 w-full max-w-full flex-1 overflow-y-auto overflow-x-hidden p-2 md:p-3 lg:overflow-hidden">
        {/*
          大屏（lg+）：严格 20% / 60% / 20%，单行 1fr 栅格撑满 main 剩余高度。
          窄屏（<lg）：单列上下堆叠，使用固定高度便于触屏滚动。
          ⚠️ lg 下必须显式 h-full + grid-rows-1，避免栅格项被内容撑高后被 overflow-hidden 裁切。
        */}
        <div className="grid min-h-0 w-full min-w-0 grid-cols-1 gap-2.5 lg:h-full lg:grid-cols-10 lg:grid-rows-1 lg:gap-3">
          {/* v20.28.0：窄屏左栏置顶（KPI 卡在最上方，4 列 1 行）；lg 维持 20/60/20 */}
          <aside className="order-1 h-[620px] w-full min-w-0 max-w-full lg:order-1 lg:col-span-2 lg:h-full lg:min-h-0">
            {leftPanel}
          </aside>

          <section className="order-2 h-[480px] w-full min-w-0 max-w-full lg:order-2 lg:col-span-6 lg:h-full lg:min-h-0">
            {mode === 'project' ? (
              <CenterMapChart />
            ) : (
              <CenterTaskChart
                stats={taskSnapshot.stats}
                isLoading={taskSnapshot.isLoading}
                isFallback={taskSnapshot.isFallback}
                onRefresh={taskSnapshot.refresh}
              />
            )}
          </section>

          <aside className="order-3 h-[480px] w-full min-w-0 max-w-full lg:col-span-2 lg:h-full lg:min-h-0">
            {rightPanel}
          </aside>
        </div>
      </main>

      <BottomTicker onEntityClick={onTickerEntityClick} />

      {/* v20.14.1：AI 今日核心态势简报 · HUD 悬浮自动隐退层 */}
      <AiDailyBrief />
    </div>
  );
}
