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
  aiAnalysisResult?: any;
  ai_analysis_result?: any;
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

export interface RiskAlertLike {
  type: 'task' | 'project';
  id: number;
  name: string;
  issue: string;
  level: string;
}

export interface OverallRiskLike {
  score: number;
  level: string;
  totalTasks: number;
  highRiskTasks: number;
  totalProjects: number;
  highRiskProjects: number;
}

export type TaskStatusKey = '未开始' | '进行中' | '已完成' | '已暂停' | '已取消';

export interface TaskRow {
  id: number | string;
  '任务名称'?: string;
  '任务分类'?: string;
  '状态'?: string;
  '风险等级'?: string;
  '当前进度(%)'?: number | string;
  '所属项目'?: string;
  '责任人'?: string;
  project_id?: number | string | null;
  risk_score?: number | string;
  created_at?: string;
  __org?: string;
}

export interface TaskStats {
  total: number;
  statusCounts: Record<TaskStatusKey, number>;
  highRisk: number;
  completed: number;
  completionRate: number;
  independent: number;
  thisMonthNew: number;
  inProgress: number;
  categories: [string, number][];
  topRiskTasks: TaskRow[];
}
