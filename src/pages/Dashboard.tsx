import TaskList from '../components/TaskList';
import TaskDetailDrawer from '../components/TaskDetailDrawer';
import { useEffect, useRef, useState, useCallback } from 'react';
import * as echarts from 'echarts';
import { X, RefreshCw, ChevronLeft, ChevronRight, FileText, Bot, Loader2, Building2, Video, Phone, Users, Search, Edit3, Send, Maximize2, Minimize2, AlertTriangle, TrendingUp, Activity, Wallet, ShieldAlert } from 'lucide-react';
import { rateLimitedAI } from '../utils/rateLimiter';
import { supabase } from '../lib/supabase';
import { toast } from 'sonner';

// ============================================================
// Mock Data（降级数据，API 失败时使用）
// ============================================================
const mockData = {
  rankings: [
    { name: '张伟', score: 98, completed: 45 },
    { name: '李娜', score: 95, completed: 42 },
    { name: '王强', score: 92, completed: 38 },
    { name: '刘芳', score: 89, completed: 36 },
    { name: '陈明', score: 87, completed: 34 }
  ]
};

// ============================================================
// CEO 驾驶舱指标
// TODO（后端待补字段）：
// 1. /api/stats/overview → kpi.profitAmount / profitRate（精确利润，目前用 合同额-目标成本 估算）
// 2. /api/stats/projects-overview → { weightedProgress, overdueProjects, healthyProjects }（已在本仓库后端补充）
// 3. /api/stats/overview → kpi.receivableAmount（应收总额；当前用合同总额代替）
// ============================================================
interface CeoMetrics {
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
  /** true = 后端数据不足时的兜底演示数据 */
  isMock: boolean;
}

const MOCK_CEO_METRICS: CeoMetrics = {
  profitAmount: 12_680_000,
  profitRate: 21.4,
  contractAmount: 59_200_000,
  targetCost: 46_520_000,
  avgProgress: 68.2,
  healthyProjects: 27,
  delayedProjects: 3,
  totalProjects: 30,
  receivedAmount: 36_200_000,
  receivableAmount: 59_200_000,
  unreceivedAmount: 23_000_000,
  collectionRate: 61.1,
  isMock: true,
};

// ============================================================
// 类型定义
// ============================================================
interface KPI {
  label: string;
  value: string | number;
  key: string;
}

interface Project {
  id: number;
  contractNumber: string | null;
  projectName: string | null;
  serviceCategory: string | null;
  projectStatus: string | null;
  contractAmount: number | null;
  finalContractAmount: number | null;
  receivedAmount: number | null;
  invoicedAmount: number | null;
  projectLeader: string | null;
  department: string | null;
  partnerUnit: string | null;
  signedDate: string | null;
  plannedEndDate: string | null;
  currentProgress: number | null;
  lastWeeklyReportAt: string | null;
  remark: string | null;
  taskCount: number;
  createdAt: string;
  updatedAt: string;
}

interface WeeklyReport {
  id: number;
  projectId: number;
  businessType: string | null;
  reportDate: string;
  reportType: string;
  currentProgress: number | null;
  weeklySummary: string;
  issuesEncountered: string | null;
  nextWeekPlan: string | null;
  riskSelfAssessment: string | null;
  monthlyCompletedValue: number | null;
  cumulativeCompletedValue: number | null;
  monthlyInvoicedAmount: number | null;
  cumulativeInvoicedAmount: number | null;
  monthlyReceivedAmount: number | null;
  cumulativeReceivedAmount: number | null;
  createdAt: string;
}

interface AIAnalysis {
  riskScore: number;
  riskLevel: string;
  riskAlerts: string[];
  suggestions: string[];
  analysisSummary: string;
  analyzedAt: string;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface RiskAlert {
  type: 'task' | 'project';
  id: number;
  name: string;
  issue: string;
  level: string;
}

interface HighRiskTask {
  id: number;
  taskName: string;
  project: string;
  responsible: string;
  riskLevel: string;
  progress: number;
  status: string;
}

interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
}

// ============================================================
// 工具函数（与 ProjectManager.tsx 保持一致）
// ============================================================
function getStatusColor(status: string) {
  switch (status) {
    case '进行中': return 'bg-emerald-900/20 border-emerald-500/30 text-emerald-400';
    case '已结项': return 'bg-blue-900/20 border-blue-500/30 text-blue-400';
    case '暂停': return 'bg-amber-900/20 border-amber-500/30 text-amber-400';
    case '规划中': return 'bg-slate-700/50 border-slate-500/30 text-slate-400';
    default: return 'bg-slate-700/50 border-slate-500/30 text-slate-400';
  }
}

function getRiskColor(level: string) {
  switch (level) {
    case '极高风险': return 'text-red-400 bg-red-900/20 border-red-500/30';
    case '高风险': return 'text-red-400 bg-red-900/20 border-red-500/30';
    case '中风险': return 'text-amber-400 bg-amber-900/20 border-amber-500/30';
    case '低风险': return 'text-emerald-400 bg-emerald-900/20 border-emerald-500/30';
    default: return 'text-slate-400 bg-slate-700/50 border-slate-500/30';
  }
}

function formatMoney(amount: number | null) {
  if (amount === null || amount === undefined) return '-';
  return amount.toLocaleString('zh-CN');
}

/** 大屏金额：自动换算为 万 / 亿 */
function formatWan(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return '0';
  if (Math.abs(amount) >= 1e8) return `${(amount / 1e8).toFixed(2)}亿`;
  return `${Math.round(amount / 1e4).toLocaleString('zh-CN')}万`;
}

