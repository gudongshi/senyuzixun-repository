import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Loader2, RotateCcw, X } from 'lucide-react';
import ApprovalChainTimeline from './ApprovalChain';

type ReportLike = Record<string, any> | null;

const RISK_LEVELS = ['低', '中', '高'];
const ENGINEERING_TYPES = [
  '全过程咨询',
  '工程咨询',
  '项目管理',
  '工程监理',
  '综合咨询',
];
const BIDDING_TYPES = ['招标代理', '政府采购'];
const CONSULTING_TYPES = ['造价咨询', '造价鉴定'];

const PRODUCT_FINANCIAL_FIELDS = [
  { key: 'monthlyCompletedValue', label: '本月完成产值' },
  { key: 'cumulativeCompletedValue', label: '累计完成产值' },
  { key: 'monthlyInvoicedAmount', label: '本月开票金额' },
  { key: 'cumulativeInvoicedAmount', label: '累计开票额' },
  { key: 'monthlyReceivedAmount', label: '本月回款金额' },
  { key: 'cumulativeReceivedAmount', label: '累计回款额' },
];
const COST_FINANCIAL_FIELDS = [
  { key: 'monthlyDirectCost', label: '本月直接成本' },
  { key: 'monthlyDeptCost', label: '本月部门管理成本' },
  { key: 'monthlyCompanyCost', label: '本月公司管理成本' },
  { key: 'monthlyTax', label: '本月税金' },
];
const CONTRACT_FINANCIAL_FIELDS = [
  { key: 'contractAmount', label: '合同额' },
  { key: 'supplementalAmount', label: '补充协议金额' },
  { key: 'monthlyExternalPayment', label: '本月外部委托付款' },
  { key: 'cumulativeExternalPayment', label: '累计外部委托付款' },
  { key: 'externalPaymentRatio', label: '外部委托应付款比例 (%)' },
];
const BIDDING_FINANCIAL_FIELDS = [
  { key: 'contractSettlementAmount', label: '合同结算金额' },
  { key: 'documentFee', label: '文件费' },
  { key: 'depositReceived', label: '实收保证金' },
  { key: 'depositReturned', label: '实退保证金' },
];

const ALL_FINANCIAL_FIELDS = [
  ...PRODUCT_FINANCIAL_FIELDS,
  ...COST_FINANCIAL_FIELDS,
  ...CONTRACT_FINANCIAL_FIELDS,
  ...BIDDING_FINANCIAL_FIELDS,
];

const toInput = (value: unknown) =>
  value === null || value === undefined ? '' : String(value);

/**
 * v20.12.3：已退回周报的「编辑并重新提交」表单。
 * 回填原进度、总结、问题、计划、风险与财务字段；
 * 提交后审批链由后端整体重置为 pending，并从第 1 级重新开始。
 */
