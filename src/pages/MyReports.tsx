import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import ApprovalBadge from '../components/weekly-report/ApprovalBadge';
import ApprovalChainTimeline, {
  approvalChainLevelText,
  parseApprovalChain,
} from '../components/weekly-report/ApprovalChain';
import WeeklyReportDetailModal, {
  type WeeklyReportDetailData,
} from '../components/weekly-report/WeeklyReportDetailModal';
import ReportResubmitModal from '../components/weekly-report/ReportResubmitModal';

interface MyReport extends WeeklyReportDetailData {
  id: number;
  projectId: number;
  reportDate: string;
  reportType?: string | null;
  currentProgress?: number | null;
  weeklySummary?: string | null;
  approvalStatus?: string | null;
  approvalChain?: unknown;
  currentLevel?: number;
  totalLevels?: number;
  currentApproverName?: string;
  rejectReason?: string | null;
  createdAt?: string | null;
  /** 财务字段等由 /api/weekly-reports/mine 原样返回，供编辑重提回填 */
  [key: string]: any;
}

const formatDate = (value?: string | null) =>
  value ? String(value).slice(0, 10) : '-';

/**
 * v20.12.3：我的周报
 * 当前登录人提交过的全部周报，按提交时间倒序；清晰展示审批状态与当前级别。
 */
export default function MyReports() {
  const [reports, setReports] = useState<MyReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<MyReport | null>(null);
  const [resubmitTarget, setResubmitTarget] = useState<MyReport | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/weekly-reports/mine?limit=100');
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || '获取我的周报失败');
      }
      setReports(json.data || []);
    } catch (err: any) {
      const message = err.message || '获取我的周报失败';
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const stats = useMemo(() => {
    const counts = { pending: 0, approved: 0, rejected: 0, returned: 0 };
    reports.forEach((report) => {
      if (report.approvalStatus === 'pending') counts.pending += 1;
      else if (report.approvalStatus === 'returned') counts.returned += 1;
      else if (report.approvalStatus === 'rejected') counts.rejected += 1;
      else counts.approved += 1;
    });
    return counts;
  }, [reports]);

  return (
    <div className="space-y-5" data-testid="my-reports-page">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <FileText className="size-5 text-blue-600" />
            我的周报
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            查看我提交过的全部周报，以及每条周报当前流转到第几级审批。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-700">
            审批中 {stats.pending}
          </span>
          <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700">
            已通过 {stats.approved}
          </span>
          <span className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-sm font-medium text-orange-700">
            已退回 {stats.returned}
          </span>
          <span className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700">
            已驳回 {stats.rejected}
          </span>
          <button
            onClick={loadReports}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </div>

      {error && !loading && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 shadow-sm">
          <Loader2 className="size-8 animate-spin text-blue-600" />
        </div>
      ) : reports.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-center shadow-sm">
          <FileText className="mb-3 size-12 text-slate-300" />
          <p className="font-medium text-slate-700">暂无提交记录</p>
          <p className="mt-1 text-sm text-slate-400">
            在项目详情或周报管理中提交周报后，会出现在这里
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => {
            const levelText = approvalChainLevelText(
              report.approvalChain,
              report.approvalStatus,
            );
            const chainNodes = parseApprovalChain(report.approvalChain);
            return (
              <div
                key={report.id}
                data-testid="my-report-card"
                role="button"
                tabIndex={0}
                title="点击查看周报详情"
                onClick={() => setSelected(report)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelected(report);
                  }
                }}
                className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all hover:border-blue-300 hover:shadow-md md:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900 md:text-base">
                        {report.projectName || `项目 #${report.projectId}`}
                      </p>
                      <span
                        className={`rounded border px-2 py-0.5 text-xs ${
                          report.reportType === 'monthly'
                            ? 'border-purple-200 bg-purple-50 text-purple-700'
                            : 'border-cyan-200 bg-cyan-50 text-cyan-700'
                        }`}
                      >
                        {report.reportType === 'monthly' ? '月报' : '周报'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      报告日期 {formatDate(report.reportDate)} · 填报人{' '}
                      {report.createdBy || '-'} · 进度{' '}
                      {report.currentProgress ?? '-'}%
                    </p>
                  </div>
                  <div className="text-right">
                    <ApprovalBadge status={report.approvalStatus} />
                    {levelText && (
                      <p className="mt-1 text-[11px] text-slate-500">{levelText}</p>
                    )}
                  </div>
                </div>

                <p className="mt-3 line-clamp-2 text-sm text-slate-600">
                  {report.weeklySummary || '无本周总结'}
                </p>

                {report.approvalStatus === 'rejected' && report.rejectReason && (
                  <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
                    <XCircle className="mr-1 inline size-3.5" />
                    驳回原因：{report.rejectReason}
                  </p>
                )}

                {report.approvalStatus === 'returned' && report.rejectReason && (
                  <p className="mt-2 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs text-orange-700">
                    <RotateCcw className="mr-1 inline size-3.5" />
                    退回原因：{report.rejectReason}
                  </p>
                )}

                <div className="mt-3 border-t border-slate-100 pt-3">
                  <ApprovalChainTimeline
                    chain={report.approvalChain}
                    approvalStatus={report.approvalStatus}
                  />
                  {chainNodes.length === 0 && (
                    <p className="flex items-center gap-1 text-xs text-slate-400">
                      {report.approvalStatus === 'approved' ? (
                        <CheckCircle2 className="size-3.5" />
                      ) : (
                        <Clock className="size-3.5" />
                      )}
                      历史单级审批记录
                    </p>
                  )}
                </div>

                {report.approvalStatus === 'returned' && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      data-testid="my-report-resubmit"
                      onClick={(event) => {
                        event.stopPropagation();
                        setResubmitTarget(report);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-600"
                    >
                      <RotateCcw className="size-4" />
                      编辑并重新提交
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <WeeklyReportDetailModal
        open={Boolean(selected)}
        report={selected}
        onClose={() => setSelected(null)}
      />

      <ReportResubmitModal
        open={Boolean(resubmitTarget)}
        report={resubmitTarget}
        onClose={() => setResubmitTarget(null)}
        onSuccess={() => {
          setResubmitTarget(null);
          void loadReports();
        }}
      />
    </div>
  );
}