// ============================================================
// 简化版项目详情抽屉（Dashboard 专用）
// 仅展示基本信息 + 周报历史 + AI 分析，不含编辑/删除/周报提交
// ============================================================
function ProjectDetailDrawerSimple({
  open, project, onClose
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'info' | 'reports' | 'ai'>('info');
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [weeklyReports, setWeeklyReports] = useState<WeeklyReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    if (open && project) {
      console.log('[Dashboard] 打开项目详情抽屉, projectId:', project.id);
      setActiveTab('info');
      fetchDetail();
      fetchWeeklyReports();
      fetchAIAnalysis();
    }
  }, [open, project?.id]);

  const fetchDetail = async () => {
    if (!project) return;
    setLoading(true);
    try {
      const resp = await fetch(`/api/projects/${project.id}`);
      const result = await resp.json();
      if (result.success) {
        console.log('[Dashboard] 项目详情:', result.data);
        setDetail(result.data);
      }
    } catch (err) {
      console.error('[Dashboard] 获取项目详情失败:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchWeeklyReports = async () => {
    if (!project) return;
    setReportsLoading(true);
    try {
      console.log(`📋 获取项目周报历史 projectId=${project.id}`);
      const resp = await fetch(`/api/weekly-reports?projectId=${project.id}&limit=50`);
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 周报历史返回 ${result.data?.length || 0} 条记录`);
        setWeeklyReports(result.data || []);
      }
    } catch (err) {
      console.error('❌ 获取周报历史失败:', err);
    } finally {
      setReportsLoading(false);
    }
  };

  const fetchAIAnalysis = async () => {
    if (!project) return;
    setAiLoading(true);
    try {
      // v16.4: 限流排队，避免并发 AI 调用触发 429
      const resp = await rateLimitedAI(() =>
        fetch(`/api/ai/project-analysis/${project.id}`, { method: 'POST' })
      );
      const result = await resp.json();
      if (result.success && result.data) {
        console.log('[Dashboard] AI 分析结果:', result.data);
        setAiAnalysis(result.data);
      }
    } catch (err) {
      console.error('[Dashboard] 获取 AI 分析失败:', err);
    } finally {
      setAiLoading(false);
    }
  };

  if (!open || !project) return null;

  const tabs = [
    { key: 'info' as const, label: '基本信息', icon: Building2 },
    { key: 'reports' as const, label: '周报历史', icon: FileText },
    { key: 'ai' as const, label: 'AI 分析', icon: Bot },
  ];

  const fieldClass = "flex justify-between py-2.5 border-b border-slate-700/30";
  const fieldLabelClass = "text-slate-400 text-sm";
  const fieldValueClass = "text-slate-200 text-sm text-right max-w-[55%]";

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed top-0 right-0 w-[600px] max-w-[90vw] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-cyan-400 z-50 shadow-2xl shadow-blue-900/50 overflow-y-auto">
        {/* Header */}
        <div className="flex justify-between items-center p-6 border-b border-cyan-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-bold text-cyan-400 truncate">
              {project.projectName || '项目详情'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">合同编号: {project.contractNumber || '-'}</p>
          </div>
          <button onClick={onClose}
            className="w-10 h-10 rounded-full border-2 border-cyan-400/50 text-cyan-400 hover:bg-cyan-500/20 hover:border-cyan-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center shrink-0 ml-4">
            <X size={22} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-700/50">
          {tabs.map(tab => (
            <button key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${
                activeTab === tab.key
                  ? 'border-cyan-400 text-cyan-400'
                  : 'border-transparent text-slate-500 hover:text-slate-300'
              }`}>
              <tab.icon size={16} />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="p-6">
          {/* 基本信息 Tab */}
          {activeTab === 'info' && (
            loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="size-8 text-cyan-400 animate-spin" />
              </div>
            ) : detail ? (
              <div className="space-y-1 bg-slate-800/40 border border-blue-900/30 rounded-xl p-5">
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目名称</span>
                  <span className={fieldValueClass}>{detail.projectName || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>合同编号</span>
                  <span className={fieldValueClass}>{detail.contractNumber || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>服务类别</span>
                  <span className={fieldValueClass}>{detail.serviceCategory || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目状态</span>
                  <span className={`px-2 py-0.5 rounded text-xs border ${getStatusColor(detail.projectStatus || '')}`}>
                    {detail.projectStatus || '-'}
                  </span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>合同金额</span>
                  <span className={fieldValueClass}>¥{formatMoney(detail.contractAmount)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>已收款</span>
                  <span className={fieldValueClass}>¥{formatMoney(detail.receivedAmount)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>已开票</span>
                  <span className={fieldValueClass}>¥{formatMoney(detail.invoicedAmount)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>当前进度</span>
                  <span className={fieldValueClass}>{detail.currentProgress ?? '-'}%</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目负责人</span>
                  <span className={fieldValueClass}>{detail.projectLeader || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>所属部门</span>
                  <span className={fieldValueClass}>{detail.department || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>合作单位</span>
                  <span className={fieldValueClass}>{detail.partnerUnit || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>签订日期</span>
                  <span className={fieldValueClass}>{detail.signedDate || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>计划结束日期</span>
                  <span className={fieldValueClass}>{detail.plannedEndDate || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>最近周报日期</span>
                  <span className={fieldValueClass}>{detail.lastWeeklyReportAt || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>关联任务数</span>
                  <span className={fieldValueClass}>{detail.taskCount ?? 0}</span>
                </div>
                <div className="pt-2.5">
                  <span className={fieldLabelClass}>备注</span>
                  <p className="text-slate-300 text-sm mt-1">{detail.remark || '无'}</p>
                </div>
              </div>
            ) : (
              <div className="text-center py-20 text-slate-500">加载失败</div>
            )
          )}

          {/* 周报历史 Tab */}
          {activeTab === 'reports' && (
            reportsLoading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="size-8 text-cyan-400 animate-spin" />
              </div>
            ) : weeklyReports.length === 0 ? (
              <div className="text-center py-20 text-slate-500">
                <FileText className="size-12 mx-auto mb-3 text-slate-600" />
                <p>暂无周报记录</p>
              </div>
            ) : (
              <div className="space-y-4">
                {weeklyReports.map((report) => (
                  <div key={report.id} className="bg-slate-800/40 border border-blue-900/30 rounded-xl p-4">
                    <div className="flex justify-between items-center mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-cyan-400 font-semibold text-sm">{report.reportDate}</span>
                        <span className={`px-2 py-0.5 rounded text-xs border ${
                          report.reportType === 'monthly'
                            ? 'bg-purple-900/20 text-purple-400 border-purple-500/30'
                            : 'bg-cyan-900/20 text-cyan-400 border-cyan-500/30'
                        }`}>
                          {report.reportType === 'monthly' ? '月报' : '周报'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-400 text-xs">进度: {report.currentProgress ?? 0}%</span>
                        {report.riskSelfAssessment && (
                          <span className={`px-2 py-0.5 rounded text-xs border ${
                            report.riskSelfAssessment === '高' ? 'border-red-500/30 text-red-400 bg-red-900/20' :
                            report.riskSelfAssessment === '中' ? 'border-amber-500/30 text-amber-400 bg-amber-900/20' :
                            'border-emerald-500/30 text-emerald-400 bg-emerald-900/20'
                          }`}>
                            风险: {report.riskSelfAssessment}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="w-full bg-slate-600/50 rounded-full h-2 mb-3">
                      <div className="bg-gradient-to-r from-cyan-500 to-blue-600 h-2 rounded-full transition-all"
                        style={{ width: `${report.currentProgress ?? 0}%` }} />
                    </div>
                    <div className="space-y-2 text-sm">
                      <div>
                        <span className="text-slate-500">本周总结：</span>
                        <p className="text-slate-300 mt-0.5">{report.weeklySummary || '无'}</p>
                      </div>
                      {report.issuesEncountered && (
                        <div>
                          <span className="text-amber-500">遇到的问题：</span>
                          <p className="text-amber-300/80 mt-0.5">{report.issuesEncountered}</p>
                        </div>
                      )}
                      {report.nextWeekPlan && (
                        <div>
                          <span className="text-blue-500">下周计划：</span>
                          <p className="text-blue-300/80 mt-0.5">{report.nextWeekPlan}</p>
                        </div>
                      )}
                      {/* 月报数据 */}
                      {report.reportType === 'monthly' && (
                        <div className="mt-3 pt-3 border-t border-slate-700/50">
                          <span className="text-purple-400 text-xs font-medium mb-2 block">📊 月报数据</span>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            {report.monthlyCompletedValue != null && (
                              <div><span className="text-slate-500">本月产值：</span><span className="text-slate-300">{formatMoney(report.monthlyCompletedValue)}</span></div>
                            )}
                            {report.cumulativeCompletedValue != null && (
                              <div><span className="text-slate-500">累计产值：</span><span className="text-slate-300">{formatMoney(report.cumulativeCompletedValue)}</span></div>
                            )}
                            {report.monthlyInvoicedAmount != null && (
                              <div><span className="text-slate-500">本月开票：</span><span className="text-slate-300">{formatMoney(report.monthlyInvoicedAmount)}</span></div>
                            )}
                            {report.cumulativeInvoicedAmount != null && (
                              <div><span className="text-slate-500">累计开票：</span><span className="text-slate-300">{formatMoney(report.cumulativeInvoicedAmount)}</span></div>
                            )}
                            {report.monthlyReceivedAmount != null && (
                              <div><span className="text-slate-500">本月回款：</span><span className="text-slate-300">{formatMoney(report.monthlyReceivedAmount)}</span></div>
                            )}
                            {report.cumulativeReceivedAmount != null && (
                              <div><span className="text-slate-500">累计回款：</span><span className="text-slate-300">{formatMoney(report.cumulativeReceivedAmount)}</span></div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* AI 分析 Tab */}
          {activeTab === 'ai' && (
            <div className="space-y-4">
              {aiLoading ? (
                <div className="flex items-center justify-center py-20">
                  <Loader2 className="size-8 text-cyan-400 animate-spin" />
                </div>
              ) : aiAnalysis ? (
                <>
                  {/* 风险评分 */}
                  <div className="bg-slate-800/40 border border-blue-900/30 rounded-xl p-5">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-cyan-400 font-semibold">风险评分</h3>
                      <span className={`px-3 py-1 rounded-lg text-sm font-bold border ${getRiskColor(aiAnalysis.riskLevel)}`}>
                        {aiAnalysis.riskLevel}
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-4xl font-bold text-cyan-400">{aiAnalysis.riskScore}</div>
                      <div className="text-slate-500 text-sm">/ 100</div>
                    </div>
                    <div className="w-full bg-slate-600/50 rounded-full h-3 mt-3">
                      <div className={`h-3 rounded-full transition-all ${
                        aiAnalysis.riskScore >= 70 ? 'bg-gradient-to-r from-red-500 to-red-400' :
                        aiAnalysis.riskScore >= 40 ? 'bg-gradient-to-r from-amber-500 to-amber-400' :
                        'bg-gradient-to-r from-emerald-500 to-emerald-400'
                      }`} style={{ width: `${aiAnalysis.riskScore}%` }} />
                    </div>
                  </div>

                  {/* 分析摘要 */}
                  {aiAnalysis.analysisSummary && (
                    <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5">
                      <p className="text-slate-200 text-sm leading-relaxed">💡 {aiAnalysis.analysisSummary}</p>
                    </div>
                  )}

                  {/* 风险预警 */}
                  {aiAnalysis.riskAlerts && aiAnalysis.riskAlerts.length > 0 && (
                    <div className="bg-red-900/10 border border-red-500/30 rounded-xl p-5">
                      <h3 className="text-red-400 font-semibold mb-3 flex items-center gap-2">
                        ⚠️ 风险预警
                      </h3>
                      <ul className="space-y-2">
                        {aiAnalysis.riskAlerts.map((alert, i) => (
                          <li key={i} className="text-red-300/80 text-sm flex items-start gap-2">
                            <span className="text-red-400 mt-0.5">⚠️</span> {alert}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 建议 */}
                  {aiAnalysis.suggestions && aiAnalysis.suggestions.length > 0 && (
                    <div className="bg-blue-900/20 border border-blue-500/30 rounded-xl p-5">
                      <h3 className="text-blue-400 font-semibold mb-3 flex items-center gap-2">
                        💡 AI 建议
                      </h3>
                      <ul className="space-y-2">
                        {aiAnalysis.suggestions.map((s, i) => (
                          <li key={i} className="text-blue-300/80 text-sm flex items-start gap-2">
                            <span className="text-blue-400 mt-0.5">💡</span> {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {aiAnalysis.analyzedAt && (
                    <p className="text-xs text-slate-600 text-right">
                      分析时间: {new Date(aiAnalysis.analyzedAt).toLocaleString('zh-CN')}
                    </p>
                  )}
                </>
              ) : (
                <div className="text-center py-16">
                  <Bot className="size-16 mx-auto mb-4 text-slate-600" />
                  <p className="text-slate-500">暂无 AI 分析结果</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ============================================================
// 大屏 KPI 视觉：荧光配色 + 微型趋势线
// ============================================================
const KPI_TRENDS: Record<string, number[]> = {
  ongoing:  [12, 14, 13, 16, 15, 18, 17, 20, 22, 21, 24, 24],
  newTasks: [80, 96, 90, 110, 124, 118, 136, 148, 152, 150, 154, 156],
  risk:     [42, 39, 36, 34, 31, 29, 28, 26, 25, 24, 24, 23],
  load:     [62, 66, 64, 70, 72, 71, 75, 74, 76, 77, 77, 78],
};

const KPI_STYLES: Record<string, { color: string; glow: string }> = {
  ongoing:  { color: '#22d3ee', glow: 'glow-cyan' },
  newTasks: { color: '#34d399', glow: 'glow-emerald' },
  risk:     { color: '#fbbf24', glow: 'glow-amber' },
  load:     { color: '#a78bfa', glow: 'glow-violet' },
};

function KpiSparkline({ points, color }: { points: number[]; color: string }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const coords = points.map(
    (p, i) => `${(i / (points.length - 1)) * 100},${26 - ((p - min) / span) * 20}`
  );
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="relative w-full h-5 mt-1" aria-hidden="true">
      <polygon points={`0,30 ${coords.join(' ')} 100,30`} fill={color} opacity="0.12" />
      <polyline
        points={coords.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ============================================================
// 主页面组件 Dashboard
// ============================================================
interface DashboardProps {
  /** 全屏（Kiosk）状态变化回调：预留供父容器隐藏 Sidebar 等外壳使用 */
  onKioskChange?: (kiosk: boolean) => void;
}

export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
  // ── 临时测试后门：自动为所有 fetch 请求注入 x-test-bypass 头 ──
  useEffect(() => {
    const isTestBypass = new URLSearchParams(window.location.search).get('test_bypass') === '1';
    if (isTestBypass) {
      console.log('⚠️ [Dashboard] 检测到测试参数，已开启 fetch 后门自动注入');
      const originalFetch = window.fetch;
      window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
        const headers = new Headers(init?.headers);
        if (!headers.has('x-test-bypass')) {
          headers.set('x-test-bypass', '1');
        }
        return originalFetch(input, { ...init, headers });
      };
    }
  }, []);

  // ---- 数据是否已请求标记 ----
  const statsFetchedRef = useRef(false);
  const projectsFetchedRef = useRef(false);

  // ---- KPI 状态 ----
  const [kpis, setKpis] = useState<KPI[]>([
    { label: '进行中项目数', value: 24, key: 'ongoing' },
    { label: '本月新增任务', value: 156, key: 'newTasks' },
    { label: '整体风险指数', value: 23, key: 'risk' },
    { label: '人员负荷率', value: '78%', key: 'load' }
  ]);

  // ---- 面板状态 ----
  /** 沉浸式全屏模式：隐藏 Header，大屏数据撑满整个屏幕（电视投屏） */
  const [isKioskMode, setIsKioskMode] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string>('');
  const [currentTime, setCurrentTime] = useState(new Date());
  const [user, setUser] = useState<{ userId: string; name: string; roles: { dashboard: boolean; manager: boolean } } | null>(null);
  const [overallRisk, setOverallRisk] = useState<{
  score: number;
  level: string;
  totalTasks: number;
  highRiskTasks: number;
  totalProjects: number;
  highRiskProjects: number;
  lastUpdated: string;
} | null>(null);
  const [riskAlerts, setRiskAlerts] = useState<RiskAlert[]>([]);
  const [monthlyNewTasks, setMonthlyNewTasks] = useState<number>(156);
  const [rankingData, setRankingData] = useState<{ name: string; score: number; completed: number }[]>(mockData.rankings);
  const [ceoMetrics, setCeoMetrics] = useState<CeoMetrics>(MOCK_CEO_METRICS);
  const [workloadData, setWorkloadData] = useState<{
    loadRate: number;
    projectCount: number;
    taskCount: number;
    businessPersonnel: number;
  } | null>(null);

  // ---- 会议管理（连线现场）状态 ----
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [meetingLoading, setMeetingLoading] = useState(false);
  const [meetingInfo, setMeetingInfo] = useState<{ meetingId: string; joinUrl: string; meetingCode: string; status: string; participantCount: number } | null>(null);
  const [meetingStatusTimer, setMeetingStatusTimer] = useState<NodeJS.Timeout | null>(null);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingDuration, setMeetingDuration] = useState(60);

  // ---- 连线现场模式切换 ----
  const [liveMode, setLiveMode] = useState<'meeting' | 'stream'>('meeting');
  const [streamStatus, setStreamStatus] = useState<'idle' | 'loading' | 'playing' | 'disconnected'>('idle');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const flvPlayerRef = useRef<any>(null);
  const disconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  const userPausedRef = useRef(false);

  // ---- 任务效能组织切换 ----
  const [rankingOrganization, setRankingOrganization] = useState<'森宇' | '风控中心'>('森宇');

  // ---- 经营总看板弹窗 ----
  const [overviewModalOpen, setOverviewModalOpen] = useState(false);

  // ---- 在职人数 ----
  const [employeeCount, setEmployeeCount] = useState<number>(0);
  const [employeeCountSource, setEmployeeCountSource] = useState<string>('dingtalk');
  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [orgData, setOrgData] = useState<{ departments: any[]; members: any[]; departmentMembers?: Record<number, any[]> } | null>(null);
  const [orgLoading, setOrgLoading] = useState(false);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [orgSearchQuery, setOrgSearchQuery] = useState('');
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustCount, setAdjustCount] = useState<string>('');
  const [adjustNewCount, setAdjustNewCount] = useState<string>('');
  const [adjustLoading, setAdjustLoading] = useState(false);
  const [newEmployeeCount, setNewEmployeeCount] = useState<number>(0);

  // ---- 自动 AI 分析跟踪（避免重复触发）----
  const autoAnalyzedRef = useRef<Set<number>>(new Set());

  // ---- 任务 A：项目总表状态 ----
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectPagination, setProjectPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false);
  const [highRiskDrawerOpen, setHighRiskDrawerOpen] = useState(false);
  const [highRiskProjectsData, setHighRiskProjectsData] = useState<Project[]>([]);
  const [highRiskAIAnalysis, setHighRiskAIAnalysis] = useState<{ summary: string; keyFindings: string[]; suggestions: string[] } | null>(null);
  const [highRiskAnalysisLoading, setHighRiskAnalysisLoading] = useState(false);
  const [highRiskTaskDrawerOpen, setHighRiskTaskDrawerOpen] = useState(false);
  const [highRiskTasks, setHighRiskTasks] = useState<HighRiskTask[]>([]);
  const [highRiskTasksLoading, setHighRiskTasksLoading] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  const [selectedTaskForDrawer, setSelectedTaskForDrawer] = useState<any>(null);
  const projectPageRef = useRef(1);

  // ---- AI 智能问答助手 ----
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('AI 正在理解您的问题...');
  const [chatHistory, setChatHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);
  const wasAiTriggered = useRef<boolean>(false);

  const handleSendChat = useCallback(async () => {
    const question = chatInput.trim();
    if (!question || chatLoading) return;

    // 存入历史 & 重置光标
    setChatHistory(prev => [question, ...prev.filter(q => q !== question)]);
    setHistoryIndex(-1);

    const userMsg: ChatMessage = { role: 'user', content: question };
    setChatMessages(prev => [...prev, userMsg]);
    setChatInput('');
    setChatLoading(true);
    setLoadingText('🤔 AI 正在理解您的问题...');

    const loadingTimer = setInterval(() => {
      setLoadingText(prev => {
        if (prev.includes('理解')) return '📊 正在检索数据库...';
        if (prev.includes('检索')) return '📝 正在生成分析报告...';
        return prev;
      });
    }, 1500);

    try {
      const resp = await fetch('/api/ai/knowledge-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, mode: 'dashboard' }),
      });
      const result = await resp.json();

      if (result.success) {
        let aiText = result.data.answer;
        console.log('🔍 前端已收到 AI 回复:', aiText);

        // 强制拦截动作
        const kpiMatch = aiText.match(/\[ACTION:OPEN_KPI:(.*?)\]/);
        if (kpiMatch) {
          const userName = kpiMatch[1].trim();
          console.log(`🤖 成功解析动作：打开 ${userName} 的效能面板`);

          wasAiTriggered.current = true; // 标记 AI 触发

          setSelectedTarget(userName);
          setAiPanelOpen(true);

          aiText = aiText.replace(/\[ACTION:OPEN_KPI:.*?\]/g, '').trim();
          setChatOpen(false);
        }

        if (aiText.includes('[ACTION:OPEN_OVERVIEW]')) {
          console.log(`🤖 成功解析动作：打开经营总看板`);

          wasAiTriggered.current = true; // 标记 AI 触发

          setOverviewModalOpen(true);
          aiText = aiText.replace(/\[ACTION:OPEN_OVERVIEW\]/g, '').trim();
          setChatOpen(false);
        }

        // 拦截打开任务详情
        const taskMatch = aiText.match(/\[ACTION:OPEN_TASK:(.*?)\]/);
        if (taskMatch) {
          const taskName = taskMatch[1].trim();
          console.log(`🤖 成功解析动作：打开任务详情 ${taskName}`);

          wasAiTriggered.current = true;
          setChatOpen(false);

          // 异步请求任务详情
          fetch(`/api/tasks?search=${encodeURIComponent(taskName)}`)
            .then(res => res.json())
            .then(data => {
              if (data.success && data.data && data.data.length > 0) {
                const targetTask = data.data.find((t: any) => t['任务名称'] === taskName) || data.data[0];
                setSelectedTaskForDrawer(targetTask);
                setTaskDrawerOpen(true);
              } else {
                toast.error(`未找到任务：${taskName}`);
              }
            });

          aiText = aiText.replace(/\[ACTION:OPEN_TASK:.*?\]/g, '').trim();
        }

        // 如果有剩余文本，再添加到消息列表
        if (aiText) {
          setChatMessages(prev => [...prev, { role: 'ai', content: aiText }]);
        }
      } else {
        setChatMessages(prev => [...prev, { role: 'ai', content: '抱歉，AI 回答暂时不可用，请稍后重试。' }]);
      }
    } catch (err: any) {
      console.error('❌ AI 问答请求失败:', err.message);
      setChatMessages(prev => [...prev, { role: 'ai', content: '网络错误，请稍后重试。' }]);
    } finally {
      clearInterval(loadingTimer);
      setChatLoading(false);
    }
  }, [chatInput, chatLoading]);

  // 聊天消息自动滚动到底部
  useEffect(() => {
    if (chatOpen) {
      chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, chatOpen]);

  // ============================================================
  // 获取项目统计 + CEO 驾驶舱指标
  // ============================================================
  const fetchProjectStats = useCallback(async () => {
    console.log('[Dashboard] 开始获取项目统计与 CEO 指标...');
    try {
      const [overviewRes, financeRes] = await Promise.all([
        fetch('/api/stats/projects-overview').then(r => r.json()).catch(() => null),
        fetch('/api/stats/overview').then(r => r.json()).catch(() => null),
      ]);

      const po = overviewRes?.success ? overviewRes.data : null;
      const fin = financeRes?.success ? financeRes.data?.kpi : null;

      if (!po && !fin) {
        console.warn('[Dashboard] CEO 指标接口不可用，保留 mock 数据');
        return;
      }

      if (po) {
        console.log('[Dashboard] 项目概览数据:', po);
        if (po.inProgress !== undefined && po.inProgress !== null) {
          setKpis(prev => prev.map(kpi => (
            kpi.key === 'ongoing' ? { ...kpi, value: po.inProgress } : kpi
          )));
        }
      }

      const contractAmount = Number(fin?.contractAmount ?? po?.totalContractAmount ?? 0);
      const targetCost = Number(fin?.targetCost ?? 0);
      const costAvailable = targetCost > 0;
      // 后端暂无精确利润字段 → 无成本时按 78% 成本率估算，并标记为模拟
      const estimatedCost = costAvailable ? targetCost : contractAmount * 0.78;
      const profitAmount = contractAmount - estimatedCost;
      const profitRate = contractAmount > 0 ? (profitAmount / contractAmount) * 100 : 0;

      const receivedAmount = Number(fin?.receivedAmount ?? 0);
      const collectionRate = contractAmount > 0
        ? (receivedAmount / contractAmount) * 100
        : Number(fin?.paymentRate ?? 0);

      const total = Number(po?.total ?? 0);
      const delayed = Number(po?.overdueProjects ?? 0);

      setCeoMetrics({
        profitAmount,
        profitRate,
        contractAmount,
        targetCost: estimatedCost,
        avgProgress: Number(po?.weightedProgress ?? po?.avgProgress ?? 0),
        healthyProjects: Number(po?.healthyProjects ?? Math.max(0, total - delayed)),
        delayedProjects: delayed,
        totalProjects: total,
        receivedAmount,
        receivableAmount: contractAmount,
        unreceivedAmount: Math.max(0, contractAmount - receivedAmount),
        collectionRate,
        isMock: !costAvailable || !fin,
      });
    } catch (err) {
      console.error('[Dashboard] 获取 CEO 指标失败:', err);
    }
  }, []);

  // ============================================================
  // 获取在职人数
  // ============================================================
  const fetchEmployeeCount = useCallback(async () => {
    console.log('📋 获取集团在职人数...');
    try {
      const resp = await fetch('/api/stats/employee-count');
      const result = await resp.json();
      if (result.success && result.data) {
        console.log(`✅ 在职人数: count=${result.data.count}, source=${result.data.source}, newCount=${result.data.newCount ?? 0}`);
        setEmployeeCount(result.data.count);
        setEmployeeCountSource(result.data.source);
        setNewEmployeeCount(result.data.newCount ?? 0);
      } else {
        console.warn('⚠️ 获取在职人数失败:', result.error);
      }
    } catch (err: any) {
      console.error('❌ 获取在职人数异常:', err.message);
    }
  }, []);

  // ============================================================
  // 获取组织架构数据
  // ============================================================
  const fetchOrgData = useCallback(async () => {
    setOrgLoading(true);
    console.log('📋 获取钉钉组织架构数据...');
    try {
      const resp = await fetch('/api/dingtalk/organization');
      const result = await resp.json();
      if (result.success && result.data) {
        console.log(`✅ 组织架构数据: ${result.data.departments?.length || 0} 个部门, ${result.data.members?.length || 0} 名成员`);
        setOrgData(result.data);
        // 默认选中根部门
        if (result.data.departments && result.data.departments.length > 0) {
          setSelectedDeptId(result.data.departments[0].deptId);
        }
      } else {
        console.warn('⚠️ 获取组织架构失败:', result.error);
      }
    } catch (err: any) {
      console.error('❌ 获取组织架构异常:', err.message);
    } finally {
      setOrgLoading(false);
    }
  }, []);

  // ============================================================
  // 任务 A：获取项目列表
  // ============================================================
  const fetchProjects = useCallback(async (page = 1) => {
    console.log(`[Dashboard] 获取项目列表 page=${page} limit=20...`);
    projectPageRef.current = page;
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const resp = await fetch(`/api/projects?page=${page}&limit=20`);
      const result = await resp.json();
      if (!resp.ok || !result.success) {
        throw new Error(result.error || `获取项目列表失败 (${resp.status})`);
      }

      // 防御：data 必须是数组，避免异常响应把表格打空
      const rows: Project[] = Array.isArray(result.data) ? result.data : [];
      const pagination: Pagination = result.pagination || {
        page, limit: 20, total: rows.length, totalPages: Math.ceil(rows.length / 20),
      };

      console.log('[Dashboard] 项目列表:', rows.length, '条, 总计:', pagination.total);
      setProjects(rows);
      setProjectPagination(pagination);

      // 总数与明细不一致（常见于后端越权过滤/页码越界）→ 明确提示，不再误显示“暂无数据”
      if (rows.length === 0 && (pagination.total || 0) > 0) {
        setProjectsError(`接口返回共 ${pagination.total} 个项目，但明细为空，请点击刷新重试`);
      }
    } catch (err: any) {
      console.error('[Dashboard] 获取项目列表失败:', err);
      setProjectsError(err?.message || '项目列表加载失败');
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  // ============================================================
  // 全屏（Kiosk）模式：进入 / 退出 / Esc
  // ============================================================
  const enterKiosk = useCallback(() => {
    setIsKioskMode(true);
    onKioskChange?.(true);
    // 浏览器原生全屏失败不影响 CSS 沉浸式全屏
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, [onKioskChange]);

  const exitKiosk = useCallback(() => {
    setIsKioskMode(false);
    onKioskChange?.(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, [onKioskChange]);

  useEffect(() => {
    if (!isKioskMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitKiosk();
    };
    // 浏览器原生全屏被 Esc 退出时，同步退出 CSS Kiosk 模式
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) exitKiosk();
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [isKioskMode, exitKiosk]);

  // ============================================================
  // 初始数据加载（仅执行一次）
  // ============================================================
  useEffect(() => {
    if (!statsFetchedRef.current) {
      statsFetchedRef.current = true;
      fetchProjectStats();
    }
    if (!projectsFetchedRef.current) {
      projectsFetchedRef.current = true;
      fetchProjects(1);
    }
  }, [fetchProjectStats, fetchProjects]);

  // ============================================================
  // 大屏常开自动静默更新
  // 每 30 分钟拉取线上 index.html，对比入口 JS 的 hash 指纹；
  // 发版后 hash 变化 → 自动 reload，避免电视长期显示旧版本。
  // ============================================================
  useEffect(() => {
    // 收集构建产物指纹（JS + CSS 都参与比较，避免只改样式时漏检）
    const collectAssetUrls = (root: Document | HTMLElement): string[] => {
      const urls: string[] = [];
      root.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach(el => {
        const raw = el.getAttribute('src') || el.getAttribute('href') || '';
        if (/\/assets\/.+\.(js|css)(\?|$)/.test(raw)) {
          try {
            urls.push(new URL(raw, window.location.origin).href);
          } catch {
            /* ignore malformed url */
          }
        }
      });
      return urls;
    };

    const currentAssets = collectAssetUrls(document);

    // 开发环境（Vite /src/main.tsx）没有 hash 指纹，跳过检测
    if (currentAssets.length === 0) {
      console.log('[Dashboard] 未检测到构建产物指纹，跳过自动版本检测（dev 模式）');
      return;
    }

    const checkVersion = async () => {
      try {
        const resp = await fetch(`/index.html?__v=${Date.now()}`, { cache: 'no-store' });
        if (!resp.ok) return;

        const html = await resp.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const remoteAssets = collectAssetUrls(doc);

        const hasNewAsset = remoteAssets.some(src => !currentAssets.includes(src));
        if (hasNewAsset) {
          console.log('🚀 [Dashboard] 检测到线上版本更新，自动刷新页面', {
            current: currentAssets,
            remote: remoteAssets,
          });
          window.location.reload();
        } else {
          console.log('[Dashboard] 版本检测：已是最新');
        }
      } catch (err) {
        console.warn('[Dashboard] 版本检测失败（不影响大屏运行）:', err);
      }
    };

    const timer = setInterval(checkVersion, 30 * 60 * 1000); // 30 分钟
    const firstCheck = setTimeout(checkVersion, 60 * 1000);   // 启动 1 分钟后先查一次
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkVersion();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(timer);
      clearTimeout(firstCheck);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // ============================================================
  // 页面加载时获取在职人数
  // ============================================================
  useEffect(() => {
    fetchEmployeeCount();
  }, [fetchEmployeeCount]);

  // ============================================================
  // 获取当前用户信息
  // ============================================================
  useEffect(() => {
    console.log('📋 获取当前用户信息...');
    fetch('/api/dingtalk/me')
      .then(res => res.json())
      .then(result => {
        if (result.success && result.user) {
          console.log(`✅ 用户信息获取成功: ${result.user.name} (${result.user.userId})`);
          setUser(result.user);
        } else {
          console.warn('⚠️ 获取用户信息失败:', result.error);
        }
      })
      .catch(err => {
        console.error('❌ 获取用户信息异常:', err.message);
      });
  }, []);

  // ============================================================
  // ============================================================
  // 【已禁用】自动触发未分析项目的 AI 分析（避免 429 限流影响正常问答）
  // ============================================================
  // useEffect(() => {
  //   if (projects.length === 0) return;
  //
  //   const unanalyzed = projects.filter(p => {
  //     const ai = (p as any).ai_analysis_result;
  //     return !ai || !ai.riskLevel;
  //   });
  //
  //   if (unanalyzed.length === 0) return;
  //
  //   console.log(`📋 发现 ${unanalyzed.length} 个未分析项目，开始后台异步 AI 分析...`);
  //
  //   unanalyzed.forEach((p, index) => {
  //     setTimeout(() => {
  //       if (autoAnalyzedRef.current.has(p.id)) return;
  //       autoAnalyzedRef.current.add(p.id);
  //
  //       console.log(`📋 自动触发项目 AI 分析: id=${p.id}, name=${p.projectName}`);
  //       fetch(`/api/ai/project-analysis/${p.id}`, { method: 'POST' })
  //         .then(res => res.json())
  //         .then(result => {
  //           if (result.success) {
  //             console.log(`✅ 项目 ${p.id} AI 分析完成: ${result.data?.riskLevel}`);
  //           } else {
  //             console.warn(`⚠️ 项目 ${p.id} AI 分析失败: ${result.error}`);
  //           }
  //         })
  //         .catch(err => {
  //           console.error(`❌ 项目 ${p.id} AI 分析异常:`, err.message);
  //         });
  //     }, index * 500); // 间隔 500ms 避免限流
  //   });
  // }, [projects]);

  // ============================================================
  // 高风险项目抽屉：projects 更新后自动触发综合诊断
  // ============================================================
  useEffect(() => {
    if (!highRiskDrawerOpen || !highRiskAnalysisLoading) return;
    if (highRiskProjectsData.length > 0) return;

    const refreshedHighRiskProjects = projects.filter(p => {
      const ai = (p as any).ai_analysis_result;
      if (!ai || typeof ai !== 'object') return false;
      const level = ai.riskLevel || '';
      return level === '高风险' || level === '极高风险';
    });

    if (refreshedHighRiskProjects.length > 0) {
      console.log(`📋 检测到 ${refreshedHighRiskProjects.length} 个高风险项目，触发综合诊断...`);
      setHighRiskProjectsData(refreshedHighRiskProjects);
      triggerHighRiskAIAnalysis(refreshedHighRiskProjects);
    } else {
      // 筛选不到高风险项目，结束加载状态
      if (overallRisk?.highRiskProjects && overallRisk.highRiskProjects > 0) {
        console.log('⏳ 高风险项目正在分析中，请稍后手动刷新...');
        toast.info('高风险项目正在分析中，请稍后手动刷新页面查看');
      } else {
        console.log('📋 暂无高风险项目');
      }
      setHighRiskAnalysisLoading(false);
    }
  }, [projects, highRiskDrawerOpen, highRiskAnalysisLoading]);

  // ============================================================
  // Supabase Realtime 订阅 projects 表变更
  // ============================================================
  useEffect(() => {
    console.log('[Dashboard] 订阅 Supabase Realtime: projects 表...');
    const channel = supabase
      .channel('dashboard-projects')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'projects' },
        (payload) => {
          console.log('[Dashboard] Realtime projects 变更:', payload.eventType, payload.new);
          // 变更后刷新当前页项目列表
          fetchProjects(projectPageRef.current);
        }
      )
      .subscribe((status) => {
        console.log('[Dashboard] Supabase Realtime 订阅状态:', status);
      });

    return () => {
      console.log('[Dashboard] 取消 Supabase Realtime 订阅');
      supabase.removeChannel(channel);
    };
  }, [fetchProjects]);

  // Fetch monthly new tasks
  useEffect(() => {
    fetch('/api/stats/monthly-new-tasks')
      .then(res => res.json())
      .then(result => {
        if (result.success && typeof result.data === 'number') {
          setMonthlyNewTasks(result.data);
          setKpis(prev => prev.map(kpi => {
            if (kpi.key === 'newTasks') return { ...kpi, value: result.data };
            return kpi;
          }));
        }
      })
      .catch(err => console.error('获取本月新增任务数失败:', err));
  }, []);

  // Fetch user ranking
  useEffect(() => {
    console.log(`📋 获取用户排名: organization=${rankingOrganization}`);
    fetch(`/api/stats/user-ranking?organization=${encodeURIComponent(rankingOrganization)}`)
      .then(res => res.json())
      .then(result => {
        if (result.success && result.data && result.data.length > 0) {
          console.log(`✅ 用户排名获取成功: ${result.data.length} 人`);
          setRankingData(result.data);
        }
      })
      .catch(err => console.error('❌ 获取用户排名失败:', err));
  }, [rankingOrganization]);

  // Fetch workload（人员负荷率）
  useEffect(() => {
    console.log('📋 获取人员负荷率...');
    fetch('/api/stats/workload')
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          const d = result.data;
          console.log(`✅ 人员负荷率: ${d.loadRate}%`);
          setWorkloadData({
            loadRate: d.loadRate,
            projectCount: d.projectCount,
            taskCount: d.taskCount,
            businessPersonnel: d.businessPersonnel,
          });
          setKpis(prev => prev.map(kpi => {
            if (kpi.key === 'load') {
              return { ...kpi, value: `${d.loadRate}%` };
            }
            return kpi;
          }));
        }
      })
      .catch(err => console.error('❌ 获取人员负荷率失败:', err));
  }, []);

  // Update time
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch overall risk index
  useEffect(() => {
    fetch('/api/overall-risk')
      .then(res => res.json())
      .then(result => {
        if (result.success && result.data) {
          const d = result.data;
          setOverallRisk({
            score: d.score ?? 0,
            level: d.level ?? '未知',
            totalTasks: d.totalTasks ?? 0,
            highRiskTasks: d.highRiskCount ?? 0,
            totalProjects: d.totalProjects ?? 0,
            highRiskProjects: d.highRiskProjects ?? 0,
            lastUpdated: d.lastUpdated ?? '',
          });
          setKpis(prev => prev.map(kpi => {
            if (kpi.key === 'risk') {
              return { ...kpi, value: d.score };
            }
            return kpi;
          }));
        }
      })
      .catch(err => {
        console.error('获取整体风险指数失败:', err);
      });
  }, []);

  // Fetch risk alerts
  useEffect(() => {
    const fetchRiskAlerts = () => {
      fetch('/api/risk-alerts')
        .then(res => res.json())
        .then(result => {
          if (result.success) {
            setRiskAlerts(result.data);
          }
        })
        .catch(console.error);
    };
    fetchRiskAlerts();
    const interval = setInterval(fetchRiskAlerts, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Auto refresh (60s)
  useEffect(() => {
    const interval = setInterval(() => {
      // 刷新项目统计数据（图表 + KPI）
      fetchProjectStats();
      // 刷新项目列表
      fetchProjects(projectPageRef.current);
      // 刷新 KPI 中非实时数据
      setKpis(prev => prev.map(kpi => {
        // risk KPI 由 API 驱动，不再 mock
        return kpi;
      }));
      // 刷新整体风险指数
      fetch('/api/overall-risk')
        .then(res => res.json())
        .then(result => {
          if (result.success && result.data) {
            const d = result.data;
            setOverallRisk({
              score: d.score ?? 0,
              level: d.level ?? '未知',
              totalTasks: d.totalTasks ?? 0,
              highRiskTasks: d.highRiskCount ?? 0,
              totalProjects: d.totalProjects ?? 0,
              highRiskProjects: d.highRiskProjects ?? 0,
              lastUpdated: d.lastUpdated ?? '',
            });
            setKpis(prev => prev.map(kpi => {
              if (kpi.key === 'risk') {
                return { ...kpi, value: d.score };
              }
              return kpi;
            }));
          }
        })
        .catch(() => {});
      // 刷新本月新增任务数
      fetch('/api/stats/monthly-new-tasks')
        .then(res => res.json())
        .then(result => {
          if (result.success && typeof result.data === 'number') {
            setMonthlyNewTasks(result.data);
            setKpis(prev => prev.map(kpi => {
              if (kpi.key === 'newTasks') return { ...kpi, value: result.data };
              return kpi;
            }));
          }
        })
        .catch(() => {});
    }, 60000);

    return () => clearInterval(interval);
  }, [fetchProjectStats, fetchProjects]);

  // ============================================================
  // 事件处理
  // ============================================================
  const handleKPIClick = (target: string) => {
    setSelectedTarget(target);
    setAiPanelOpen(true);
  };

  const handleProjectPageChange = (newPage: number) => {
    if (newPage < 1 || newPage > projectPagination.totalPages) return;
    fetchProjects(newPage);
  };

  const handleViewProjectDetail = (project: Project) => {
    console.log('[Dashboard] 查看项目详情:', project.id, project.projectName);
    setSelectedProject(project);
    setProjectDrawerOpen(true);
  };

  const handleRefreshProjects = () => {
    console.log('[Dashboard] 手动刷新项目列表');
    fetchProjects(projectPageRef.current);
  };

  // 项目表自动滚动：行数超过可视区域时启用（每行 3 秒）
  const projectAutoScroll = !projectsLoading && projects.length > 5;
  const rankingList = rankingData.length > 0 ? rankingData : mockData.rankings;

  const fetchHighRiskTasks = async () => {
    setHighRiskTasksLoading(true);
    try {
      console.log('📋 查询高风险任务列表...');
      const { data, error } = await supabase
        .from('tasks')
        .select('id, 任务名称, 所属项目, 责任人, 风险等级, "当前进度(%)", 状态')
        .in('风险等级', ['高风险', '极高风险']);
      if (error) throw error;
      const tasks: HighRiskTask[] = (data || []).map((t: any) => ({
        id: t.id,
        taskName: t['任务名称'] || '未知任务',
        project: t['所属项目'] || '',
        responsible: t['责任人'] || '',
        riskLevel: t['风险等级'] || '高风险',
        progress: parseFloat(t['当前进度(%)']) || 0,
        status: t['状态'] || '未开始',
      }));
      console.log(`✅ 高风险任务: ${tasks.length} 个`);
      setHighRiskTasks(tasks);
    } catch (err: any) {
      console.error('❌ 查询高风险任务失败:', err?.message || err);
      setHighRiskTasks([]);
    } finally {
      setHighRiskTasksLoading(false);
    }
  };

  const fetchHighRiskProjects = async () => {
    try {
      const resp = await fetch('/api/projects/high-risk');
      const result = await resp.json();
      if (result.success) {
        return result.data;
      }
      return [];
    } catch (err) {
      console.error('❌ 获取高风险项目失败:', err);
      return [];
    }
  };

  const handleRiskClick = async (type: 'task' | 'project', filter: 'high' | 'all') => {
    if (type === 'task') {
      console.log(`📋 点击任务: ${filter}`);
      if (filter === 'high') {
        await fetchHighRiskTasks();
        setHighRiskTaskDrawerOpen(true);
      } else {
        toast.info('全部任务列表功能开发中');
      }
      return;
    }

    // 收集高风险项目
    const highRiskProjectsList = projects.filter(p => {
      const ai = (p as any).ai_analysis_result;
      if (!ai || typeof ai !== 'object') return false;
      const level = ai.riskLevel || '';
      return level === '高风险' || level === '极高风险';
    });

    if (filter === 'high') {
      // 情况1：有已分析的高风险项目
      if (highRiskProjectsList.length > 0) {
        setHighRiskProjectsData(highRiskProjectsList);
        setHighRiskDrawerOpen(true);
        triggerHighRiskAIAnalysis(highRiskProjectsList);
        return;
      }

      // 情况2：overallRisk 显示有高风险项目，但 projects 中尚未有分析结果（正在分析中）
      if (overallRisk?.highRiskProjects && overallRisk.highRiskProjects > 0) {
        setHighRiskProjectsData([]);
        setHighRiskAIAnalysis(null);
        setHighRiskAnalysisLoading(true);
        setHighRiskDrawerOpen(true);

        // 直接获取高风险项目列表
        const highRiskList = await fetchHighRiskProjects();
        if (highRiskList.length > 0) {
          setHighRiskProjectsData(highRiskList);
          // 如果有未分析的项目（缺少 ai_analysis_result 或 riskLevel），触发后台分析
          const unanalyzed = highRiskList.filter(p => !(p as any).aiAnalysisResult?.riskLevel);
          if (unanalyzed.length > 0) {
            console.log(`📋 有 ${unanalyzed.length} 个高风险项目尚未分析，触发后台分析...`);
            for (const p of unanalyzed) {
              await new Promise(r => setTimeout(r, 500));
              fetch(`/api/ai/project-analysis/${p.id}`, { method: 'POST' }).catch(() => {});
            }
            // 延迟后重新获取
            await new Promise(r => setTimeout(r, 3000));
            const updatedList = await fetchHighRiskProjects();
            setHighRiskProjectsData(updatedList);
            await triggerHighRiskAIAnalysis(updatedList);
          } else {
            // 全部已分析，直接触发综合诊断
            await triggerHighRiskAIAnalysis(highRiskList);
          }
        } else {
          toast.info('暂无高风险项目');
          setHighRiskAnalysisLoading(false);
        }
        return;
      }

      // 情况3：无高风险项目
      toast.info('暂无高风险项目');
      return;
    } else {
      // 总项目数：查找第一个项目
      if (projects.length === 0) {
        toast.info('暂无项目数据');
        return;
      }
      setSelectedProject(projects[0]);
      setProjectDrawerOpen(true);
    }
  };

  const handleAlertClick = (alert: RiskAlert) => {
    if (alert.type === 'task') {
      console.log(`📋 打开任务详情: ${alert.id}`);
      // TODO: 打开任务详情抽屉
    } else {
      console.log(`📋 打开项目详情: ${alert.id}`);
      // 通过 id 查找项目并打开详情抽屉
      const proj = projects.find(p => p.id === alert.id);
      if (proj) {
        setSelectedProject(proj);
        setProjectDrawerOpen(true);
      }
    }
  };

  const handleTaskListTaskClick = (task: any) => {
    console.log(`📋 打开任务详情: ${task['任务名称']}`);
    setSelectedTaskForDrawer(task);
    setTaskDrawerOpen(true);
  };

  const handlePersonTaskClick = async (taskId: number) => {
    console.log(`📋 从个人效能面板跳转到任务详情: taskId=${taskId}`);
    setAiPanelOpen(false);
    try {
      const resp = await fetch(`/api/tasks/${taskId}`);
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 任务详情加载成功: ${result.data['任务名称']}`);
        setSelectedTaskForDrawer(result.data);
        setTaskDrawerOpen(true);
      } else {
        console.error(`⚠️ 任务详情加载失败: ${result.error}`);
      }
    } catch (err) {
      console.error('❌ 加载任务详情失败:', err);
    }
  };

  const triggerHighRiskAIAnalysis = async (highRiskProjects: Project[]) => {
    setHighRiskAnalysisLoading(true);
    setHighRiskAIAnalysis(null);
    try {
      const payload = highRiskProjects.map(p => {
        const ai = (p as any).ai_analysis_result;
        return {
          id: p.id,
          name: p.projectName,
          contractNumber: p.contractNumber,
          riskLevel: ai?.riskLevel || '高风险',
          analysisSummary: ai?.analysisSummary || '',
          riskAlerts: ai?.riskAlerts || [],
        };
      });
      console.log(`📋 触发高风险项目综合诊断: ${payload.length} 个项目`);
      const resp = await fetch('/api/ai/high-risk-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projects: payload }),
      });
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 高风险项目综合诊断完成: ${result.data.summary?.slice(0, 50)}...`);
        setHighRiskAIAnalysis(result.data);
      } else {
        console.warn('⚠️ 高风险项目综合诊断失败:', result.error);
      }
    } catch (err: any) {
      console.error('❌ 高风险项目综合分析失败:', err?.message || err);
    } finally {
      setHighRiskAnalysisLoading(false);
    }
  };

  const formatDateTime = (date: Date) => {
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };

  const getRankingNumClass = (index: number) => {
    if (index === 0) return 'bg-gradient-to-br from-yellow-400 to-amber-600 text-white';
    if (index === 1) return 'bg-gradient-to-br from-slate-300 to-slate-500 text-white';
    if (index === 2) return 'bg-gradient-to-br from-amber-700 to-amber-900 text-white';
    return 'bg-blue-900/60 text-cyan-400';
  };

  // ============================================================
  // 会议管理（连线现场）处理函数
  // ============================================================

  // flv.js 播放器初始化/销毁（现场视频流模式）
  useEffect(() => {
    if (liveMode === 'stream' && !flvPlayerRef.current && videoRef.current) {
      console.log('📋 初始化 flv.js 播放器...');
      import('flv.js').then(flvjs => {
        if (flvjs.default.isSupported()) {
          console.log('✅ flv.js 已支持，创建播放器');
          const player = flvjs.default.createPlayer({
            type: 'flv',
            url: 'https://play.senyuzixun.com/live/site.flv?auth_key=1786065914-0-0-703a9996907763ab722bbe8fcf7a5a52',
            isLive: true,
            enableWorker: true,
            enableStashBuffer: true,
            stashInitialSize: 32,
            lazyLoad: true,
            lazyLoadMaxDuration: 0.5,
            deferLoadAfterSourceOpen: false,
            autoCleanupSourceBuffer: true,
          });
          player.attachMediaElement(videoRef.current!);
          player.load();
          player.play(); // 确保自动播放
          flvPlayerRef.current = player;
          setStreamStatus('loading');
          setIsPlaying(true); // 默认自动播放
          console.log('📋 flv.js 播放器开始加载...');
          player.on('statistics_info', () => {
            console.log('✅ 视频流数据到达');
            setStreamStatus('playing');
            // 仅在用户未手动暂停时才更新为播放状态
            if (!userPausedRef.current) {
              setIsPlaying(true);
            }
            // 延长超时时间至 10 秒，避免短时波动误判断流
            if (disconnectTimerRef.current) {
              clearTimeout(disconnectTimerRef.current);
            }
            disconnectTimerRef.current = setTimeout(() => {
              console.warn('⚠️ 10秒未收到流数据，判定为断流');
              setStreamStatus('disconnected');
              setIsPlaying(false);
              userPausedRef.current = false; // 断流后重置标志
              // 注意：不主动 pause()，只标记状态，让用户通过 UI 控制
            }, 10000);
          });
          player.on('error', () => {
            console.error('❌ flv.js 播放器错误');
            if (disconnectTimerRef.current) {
              clearTimeout(disconnectTimerRef.current);
              disconnectTimerRef.current = null;
            }
            setStreamStatus('disconnected');
            setIsPlaying(false);
            userPausedRef.current = false; // 错误后重置标志
            // 注意：不主动 pause()，只标记状态，让用户通过 UI 控制
          });
        } else {
          console.warn('⚠️ flv.js 不被当前浏览器支持');
        }
      }).catch(err => {
        console.error('❌ flv.js 动态导入失败:', err.message);
      });
    }

    return () => {
      if (disconnectTimerRef.current) {
        clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = null;
      }
      if (flvPlayerRef.current) {
        console.log('📋 销毁 flv.js 播放器');
        flvPlayerRef.current.pause();
        flvPlayerRef.current.destroy();
        flvPlayerRef.current = null;
        setStreamStatus('idle');
        setIsPlaying(false);
      }
    };
  }, [liveMode]);

  // 打开会议模态框
  const handleOpenMeetingModal = () => {
    setMeetingModalOpen(true);
    setMeetingInfo(null);
    setMeetingLoading(false);
    setStreamStatus('idle');
    setIsPlaying(false);
    userPausedRef.current = false;
    if (selectedProjectId) {
      const project = projects.find(p => p.id === selectedProjectId);
      setMeetingTitle(project ? `${project.projectName} - 现场连线` : '');
    } else {
      setMeetingTitle('');
    }
  };

  // 创建会议
  const handleCreateMeeting = async () => {
    if (!selectedProjectId) {
      toast.error('请选择项目');
      return;
    }
    if (!meetingTitle.trim()) {
      toast.error('请输入会议标题');
      return;
    }

    setMeetingLoading(true);
    console.log(`📋 创建视频会议: projectId=${selectedProjectId}, meetingTitle="${meetingTitle}", duration=${meetingDuration}`);
    try {
      const resp = await fetch('/api/meeting/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProjectId,
          meetingTitle: meetingTitle.trim(),
          duration: meetingDuration,
          inviteeUnionIds: [],
        }),
      });
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 会议创建成功: meetingId=${result.data.meetingId}`);
        setMeetingInfo(result.data);
        toast.success('会议创建成功');
        // 自动跳转入会链接
        if (result.data.joinUrl) {
          window.open(result.data.joinUrl, '_blank');
        }
        startMeetingPolling(result.data.meetingId);
      } else {
        console.error(`❌ 创建会议失败: ${result.error}`);
        toast.error(result.error || '创建会议失败');
      }
    } catch (err: any) {
      console.error(`❌ 创建会议失败: ${err.message}`);
      toast.error('创建会议失败，请稍后重试');
    } finally {
      setMeetingLoading(false);
    }
  };

  // 关闭会议
  const handleCloseMeeting = async () => {
    if (!meetingInfo?.meetingId) return;
    setMeetingLoading(true);
    console.log(`📋 关闭会议: meetingId=${meetingInfo.meetingId}`);
    try {
      const resp = await fetch(`/api/meeting/close/${meetingInfo.meetingId}`, { method: 'POST' });
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 会议已关闭: meetingId=${meetingInfo.meetingId}`);
        setMeetingInfo(prev => prev ? { ...prev, status: 'closed' } : null);
        toast.success('会议已关闭');
        // 清除定时器
        if (meetingStatusTimer) {
          clearInterval(meetingStatusTimer);
          setMeetingStatusTimer(null);
        }
      } else {
        console.error(`❌ 关闭会议失败: ${result.error}`);
        toast.error(result.error || '关闭会议失败');
      }
    } catch (err: any) {
      console.error(`❌ 关闭会议失败: ${err.message}`);
      toast.error('关闭会议失败，请稍后重试');
    } finally {
      setMeetingLoading(false);
    }
  };

  // 启动会议状态轮询（每 10 秒）
  const startMeetingPolling = (meetingId: string) => {
    // 清除旧定时器
    if (meetingStatusTimer) {
      clearInterval(meetingStatusTimer);
    }
    console.log(`📋 启动会议状态轮询: meetingId=${meetingId}, 间隔=10s`);
    const timer = setInterval(async () => {
      try {
        const resp = await fetch(`/api/meeting/status/${meetingId}`);
        const result = await resp.json();
        if (result.success) {
          console.log(`📋 会议状态轮询: meetingId=${meetingId}, status=${result.data.status}, participants=${result.data.participantCount}`);
          setMeetingInfo(prev => {
            if (!prev) return result.data;
            return { ...prev, ...result.data };
          });
          // 如果会议已关闭，停止轮询
          if (result.data.status === 'closed') {
            console.log(`📋 会议已关闭，停止轮询: meetingId=${meetingId}`);
            if (meetingStatusTimer) {
              clearInterval(meetingStatusTimer);
              setMeetingStatusTimer(null);
            }
          }
        }
      } catch (err: any) {
        console.warn(`⚠️ 会议状态轮询失败: ${err.message}`);
      }
    }, 10000);
    setMeetingStatusTimer(timer);
  };

  // 组件卸载时清理定时器
  useEffect(() => {
    return () => {
      if (meetingStatusTimer) {
        console.log('📋 组件卸载，清理会议状态轮询定时器');
        clearInterval(meetingStatusTimer);
      }
    };
  }, [meetingStatusTimer]);

  return (
    <div
      className={
        isKioskMode
          ? 'screen-surface fixed inset-0 z-[100] h-screen w-screen overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 text-slate-200 flex flex-col'
          : 'screen-surface h-screen w-screen overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 text-slate-200 flex flex-col'
      }
    >
      {/* Header（Kiosk 全屏模式下隐藏） */}
      {!isKioskMode && (
      <header className="h-16 shrink-0 flex justify-between items-center px-4 md:px-6 border-b border-cyan-500/20">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="https://dt-beebot-prod.oss-cn-zhangjiakou.aliyuncs.com/dingtalk_prod_media/20260511/14/22/34/468053ed-51e7-4f77-ab5b-f0c6e1cdd6ee/%E6%A3%AE%E5%AE%87logo-1.jpg"
            alt="森宇集团 Logo"
            className="h-9 w-auto rounded-lg shrink-0"
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
          <h1 className="text-2xl md:text-3xl font-bold bg-gradient-to-r from-blue-600 via-cyan-400 to-cyan-200 bg-clip-text text-transparent truncate drop-shadow-[0_0_12px_rgba(0,242,255,0.25)]">
            森宇集团·项目作战管控指挥大屏
          </h1>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {user && (
            <span className="text-cyan-300 text-base font-medium">
              👤 {user.name}
            </span>
          )}
          <span className="text-cyan-300 text-lg font-semibold tracking-wider drop-shadow-[0_0_10px_rgba(0,242,255,0.35)]">
            {formatDateTime(currentTime)}
          </span>
          {user && (
            <div
              onClick={() => {
                console.log('📋 打开组织架构');
                setOrgModalOpen(true);
                fetchOrgData();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-500/30 text-blue-400 text-sm hover:bg-blue-500/10 transition-colors cursor-pointer"
              title="点击查看组织架构"
            >
              👥 在职人数 {employeeCount} 人
            </div>
          )}
          <button
            onClick={enterKiosk}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/40 text-cyan-300 text-sm hover:bg-cyan-500/10 transition-colors"
            title="隐藏所有外壳，全屏投屏展示（Esc 退出）"
          >
            <Maximize2 size={15} /> 全屏展示
          </button>
          {user && (
            <>
              <button
                onClick={() => {
                  console.log('📋 打开经营总看板');
                  setOverviewModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/30 text-amber-400 text-sm hover:bg-amber-500/10 transition-colors"
              >
                📊 经营总看板
              </button>
              <a
                href="/project-manager"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-500/30 text-blue-400 text-sm hover:bg-blue-500/10 transition-colors"
              >
                💼 员工工作台
              </a>
              <button
                onClick={async () => {
                  console.log('📋 用户点击退出登录');
                  try {
                    const resp = await fetch('/api/dingtalk/logout', { method: 'POST' });
                    const result = await resp.json();
                    if (result.success) {
                      console.log('✅ 退出登录成功，准备刷新页面');
                      localStorage.clear();
                      window.location.href = '/';
                    } else {
                      console.error('❌ 退出登录失败:', result.error);
                    }
                  } catch (err: any) {
                    console.error('❌ 退出登录异常:', err.message);
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-red-500/30 text-red-400 text-sm hover:bg-red-500/10 transition-colors"
              >
                退出登录
              </button>
            </>
          )}
        </div>
      </header>
      )}

      {/* Kiosk 模式下仅保留悬浮退出按钮 */}
      {isKioskMode && (
        <button
          onClick={exitKiosk}
          className="fixed top-3 right-3 z-[120] flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/80 border border-cyan-500/40 text-cyan-300 text-sm backdrop-blur hover:bg-cyan-500/10 transition-colors shadow-lg"
          title="退出全屏（Esc）"
        >
          <Minimize2 size={15} /> 退出全屏
        </button>
      )}

      {/* ════════════════════════════════════════════════════════════ */}
      {/* Bento Grid 外壳（12 列 / 4 行，整页禁止滚动） */}
      {/* ════════════════════════════════════════════════════════════ */}
      {/* 三栏包围式：顶部 KPI/播报 + 左(项目表 3) 中(全景 60% / 效能 40% 共 6) 右(任务表 3) */}
      <main className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden p-3 md:p-4 grid grid-cols-12 grid-rows-[auto_auto_minmax(0,0.6fr)_minmax(0,0.4fr)] gap-3">
        {/* ── 顶部（横向拉满）：核心态势 KPI ── */}
        <section className={`card-breathe col-span-12 min-h-0 rounded-2xl bg-slate-900/35 border border-cyan-500/10 px-4 py-2.5 backdrop-blur-sm flex items-center gap-4 overflow-hidden lg:mr-1 lg:[transform:skewX(-0.35deg)] ${isKioskMode ? 'pr-32' : ''}`}>
          <div className="shrink-0 flex flex-col items-start gap-1.5">
            <h2 className="text-lg font-semibold text-cyan-300 flex items-center gap-2">
              <span className="w-1.5 h-5 bg-gradient-to-b from-blue-600 to-cyan-300 rounded-sm shadow-[0_0_10px_rgba(0,242,255,0.7)]"></span>
              核心态势
            </h2>
            <button
              onClick={handleOpenMeetingModal}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-medium bg-gradient-to-r from-red-600 to-red-500 text-white border border-red-400/30 hover:from-red-500 hover:to-red-400 transition-all duration-300 animate-pulse shadow-lg shadow-red-500/30"
            >
              <Video size={14} />
              连线现场
            </button>
          </div>

          <div className="flex-1 min-w-0 grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {kpis.map((kpi) => {
              const style = KPI_STYLES[kpi.key] || KPI_STYLES.ongoing;
              return (
                <div
                  key={kpi.key}
                  onClick={() => handleKPIClick(kpi.label)}
                  className="relative min-w-0 overflow-hidden bg-gradient-to-b from-slate-900/55 to-slate-950/15 border border-cyan-500/10 rounded-2xl px-3 py-2 text-center cursor-pointer transition-all duration-300 hover:-translate-y-0.5 hover:border-cyan-400/30"
                >
                  {/* 雷达脉冲动效 */}
                  <div className="absolute left-1/2 top-1.5 -translate-x-1/2 size-16 rounded-full kpi-radar opacity-50 pointer-events-none" />
                  <div
                    className={`relative text-4xl font-extrabold leading-none tracking-tight ${style.glow}`}
                    style={{ color: style.color }}
                  >
                    {kpi.value}
                  </div>
                  <div className="relative mt-1 text-sm text-slate-300 truncate">
                    {kpi.label}
                    {kpi.key === 'risk' && overallRisk?.level ? (
                      <span className="ml-1 text-xs text-amber-300/80">· {overallRisk.level}</span>
                    ) : null}
                  </div>
                  <KpiSparkline points={KPI_TRENDS[kpi.key] || KPI_TRENDS.ongoing} color={style.color} />
                </div>
              );
            })}
          </div>

          {/* 风险概览（紧凑 2×2，保持可点击） */}
          {overallRisk && (() => {
            const highRiskProjectsFromProjects = projects.filter(p => {
              const ai = (p as any).ai_analysis_result;
              if (!ai || typeof ai !== 'object') return false;
              const level = ai.riskLevel || '';
              return level === '高风险' || level === '极高风险';
            });

            const highRiskProjectNames = highRiskProjectsFromProjects.length > 0
              ? highRiskProjectsFromProjects.slice(0, 5).map(p => p.projectName || '未知项目')
              : (overallRisk.highRiskProjects > 0 ? ['有 ' + overallRisk.highRiskProjects + ' 个高风险项目，请点击查看详情'] : []);

            const projectStatusCounts = {
              inProgress: projects.filter(p => p.projectStatus === '进行中').length,
              completed: projects.filter(p => p.projectStatus === '已结项').length,
              paused: projects.filter(p => p.projectStatus === '暂停').length,
            };

            const highRiskTaskTooltip = overallRisk.highRiskTasks > 0
              ? `点击查看前${Math.min(overallRisk.highRiskTasks, 5)}个高风险任务`
              : '暂无高风险任务';

            const taskBreakdownTooltip = `总任务数：${overallRisk.totalTasks}\n- 高风险：${overallRisk.highRiskTasks}`;

            const highRiskProjectTooltip = (() => {
              if (highRiskProjectsFromProjects.length > 0) {
                return `点击查看前${Math.min(highRiskProjectsFromProjects.length, 5)}个高风险项目：\n${highRiskProjectNames.map((n, i) => `- ${n}`).join('\n')}`;
              }
              if (overallRisk.highRiskProjects > 0) {
                return `有 ${overallRisk.highRiskProjects} 个高风险项目正在分析中，请稍后刷新查看详情`;
              }
              return '暂无高风险项目';
            })();

            const projectBreakdownTooltip = `总项目数：${overallRisk.totalProjects}\n- 进行中：${projectStatusCounts.inProgress}\n- 已结项：${projectStatusCounts.completed}\n- 暂停：${projectStatusCounts.paused}`;

            return (
              <div className="hidden xl:grid shrink-0 grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2">
                <div onClick={() => handleRiskClick('task', 'high')} title={highRiskTaskTooltip} className="cursor-pointer">
                  <span className="text-red-400 text-xs font-semibold whitespace-nowrap">高风险任务：{overallRisk.highRiskTasks}</span>
                </div>
                <div onClick={() => handleRiskClick('project', 'high')} title={highRiskProjectTooltip} className="cursor-pointer">
                  <span className="text-red-400 text-xs font-semibold whitespace-nowrap">高风险项目：{overallRisk.highRiskProjects}</span>
                </div>
                <div onClick={() => handleRiskClick('task', 'all')} title={taskBreakdownTooltip} className="cursor-pointer">
                  <span className="text-slate-200 text-xs font-semibold whitespace-nowrap">总任务数：{overallRisk.totalTasks}</span>
                </div>
                <div onClick={() => handleRiskClick('project', 'all')} title={projectBreakdownTooltip} className="cursor-pointer">
                  <span className="text-slate-200 text-xs font-semibold whitespace-nowrap">总项目数：{overallRisk.totalProjects}</span>
                </div>
              </div>
            );
          })()}
        </section>

        {/* ── 顶部（横向拉满）：实时风险滚动播报 ── */}
        <section className="col-span-12 min-h-0 rounded-xl bg-red-950/20 border border-red-500/15 px-4 py-1.5 flex items-center gap-3 overflow-hidden lg:ml-2">
          <span className="shrink-0 text-red-400 text-sm font-semibold flex items-center gap-1.5">
            <span className="animate-pulse">⚠️</span> 实时风险预警
          </span>
          <div className="flex-1 min-w-0 overflow-hidden">
            <div className="flex animate-scroll-left">
              {riskAlerts.length > 0 ? [...riskAlerts, ...riskAlerts].map((alert, idx) => (
                <div
                  key={idx}
                  onClick={() => handleAlertClick(alert)}
                  className="flex-shrink-0 bg-red-900/20 rounded-lg px-3 py-1 mr-3 text-sm text-red-300 whitespace-nowrap cursor-pointer hover:bg-red-900/40 transition-colors"
                  title={`点击查看${alert.type === 'task' ? '任务' : '项目'}详情: ${alert.name}`}
                >
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-700/50 text-slate-400 mr-1.5">
                    [{alert.type === 'task' ? '任务' : '项目'}]
                  </span>
                  {alert.level === 'high' ? '🔴' : '🟡'} {alert.name} - {alert.issue}
                </div>
              )) : (
                <div className="flex-shrink-0 text-slate-400 px-4 py-1 text-sm">暂无风险预警</div>
              )}
            </div>
          </div>
        </section>

        {/* ── 中部核心区：核心运营指标（CEO 驾驶舱） ── */}
        <section className="card-breathe card-breathe-delayed col-span-12 lg:col-span-6 lg:col-start-4 lg:row-start-3 min-h-0 rounded-2xl bg-slate-900/30 border border-cyan-500/10 p-3 backdrop-blur-sm flex flex-col overflow-hidden lg:-mt-0.5 lg:[transform:skewX(0.3deg)]">
          <h2 className="shrink-0 text-lg font-semibold text-cyan-300 mb-2 flex items-center gap-2 min-w-0">
            <span className="w-1.5 h-5 bg-gradient-to-b from-blue-600 to-cyan-300 rounded-sm shadow-[0_0_10px_rgba(0,242,255,0.7)] shrink-0"></span>
            <span className="truncate">核心运营指标</span>
            <span className="text-xs font-normal text-cyan-500/70 whitespace-nowrap">CEO 驾驶舱</span>
            <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-normal text-emerald-400/80 whitespace-nowrap">
              <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
              实时
            </span>
            {ceoMetrics.isMock && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/20 whitespace-nowrap">
                演示数据
              </span>
            )}
          </h2>

          <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-2 gap-2.5">
            {/* ① 整体资金盘（利润） */}
            <div className="relative overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-900/25 via-slate-900/40 to-slate-950/20 p-3 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-emerald-300/80 truncate">整体资金盘 · 预估利润</span>
                <TrendingUp size={16} className="text-emerald-400 shrink-0" />
              </div>
              <div>
                <div className="text-4xl xl:text-5xl font-extrabold leading-none text-emerald-300 glow-emerald truncate">
                  ¥{formatWan(ceoMetrics.profitAmount)}
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  利润率 <span className="text-sm font-bold text-emerald-300">{ceoMetrics.profitRate.toFixed(1)}%</span>
                </div>
              </div>
              <div>
                <div className="h-2 rounded-full bg-slate-700/60 overflow-hidden">
                  <div
                    className="h-2 rounded-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-blue-500 shadow-[0_0_12px_rgba(52,211,153,0.5)]"
                    style={{ width: `${Math.min(100, Math.max(0, ceoMetrics.profitRate))}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between gap-2 text-[10px] text-slate-500">
                  <span className="truncate">合同 {formatWan(ceoMetrics.contractAmount)}</span>
                  <span className="truncate">成本 {formatWan(ceoMetrics.targetCost)}</span>
                </div>
              </div>
            </div>

            {/* ② 全盘项目健康度（加权进度） */}
            <div className="relative overflow-hidden rounded-2xl border border-cyan-500/20 bg-gradient-to-br from-cyan-900/25 via-slate-900/40 to-slate-950/20 p-3 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-cyan-300/80 truncate">全盘项目健康度 · 加权进度</span>
                <Activity size={16} className="text-cyan-400 shrink-0" />
              </div>
              <div>
                <div className="text-4xl xl:text-5xl font-extrabold leading-none text-cyan-300 glow-cyan">
                  {ceoMetrics.avgProgress.toFixed(1)}%
                </div>
                <div className="mt-1 text-xs text-slate-400">按合同金额加权平均</div>
              </div>
              <div>
                <div className="h-2 rounded-full bg-slate-700/60 overflow-hidden">
                  <div
                    className="h-2 rounded-full bg-gradient-to-r from-cyan-400 to-blue-600 shadow-[0_0_12px_rgba(0,242,255,0.5)]"
                    style={{ width: `${Math.min(100, Math.max(0, ceoMetrics.avgProgress))}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px]">
                  <span className="text-emerald-300">● 正常 {ceoMetrics.healthyProjects}</span>
                  <span className="text-red-300">● 延期 {ceoMetrics.delayedProjects}</span>
                </div>
              </div>
            </div>

            {/* ③ 资金回笼率（现金流） */}
            <div className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-900/20 via-slate-900/40 to-slate-950/20 p-3 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-amber-300/80 truncate">资金回笼率 · 现金流</span>
                <Wallet size={16} className="text-amber-400 shrink-0" />
              </div>
              <div>
                <div className="text-4xl xl:text-5xl font-extrabold leading-none text-amber-300 glow-amber">
                  {ceoMetrics.collectionRate.toFixed(1)}%
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  已回款 <span className="text-amber-300 font-semibold">¥{formatWan(ceoMetrics.receivedAmount)}</span>
                </div>
              </div>
              <div>
                <div className="h-2 rounded-full bg-slate-700/60 overflow-hidden">
                  <div
                    className="h-2 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 shadow-[0_0_12px_rgba(251,191,36,0.5)]"
                    style={{ width: `${Math.min(100, Math.max(0, ceoMetrics.collectionRate))}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between gap-2 text-[10px] text-slate-500">
                  <span className="truncate">应收 ¥{formatWan(ceoMetrics.receivableAmount)}</span>
                  <span className="truncate text-red-300/80">未回 ¥{formatWan(ceoMetrics.unreceivedAmount)}</span>
                </div>
              </div>
            </div>

            {/* ④ 核心风险播报（大字号融合顶部预警） */}
            <div className="relative overflow-hidden rounded-2xl border border-red-500/25 bg-gradient-to-br from-red-950/45 via-slate-900/40 to-slate-950/20 p-3 flex flex-col">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs text-red-300/80 truncate">核心风险播报</span>
                <ShieldAlert size={16} className="text-red-400 shrink-0" />
              </div>

              <div className="shrink-0 mt-1 flex items-end gap-5">
                <div className="flex items-baseline gap-1">
                  <span className="text-4xl xl:text-5xl font-extrabold leading-none text-red-400 glow-amber">
                    {overallRisk?.highRiskProjects ?? 0}
                  </span>
                  <span className="text-[11px] text-red-300/70">高风险项目</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl xl:text-3xl font-bold leading-none text-amber-300">
                    {overallRisk?.highRiskTasks ?? 0}
                  </span>
                  <span className="text-[11px] text-amber-300/60">高风险任务</span>
                </div>
              </div>

              <div className="flex-1 min-h-0 mt-2 overflow-hidden scroll-fade-y">
                <div className="flex animate-scroll-left">
                  {riskAlerts.length > 0 ? [...riskAlerts, ...riskAlerts].map((alert, idx) => (
                    <div
                      key={idx}
                      onClick={() => handleAlertClick(alert)}
                      className="flex-shrink-0 mr-4 text-base text-red-300/90 whitespace-nowrap cursor-pointer hover:text-red-200 transition-colors"
                      title={`点击查看${alert.type === 'task' ? '任务' : '项目'}详情: ${alert.name}`}
                    >
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300/70 mr-1.5">
                        {alert.type === 'task' ? '任务' : '项目'}
                      </span>
                      {alert.level === 'high' ? '🔴' : '🟡'} {alert.name} · {alert.issue}
                    </div>
                  )) : (
                    <div className="flex-shrink-0 text-base text-slate-500">暂无风险预警</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 侧边：任务效能 ── */}
        <section className="col-span-12 lg:col-span-6 lg:col-start-4 lg:row-start-4 min-h-0 rounded-2xl bg-slate-900/30 border border-cyan-500/10 p-3 backdrop-blur-sm flex flex-col overflow-hidden lg:mt-0.5 lg:[transform:skewX(-0.25deg)]">
          <h2 className="shrink-0 text-lg font-semibold text-cyan-300 mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-5 bg-gradient-to-b from-blue-600 to-cyan-300 rounded-sm shadow-[0_0_10px_rgba(0,242,255,0.7)]"></span>
              任务效能
            </div>
            <select
              value={rankingOrganization}
              onChange={(e) => setRankingOrganization(e.target.value as '森宇' | '风控中心')}
              className="bg-slate-800/80 border border-cyan-500/20 text-cyan-300 text-sm rounded-lg px-2.5 py-1 focus:outline-none focus:border-cyan-400 transition-colors"
            >
              <option value="森宇">森宇</option>
              <option value="风控中心">风控中心</option>
            </select>
          </h2>

          <div className="flex-1 min-h-0 rounded-xl bg-slate-950/20 border border-cyan-500/5 p-2 flex flex-col overflow-hidden">
            <div className="shrink-0 flex items-center justify-between text-[11px] text-slate-500 mb-2">
              <span className="text-cyan-400/80">个人效能排行榜 TOP {rankingList.length}</span>
              <span>每 3 秒滚动 · 悬停暂停</span>
            </div>

            {/* 无缝自动向上滚动，悬停暂停 */}
            <div className="flex-1 min-h-0 overflow-hidden scroll-fade-y">
              <div
                className="auto-scroll-rows"
                style={{ animationDuration: `${Math.max(rankingList.length, 1) * 3}s` }}
              >
                {[...rankingList, ...rankingList].map((item, index) => {
                  const rank = (index % rankingList.length) + 1;
                  return (
                    <div
                      key={`${item.name}-${index}`}
                      onClick={() => handleKPIClick(item.name)}
                      className="mb-2 flex h-14 items-center bg-cyan-500/5 rounded-xl px-3 cursor-pointer transition-colors hover:bg-cyan-500/10"
                    >
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm mr-3 shrink-0 ${getRankingNumClass(rank - 1)}`}>
                        {rank}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-base font-semibold text-slate-200 truncate">{item.name}</div>
                        <div className="text-xs text-cyan-400/90 mt-0.5 truncate">
                          效能分 {item.score} · 完成任务 {item.completed} 个
                        </div>
                      </div>
                      <div className="ml-2 h-8 w-1.5 rounded-full bg-gradient-to-b from-cyan-400 to-blue-600 shadow-[0_0_10px_rgba(0,242,255,0.6)]" />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ── 底部：项目总表（表格内部滚动，不撑破外层） ── */}
        <section className="col-span-12 lg:col-span-3 lg:col-start-1 lg:row-start-3 lg:row-span-2 min-h-0 rounded-2xl bg-slate-900/30 border border-cyan-500/10 p-3 backdrop-blur-sm flex flex-col overflow-hidden lg:[transform:skewX(0.2deg)]">
          <div className="shrink-0 flex items-center justify-between mb-2 gap-2">
            <h2 className="text-lg font-semibold text-cyan-300 flex items-center gap-2 min-w-0">
              <span className="w-1.5 h-5 bg-gradient-to-b from-blue-600 to-cyan-300 rounded-sm shadow-[0_0_10px_rgba(0,242,255,0.7)] shrink-0"></span>
              <span className="truncate">项目总表</span>
            </h2>
            <button
              onClick={handleRefreshProjects}
              disabled={projectsLoading}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cyan-500/30 text-cyan-400 text-xs hover:bg-cyan-500/10 transition-colors disabled:opacity-50"
            >
              <RefreshCw size={13} className={projectsLoading ? 'animate-spin' : ''} />
              刷新
            </button>
          </div>

          {projectsLoading ? (
            <div className="flex-1 min-h-0 flex items-center justify-center">
              <Loader2 className="size-6 text-cyan-400 animate-spin" />
              <span className="ml-2 text-slate-400 text-sm">加载中...</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-slate-500">
              {projectsError || projectPagination.total > 0 ? (
                <>
                  <AlertTriangle className="size-8 mb-2 text-amber-500" />
                  <p className="text-sm text-amber-400/90 px-4 text-center">
                    {projectsError || `接口返回共 ${projectPagination.total} 个项目，但明细为空`}
                  </p>
                  <button
                    onClick={() => fetchProjects(1)}
                    className="mt-3 px-3 py-1 rounded-lg border border-cyan-500/30 text-cyan-400 text-xs hover:bg-cyan-500/10"
                  >
                    重新加载
                  </button>
                </>
              ) : (
                <>
                  <Building2 className="size-8 mb-2 text-slate-600" />
                  <p className="text-sm">暂无项目数据</p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className={`flex-1 min-h-0 ${projectAutoScroll ? 'overflow-hidden' : 'overflow-auto'}`}>
                {/* 窄栏适配：仅保留 项目名称 / 负责人 / 进度，行点击查看详情 */}
                <table className="w-full table-fixed text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-950/85 backdrop-blur">
                    <tr className="border-b border-cyan-500/10 text-slate-400 text-xs">
                      <th className="text-left py-2 pr-2 font-medium w-[46%]">项目名称</th>
                      <th className="text-left py-2 px-2 font-medium w-[24%] whitespace-nowrap">负责人</th>
                      <th className="text-left py-2 pl-2 font-medium w-[30%]">进度</th>
                    </tr>
                  </thead>
                  <tbody
                    className={projectAutoScroll ? 'auto-scroll-rows' : ''}
                    style={projectAutoScroll ? { animationDuration: `${projects.length * 3}s` } : undefined}
                  >
                    {(projectAutoScroll ? [...projects, ...projects] : projects).map((proj, rowIdx) => (
                      <tr
                        key={`${proj.id}-${rowIdx}`}
                        onClick={() => handleViewProjectDetail(proj)}
                        className="border-b border-slate-700/20 hover:bg-cyan-500/5 transition-colors cursor-pointer"
                      >
                        <td className="py-2 pr-2">
                          <span className="block truncate text-slate-200" title={proj.projectName || ''}>
                            {proj.projectName || '-'}
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span className="block truncate text-slate-400 text-xs" title={proj.projectLeader || ''}>
                            {proj.projectLeader || '-'}
                          </span>
                        </td>
                        <td className="py-2 pl-2">
                          <div className="flex items-center gap-1.5">
                            <div className="flex-1 min-w-0 bg-slate-600/50 rounded-full h-1.5">
                              <div
                                className="bg-gradient-to-r from-cyan-500 to-blue-600 h-1.5 rounded-full transition-all shadow-[0_0_8px_rgba(0,242,255,0.5)]"
                                style={{ width: `${proj.currentProgress ?? 0}%` }}
                              />
                            </div>
                            <span className="text-cyan-400 text-xs w-8 text-right shrink-0">{proj.currentProgress ?? 0}%</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* 分页 */}
              <div className="shrink-0 flex items-center justify-between mt-2 pt-2 border-t border-blue-900/20">
                <span className="text-sm text-slate-500">
                  共 {projectPagination.total} 个项目
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleProjectPageChange(projectPagination.page - 1)}
                    disabled={projectPagination.page <= 1}
                    className="p-1 rounded border border-slate-600/50 text-slate-400 hover:border-cyan-500/50 hover:text-cyan-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="text-sm text-slate-400">
                    {projectPagination.page} / {projectPagination.totalPages || 1}
                  </span>
                  <button
                    onClick={() => handleProjectPageChange(projectPagination.page + 1)}
                    disabled={projectPagination.page >= projectPagination.totalPages}
                    className="p-1 rounded border border-slate-600/50 text-slate-400 hover:border-cyan-500/50 hover:text-cyan-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* ── 底部：任务总表（内部滚动） ── */}
        <section className="col-span-12 lg:col-span-3 lg:col-start-10 lg:row-start-3 lg:row-span-2 min-h-0 overflow-hidden lg:[transform:skewX(-0.2deg)]">
          <div className="h-full overflow-hidden">
            <TaskList onTaskClick={handleTaskListTaskClick} reserveRightSpace={!isKioskMode} />
          </div>
        </section>
      </main>

      {/* ============================================================ */}
      {/* AI Diagnostic Panel Overlay */}
      {/* ============================================================ */}
      {aiPanelOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 transition-opacity duration-300"
          onClick={() => {
            setAiPanelOpen(false);
            if (wasAiTriggered.current) {
              setChatOpen(true);
              wasAiTriggered.current = false;
            }
          }}
        />
      )}

      {/* AI Diagnostic Panel */}
      <div
        className={`fixed top-0 right-0 w-[600px] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-cyan-400 z-50 transition-all duration-500 ease-out overflow-y-auto shadow-2xl shadow-blue-900/50 ${
          aiPanelOpen ? 'right-0' : 'right-[-600px]'
        }`}
      >
        <div className="flex justify-between items-center p-6 border-b border-cyan-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
          <h2 className="text-2xl font-bold bg-gradient-to-r from-cyan-400 to-blue-700 bg-clip-text text-transparent">
            AI 深度诊断面板
          </h2>
          <button
            onClick={() => {
              setAiPanelOpen(false);
              if (wasAiTriggered.current) {
                setChatOpen(true);
                wasAiTriggered.current = false;
              }
            }}
            className="w-10 h-10 rounded-full border-2 border-cyan-400/50 text-cyan-400 hover:bg-cyan-500/20 hover:border-cyan-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center"
          >
            <X size={22} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <AIAnalysisContent target={selectedTarget} workloadData={workloadData} onTaskClick={handlePersonTaskClick} organization={rankingOrganization} />
        </div>
      </div>

      {/* ============================================================ */}
      {/* 任务 A：简化版项目详情抽屉 */}
      {/* ============================================================ */}
      <ProjectDetailDrawerSimple
        open={projectDrawerOpen}
        project={selectedProject}
        onClose={() => {
          setProjectDrawerOpen(false);
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
      />

      {/* ============================================================ */}
      {/* 任务详情抽屉（任务总表 + 个人效能面板共用） */}
      {/* ============================================================ */}
      <TaskDetailDrawer
        open={taskDrawerOpen}
        onClose={() => {
          setTaskDrawerOpen(false);
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
        task={selectedTaskForDrawer}
      />

      {/* ============================================================ */}
      {/* 高风险项目诊断抽屉 */}
      {/* ============================================================ */}
      {highRiskDrawerOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={() => setHighRiskDrawerOpen(false)} />

          {/* Drawer */}
          <div className="fixed top-0 right-0 w-[600px] max-w-[90vw] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-red-500 z-50 shadow-2xl shadow-red-900/50 overflow-y-auto">
            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-red-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-red-400">
                  高风险项目诊断报告
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  共 {highRiskProjectsData.length} 个高风险项目
                </p>
              </div>
              <button onClick={() => setHighRiskDrawerOpen(false)}
                className="w-10 h-10 rounded-full border-2 border-red-500/50 text-red-400 hover:bg-red-500/20 hover:border-red-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center shrink-0 ml-4">
                <X size={22} />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 space-y-4">
              {/* 项目列表 */}
              <h3 className="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2">
                <span className="w-1 h-4 bg-red-500 rounded-sm"></span>
                高风险项目列表
              </h3>
              {highRiskProjectsData.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <Loader2 className="size-8 text-cyan-400 animate-spin mb-3" />
                  <p className="text-slate-400 text-sm">AI 分析正在生成中，请稍后刷新</p>
                  <p className="text-slate-500 text-xs mt-1">
                    系统正在后台分析 {overallRisk?.highRiskProjects ?? 0} 个高风险项目
                  </p>
                </div>
              ) : (
                highRiskProjectsData.map((proj) => {
                const ai = (proj as any).ai_analysis_result;
                const riskAlerts = ai?.riskAlerts && Array.isArray(ai.riskAlerts) ? ai.riskAlerts : [];
                return (
                  <div
                    key={proj.id}
                    onClick={() => {
                      console.log(`📋 从高风险诊断跳转到项目详情: ${proj.projectName}`);
                      // 先关闭高风险诊断抽屉
                      setHighRiskDrawerOpen(false);
                      // 再打开项目详情抽屉
                      setSelectedProject(proj);
                      setProjectDrawerOpen(true);
                    }}
                    className="bg-slate-800/40 border border-red-900/30 rounded-xl p-4 cursor-pointer hover:bg-red-900/10 hover:border-red-500/40 transition-all duration-300"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-cyan-400 font-semibold text-sm truncate flex-1 mr-2">
                        {proj.projectName || '未知项目'}
                      </h4>
                      <span className={`px-2 py-0.5 rounded text-xs border ${getRiskColor(ai?.riskLevel || '高风险')}`}>
                        {ai?.riskLevel || '高风险'}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500 mb-2">
                      <span>合同编号: {proj.contractNumber || '-'}</span>
                      <span>负责人: {proj.projectLeader || '-'}</span>
                    </div>
                    {ai?.analysisSummary && (
                      <div className="mb-2">
                        <span className="text-red-400 text-xs">高风险理由：</span>
                        <p className="text-slate-400 text-xs mt-0.5 line-clamp-2">{ai.analysisSummary}</p>
                      </div>
                    )}
                    {riskAlerts.length > 0 && (
                      <div>
                        <span className="text-amber-400 text-xs">主要预警：</span>
                        <ul className="mt-1 space-y-0.5">
                          {riskAlerts.slice(0, 2).map((alert: string, i: number) => (
                            <li key={i} className="text-amber-300/80 text-xs flex items-start gap-1">
                              <span className="text-amber-400 mt-0.5 shrink-0">⚠️</span>
                              <span className="line-clamp-1">{alert}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })
              )}

              {/* AI 综合分析区域 */}
              <div className="border-t border-slate-700/50 pt-4">
                <h3 className="text-sm font-semibold text-cyan-300 mb-3 flex items-center gap-2">
                  <span className="w-1 h-4 bg-cyan-500 rounded-sm"></span>
                  AI 综合诊断
                </h3>
                {highRiskAnalysisLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="size-8 text-cyan-400 animate-spin" />
                    <span className="ml-3 text-slate-400 text-sm">AI 正在分析高风险项目...</span>
                  </div>
                ) : highRiskAIAnalysis ? (
                  <div className="space-y-4">
                    {highRiskAIAnalysis.summary && (
                      <div className="bg-gradient-to-br from-red-900/30 to-red-800/20 border-l-4 border-red-400 rounded-r-xl p-5">
                        <p className="text-slate-200 text-sm leading-relaxed">💡 {highRiskAIAnalysis.summary}</p>
                      </div>
                    )}
                    {highRiskAIAnalysis.keyFindings && highRiskAIAnalysis.keyFindings.length > 0 && (
                      <div className="bg-slate-800/40 border border-blue-900/30 rounded-xl p-5">
                        <h4 className="text-cyan-400 text-sm font-semibold mb-3">关键发现</h4>
                        <ul className="space-y-2">
                          {highRiskAIAnalysis.keyFindings.map((f, i) => (
                            <li key={i} className="text-slate-300 text-sm flex items-start gap-2">
                              <span className="text-cyan-400 mt-0.5">🔍</span> {f}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {highRiskAIAnalysis.suggestions && highRiskAIAnalysis.suggestions.length > 0 && (
                      <div className="bg-slate-800/40 border border-green-900/30 rounded-xl p-5">
                        <h4 className="text-emerald-400 text-sm font-semibold mb-3">处理建议</h4>
                        <ul className="space-y-2">
                          {highRiskAIAnalysis.suggestions.map((s, i) => (
                            <li key={i} className="text-slate-300 text-sm flex items-start gap-2">
                              <span className="text-emerald-400 mt-0.5">💡</span> {s}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-8 text-slate-500 text-sm">
                    AI 诊断尚未开始，请稍候...
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 高风险任务列表抽屉 */}
      {/* ============================================================ */}
      {highRiskTaskDrawerOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={() => setHighRiskTaskDrawerOpen(false)} />

          {/* Drawer */}
          <div className="fixed top-0 right-0 w-[600px] max-w-[90vw] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-red-500 z-50 shadow-2xl shadow-red-900/50 overflow-y-auto">
            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-red-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-red-400">
                  高风险任务列表
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  共 {highRiskTasks.length} 个高风险任务
                </p>
              </div>
              <button onClick={() => setHighRiskTaskDrawerOpen(false)}
                className="w-10 h-10 rounded-full border-2 border-red-500/50 text-red-400 hover:bg-red-500/20 hover:border-red-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center shrink-0 ml-4">
                <X size={22} />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 space-y-4">
              {highRiskTasksLoading ? (
                <div className="flex items-center justify-center py-20">
                  <Loader2 className="size-8 text-cyan-400 animate-spin" />
                  <span className="ml-3 text-slate-400 text-sm">加载高风险任务...</span>
                </div>
              ) : highRiskTasks.length === 0 ? (
                <div className="text-center py-20">
                  <Bot className="size-12 mx-auto mb-3 text-slate-600" />
                  <p className="text-slate-400 text-sm">暂无高风险任务</p>
                </div>
              ) : (
                highRiskTasks.map((task) => (
                  <div
                    key={task.id}
                    className="bg-slate-800/40 border border-red-900/30 rounded-xl p-4 hover:bg-red-900/10 hover:border-red-500/40 transition-all duration-300"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-cyan-400 font-semibold text-sm truncate flex-1 mr-2">
                        {task.taskName}
                      </h4>
                      <span className={`px-2 py-0.5 rounded text-xs border ${getRiskColor(task.riskLevel)}`}>
                        {task.riskLevel}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500 mb-2">
                      <span>所属项目: {task.project || '-'}</span>
                      <span>负责人: {task.responsible || '-'}</span>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500">
                      <span className={`px-2 py-0.5 rounded border ${getStatusColor(task.status)}`}>
                        {task.status}
                      </span>
                      <span>当前进度: {task.progress}%</span>
                    </div>
                    <div className="w-full bg-slate-600/50 rounded-full h-1.5 mt-2">
                      <div
                        className="bg-gradient-to-r from-red-500 to-red-400 h-1.5 rounded-full transition-all"
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 连线现场 — 会议模态框 */}
      {/* ============================================================ */}
      {meetingModalOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50" onClick={() => {
            setMeetingModalOpen(false);
            // 关闭模态框时清除轮询和暂停视频流
            if (meetingStatusTimer) {
              clearInterval(meetingStatusTimer);
              setMeetingStatusTimer(null);
            }
            if (disconnectTimerRef.current) {
              clearTimeout(disconnectTimerRef.current);
              disconnectTimerRef.current = null;
            }
            userPausedRef.current = false;
            if (flvPlayerRef.current) {
              flvPlayerRef.current.pause();
              setIsPlaying(false);
              setStreamStatus('idle');
            }
          }} />

          {/* Modal */}
          <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] max-w-[90vw] bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-2 border-red-500/40 rounded-2xl z-50 shadow-2xl shadow-red-900/30">
            {/* Header */}
            <div className="flex justify-between items-center p-5 border-b border-red-500/30 bg-slate-800/50 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <Video size={20} className="text-red-400" />
                <h2 className="text-lg font-bold text-red-400">连线现场</h2>
              </div>
              <button
                onClick={() => {
                  setMeetingModalOpen(false);
                  if (meetingStatusTimer) {
                    clearInterval(meetingStatusTimer);
                    setMeetingStatusTimer(null);
                  }
                  if (disconnectTimerRef.current) {
                    clearTimeout(disconnectTimerRef.current);
                    disconnectTimerRef.current = null;
                  }
                  userPausedRef.current = false;
                  if (flvPlayerRef.current) {
                    flvPlayerRef.current.pause();
                    setIsPlaying(false);
                    setStreamStatus('idle');
                  }
                }}
                className="w-8 h-8 rounded-full border border-red-400/50 text-red-400 hover:bg-red-500/20 hover:border-red-300 transition-all duration-300 flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* 模式切换 Tab */}
              <div className="flex gap-2 mb-4 border-b border-slate-700/50">
                <button
                  onClick={() => setLiveMode('meeting')}
                  className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 ${
                    liveMode === 'meeting'
                      ? 'border-red-500 text-red-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  📹 钉钉视频会议
                </button>
                <button
                  onClick={() => setLiveMode('stream')}
                  className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 ${
                    liveMode === 'stream'
                      ? 'border-red-500 text-red-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  📡 现场视频流
                </button>
              </div>

              {/* 钉钉视频会议模式 */}
              {liveMode === 'meeting' && (
                <>
              {/* 未创建会议时显示表单 */}
              {!meetingInfo && (
                <>
                  {/* 项目下拉选择 */}
                  <div>
                    <label className="block text-slate-400 text-sm mb-1.5">选择项目</label>
                    <select
                      value={selectedProjectId ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedProjectId(val ? parseInt(val) : null);
                        const project = projects.find(p => p.id === parseInt(val));
                        setMeetingTitle(project ? `${project.projectName} - 现场连线` : '');
                      }}
                      className="w-full bg-slate-700/80 border border-slate-600 rounded-lg px-3 py-2.5 text-slate-200 text-sm focus:outline-none focus:border-red-500/50 transition-colors"
                    >
                      <option value="">-- 请选择项目 --</option>
                      {projects.map(p => (
                        <option key={p.id} value={p.id}>{p.projectName || `项目 #${p.id}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* 会议标题输入 */}
                  <div>
                    <label className="block text-slate-400 text-sm mb-1.5">会议标题</label>
                    <input
                      type="text"
                      value={meetingTitle}
                      onChange={(e) => setMeetingTitle(e.target.value)}
                      placeholder="请输入会议标题"
                      className="w-full bg-slate-700/80 border border-slate-600 rounded-lg px-3 py-2.5 text-slate-200 text-sm focus:outline-none focus:border-red-500/50 transition-colors"
                    />
                  </div>

                  {/* 会议时长选择 */}
                  <div>
                    <label className="block text-slate-400 text-sm mb-1.5">会议时长</label>
                    <div className="grid grid-cols-4 gap-2">
                      {[30, 60, 90, 120].map(d => (
                        <button
                          key={d}
                          onClick={() => setMeetingDuration(d)}
                          className={`px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 border ${
                            meetingDuration === d
                              ? 'bg-red-500/20 border-red-400/50 text-red-400'
                              : 'bg-slate-700/50 border-slate-600 text-slate-400 hover:border-slate-500'
                          }`}
                        >
                          {d} 分钟
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 创建按钮 */}
                  <button
                    onClick={handleCreateMeeting}
                    disabled={meetingLoading}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-gradient-to-r from-red-600 to-red-500 text-white font-semibold text-sm hover:from-red-500 hover:to-red-400 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-red-500/30"
                  >
                    {meetingLoading ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <Video size={18} />
                    )}
                    {meetingLoading ? '创建中...' : '创建并连线'}
                  </button>
                </>
              )}

              {/* 创建成功后显示会议信息 */}
              {meetingInfo && (
                <div className="space-y-4">
                  {/* 会议状态卡片 */}
                  <div className="bg-slate-800/60 border border-red-500/30 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 text-sm">会议状态</span>
                      <span className={`px-2 py-0.5 rounded text-xs font-medium border ${
                        meetingInfo.status === 'active'
                          ? 'bg-emerald-900/20 border-emerald-500/30 text-emerald-400'
                          : 'bg-slate-700/50 border-slate-500/30 text-slate-400'
                      }`}>
                        {meetingInfo.status === 'active' ? '进行中' : '已关闭'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 text-sm">会议 ID</span>
                      <span className="text-slate-200 text-sm font-mono">{meetingInfo.meetingId}</span>
                    </div>

                    {meetingInfo.meetingCode && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 text-sm">会议号</span>
                        <span className="text-slate-200 text-sm font-mono">{meetingInfo.meetingCode}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 text-sm">参会人数</span>
                      <span className="text-slate-200 text-sm flex items-center gap-1">
                        <Users size={14} className="text-cyan-400" />
                        {meetingInfo.participantCount ?? 0}
                      </span>
                    </div>

                    {meetingInfo.joinUrl && (
                      <div className="pt-2 border-t border-slate-700/50">
                        <span className="text-slate-400 text-sm block mb-1.5">入会链接</span>
                        <div className="bg-slate-900/80 rounded-lg p-2 break-all text-xs text-cyan-400 font-mono border border-slate-700/50">
                          {meetingInfo.joinUrl}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 复制入会链接按钮 */}
                  {meetingInfo.joinUrl && meetingInfo.status === 'active' && (
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(meetingInfo.joinUrl!);
                        toast.success('入会链接已复制，请通过钉钉发送给现场人员');
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium transition-colors"
                    >
                      📋 复制入会链接
                    </button>
                  )}

                  {/* 操作按钮 */}
                  <div className="flex gap-3">
                    {meetingInfo.joinUrl && meetingInfo.status === 'active' && (
                      <a
                        href={meetingInfo.joinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 text-white font-semibold text-sm hover:from-cyan-500 hover:to-blue-500 transition-all duration-300 shadow-lg shadow-blue-500/30"
                      >
                        <Phone size={16} />
                        加入会议
                      </a>
                    )}
                    {meetingInfo.status === 'active' && (
                      <button
                        onClick={() => {
                          setMeetingModalOpen(false);
                          setMeetingInfo(null);
                          if (meetingStatusTimer) {
                            clearInterval(meetingStatusTimer);
                            setMeetingStatusTimer(null);
                          }
                          if (disconnectTimerRef.current) {
                            clearTimeout(disconnectTimerRef.current);
                            disconnectTimerRef.current = null;
                          }
                          userPausedRef.current = false;
                          if (flvPlayerRef.current) {
                            flvPlayerRef.current.pause();
                            setIsPlaying(false);
                            setStreamStatus('idle');
                          }
                        }}
                        className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-gradient-to-r from-red-600 to-red-500 text-white font-semibold text-sm hover:from-red-500 hover:to-red-400 transition-all duration-300 shadow-lg shadow-red-500/30"
                      >
                        <X size={16} />
                        结束会议
                      </button>
                    )}
                  </div>
                </div>
              )}
                </>
              )}

              {/* 现场视频流模式 */}
              {liveMode === 'stream' && (
                <div className="space-y-3">
                  {/* 播放器 */}
                  <div className="relative bg-black rounded-lg overflow-hidden aspect-video">
                    <video
                      ref={videoRef}
                      className="w-full h-full"
                      playsInline
                      muted={isMuted}
                    />
                    {/* 状态覆盖层 */}
                    {streamStatus === 'loading' && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                        <Loader2 className="size-10 text-cyan-400 animate-spin" />
                        <span className="ml-3 text-slate-300">加载直播流...</span>
                      </div>
                    )}
                    {streamStatus === 'disconnected' && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                        <div className="text-center">
                          <div className="text-red-400 text-4xl mb-2">📡</div>
                          <p className="text-slate-300">现场信号已断开</p>
                          <p className="text-slate-500 text-xs mt-1">请确认现场推流是否正常</p>
                          <button
                            onClick={() => {
                              if (flvPlayerRef.current) {
                                console.log('📋 手动重连视频流...');
                                flvPlayerRef.current.load();
                                setStreamStatus('loading');
                                setIsPlaying(true);
                              }
                            }}
                            className="mt-3 px-4 py-1.5 rounded-lg bg-cyan-600 text-white text-sm hover:bg-cyan-500 transition-colors"
                          >
                            🔄 重新连接
                          </button>
                        </div>
                      </div>
                    )}
                    {streamStatus === 'idle' && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                        <div className="text-center">
                          <div className="text-slate-500 text-4xl mb-2">📺</div>
                          <p className="text-slate-400">等待直播流</p>
                          <p className="text-slate-500 text-xs mt-1">请现场人员启动推流</p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 控制栏 */}
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => {
                        if (flvPlayerRef.current) {
                          // 无论播放/暂停，先清除断流计时器，避免覆盖用户操作
                          if (disconnectTimerRef.current) {
                            clearTimeout(disconnectTimerRef.current);
                            disconnectTimerRef.current = null;
                          }
                          if (isPlaying) {
                            flvPlayerRef.current.pause();
                            userPausedRef.current = true;
                          } else {
                            flvPlayerRef.current.play();
                            userPausedRef.current = false;
                          }
                          setIsPlaying(!isPlaying);
                        }
                      }}
                      className="px-4 py-1.5 rounded-lg bg-slate-700 text-slate-200 text-sm hover:bg-slate-600 transition-colors"
                    >
                      {isPlaying ? '⏸ 暂停' : '▶ 播放'}
                    </button>
                    <button
                      onClick={() => setIsMuted(!isMuted)}
                      className="px-4 py-1.5 rounded-lg bg-slate-700 text-slate-200 text-sm hover:bg-slate-600 transition-colors"
                    >
                      {isMuted ? '🔇 取消静音' : '🔊 静音'}
                    </button>
                    <button
                      onClick={() => {
                        if (videoRef.current) {
                          if (document.fullscreenElement) {
                            document.exitFullscreen();
                          } else {
                            videoRef.current.requestFullscreen();
                          }
                        }
                      }}
                      className="px-4 py-1.5 rounded-lg bg-slate-700 text-slate-200 text-sm hover:bg-slate-600 transition-colors"
                    >
                      ⛶ 全屏
                    </button>
                    <span className="text-xs text-slate-500 ml-auto">
                      状态: {streamStatus === 'playing' ? '🟢 播放中' : streamStatus === 'loading' ? '🟡 加载中' : streamStatus === 'disconnected' ? '🔴 已断开' : '⚪ 待连接'}
                    </span>
                  </div>

                  {/* 推流提示 */}
                  <div className="bg-slate-700/30 border border-slate-600/30 rounded-lg p-3">
                    <p className="text-xs text-slate-400">
                      📋 如需切换现场画面，请现场人员使用 Larix Broadcaster 或钉钉三方推流功能，
                      推流地址：<span className="text-cyan-400 font-mono">rtmp://push.senyuzixun.com/live/site?auth_key=1785913086-0-0-6e2068f233e268cf3fcb7a625477af22</span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 经营总看板弹窗 */}
      {/* ============================================================ */}
      <OverviewModalComponent
        open={overviewModalOpen}
        onClose={() => {
          console.log('📋 关闭经营总看板');
          setOverviewModalOpen(false);
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
      />

      {/* ============================================================ */}
      {/* 组织架构弹窗 */}
      {/* ============================================================ */}
      {orgModalOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={() => { console.log('📋 关闭组织架构'); setOrgModalOpen(false); setOrgSearchQuery(''); }} />

          {/* Modal */}
          <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
            <div className="bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-2 border-cyan-500/30 rounded-2xl shadow-2xl shadow-blue-900/50 w-full max-w-5xl max-h-[85vh] flex flex-col">
              {/* Header */}
              <div className="flex justify-between items-center p-5 border-b border-cyan-500/30 bg-slate-800/50 rounded-t-2xl">
                <div>
                  <h2 className="text-xl font-bold text-cyan-400">🏢 集团组织架构</h2>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-slate-400 text-sm">在职人数：</span>
                    <span className="text-cyan-400 font-bold text-lg">{employeeCount}</span>
                    <span className="text-xs text-slate-500">人</span>
                    {employeeCountSource === 'manual' ? (
                      <span className="px-2 py-0.5 rounded text-xs border border-amber-500/30 bg-amber-900/20 text-amber-400">✏️ 手动设定</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-xs border border-blue-500/30 bg-blue-900/20 text-blue-400">📊 钉钉自动统计</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-slate-400 text-sm">本月新进人数：</span>
                    <span className="text-amber-400 font-bold text-lg">{newEmployeeCount}</span>
                    <span className="text-xs text-slate-500">人</span>
                  </div>
                </div>
                <button onClick={() => { console.log('📋 关闭组织架构'); setOrgModalOpen(false); setOrgSearchQuery(''); }}
                  className="w-10 h-10 rounded-full border-2 border-cyan-400/50 text-cyan-400 hover:bg-cyan-500/20 hover:border-cyan-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center">
                  <X size={22} />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 flex overflow-hidden">
                {orgLoading ? (
                  <div className="flex items-center justify-center w-full py-20">
                    <Loader2 className="size-8 text-cyan-400 animate-spin" />
                  </div>
                ) : orgData ? (
                  <>
                    {/* Left: Department Tree */}
                    <div className="w-72 border-r border-slate-700/50 overflow-y-auto p-3">
                      {/* Search */}
                      <div className="relative mb-3">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-slate-500" />
                        <input
                          type="text"
                          placeholder="搜索部门或成员..."
                          value={orgSearchQuery}
                          onChange={(e) => setOrgSearchQuery(e.target.value)}
                          className="w-full pl-8 pr-3 py-2 bg-slate-700/50 border border-slate-600/50 rounded-lg text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/50"
                        />
                      </div>

                      {/* Department Tree */}
                      <div className="space-y-0.5">
                        {orgData.departments.map((dept) => (
                          <button
                            key={dept.deptId}
                            onClick={() => setSelectedDeptId(dept.deptId)}
                            className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center gap-2 ${
                              selectedDeptId === dept.deptId
                                ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                                : 'text-slate-400 hover:bg-slate-700/50 hover:text-slate-200'
                            }`}
                          >
                            <Building2 size={14} className="shrink-0" />
                            <span className="truncate">{dept.name}</span>
                            {orgData.departmentMembers?.[dept.deptId] && (
                              <span className="ml-auto text-xs text-slate-600 shrink-0">
                                {orgData.departmentMembers[dept.deptId].length}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Right: Member List */}
                    <div className="flex-1 overflow-y-auto p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-cyan-400 font-semibold text-sm">
                          {orgData.departments.find(d => d.deptId === selectedDeptId)?.name || '选择部门'} · 成员列表
                        </h3>
                        <span className="text-xs text-slate-500">
                          {(orgData.departmentMembers?.[selectedDeptId ?? 0] || []).length} 人
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {(orgData.departmentMembers?.[selectedDeptId ?? 0] || [])
                          .filter(m => {
                            if (!orgSearchQuery) return true;
                            const q = orgSearchQuery.toLowerCase();
                            return m.name.toLowerCase().includes(q) || m.userId.toLowerCase().includes(q);
                          })
                          .map((member) => (
                            <div
                              key={member.userId}
                              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800/60 border border-slate-700/30 text-sm"
                            >
                              <Users size={14} className="text-slate-500 shrink-0" />
                              <span className="text-slate-300 truncate">{member.name}</span>
                            </div>
                          ))}
                      </div>

                      {orgSearchQuery && (orgData.departmentMembers?.[selectedDeptId ?? 0] || []).filter(m => {
                        const q = orgSearchQuery.toLowerCase();
                        return m.name.toLowerCase().includes(q) || m.userId.toLowerCase().includes(q);
                      }).length === 0 && (
                        <div className="text-center py-10 text-slate-500 text-sm">
                          该部门暂无匹配成员
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-center w-full py-20 text-slate-500">
                    ⚠️ 组织架构数据加载失败
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex justify-end items-center p-4 border-t border-slate-700/50 bg-slate-800/50 rounded-b-2xl">
                <button
                  onClick={() => {
                    console.log('📋 打开调整弹窗: employeeCount=' + employeeCount + ', newEmployeeCount=' + newEmployeeCount);
                    setAdjustCount(String(employeeCount));
                    setAdjustNewCount(String(newEmployeeCount));
                    setAdjustModalOpen(true);
                  }}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-500/30 text-amber-400 text-sm hover:bg-amber-500/10 transition-colors"
                >
                  <Edit3 size={14} />
                  调整在职人数
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 调整在职人数弹窗 */}
      {/* ============================================================ */}
      {adjustModalOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[60]" onClick={() => { console.log('📋 关闭调整弹窗'); setAdjustModalOpen(false); }} />

          {/* Modal */}
          <div className="fixed inset-0 flex items-center justify-center z-[70] p-4">
            <div className="bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-2 border-cyan-500/30 rounded-2xl shadow-2xl shadow-blue-900/50 w-full max-w-md">
              {/* Header */}
              <div className="flex justify-between items-center p-5 border-b border-cyan-500/30 bg-slate-800/50 rounded-t-2xl">
                <h2 className="text-lg font-bold text-cyan-400">✏️ 调整在职人数</h2>
                <button onClick={() => { console.log('📋 关闭调整弹窗'); setAdjustModalOpen(false); }}
                  className="w-8 h-8 rounded-full border-2 border-cyan-400/50 text-cyan-400 hover:bg-cyan-500/20 hover:border-cyan-300 transition-all duration-300 flex items-center justify-center">
                  <X size={16} />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-sm text-slate-400 mb-2">在职人数</label>
                  <input
                    type="number"
                    min="0"
                    value={adjustCount}
                    onChange={(e) => setAdjustCount(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-700/50 border border-slate-600/50 rounded-lg text-slate-200 text-lg font-bold focus:outline-none focus:border-cyan-500/50 transition-colors"
                    placeholder="请输入在职人数"
                  />
                </div>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <span>💡</span>
                  输入 <span className="text-amber-400 font-medium">0</span> 可恢复为钉钉自动统计
                </p>
                <div className="border-t border-slate-700/50 pt-4">
                  <label className="block text-sm text-slate-400 mb-2">本月新进人数</label>
                  <input
                    type="number"
                    min="0"
                    value={adjustNewCount}
                    onChange={(e) => setAdjustNewCount(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-700/50 border border-slate-600/50 rounded-lg text-slate-200 text-lg font-bold focus:outline-none focus:border-amber-500/50 transition-colors"
                    placeholder="请输入本月新进人数"
                  />
                </div>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <span>💡</span>
                  每月1号系统自动清零
                </p>
              </div>

              {/* Footer */}
              <div className="flex justify-end gap-3 p-5 border-t border-slate-700/50 bg-slate-800/50 rounded-b-2xl">
                <button
                  onClick={() => { console.log('📋 取消调整'); setAdjustModalOpen(false); }}
                  className="px-4 py-2 rounded-lg border border-slate-600/50 text-slate-400 text-sm hover:bg-slate-700/50 transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={async () => {
                    console.log(`📋 确认调整: count=${adjustCount}, newCount=${adjustNewCount}`);
                    setAdjustLoading(true);
                    try {
                      const resp = await fetch('/api/stats/employee-count', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ count: Number(adjustCount), newCount: Number(adjustNewCount) }),
                      });
                      const result = await resp.json();
                      if (result.success) {
                        console.log('✅ 在职人数及本月新进人数调整成功');
                        toast.success('已更新');
                        setAdjustModalOpen(false);
                        // 刷新在职人数
                        await fetchEmployeeCount();
                      } else {
                        console.error('❌ 调整在职人数失败:', result.error);
                        toast.error(result.error || '调整失败');
                      }
                    } catch (err: any) {
                      console.error('❌ 调整在职人数异常:', err.message);
                      toast.error('调整失败，请稍后重试');
                    } finally {
                      setAdjustLoading(false);
                    }
                  }}
                  disabled={adjustLoading}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 text-white text-sm font-medium hover:from-cyan-500 hover:to-blue-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {adjustLoading && <Loader2 size={14} className="animate-spin" />}
                  确认调整
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* AI 智能问答助手 —— 悬浮球 + 聊天面板 */}
      {/* ============================================================ */}

      {/* Floating Ball（Kiosk 投屏模式下隐藏，避免遮挡大屏） */}
      {!isKioskMode && (
      <button
        onClick={() => setChatOpen(true)}
        className={`fixed bottom-8 right-8 z-[9999] w-14 h-14 rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 shadow-lg shadow-blue-500/40 flex items-center justify-center transition-all duration-300 hover:scale-110 hover:shadow-blue-500/60 group ${
          chatOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        title="AI 智能助手"
      >
        <span className="absolute inset-0 rounded-full bg-cyan-400/30 animate-ping [animation-duration:3s]" />
        <Bot className="size-7 text-white relative z-10" />
        <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-slate-900 animate-pulse" />
      </button>
      )}

      {/* Chat Panel */}
      {chatOpen && (
        <>
          {/* Overlay */}
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40"
            onClick={() => setChatOpen(false)}
          />

          {/* Panel */}
          <div className="fixed bottom-24 right-8 w-[420px] max-w-[90vw] h-[600px] max-h-[70vh] bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border border-cyan-500/30 rounded-2xl z-50 shadow-2xl shadow-blue-900/50 flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-cyan-500/30 bg-slate-800/50 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center">
                  <Bot className="size-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-cyan-400 leading-tight">
                    🤖 森宇专属智能助手
                  </h3>
                  <p className="text-[10px] text-slate-500">Powered by 通义千问</p>
                </div>
              </div>
              <button
                onClick={() => setChatOpen(false)}
                className="w-7 h-7 rounded-full border border-slate-600/50 text-slate-500 hover:text-cyan-400 hover:border-cyan-400/50 transition-all duration-200 flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent">
              {chatMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
                  <Bot className="size-10 text-slate-600 mb-2" />
                  <p className="text-slate-500 text-sm">我是你的专属智能助手</p>
                  <p className="text-slate-600 text-xs mt-1">可以问我关于公司、项目或系统的问题</p>
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'ai' && (
                      <div className="w-7 h-7 rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center shrink-0 mr-2 mt-1">
                        <Bot className="size-3.5 text-white" />
                      </div>
                    )}
                    <div
                      className={`max-w-[80%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        msg.role === 'user'
                          ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white rounded-br-md'
                          : 'bg-slate-700/60 text-slate-200 rounded-bl-md border border-slate-600/30'
                      }`}
                    >
                      {msg.content}
                    </div>
                    {msg.role === 'user' && (
                      <div className="w-7 h-7 rounded-full bg-slate-600 flex items-center justify-center shrink-0 ml-2 mt-1">
                        <Users className="size-3.5 text-slate-300" />
                      </div>
                    )}
                  </div>
                ))
              )}
              {chatLoading && (
                <div className="flex items-center gap-2 text-slate-400 text-xs pl-9 animate-pulse">
                  <Loader2 className="size-3 animate-spin" />
                  <span>{loadingText}</span>
                </div>
              )}
              <div ref={chatMessagesEndRef} />
            </div>

            {/* 免责声明 */}
            <div className="text-[10px] text-slate-500 text-center pb-2">
              本回答基于系统检索生成，以现行规范原文与公司正式制度为准，关键决策须人工复核。
            </div>

            {/* Input */}
            <div className="px-4 py-3 border-t border-slate-700/50 bg-slate-800/60 shrink-0">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendChat();
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (historyIndex < chatHistory.length - 1) {
                        const nextIdx = historyIndex + 1;
                        setHistoryIndex(nextIdx);
                        setChatInput(chatHistory[nextIdx]);
                      }
                      return;
                    }
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      if (historyIndex > 0) {
                        const nextIdx = historyIndex - 1;
                        setHistoryIndex(nextIdx);
                        setChatInput(chatHistory[nextIdx]);
                      } else if (historyIndex === 0) {
                        setHistoryIndex(-1);
                        setChatInput('');
                      }
                      return;
                    }
                  }}
                  placeholder="输入你的问题..."
                  disabled={chatLoading}
                  className="flex-1 px-3.5 py-2 bg-slate-700/50 border border-slate-600/50 rounded-xl text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all disabled:opacity-50"
                />
                <button
                  onClick={handleSendChat}
                  disabled={!chatInput.trim() || chatLoading}
                  className="w-9 h-9 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 text-white flex items-center justify-center shrink-0 hover:from-cyan-500 hover:to-blue-500 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {chatLoading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    <div className="text-[10px] text-slate-600 text-center py-2">森宇集团 · 项目指挥大屏 · System v17.3.0</div>
    </div>
  );
}

// ============================================================
// Person Analysis Component (real API data)
// ============================================================
function PersonAnalysis({ target, onTaskClick, organization }: { target: string; onTaskClick?: (taskId: number) => void; organization?: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    stats: { totalTasks: number; completedTasks: number; avgProgress: number; categoryDistribution: Record<string, number>; delayedTasks: number; onTimeDeliveryRate: number };
    aiAnalysis: { summary: string; strengths: string[]; weaknesses: string[]; suggestions: string[] };
    tasks: { id: number; taskName: string; project: string; progress: number; status: string; riskLevel: string }[];
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const org = organization || '森宇';
    console.log(`📋 用户效能分析: userName=${target}, organization=${org}`);
    fetch('/api/ai/user-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName: target, organization: org })
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          console.log(`✅ 用户效能分析成功: ${target}`);
          setData(result.data);
        } else {
          console.error(`❌ 用户效能分析失败: ${result.error}`);
          setError(result.error || '分析失败');
        }
      })
      .catch(err => {
        console.error(`❌ 用户效能分析网络错误: ${err.message}`);
        setError(err.message || '网络错误');
      })
      .finally(() => setLoading(false));
  }, [target, organization]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析效能数据...</div>
        <div className="text-slate-500 text-sm">正在为 {target} 生成分析报告</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
        <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
        <div className="text-slate-400 text-sm">{error}</div>
      </div>
    );
  }

  if (!data) return null;

  const { stats, aiAnalysis, tasks } = data;

  return (
    <>
      {/* 统计卡片 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> {target} - 效能统计
        </h3>
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.totalTasks}</div>
            <div className="text-xs text-slate-400 mt-1">总任务数</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-emerald-400">{stats.completedTasks}</div>
            <div className="text-xs text-slate-400 mt-1">已完成</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.avgProgress}%</div>
            <div className="text-xs text-slate-400 mt-1">平均进度</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-emerald-400">{stats.onTimeDeliveryRate}%</div>
            <div className="text-xs text-slate-400 mt-1">准时交付率</div>
          </div>
        </div>
      </div>

      {/* 任务列表 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 任务列表
        </h3>
        {tasks && tasks.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-600/50 text-slate-400 text-xs">
                  <th className="py-2 px-3 font-medium">任务名称</th>
                  <th className="py-2 px-3 font-medium">所属项目</th>
                  <th className="py-2 px-3 font-medium">当前进度</th>
                  <th className="py-2 px-3 font-medium">状态</th>
                  <th className="py-2 px-3 font-medium">风险等级</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr
                    key={task.id}
                    className="border-b border-slate-700/30 hover:bg-slate-700/30 cursor-pointer transition-colors"
                    onClick={() => onTaskClick?.(task.id)}
                  >
                    <td className="py-2 px-3 text-cyan-300 font-medium max-w-[200px] truncate">
                      {task.taskName}
                    </td>
                    <td className="py-2 px-3 text-slate-300">{task.project || '-'}</td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-300 text-xs">{task.progress}%</span>
                        <div className="w-16 bg-slate-600/50 rounded-full h-1.5">
                          <div
                            className="bg-gradient-to-r from-cyan-500 to-cyan-400 h-1.5 rounded-full"
                            style={{ width: `${Math.min(task.progress, 100)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded text-xs border ${getStatusColor(task.status)}`}>
                        {task.status}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded text-xs border ${getRiskColor(task.riskLevel)}`}>
                        {task.riskLevel || '-'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="bg-slate-700/30 border border-slate-600/30 rounded-xl p-8 text-center">
            <p className="text-slate-400 text-sm">该用户暂无任务</p>
          </div>
        )}
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* 优势分析 */}
      {aiAnalysis.strengths.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-emerald-400 mb-4 flex items-center gap-2">
            <span className="text-emerald-500">◆</span> 优势分析
          </h3>
          <div className="bg-emerald-900/20 border border-emerald-500/30 rounded-xl p-5">
            <ul className="space-y-2">
              {aiAnalysis.strengths.map((s, i) => (
                <li key={i} className="text-sm text-emerald-300 flex items-start gap-2">
                  <span className="text-emerald-400 mt-0.5">✅</span> {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 待改进 */}
      {aiAnalysis.weaknesses.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-amber-400 mb-4 flex items-center gap-2">
            <span className="text-amber-500">◆</span> 待改进
          </h3>
          <div className="bg-amber-900/20 border border-amber-500/30 rounded-xl p-5">
            <ul className="space-y-2">
              {aiAnalysis.weaknesses.map((w, i) => (
                <li key={i} className="text-sm text-amber-300 flex items-start gap-2">
                  <span className="text-amber-400 mt-0.5">⚠️</span> {w}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-blue-400 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-blue-900/20 border border-blue-500/30 rounded-xl p-5">
            <ul className="space-y-2">
              {aiAnalysis.suggestions.map((s, i) => (
                <li key={i} className="text-sm text-blue-300 flex items-start gap-2">
                  <span className="text-blue-400 mt-0.5">💡</span> {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// Overall Risk Analysis Component (real API data)
// ============================================================
function OverallRiskAnalysis() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    riskComposition: { progressRisk: number; qualityRisk: number; costRisk: number; personnelRisk: number };
    aiAnalysis: { summary: string; suggestions: string[] };
  } | null>(null);

  useEffect(() => {
    fetch('/api/ai/overall-risk-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          setData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析整体风险...</div>
        <div className="text-slate-500 text-sm">正在汇总全量任务数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 风险构成
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!data) return null;

  const { riskComposition, aiAnalysis } = data;

  const riskItems = [
    { label: '进度风险', value: riskComposition.progressRisk, color: 'amber' },
    { label: '成本风险', value: riskComposition.costRisk, color: 'cyan' },
    { label: '质量风险', value: riskComposition.qualityRisk, color: 'cyan' },
    { label: '人员风险', value: riskComposition.personnelRisk, color: 'red' },
  ];

  const getBarColor = (color: string) => {
    switch (color) {
      case 'amber': return 'bg-amber-500';
      case 'red': return 'bg-red-500';
      case 'cyan': return 'bg-cyan-500';
      default: return 'bg-cyan-500';
    }
  };

  const getTextColor = (color: string) => {
    switch (color) {
      case 'amber': return 'text-amber-400';
      case 'red': return 'text-red-400';
      case 'cyan': return 'text-cyan-300';
      default: return 'text-cyan-300';
    }
  };

  return (
    <>
      {/* 风险构成 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 风险构成
        </h3>
        <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 space-y-4">
          {riskItems.map(item => (
            <div key={item.label}>
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-slate-300 text-sm">{item.label}</span>
                <span className={`${getTextColor(item.color)} font-bold text-sm`}>{item.value}%</span>
              </div>
              <div className="w-full bg-slate-600/50 rounded-full h-2.5">
                <div
                  className={`${getBarColor(item.color)} h-2.5 rounded-full transition-all duration-700`}
                  style={{ width: `${item.value}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiAnalysis.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// Monthly Tasks Analysis Component (real API data)
// ============================================================
function MonthlyTasksAnalysis() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    total: number;
    lastMonthTotal: number;
    growthRate: number;
    categoryDistribution: Record<string, number>;
    aiAnalysis: { summary: string; suggestions: string[] };
  } | null>(null);

  useEffect(() => {
    fetch('/api/ai/monthly-tasks-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          setData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析本月新增任务...</div>
        <div className="text-slate-500 text-sm">正在统计任务数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 任务分布分析
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!data) return null;

  const { total, lastMonthTotal, growthRate, categoryDistribution, aiAnalysis } = data;
  const isGrowthPositive = growthRate >= 0;
  const categoryEntries = Object.entries(categoryDistribution);

  return (
    <>
      {/* 本月新增任务统计 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 任务分布分析
        </h3>
        <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 mb-4">
          <div className="flex items-center justify-between mb-4">
            <div className="text-center flex-1">
              <div className="text-3xl font-bold text-cyan-300">{total}</div>
              <div className="text-xs text-slate-400 mt-1">本月新增</div>
            </div>
            <div className="text-slate-600 text-2xl px-4">|</div>
            <div className="text-center flex-1">
              <div className="text-2xl font-bold text-slate-400">{lastMonthTotal}</div>
              <div className="text-xs text-slate-500 mt-1">上月新增</div>
            </div>
            <div className="text-slate-600 text-2xl px-4">|</div>
            <div className="text-center flex-1">
              <div className={`text-2xl font-bold flex items-center justify-center gap-1 ${isGrowthPositive ? 'text-emerald-400' : 'text-red-400'}`}>
                {isGrowthPositive ? '+' : ''}{growthRate}%
                <span className="text-sm">{isGrowthPositive ? '↑' : '↓'}</span>
              </div>
              <div className="text-xs text-slate-400 mt-1">增长率</div>
            </div>
          </div>

          {categoryEntries.length > 0 && (
            <div className="border-t border-slate-600/30 pt-3 mt-3">
              <div className="text-xs text-slate-400 mb-2">任务分类分布</div>
              <div className="space-y-1.5">
                {categoryEntries.map(([cat, count]) => (
                  <div key={cat} className="flex justify-between items-center">
                    <span className="text-sm text-slate-300">- {cat}</span>
                    <span className="text-sm text-cyan-300 font-medium">{count} 个</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiAnalysis.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// AI Analysis Content Component
// ============================================================
function AIAnalysisContent({ target, workloadData, onTaskClick, organization }: { target: string; workloadData: { loadRate: number; projectCount: number; taskCount: number; businessPersonnel: number } | null; onTaskClick?: (taskId: number) => void; organization?: string }) {
  const analyses: Record<string, JSX.Element> = {
    '进行中项目数': <ProjectsOverviewAnalysis />,
    '本月新增任务': <MonthlyTasksAnalysis />,
    '整体风险指数': <OverallRiskAnalysis />,
    '人员负荷率': <WorkloadAnalysis data={workloadData} />,
  };

  // Default analysis for person names — use real API data
  if (!analyses[target]) {
    return <PersonAnalysis target={target} onTaskClick={onTaskClick} organization={organization} />;
  }

  return analyses[target];
}

// ============================================================
// Workload Analysis Component (real API data)
// ============================================================
function WorkloadAnalysis({ data }: { data: { loadRate: number; projectCount: number; taskCount: number; businessPersonnel: number } | null }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiData, setAiData] = useState<{
    summary: string;
    findings: string[];
    suggestions: string[];
  } | null>(null);

  useEffect(() => {
    if (!data) {
      setLoading(false);
      setError('负荷数据暂未加载，请稍后重试');
      return;
    }

    console.log(`📋 人员负荷率AI分析: loadRate=${data.loadRate}%`);
    fetch('/api/ai/workload-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          console.log(`✅ 人员负荷率AI分析完成: ${result.data.summary?.slice(0, 50)}...`);
          setAiData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, [data]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析人员负荷...</div>
        <div className="text-slate-500 text-sm">正在汇总项目与任务数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 负荷分析
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!aiData) return null;

  return (
    <>
      {/* 关键指标 */}
      {data && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 负荷指标
          </h3>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.loadRate}%</div>
              <div className="text-xs text-slate-400 mt-1">人员负荷率</div>
            </div>
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.projectCount}</div>
              <div className="text-xs text-slate-400 mt-1">进行中项目</div>
            </div>
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.taskCount}</div>
              <div className="text-xs text-slate-400 mt-1">进行中任务</div>
            </div>
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.businessPersonnel}</div>
              <div className="text-xs text-slate-400 mt-1">业务人数</div>
            </div>
          </div>
        </div>
      )}

      {/* AI 综合评估 */}
      {aiData.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiData.summary}
          </div>
        </div>
      )}

      {/* AI 发现 */}
      {aiData.findings.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 发现
          </h3>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 space-y-2">
            {aiData.findings.map((f, i) => (
              <div key={i} className="text-sm text-slate-300 flex items-start gap-2">
                <span className="text-cyan-400 mt-0.5">🔍</span> {f}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiData.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiData.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// Projects Overview Analysis Component (real API data)
// ============================================================
function ProjectsOverviewAnalysis() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    stats: {
      total: number;
      inProgress: number;
      completed: number;
      paused: number;
      planning: number;
      totalContractAmount: number;
      avgProgress: number;
      categoryCounts: Record<string, number>;
      overdueProjects: number;
      paymentRate: number;
    };
    aiAnalysis: { summary: string; keyFindings: string[]; suggestions: string[] };
  } | null>(null);

  useEffect(() => {
    console.log('📋 进行中项目数AI分析...');
    fetch('/api/ai/projects-overview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          console.log(`✅ 项目经营分析完成: ${result.data.aiAnalysis?.summary?.slice(0, 50)}...`);
          setData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析项目经营状况...</div>
        <div className="text-slate-500 text-sm">正在汇总全量项目数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 项目概览
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!data) return null;

  const { stats, aiAnalysis } = data;

  return (
    <>
      {/* 项目概览统计 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 项目概览
        </h3>
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.total}</div>
            <div className="text-xs text-slate-400 mt-1">总项目数</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-emerald-400">{stats.inProgress}</div>
            <div className="text-xs text-slate-400 mt-1">进行中</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.avgProgress}%</div>
            <div className="text-xs text-slate-400 mt-1">平均进度</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-amber-400">{stats.overdueProjects}</div>
            <div className="text-xs text-slate-400 mt-1">超期项目</div>
          </div>
        </div>
        <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5">
          <div className="flex justify-between items-center py-3 border-b border-slate-600/50">
            <span className="text-slate-300 text-sm">已结项</span>
            <span className="text-blue-400 font-bold text-base">{stats.completed} 个</span>
          </div>
          <div className="flex justify-between items-center py-3 border-b border-slate-600/50">
            <span className="text-slate-300 text-sm">暂停</span>
            <span className="text-amber-400 font-bold text-base">{stats.paused} 个</span>
          </div>
          <div className="flex justify-between items-center py-3 border-b border-slate-600/50">
            <span className="text-slate-300 text-sm">规划中</span>
            <span className="text-slate-400 font-bold text-base">{stats.planning} 个</span>
          </div>
          <div className="flex justify-between items-center py-3">
            <span className="text-slate-300 text-sm">回款率</span>
            <span className="text-emerald-400 font-bold text-base">{stats.paymentRate}%</span>
          </div>
        </div>
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 经营评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* AI 发现 */}
      {aiAnalysis.keyFindings && aiAnalysis.keyFindings.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 发现
          </h3>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 space-y-2">
            {aiAnalysis.keyFindings.map((f, i) => (
              <div key={i} className="text-sm text-slate-300 flex items-start gap-2">
                <span className="text-cyan-400 mt-0.5">🔍</span> {f}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions && aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiAnalysis.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
// ======================================================================
// 内联组件：OverviewModalComponent（经营总看板弹窗）
// 从 OverviewModal.tsx 内联到此处，避免 Vite Tree Shaking / 模块导入问题
// ======================================================================

// ---- 类型定义 ----
interface OverviewKPI {
  contractAmount: number;
  targetCost: number;
  receivedAmount: number;
  paymentRate: number;
  completedValue: number;
  expenseContractAmount: number;
  paidAmount: number;
  expensePaymentRate: number;
}

interface CostComparisonItem {
  projectName: string;
  actualCost: number;
  targetCost: number;
  costProgress: number;
}

interface ExpenseCategoryItem {
  category: string;
  actualCost: number;
  targetCost: number;
  costProgress: number;
}

interface OverviewData {
  kpi: OverviewKPI;
  costComparison: CostComparisonItem[];
  expenseCategory: ExpenseCategoryItem[];
  yearlyNewContract: number;
  yearlyNewExpenseContract: number;
  yearlyNewCost: number;
  totalProjects: number;
  lastUpdated: string;
}

// ---- 常量 ----
const OVERVIEW_BUSINESS_TYPES = [
  '全过程咨询',
  '工程咨询',
  '项目管理',
  '工程监理',
  '综合咨询',
  '招标代理',
  '政府采购',
  '造价咨询',
  '造价鉴定',
];

const OVERVIEW_NAV_ITEMS = [
  { label: '项目档案', icon: '📁' },
  { label: '投标信息', icon: '📋' },
  { label: '项目立项', icon: '🚀' },
  { label: '项目进度看板', icon: '📊' },
  { label: '成本总看板', icon: '💰' },
  { label: '查看全部', icon: '🔍' },
];

// ---- 工具函数 ----
function formatOverviewWan(amount: number): string {
  const wan = amount / 10000;
  if (wan >= 10000) {
    return `${(wan / 10000).toFixed(2)}亿`;
  }
  return `${wan.toFixed(2)}万`;
}

function formatOverviewPercent(rate: number): string {
  return `${rate.toFixed(2)}%`;
}

// ---- KPI 卡片配置 ----
const OVERVIEW_KPI_CARDS: {
  key: keyof OverviewKPI;
  label: string;
  gradient: string;
  borderColor: string;
  isPercent?: boolean;
  isMoney?: boolean;
}[] = [
  { key: 'contractAmount', label: '合同金额', gradient: 'from-blue-600 to-blue-400', borderColor: 'border-blue-500/30', isMoney: true },
  { key: 'targetCost', label: '目标成本', gradient: 'from-cyan-600 to-cyan-400', borderColor: 'border-cyan-500/30', isMoney: true },
  { key: 'receivedAmount', label: '工程回款', gradient: 'from-emerald-600 to-emerald-400', borderColor: 'border-emerald-500/30', isMoney: true },
  { key: 'paymentRate', label: '回款进度', gradient: 'from-purple-600 to-purple-400', borderColor: 'border-purple-500/30', isPercent: true },
  { key: 'completedValue', label: '完成产值', gradient: 'from-orange-600 to-orange-400', borderColor: 'border-orange-500/30', isMoney: true },
  { key: 'expenseContractAmount', label: '支出合同总额', gradient: 'from-red-600 to-red-400', borderColor: 'border-red-500/30', isMoney: true },
  { key: 'paidAmount', label: '付款金额', gradient: 'from-pink-600 to-pink-400', borderColor: 'border-pink-500/30', isMoney: true },
  { key: 'expensePaymentRate', label: '支出支付率', gradient: 'from-slate-600 to-slate-400', borderColor: 'border-slate-500/30', isPercent: true },
];

// ---- 组件 ----
interface OverviewModalComponentProps {
  open?: boolean;
  onClose: () => void;
}

function OverviewModalComponent({ open = false, onClose }: OverviewModalComponentProps) {
  console.log('🔍 OverviewModalComponent 渲染中, open=', open);

  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overviewYear, setOverviewYear] = useState(new Date().getFullYear());
  const [overviewBusinessType, setOverviewBusinessType] = useState('');

  const costChartRef = useRef<HTMLDivElement>(null);
  const expenseChartRef = useRef<HTMLDivElement>(null);
  const costChartInstance = useRef<echarts.ECharts | null>(null);
  const expenseChartInstance = useRef<echarts.ECharts | null>(null);

  const fetchOverviewData = useCallback(async () => {
    console.log('🔍 fetchData 被调用, year=', overviewYear, 'businessType=', overviewBusinessType);
    setLoading(true);
    setError(null);
    console.log(`📋 GET /api/stats/overview - 年份: ${overviewYear}, 业务类型: ${overviewBusinessType || '全部'}`);

    try {
      const params = new URLSearchParams();
      params.set('year', String(overviewYear));
      if (overviewBusinessType) params.set('businessType', overviewBusinessType);

      const resp = await fetch(`/api/stats/overview?${params.toString()}`);
      const result = await resp.json();

      console.log('🔍 API 响应:', JSON.stringify(result).slice(0, 200));

      if (result.success && result.data) {
        console.log(`✅ 经营总看板数据获取成功: ${result.data.totalProjects} 个项目`);
        setData(result.data);
      } else {
        console.error(`❌ 经营总看板数据获取失败: ${result.error || '未知错误'}`);
        setError(result.error || '获取数据失败');
      }
    } catch (err: any) {
      console.error(`❌ 经营总看板请求异常: ${err.message}`);
      setError(err.message || '网络请求失败');
    } finally {
      setLoading(false);
    }
  }, [overviewYear, overviewBusinessType]);

  useEffect(() => {
    console.log('🔍 useEffect[open,fetchData] 触发, open=', open);
    if (open) {
      console.log('🔍 open=true，开始调用 fetchData');
      fetchOverviewData();
    } else {
      console.log('🔍 open=false，跳过数据获取');
    }
  }, [open, fetchOverviewData]);

  useEffect(() => {
    console.log('🔍 useEffect[data,open] 图表渲染触发, data=', !!data, 'open=', open);
    if (!data || !open) return;

    if (costChartRef.current) {
      if (costChartInstance.current) costChartInstance.current.dispose();
      const chart = echarts.init(costChartRef.current);
      costChartInstance.current = chart;

      const projectNames = data.costComparison.map(item => item.projectName);
      const actualCosts = data.costComparison.map(item => item.actualCost);
      const targetCosts = data.costComparison.map(item => item.targetCost);
      const costProgresses = data.costComparison.map(item => item.costProgress);

      chart.setOption({
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          borderColor: 'rgba(56, 189, 248, 0.3)',
          textStyle: { color: '#e2e8f0' },
          formatter: (params: any) => {
            let html = `<div style="font-weight:bold;margin-bottom:4px">${params[0].name}</div>`;
            params.forEach((p: any) => {
              const val = p.seriesName === '成本进度'
                ? `${p.value.toFixed(1)}%`
                : `¥${formatOverviewWan(p.value)}`;
              html += `<div>${p.marker} ${p.seriesName}: ${val}</div>`;
            });
            return html;
          },
        },
        legend: {
          data: ['实际成本', '目标成本', '成本进度'],
          textStyle: { color: '#94a3b8' },
          top: 0,
        },
        grid: { left: '3%', right: '5%', bottom: '8%', top: '40px', containLabel: true },
        xAxis: {
          type: 'category',
          data: projectNames,
          axisLabel: {
            color: '#94a3b8',
            rotate: projectNames.length > 6 ? 30 : 0,
            fontSize: 11,
            formatter: (value: string) => value.length > 6 ? value.slice(0, 6) + '...' : value,
          },
          axisLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.3)' } },
          axisTick: { show: false },
        },
        yAxis: [
          {
            type: 'value', name: '金额（万元）',
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: (value: number) => formatOverviewWan(value) },
            splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
          },
          {
            type: 'value', name: '百分比', max: 100,
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: '{value}%' },
            splitLine: { show: false },
          },
        ],
        series: [
          {
            name: '实际成本', type: 'bar', data: actualCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#f97316' }, { offset: 1, color: '#ea580c' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 40,
          },
          {
            name: '目标成本', type: 'bar', data: targetCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#06b6d4' }, { offset: 1, color: '#0891b2' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 40,
          },
          {
            name: '成本进度', type: 'line', yAxisIndex: 1, data: costProgresses,
            lineStyle: { color: '#fbbf24', width: 2.5 },
            itemStyle: { color: '#fbbf24' },
            symbol: 'circle', symbolSize: 6,
            label: { show: true, color: '#fbbf24', fontSize: 10, formatter: '{c}%', position: 'top' },
          },
        ],
      });
      chart.resize();
    }

    if (expenseChartRef.current) {
      if (expenseChartInstance.current) expenseChartInstance.current.dispose();
      const chart = echarts.init(expenseChartRef.current);
      expenseChartInstance.current = chart;

      const categories = data.expenseCategory.map(item => item.category);
      const actualCosts = data.expenseCategory.map(item => item.actualCost);
      const targetCosts = data.expenseCategory.map(item => item.targetCost);
      const costProgresses = data.expenseCategory.map(item => item.costProgress);

      chart.setOption({
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          borderColor: 'rgba(56, 189, 248, 0.3)',
          textStyle: { color: '#e2e8f0' },
          formatter: (params: any) => {
            let html = `<div style="font-weight:bold;margin-bottom:4px">${params[0].name}</div>`;
            params.forEach((p: any) => {
              const val = p.seriesName === '成本进度'
                ? `${p.value.toFixed(1)}%`
                : `¥${formatOverviewWan(p.value)}`;
              html += `<div>${p.marker} ${p.seriesName}: ${val}</div>`;
            });
            return html;
          },
        },
        legend: {
          data: ['实际成本', '目标成本', '成本进度'],
          textStyle: { color: '#94a3b8' },
          top: 0,
        },
        grid: { left: '3%', right: '5%', bottom: '8%', top: '40px', containLabel: true },
        xAxis: {
          type: 'category', data: categories,
          axisLabel: { color: '#94a3b8', fontSize: 11 },
          axisLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.3)' } },
          axisTick: { show: false },
        },
        yAxis: [
          {
            type: 'value', name: '金额（万元）',
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: (value: number) => formatOverviewWan(value) },
            splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
          },
          {
            type: 'value', name: '百分比', max: 100,
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: '{value}%' },
            splitLine: { show: false },
          },
        ],
        series: [
          {
            name: '实际成本', type: 'bar', data: actualCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#ef4444' }, { offset: 1, color: '#dc2626' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 50,
          },
          {
            name: '目标成本', type: 'bar', data: targetCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#8b5cf6' }, { offset: 1, color: '#7c3aed' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 50,
          },
          {
            name: '成本进度', type: 'line', yAxisIndex: 1, data: costProgresses,
            lineStyle: { color: '#34d399', width: 2.5 },
            itemStyle: { color: '#34d399' },
            symbol: 'circle', symbolSize: 8,
            label: { show: true, color: '#34d399', fontSize: 11, formatter: '{c}%', position: 'top' },
          },
        ],
      });
      chart.resize();
    }

    const handleResize = () => {
      costChartInstance.current?.resize();
      expenseChartInstance.current?.resize();
    };
    window.addEventListener('resize', handleResize);
    return () => { window.removeEventListener('resize', handleResize); };
  }, [data, open]);

  useEffect(() => {
    return () => {
      costChartInstance.current?.dispose();
      expenseChartInstance.current?.dispose();
    };
  }, []);

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 4 }, (_, i) => currentYear - i);

  if (!open) {
    console.log('🔍 OverviewModalComponent 因 open=false 提前返回 null');
    return null;
  }

  console.log('🔍 OverviewModalComponent open=true，开始渲染弹窗 DOM');

  return (
    <>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <div className="pointer-events-auto w-[90vw] h-[90vh] bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 border border-slate-700/50 rounded-2xl shadow-2xl shadow-blue-900/30 flex flex-col overflow-hidden">
          {/* 顶部标题栏 */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700/50 bg-slate-900/80 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 bg-gradient-to-b from-cyan-400 to-blue-600 rounded-full" />
              <h2 className="text-lg font-bold text-white tracking-wide">森宇集团 · 项目经营总看板</h2>
            </div>
            <div className="flex items-center gap-3">
              <select value={overviewYear} onChange={(e) => setOverviewYear(Number(e.target.value))}
                className="bg-slate-800 border border-slate-600 text-slate-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:border-cyan-500/50 transition-colors">
                {yearOptions.map(y => (<option key={y} value={y}>{y} 年</option>))}
              </select>
              <select value={overviewBusinessType} onChange={(e) => setOverviewBusinessType(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-slate-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:border-cyan-500/50 transition-colors">
                <option value="">全部业务类型</option>
                {OVERVIEW_BUSINESS_TYPES.map(bt => (<option key={bt} value={bt}>{bt}</option>))}
              </select>
              <button onClick={fetchOverviewData} disabled={loading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-400 transition-all duration-200 disabled:opacity-50"
                title="刷新数据">
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              </button>
              <button onClick={onClose}
                className="w-9 h-9 rounded-full border border-slate-600 text-slate-400 hover:border-red-500/50 hover:text-red-400 hover:bg-red-500/10 transition-all duration-200 flex items-center justify-center">
                <X size={18} />
              </button>
            </div>
          </div>

          {/* 内容区域 */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {loading && (
              <div className="flex items-center justify-center h-64">
                <Loader2 className="size-10 text-cyan-400 animate-spin" />
              </div>
            )}
            {error && !loading && (
              <div className="flex flex-col items-center justify-center h-64 gap-3">
                <p className="text-red-400 text-lg">❌ {error}</p>
                <button onClick={fetchOverviewData} className="px-4 py-2 rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 transition-colors">重试</button>
              </div>
            )}
            {!loading && !error && data && (
              <>
                <div className="grid grid-cols-4 gap-3">
                  {OVERVIEW_KPI_CARDS.slice(0, 4).map(card => {
                    const value = data.kpi[card.key];
                    const displayValue = card.isPercent ? formatOverviewPercent(value as number) : card.isMoney ? `¥${formatOverviewWan(value as number)}` : String(value);
                    return (
                      <div key={card.key} className={`relative overflow-hidden rounded-xl border ${card.borderColor} bg-slate-800/60 p-4 group hover:scale-[1.02] transition-transform duration-300`}>
                        <div className={`absolute top-0 left-0 w-full h-0.5 bg-gradient-to-r ${card.gradient}`} />
                        <div className="text-2xl font-bold text-white tracking-tight truncate">{displayValue}</div>
                        <div className="text-xs text-slate-400 mt-1">{card.label}</div>
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-4 gap-3">
                  {OVERVIEW_KPI_CARDS.slice(4).map(card => {
                    const value = data.kpi[card.key];
                    const displayValue = card.isPercent ? formatOverviewPercent(value as number) : card.isMoney ? `¥${formatOverviewWan(value as number)}` : String(value);
                    return (
                      <div key={card.key} className={`relative overflow-hidden rounded-xl border ${card.borderColor} bg-slate-800/60 p-4 group hover:scale-[1.02] transition-transform duration-300`}>
                        <div className={`absolute top-0 left-0 w-full h-0.5 bg-gradient-to-r ${card.gradient}`} />
                        <div className="text-2xl font-bold text-white tracking-tight truncate">{displayValue}</div>
                        <div className="text-xs text-slate-400 mt-1">{card.label}</div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-4" style={{ minHeight: '380px' }}>
                  <div className="w-44 shrink-0 rounded-xl border border-slate-700/50 bg-slate-800/60 p-3 flex flex-col">
                    <div className="text-xs text-slate-500 font-medium mb-3 px-2">📋 项目导航</div>
                    <nav className="flex-1 flex flex-col gap-0.5">
                      {OVERVIEW_NAV_ITEMS.map(item => (
                        <button key={item.label} onClick={() => toast.info('功能开发中')}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-slate-400 hover:text-cyan-400 hover:bg-slate-700/50 transition-all duration-200 text-left">
                          <span className="text-xs">{item.icon}</span><span>{item.label}</span>
                        </button>
                      ))}
                    </nav>
                  </div>
                  <div className="flex-1 flex flex-col gap-4">
                    <div className="flex-1 rounded-xl border border-slate-700/50 bg-slate-800/60 p-4 flex flex-col">
                      <div className="text-sm text-slate-300 font-medium mb-2 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />成本对比分析
                      </div>
                      <div ref={costChartRef} className="flex-1 min-h-0" />
                    </div>
                    <div className="flex-1 rounded-xl border border-slate-700/50 bg-slate-800/60 p-4 flex flex-col">
                      <div className="text-sm text-slate-300 font-medium mb-2 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />支出分类分析
                      </div>
                      <div ref={expenseChartRef} className="flex-1 min-h-0" />
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 p-4">
                  <div className="grid grid-cols-3 gap-4">
                    <div className="text-center">
                      <div className="text-xs text-slate-500 mb-1">本年新签合同额</div>
                      <div className="text-lg font-bold text-cyan-400">¥{formatOverviewWan(data.yearlyNewContract)}</div>
                    </div>
                    <div className="text-center border-x border-slate-700/50">
                      <div className="text-xs text-slate-500 mb-1">本年新签支出合同额</div>
                      <div className="text-lg font-bold text-red-400">¥{formatOverviewWan(data.yearlyNewExpenseContract)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-500 mb-1">本年新签成本</div>
                      <div className="text-lg font-bold text-amber-400">¥{formatOverviewWan(data.yearlyNewCost)}</div>
                    </div>
                  </div>
                </div>
              </>
            )}
            {!loading && !error && !data && (
              <div className="flex items-center justify-center h-64"><p className="text-slate-500">暂无数据</p></div>
            )}
          </div>

          {/* 底部信息栏 */}
          <div className="flex items-center justify-between px-6 py-2.5 border-t border-slate-700/50 bg-slate-900/60 shrink-0">
            <div className="flex items-center gap-4 text-xs text-slate-500">
              {data && (<><span>数据更新时间: {new Date(data.lastUpdated).toLocaleString('zh-CN')}</span><span className="text-slate-600">|</span><span>共 {data.totalProjects} 个项目</span></>)}
              {!data && (<span>等待数据加载...</span>)}
            </div>
            <div className="text-xs text-slate-600">森宇集团 · 项目经营总看板</div>
          </div>
        </div>
      </div>
    </>
  );
}
