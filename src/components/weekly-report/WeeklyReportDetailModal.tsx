import {
  CalendarDays,
  FileText,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import ApprovalBadge from './ApprovalBadge';
import ApprovalChainTimeline from './ApprovalChain';

export interface WeeklyReportDetailData {
  id?: number | string;
  projectId?: number | string;
  projectName?: string;
  reportDate?: string | null;
  reportType?: string | null;
  createdBy?: string | null;
  currentProgress?: number | null;
  weeklySummary?: string | null;
  issuesEncountered?: string | null;
  nextWeekPlan?: string | null;
  riskSelfAssessment?: string | null;
  approvalStatus?: string | null;
  approvalChain?: unknown;
  rejectReason?: string | null;
  createdAt?: string | null;
}

const formatDate = (value?: string | null) =>
  value ? String(value).slice(0, 10) : '-';

const formatDateTime = (value?: string | null) => {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('zh-CN');
};

/**
 * 周报详情弹窗（只读）
 * 项目详情、我的周报、工作台抽屉共用，避免各自维护一份详情 UI。
 */
export default function WeeklyReportDetailModal({
  open,
  report,
  onClose,
}: {
  open: boolean;
  report: WeeklyReportDetailData | null;
  onClose: () => void;
}) {
  if (!open || !report) return null;

  return (
    <div
      data-testid="weekly-report-detail"
      className="fixed inset-0 z-[120] flex items-start justify-center overflow-y-auto bg-slate-900/40 backdrop-blur-sm px-4 pt-10 pb-10"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-200 p-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {report.projectName || `项目 #${report.projectId ?? '-'}`}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <CalendarDays className="size-3.5" />
                {formatDate(report.reportDate)}
              </span>
              <span className="flex items-center gap-1">
                <User className="size-3.5" />
                {report.createdBy || '-'}
              </span>
              <span className="flex items-center gap-1">
                <TrendingUp className="size-3.5" />
                {report.currentProgress ?? '-'}%
              </span>
              <span className="flex items-center gap-1">
                <FileText className="size-3.5" />
                {report.reportType === 'monthly' ? '月报' : '周报'}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ApprovalBadge status={report.approvalStatus} />
            <button
              onClick={onClose}
              aria-label="关闭周报详情"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto p-5">
          <div>
            <p className="mb-1 text-xs font-semibold text-slate-500">本周总结</p>
            <p className="whitespace-pre-wrap text-sm text-slate-800">
              {report.weeklySummary || '无'}
            </p>
          </div>
          {report.issuesEncountered && (
            <div>
              <p className="mb-1 text-xs font-semibold text-amber-600">遇到的问题</p>
              <p className="whitespace-pre-wrap text-sm text-slate-800">
                {report.issuesEncountered}
              </p>
            </div>
          )}
          {report.nextWeekPlan && (
            <div>
              <p className="mb-1 text-xs font-semibold text-blue-600">下周计划</p>
              <p className="whitespace-pre-wrap text-sm text-slate-800">
                {report.nextWeekPlan}
              </p>
            </div>
          )}

          <ApprovalChainTimeline
            chain={report.approvalChain}
            approvalStatus={report.approvalStatus}
          />

          {report.approvalStatus === 'rejected' && report.rejectReason && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              驳回原因：{report.rejectReason}
            </div>
          )}

          {report.approvalStatus === 'returned' && report.rejectReason && (
            <div className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-700">
              退回原因：{report.rejectReason}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs text-slate-500">报告类型</span>
              <p className="font-medium text-slate-800">
                {report.reportType === 'monthly' ? '月报' : '周报'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs text-slate-500">风险自评</span>
              <p className="font-medium text-slate-800">
                {report.riskSelfAssessment || '未填写'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs text-slate-500">填报人</span>
              <p className="font-medium text-slate-800">
                {report.createdBy || '-'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs text-slate-500">提交时间</span>
              <p className="font-medium text-slate-800">
                {formatDateTime(report.createdAt)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex justify-end rounded-b-2xl border-t border-slate-200 bg-slate-50 p-4">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-white"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