export default function ReportResubmitModal({
  open,
  report,
  onClose,
  onSuccess,
}: {
  open: boolean;
  report: ReportLike;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !report) return;

    const next: Record<string, string> = {
      currentProgress: toInput(report.currentProgress),
      weeklySummary: toInput(report.weeklySummary),
      issuesEncountered: toInput(report.issuesEncountered),
      nextWeekPlan: toInput(report.nextWeekPlan),
      riskSelfAssessment: toInput(report.riskSelfAssessment),
      progressNodes:
        report.progressNodes && typeof report.progressNodes === 'object'
          ? JSON.stringify(report.progressNodes)
          : toInput(report.progressNodes),
    };

    ALL_FINANCIAL_FIELDS.forEach((field) => {
      next[field.key] = toInput(report[field.key]);
    });

    setForm(next);
    setSubmitting(false);
  }, [open, report?.id]);

  const isMonthly = report?.reportType === 'monthly';
  const businessType = String(report?.businessType || '');
  const showContractFields =
    ENGINEERING_TYPES.includes(businessType) ||
    CONSULTING_TYPES.includes(businessType);
  const showBiddingFields = BIDDING_TYPES.includes(businessType);

  const update = (key: string, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const inputClass =
    'w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-900 text-base placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-colors';
  const labelClass = 'block text-sm text-slate-500 mb-1';
  const sectionClass = 'border-t border-slate-200 pt-4';
  const sectionTitleClass = 'text-sm text-slate-900 font-semibold mb-3';

  const chainNodes = useMemo(() => {
    const raw = report?.approvalChain;
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }, [report?.approvalChain]);

  if (!open || !report) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!form.weeklySummary?.trim()) {
      toast.error('请填写本周总结');
      return;
    }

    let progress: number | null = null;
    if (String(form.currentProgress || '').trim() !== '') {
      progress = Number(form.currentProgress);
      if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
        toast.error('当前进度需为 0-100 之间的数字');
        return;
      }
    }

    const body: Record<string, unknown> = {
      currentProgress: progress,
      weeklySummary: form.weeklySummary,
      issuesEncountered: form.issuesEncountered || null,
      nextWeekPlan: form.nextWeekPlan || null,
      riskSelfAssessment: form.riskSelfAssessment || null,
    };

    if (isMonthly) {
      ALL_FINANCIAL_FIELDS.forEach((field) => {
        const raw = String(form[field.key] ?? '').trim();
        body[field.key] = raw === '' ? null : Number(raw);
      });
      body.progressNodes = form.progressNodes?.trim() || null;
    }

    setSubmitting(true);
    try {
      const resp = await fetch(`/api/weekly-reports/${report.id}/resubmit`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.error || '重新提交失败');
      }

      toast.success(
        json.message ||
          '已重新提交，等待第 1 级审批人处理',
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || '重新提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="resubmit-report-modal"
      className="fixed inset-0 z-[130] flex flex-col overflow-y-auto bg-white md:bg-slate-900/40 md:backdrop-blur-sm"
    >
      <div className="flex h-full w-full flex-col border border-slate-200 bg-white shadow-2xl md:m-auto md:h-auto md:max-h-[88vh] md:w-[760px] md:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 p-6">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <RotateCcw className="size-5 text-amber-500" />
              编辑并重新提交
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {report.projectName || `项目 #${report.projectId}`} · 报告日期{' '}
              {String(report.reportDate || '').slice(0, 10)} · 重新提交后从第 1
              级开始审批
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭重新提交弹窗"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
          >
            <X size={22} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto p-6">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              该周报已被退回。修改内容后点击「重新提交」，审批链将重置，并从第 1
              级审批人重新开始。
            </div>

            {Array.isArray(chainNodes) && chainNodes.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <ApprovalChainTimeline
                  chain={chainNodes}
                  approvalStatus="returned"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className={labelClass}>当前进度 (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  data-testid="resubmit-current-progress"
                  className={inputClass}
                  value={form.currentProgress || ''}
                  onChange={(e) => update('currentProgress', e.target.value)}
                  placeholder="0-100"
                />
              </div>
              <div>
                <label className={labelClass}>风险自评</label>
                <select
                  className={inputClass}
                  value={form.riskSelfAssessment || ''}
                  onChange={(e) =>
                    update('riskSelfAssessment', e.target.value)
                  }
                >
                  <option value="">请选择</option>
                  {RISK_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className={labelClass}>
                本周总结 <span className="text-red-400">*</span>
              </label>
              <textarea
                data-testid="resubmit-weekly-summary"
                className={inputClass}
                rows={3}
                value={form.weeklySummary || ''}
                onChange={(e) => update('weeklySummary', e.target.value)}
                placeholder="请描述本周完成的主要工作"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className={labelClass}>遇到的问题</label>
                <textarea
                  className={inputClass}
                  rows={2}
                  value={form.issuesEncountered || ''}
                  onChange={(e) =>
                    update('issuesEncountered', e.target.value)
                  }
                  placeholder="请描述遇到的问题"
                />
              </div>
              <div>
                <label className={labelClass}>下周计划</label>
                <textarea
                  className={inputClass}
                  rows={2}
                  value={form.nextWeekPlan || ''}
                  onChange={(e) => update('nextWeekPlan', e.target.value)}
                  placeholder="请描述下周计划"
                />
              </div>
            </div>

            {isMonthly && (
              <>
                <div className={sectionClass}>
                  <h3 className={sectionTitleClass}>📊 月报产值与收付款</h3>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {PRODUCT_FINANCIAL_FIELDS.map((field) => (
                      <div key={field.key}>
                        <label className={labelClass}>{field.label}</label>
                        <input
                          type="number"
                          data-testid={`resubmit-${field.key}`}
                          className={inputClass}
                          value={form[field.key] || ''}
                          onChange={(e) =>
                            update(field.key, e.target.value)
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {showContractFields && (
                  <div className={sectionClass}>
                    <h3 className={sectionTitleClass}>📐 合同与外部付款</h3>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {CONTRACT_FINANCIAL_FIELDS.map((field) => (
                        <div key={field.key}>
                          <label className={labelClass}>{field.label}</label>
                          <input
                            type="number"
                            className={inputClass}
                            value={form[field.key] || ''}
                            onChange={(e) =>
                              update(field.key, e.target.value)
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {showBiddingFields && (
                  <div className={sectionClass}>
                    <h3 className={sectionTitleClass}>📋 招标代理字段</h3>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {BIDDING_FINANCIAL_FIELDS.map((field) => (
                        <div key={field.key}>
                          <label className={labelClass}>{field.label}</label>
                          <input
                            type="number"
                            className={inputClass}
                            value={form[field.key] || ''}
                            onChange={(e) =>
                              update(field.key, e.target.value)
                            }
                          />
                        </div>
                      ))}
                      <div className="md:col-span-2">
                        <label className={labelClass}>进度节点</label>
                        <textarea
                          className={inputClass}
                          rows={2}
                          value={form.progressNodes || ''}
                          onChange={(e) =>
                            update('progressNodes', e.target.value)
                          }
                          placeholder='JSON 格式，如：{"node1": "完成"}'
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className={sectionClass}>
                  <h3 className={sectionTitleClass}>💰 成本与税金</h3>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {COST_FINANCIAL_FIELDS.map((field) => (
                      <div key={field.key}>
                        <label className={labelClass}>{field.label}</label>
                        <input
                          type="number"
                          className={inputClass}
                          value={form[field.key] || ''}
                          onChange={(e) =>
                            update(field.key, e.target.value)
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 bg-slate-50 p-4 md:rounded-b-2xl">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-5 py-2 text-sm text-slate-600 hover:bg-white"
            >
              取消
            </button>
            <button
              type="submit"
              data-testid="resubmit-submit"
              disabled={submitting}
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              {submitting ? '提交中...' : '重新提交'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
