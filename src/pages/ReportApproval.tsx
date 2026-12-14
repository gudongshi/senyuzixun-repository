import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Eye,
  Inbox,
  Loader2,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  User,
  X,
  XCircle,
} from 'lucide-react';
import ApprovalBadge from '../components/weekly-report/ApprovalBadge';
import ApprovalChainTimeline, {
  approvalChainLevelText,
} from '../components/weekly-report/ApprovalChain';

interface PendingReport {
  id: number;
  projectId: number;
  projectName?: string;
  projectLeader?: string;
  reportDate: string;
  reportType: string;
  createdBy?: string | null;
  currentProgress?: number | null;
  weeklySummary?: string | null;
  issuesEncountered?: string | null;
  nextWeekPlan?: string | null;
  riskSelfAssessment?: string | null;
  createdAt?: string | null;
  approvalStatus?: string | null;
  approvalChain?: unknown;
  currentLevel?: number;
  totalLevels?: number;
  currentApproverName?: string;
}

const formatDate = (value?: string | null) =>
  value ? String(value).slice(0, 10) : '-';

const formatDateTime = (value?: string | null) => {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN');
};

export default function ReportApproval({
  onCountChange,
}: {
  onCountChange?: (count: number) => void;
}) {
  const [reports, setReports] = useState<PendingReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PendingReport | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [reasonDialog, setReasonDialog] = useState<{
    report: PendingReport;
    action: 'reject' | 'return';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [reasonSubmitting, setReasonSubmitting] = useState(false);

  const openReasonDialog = (
    report: PendingReport,
    action: 'reject' | 'return',
  ) => {
    setReasonDialog({ report, action });
    setReason('');
  };

  const closeReasonDialog = () => {
    setReasonDialog(null);
    setReason('');
  };

  const loadPending = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/weekly-reports/pending?limit=100');
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || '获取待审批列表失败');
      }
      const list: PendingReport[] = json.data || [];
      setReports(list);
      onCountChange?.(json.total ?? list.length);

      // 详情弹窗中的记录被审批后自动关闭
      setSelected(prev =>
        prev && list.some(item => item.id === prev.id) ? prev : null,
      );
    } catch (err: any) {
      const message = err.message || '获取待审批列表失败';
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  const handleApprove = async (report: PendingReport) => {
    setActionLoadingId(report.id);
    try {
      const resp = await fetch(`/api/weekly-reports/${report.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || '审批失败');
      }
      toast.success(
        json.message ||
          (json.approvalStatus === 'pending'
            ? '本级审批已通过，已流转至下一审批人'
            : '审批通过，项目进度已更新'),
      );
      setSelected(null);
      await loadPending();
    } catch (err: any) {
      toast.error(err.message || '审批失败');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReasonSubmit = async () => {
    if (!reasonDialog) return;
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      toast.error(
        reasonDialog.action === 'return' ? '请填写退回原因' : '请填写驳回原因',
      );
      return;
    }

    const isReturn = reasonDialog.action === 'return';
    setReasonSubmitting(true);
    try {
      const resp = await fetch(
        `/api/weekly-reports/${reasonDialog.report.id}/approve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: reasonDialog.action,
            reason: trimmedReason,
          }),
        },
      );
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(
          json.error || (isReturn ? '退回修改失败' : '驳回失败'),
        );
      }
      toast.success(
        json.message ||
          (isReturn
            ? '已退回修改，填报人修改后可重新提交'
            : '已驳回，项目进度未变更'),
      );
      closeReasonDialog();
      setSelected(null);
      await loadPending();
    } catch (err: any) {
      toast.error(
        err.message || (isReturn ? '退回修改失败' : '驳回失败'),
      );
    } finally {
      setReasonSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 页头 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Inbox className="size-5 text-blue-600" />
            周报审批
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            仅展示指派给您的待审批周报；审批通过后才会更新项目进度、最近周报日期与分析快照。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-sm font-medium">
            待审批 {reports.length} 条
          </span>
          <button
            onClick={loadPending}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 text-sm hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </div>

      {/* 错误态 */}
      {error && !loading && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle className="size-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 列表 */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="size-8 text-blue-600 animate-spin" />
          </div>
        ) : reports.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <CheckCircle2 className="size-12 text-emerald-400 mb-3" />
            <p className="text-slate-700 font-medium">暂无待审批周报</p>
            <p className="text-slate-400 text-sm mt-1">
              员工提交周报后会出现在这里
            </p>
          </div>
        ) : (
          <>
            {/* 桌面表格 */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th className="text-left px-5 py-3 text-xs font-semibold text-slate-600">项目</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-slate-600">报告日期</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-slate-600">类型</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-slate-600">填报人</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-slate-600">进度</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-slate-600">状态</th>
                    <th className="text-right px-5 py-3 text-xs font-semibold text-slate-600">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map(report => (
                    <tr
                      key={report.id}
                      onClick={() => setSelected(report)}
                      className="border-b border-slate-100 hover:bg-blue-50/50 transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-3.5">
                        <p className="text-sm font-semibold text-slate-900">
                          {report.projectName || `项目 #${report.projectId}`}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          负责人：{report.projectLeader || '-'}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-sm text-slate-700">
                        {formatDate(report.reportDate)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="px-2 py-0.5 rounded border text-xs bg-cyan-50 text-cyan-700 border-cyan-200">
                          {report.reportType === 'monthly' ? '月报' : '周报'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-sm text-slate-700">
                        {report.createdBy || '-'}
                      </td>
                      <td className="px-5 py-3.5 text-sm text-slate-700">
                        {report.currentProgress ?? '-'}%
                      </td>
                      <td className="px-5 py-3.5">
                        <ApprovalBadge status={report.approvalStatus} />
                        {approvalChainLevelText(
                          report.approvalChain,
                          report.approvalStatus,
                        ) && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            {approvalChainLevelText(
                              report.approvalChain,
                              report.approvalStatus,
                            )}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelected(report);
                            }}
                            className="shrink-0 p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                            title="查看详情"
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              handleApprove(report);
                            }}
                            disabled={actionLoadingId === report.id}
                            className="flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs hover:bg-emerald-700 transition-colors disabled:opacity-50"
                          >
                            {actionLoadingId === report.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="size-3.5" />
                            )}
                            通过
                          </button>
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              openReasonDialog(report, 'return');
                            }}
                            data-testid={`return-report-row-${report.id}`}
                            className="flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-700 text-xs hover:bg-amber-100 transition-colors"
                          >
                            <RotateCcw className="size-3.5" />
                            退回修改
                          </button>
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              openReasonDialog(report, 'reject');
                            }}
                            className="flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 py-1.5 rounded-lg border border-red-300 text-red-600 text-xs hover:bg-red-50 transition-colors"
                          >
                            <XCircle className="size-3.5" />
                            驳回
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 移动端卡片 */}
            <div className="md:hidden divide-y divide-slate-100">
              {reports.map(report => (
                <div
                  key={report.id}
                  onClick={() => setSelected(report)}
                  className="p-4 space-y-2.5 cursor-pointer hover:bg-blue-50/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {report.projectName || `项目 #${report.projectId}`}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {formatDate(report.reportDate)} ·{' '}
                        {report.reportType === 'monthly' ? '月报' : '周报'}
                      </p>
                    </div>
                    <div className="text-right">
                      <ApprovalBadge status={report.approvalStatus} />
                      {approvalChainLevelText(
                        report.approvalChain,
                        report.approvalStatus,
                      ) && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          {approvalChainLevelText(
                            report.approvalChain,
                            report.approvalStatus,
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">
                    {report.weeklySummary || '无总结'}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>填报人：{report.createdBy || '-'}</span>
                    <span>进度：{report.currentProgress ?? '-'}%</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelected(report);
                      }}
                      className="min-w-[72px] flex-1 whitespace-nowrap py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs hover:bg-slate-50"
                    >
                      查看
                    </button>
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        handleApprove(report);
                      }}
                      disabled={actionLoadingId === report.id}
                      className="min-w-[72px] flex-1 whitespace-nowrap py-1.5 rounded-lg bg-emerald-600 text-white text-xs hover:bg-emerald-700 disabled:opacity-50"
                    >
                      通过
                    </button>
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        openReasonDialog(report, 'return');
                      }}
                      data-testid={`return-report-card-${report.id}`}
                      className="min-w-[96px] flex-1 whitespace-nowrap py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-700 text-xs hover:bg-amber-100"
                    >
                      退回修改
                    </button>
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        openReasonDialog(report, 'reject');
                      }}
                      className="min-w-[72px] flex-1 whitespace-nowrap py-1.5 rounded-lg border border-red-300 text-red-600 text-xs hover:bg-red-50"
                    >
                      驳回
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 详情弹窗 */}
      {selected && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center pt-10 pb-10 overflow-y-auto bg-slate-900/40 backdrop-blur-sm">
          <div className="relative w-full max-w-2xl mx-4 bg-white border border-slate-200 rounded-2xl shadow-2xl">
            <div className="flex items-start justify-between p-5 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {selected.projectName || `项目 #${selected.projectId}`}
                </h2>
                <p className="text-xs text-slate-500 mt-1 flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <CalendarDays className="size-3.5" />
                    {formatDate(selected.reportDate)}
                  </span>
                  <span className="flex items-center gap-1">
                    <User className="size-3.5" />
                    {selected.createdBy || '-'}
                  </span>
                  <span className="flex items-center gap-1">
                    <TrendingUp className="size-3.5" />
                    {selected.currentProgress ?? '-'}%
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <ApprovalBadge status={selected.approvalStatus} />
                <button
                  onClick={() => setSelected(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto">
              <ApprovalChainTimeline
                chain={selected.approvalChain}
                approvalStatus={selected.approvalStatus}
              />
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-1">本周总结</p>
                <p className="text-sm text-slate-800 whitespace-pre-wrap">
                  {selected.weeklySummary || '无'}
                </p>
              </div>
              {selected.issuesEncountered && (
                <div>
                  <p className="text-xs font-semibold text-amber-600 mb-1">遇到的问题</p>
                  <p className="text-sm text-slate-800 whitespace-pre-wrap">
                    {selected.issuesEncountered}
                  </p>
                </div>
              )}
              {selected.nextWeekPlan && (
                <div>
                  <p className="text-xs font-semibold text-blue-600 mb-1">下周计划</p>
                  <p className="text-sm text-slate-800 whitespace-pre-wrap">
                    {selected.nextWeekPlan}
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <span className="text-xs text-slate-500">报告类型</span>
                  <p className="text-slate-800 font-medium">
                    {selected.reportType === 'monthly' ? '月报' : '周报'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <span className="text-xs text-slate-500">风险自评</span>
                  <p className="text-slate-800 font-medium">
                    {selected.riskSelfAssessment || '未填写'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <span className="text-xs text-slate-500">项目负责人</span>
                  <p className="text-slate-800 font-medium">
                    {selected.projectLeader || '-'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                  <span className="text-xs text-slate-500">提交时间</span>
                  <p className="text-slate-800 font-medium">
                    {formatDateTime(selected.createdAt)}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 p-4 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
              <button
                onClick={() => setSelected(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm hover:bg-white"
              >
                关闭
              </button>
              <button
                onClick={() => openReasonDialog(selected, 'return')}
                data-testid="return-report-button"
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-700 text-sm hover:bg-amber-100"
              >
                <RotateCcw className="size-4" />
                退回修改
              </button>
              <button
                onClick={() => openReasonDialog(selected, 'reject')}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 text-red-600 text-sm hover:bg-red-50"
              >
                <XCircle className="size-4" />
                驳回
              </button>
              <button
                onClick={() => handleApprove(selected)}
                disabled={actionLoadingId === selected.id}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                {actionLoadingId === selected.id ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                通过
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 驳回 / 退回原因弹窗 */}
      {reasonDialog && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm px-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl">
            <div className="flex items-center justify-between p-5 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {reasonDialog.action === 'return' ? '退回修改' : '驳回周报'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {reasonDialog.report.projectName ||
                    `项目 #${reasonDialog.report.projectId}`}{' '}
                  · {formatDate(reasonDialog.report.reportDate)}
                </p>
              </div>
              <button
                onClick={closeReasonDialog}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <label className="block text-sm font-medium text-slate-700">
                {reasonDialog.action === 'return' ? '退回原因' : '驳回原因'}{' '}
                <span className="text-red-500">*</span>
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={4}
                placeholder={
                  reasonDialog.action === 'return'
                    ? '请说明需要修改的内容，填报人可在「我的周报」中修改并重新提交'
                    : '请说明驳回原因，便于填报人修改后重新提交'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20"
              />
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                  reasonDialog.action === 'return'
                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                <AlertTriangle className="size-3.5 mt-0.5 shrink-0" />
                {reasonDialog.action === 'return'
                  ? '退回后项目进度不会变更；填报人修改并重新提交后，将重新从第 1 级开始审批。'
                  : '驳回后项目进度不会变更，本周报也不会计入分析快照。'}
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-slate-200 bg-slate-50 rounded-b-2xl">
              <button
                onClick={closeReasonDialog}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm hover:bg-white"
              >
                取消
              </button>
              <button
                onClick={handleReasonSubmit}
                disabled={reasonSubmitting}
                data-testid={
                  reasonDialog.action === 'return'
                    ? 'confirm-return-report'
                    : 'confirm-reject-report'
                }
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm disabled:opacity-50 ${
                  reasonDialog.action === 'return'
                    ? 'bg-amber-500 hover:bg-amber-600'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {reasonSubmitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : reasonDialog.action === 'return' ? (
                  <RotateCcw className="size-4" />
                ) : (
                  <XCircle className="size-4" />
                )}
                {reasonDialog.action === 'return' ? '确认退回' : '确认驳回'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
