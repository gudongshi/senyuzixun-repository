import { useState, useEffect, useCallback, useMemo, type ReactNode, type Dispatch, type SetStateAction, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import {
  FileText, Send, CheckCircle, Ban, Loader2, Plus,
  Clock, UserCheck, ClipboardList, Upload, File, Download, X,
  Trash2, RotateCcw, Undo2, Bell, ChevronLeft, ChevronRight, Search,
} from 'lucide-react';
import { matchesPersonKeyword } from '../utils/pinyin';
import { evaluateConditions } from '../utils/approvalConditions';
import { useAuthUser } from '../components/AuthGate';

// ============================================================
// 类型
// ============================================================
interface OAAttachment {
  id: number;
  file_name: string;
  oss_key?: string;
  file_size: number;
  created_at?: string;
}

interface ApprovalStep {
  id: number;
  request_id: number;
  step_index: number;
  approver_id: string;
  approver_name: string;
  action: string | null;
  acted_at: string | null;
  comment: string | null;
  status: string;
}

interface ApprovalCc {
  id: number;
  request_id: number;
  cc_user_id: string;
  cc_user_name?: string;
  read_at: string | null;
}

type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'returned' | 'cancelled';

interface OAApproval {
  id: number;
  source?: 'engine' | 'legacy';
  flow_id?: number | null;
  title: string;
  type: string;
  business_type?: string;
  applicant_id: string;
  applicant_name: string;
  status: ApprovalStatus;
  current_step_index?: number;
  current_approver_id: string | null;
  currentApproverName?: string;
  currentApprover?: { id: string; name: string } | null;
  content: string;
  reject_reason?: string | null;
  payload?: Record<string, any>;
  created_at: string;
  updated_at?: string;
  attachments?: OAAttachment[];
  oa_attachments?: OAAttachment[];
  steps?: ApprovalStep[];
  totalSteps?: number;
  ccId?: number;
  ccReadAt?: string | null;
}

interface ApprovalDetailData {
  request: OAApproval;
  steps: ApprovalStep[];
  cc: ApprovalCc[];
}

type FormFieldType =
  | 'text' | 'textarea' | 'number' | 'date' | 'select' | 'attachment'
  | 'radio' | 'checkbox' | 'dateRange' | 'user' | 'department' | 'description'
  | 'table';

interface TableColumnDef {
  key: string;
  type: 'text' | 'number' | 'date' | 'select';
  title: string;
  required?: boolean;
  options?: string[];
}

interface FlowFormField {
  key: string;
  type: FormFieldType;
  title: string;
  required?: boolean;
  colSpan?: number;
  placeholder?: string;
  options?: string[];
  columns?: TableColumnDef[];
  default?: any;
}

interface FlowBranchLite {
  key?: string;
  name?: string;
  isDefault?: boolean;
  conditions?: any[];
  steps?: FlowStepLite[];
}

interface FlowStepLite {
  key?: string;
  kind?: string;
  name?: string;
  conditions?: any[];
  branches?: FlowBranchLite[];
  approver?: {
    type?: string;
    id?: string;
    name?: string;
    roleId?: number | string;
    roleName?: string;
    selectionMode?: string;
    label?: string;
  };
}

interface FlowDefLite {
  id: number;
  name: string;
  description?: string;
  category?: string;
  business_type: string;
  steps?: FlowStepLite[];
  form_schema?: FlowFormField[];
  is_active?: boolean;
}

interface DynamicApproverNeed {
  stepIndex: number;
  stepKey: string;
  stepName: string;
  kind: 'role' | 'self_select';
  roleId?: number;
  roleName?: string;
  label?: string;
}

/**
 * v20.23.0：递归展开分支节点（kind='branch'），与后端 resolveFlowStepsForSubmission
 * 的展开规则保持一致：按顺序取第一个满足条件的非默认分支，否则取默认分支；都不满足跳过节点。
 * approverSelections 使用 stepKey 作为 key（老模板无 key 时回退展开顺序索引字符串）。
 */
function getDynamicApproverNeeds(
  flow: FlowDefLite | null,
  formData?: Record<string, any> | null,
  ignoreConditions = false,
): DynamicApproverNeed[] {
  if (!flow || !Array.isArray(flow.steps)) return [];
  const needs: DynamicApproverNeed[] = [];
  const safeFormData = formData || {};
  let expandedIndex = 0;

  const visitSteps = (steps: FlowStepLite[]) => {
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const kind = String(step.kind || 'approval').trim();
      if (kind === 'branch') {
        const branches = Array.isArray(step.branches) ? step.branches : [];
        if (ignoreConditions) {
          // 选项加载阶段：展开所有分支，避免切换条件后缺少可选项
          for (const branch of branches) {
            if (!branch || typeof branch !== 'object') continue;
            visitSteps(Array.isArray(branch.steps) ? branch.steps : []);
          }
        } else {
          let matchedBranch: FlowBranchLite | null = null;
          for (const branch of branches) {
            if (!branch || typeof branch !== 'object' || branch.isDefault) continue;
            if (evaluateConditions(branch.conditions, safeFormData)) {
              matchedBranch = branch;
              break;
            }
          }
          if (!matchedBranch) {
            matchedBranch = branches.find((branch) => branch && typeof branch === 'object' && branch.isDefault) || null;
          }
          if (matchedBranch) {
            visitSteps(Array.isArray(matchedBranch.steps) ? matchedBranch.steps : []);
          }
        }
        continue;
      }

      const currentIndex = expandedIndex;
      expandedIndex += 1;

      if (kind !== 'approval') continue;
      // v20.22.0：前端乐观预判步骤条件，不满足条件的步骤不展示审批人选择器
      if (!ignoreConditions && !evaluateConditions(step.conditions, safeFormData)) continue;
      const approver = step.approver;
      if (!approver || typeof approver !== 'object') continue;
      const stepName = String(step.name || '').trim() || `第 ${currentIndex + 1} 步`;
      const stepKey = String(step.key ?? '').trim() || String(currentIndex);
      if (approver.type === 'role' && (approver.selectionMode || 'auto') === 'manual') {
        const roleId = Number(approver.roleId);
        if (Number.isInteger(roleId) && roleId > 0) {
          needs.push({
            stepIndex: currentIndex,
            stepKey,
            stepName,
            kind: 'role',
            roleId,
            roleName: approver.roleName || '',
          });
        }
      } else if (approver.type === 'self_select') {
        needs.push({
          stepIndex: currentIndex,
          stepKey,
          stepName,
          kind: 'self_select',
          label: approver.label || '',
        });
      }
    }
  };

  visitSteps(flow.steps);
  return needs;
}

// ============================================================
// v20.24.0：发起页/重提页步骤执行预览（乐观预判，与后端展开规则一致）
// ============================================================
function flowHasConditionalSteps(flow: FlowDefLite | null): boolean {
  if (!flow || !Array.isArray(flow.steps)) return false;
  return flow.steps.some((step) => {
    if (!step || typeof step !== 'object') return false;
    if (String(step.kind || 'approval').trim() === 'branch') return true;
    return Array.isArray(step.conditions) && step.conditions.length > 0;
  });
}

export interface PreviewStepItem {
  key?: string;
  kind: string;
  name: string;
}

function previewResolvedSteps(
  flow: FlowDefLite | null,
  formData?: Record<string, any> | null,
): PreviewStepItem[] {
  if (!flow || !Array.isArray(flow.steps)) return [];
  const safeFormData = formData || {};
  const previewSteps: PreviewStepItem[] = [];

  const visitSteps = (steps: FlowStepLite[]) => {
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const kind = String(step.kind || 'approval').trim();
      if (kind === 'branch') {
        const branches = Array.isArray(step.branches) ? step.branches : [];
        let matchedBranch: FlowBranchLite | null = null;
        for (const branch of branches) {
          if (!branch || typeof branch !== 'object' || branch.isDefault) continue;
          if (evaluateConditions(branch.conditions, safeFormData)) {
            matchedBranch = branch;
            break;
          }
        }
        if (!matchedBranch) {
          matchedBranch = branches.find((branch) => branch && typeof branch === 'object' && branch.isDefault) || null;
        }
        if (matchedBranch) {
          visitSteps(Array.isArray(matchedBranch.steps) ? matchedBranch.steps : []);
        }
        continue;
      }
      if (!evaluateConditions(step.conditions, safeFormData)) continue;
      const name = String(step.name || '').trim() || (kind === 'cc' ? '抄送步骤' : '审批步骤');
      previewSteps.push({ key: step.key, kind, name });
    }
  };

  visitSteps(flow.steps);
  return previewSteps;
}

function StepPreviewBanner({ steps }: { steps: PreviewStepItem[] }) {
  return (
    <div
      data-testid="oa-preview-steps"
      className="mb-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600"
    >
      {steps.length > 0 ? (
        <span>
          📋 根据当前表单，将执行以下步骤：
          {steps.map((step, index) => `${index + 1}. ${step.name}`).join(' → ')}
        </span>
      ) : (
        <span className="text-amber-700">⚠️ 当前表单所有审批步骤条件不满足，无法发起</span>
      )}
    </div>
  );
}

interface OaUserOption {
  id: number;
  name: string;
  department?: string;
  position?: string;
}

const BUSINESS_TO_TYPE_LABEL: Record<string, string> = {
  reimbursement: '报销',
  contract: '合同',
  seal: '用印',
  leave: '请假',
  other: '其他',
};

const BUSINESS_TYPE_EMOJI: Record<string, string> = {
  reimbursement: '💰',
  contract: '📄',
  seal: '🔏',
  leave: '🏖️',
  other: '📋',
};

// v20.18.0：卡片按 category 分组（白名单顺序）
const FLOW_CATEGORY_ORDER = ['行政管理', '人力资源', '项目管理', '采购管理', '财务管理', '其他'];
const FLOW_CATEGORY_EMOJI: Record<string, string> = {
  行政管理: '🏛️',
  人力资源: '👥',
  项目管理: '📊',
  采购管理: '🛒',
  财务管理: '💰',
  其他: '📁',
};

const FORM_FIELD_COLSPANS = [1, 2, 3, 6];

function normalizeColSpan(value: any): number {
  const num = Number(value);
  return FORM_FIELD_COLSPANS.includes(num) ? num : 6;
}

function resolveFlowCategory(flow: { category?: string }): string {
  return flow.category && FLOW_CATEGORY_ORDER.includes(flow.category) ? flow.category : '其他';
}

function businessTypeLabel(type: string): string {
  if (BUSINESS_TO_TYPE_LABEL[type]) return BUSINESS_TO_TYPE_LABEL[type];
  if (type.startsWith('custom_')) return `自定义(${type})`;
  return type;
}

function flowEmoji(businessType: string): string {
  return BUSINESS_TYPE_EMOJI[businessType] || '✨';
}

// v20.19.0：明细表格 required 时预填 1 行空行，其余默认 0 行
function buildInitialFormData(schema: FlowFormField[]): Record<string, any> {
  const data: Record<string, any> = {};
  for (const field of schema) {
    if (field.type === 'table' && field.required) {
      data[field.key] = [{}];
    }
  }
  return data;
}

/** v20.17.1：审批步数摘要，如「2 级审批 · 1 级抄送」 */
function flowStepSummary(flow: FlowDefLite): string {
  const steps = Array.isArray(flow.steps) ? flow.steps : [];
  const approvalCount = steps.filter((step) => (step?.kind || 'approval') !== 'cc').length;
  const ccCount = steps.filter((step) => step?.kind === 'cc').length;
  const parts: string[] = [];
  if (approvalCount > 0) parts.push(`${approvalCount} 级审批`);
  if (ccCount > 0) parts.push(`${ccCount} 级抄送`);
  return parts.length > 0 ? parts.join(' · ') : '默认审批流程';
}

interface PaginationState {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const APPROVAL_TYPES = ['报销', '合同', '用印', '请假', '其他'] as const;

// ============================================================
// 样式常量
// ============================================================
const inputClass = 'bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400/20 transition-colors';
const textareaClass = 'bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400/20 transition-colors resize-none';

function formatSize(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN');
}

function statusBadge(status: string) {
  switch (status) {
    case 'pending':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
        <span className="size-1.5 rounded-full bg-amber-400" />待审批</span>;
    case 'approved':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700 border border-green-200">
        <span className="size-1.5 rounded-full bg-green-500" />已通过</span>;
    case 'rejected':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
        <span className="size-1.5 rounded-full bg-red-500" />已驳回</span>;
    case 'returned':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-orange-50 text-orange-700 border border-orange-200">
        <span className="size-1.5 rounded-full bg-orange-400" />已退回</span>;
    case 'cancelled':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
        <span className="size-1.5 rounded-full bg-slate-400" />已撤回</span>;
    default:
      return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">{status}</span>;
  }
}

function stepStatusLabel(status: string): string {
  switch (status) {
    case 'pending': return '待审批';
    case 'approved': return '已通过';
    case 'rejected': return '已驳回';
    case 'returned': return '已退回';
    case 'skipped': return '已跳过';
    case 'cancelled': return '已取消';
    default: return status;
  }
}

function stepStatusClass(status: string): string {
  switch (status) {
    case 'approved': return 'bg-green-50 text-green-700 border-green-200';
    case 'rejected': return 'bg-red-50 text-red-700 border-red-200';
    case 'returned': return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'cancelled': return 'bg-slate-100 text-slate-500 border-slate-200';
    case 'pending': return 'bg-amber-50 text-amber-700 border-amber-200';
    default: return 'bg-slate-100 text-slate-500 border-slate-200';
  }
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneFormValue<T>(value: T): T {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'object') return value;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function validateDynamicFormFields(
  schema: FlowFormField[],
  formData: Record<string, any>,
  fieldAttachments: Record<string, OAAttachment[]>,
): string[] {
  const missing: string[] = [];
  for (const field of schema) {
    if (field.type === 'description') continue;
    if (field.type === 'table') {
      const rows = Array.isArray(formData[field.key]) ? formData[field.key] : [];
      const cols = Array.isArray(field.columns) ? field.columns : [];
      if (field.required && rows.length === 0) {
        missing.push(`${field.title || field.key}（至少填写 1 行）`);
        continue;
      }
      rows.forEach((row: any, rowIndex: number) => {
        cols.forEach((col) => {
          const raw = row?.[col.key];
          const empty = raw === undefined || raw === null || String(raw).trim() === '';
          if (empty) {
            if (col.required) missing.push(`第 ${rowIndex + 1} 行 · ${col.title || col.key}`);
          } else if (col.type === 'select' && Array.isArray(col.options) && !col.options.includes(String(raw))) {
            missing.push(`第 ${rowIndex + 1} 行 · ${col.title || col.key}（选项无效）`);
          }
        });
      });
      continue;
    }
    if (!field.required) continue;
    if (field.type === 'attachment') {
      if ((fieldAttachments[field.key] || []).length === 0) {
        missing.push(field.title || field.key);
      }
    } else if (field.type === 'checkbox') {
      const value = formData[field.key];
      if (!Array.isArray(value) || value.length === 0) {
        missing.push(field.title || field.key);
      }
    } else if (field.type === 'dateRange') {
      const value = formData[field.key];
      if (!value || !String(value.start || '').trim() || !String(value.end || '').trim()) {
        missing.push(field.title || field.key);
      }
    } else {
      const value = formData[field.key];
      if (value === undefined || value === null || String(value).trim() === '') {
        missing.push(field.title || field.key);
      }
    }
  }
  return missing;
}

function buildDynamicFormSubmission(
  schema: FlowFormField[],
  formData: Record<string, any>,
  fieldAttachments: Record<string, OAAttachment[]>,
): { formData: Record<string, any>; attachmentIds: number[]; derivedTitle: string } {
  const payloadFormData: Record<string, any> = {};
  const allAttachmentIds = new Set<number>();
  for (const field of schema) {
    if (field.type === 'description') continue; // 说明文字不提交到 form_data
    if (field.type === 'attachment') {
      const list = fieldAttachments[field.key] || [];
      const ids = list.map((att) => att.id);
      payloadFormData[field.key] = ids;
      ids.forEach((id) => allAttachmentIds.add(id));
    } else if (formData[field.key] !== undefined) {
      payloadFormData[field.key] = formData[field.key];
    }
  }
  const firstTextField = schema.find((field) => field.type === 'text');
  const derivedTitle = firstTextField
    ? String(formData[firstTextField.key] || '').trim()
    : '';
  return {
    formData: payloadFormData,
    attachmentIds: [...allAttachmentIds],
    derivedTitle,
  };
}

type FormTestIdPrefix = 'oa' | 'oa-resubmit';

interface DynamicFormFieldsProps {
  testIdPrefix: FormTestIdPrefix;
  schema: FlowFormField[];
  formData: Record<string, any>;
  setFormData: Dispatch<SetStateAction<Record<string, any>>>;
  fieldAttachments: Record<string, OAAttachment[]>;
  setFieldAttachments: Dispatch<SetStateAction<Record<string, OAAttachment[]>>>;
  oaUsers: OaUserOption[];
  departments: string[];
  userFieldKeywords: Record<string, string>;
  onUserFieldKeywordChange: (fieldKey: string, value: string) => void;
  uploading: boolean;
  uploadProgress: number;
  uploadFileName: string;
  onAttachmentUpload: (e: ChangeEvent<HTMLInputElement>, targetFieldKey?: string) => void;
}

/** v20.21.0：发起页与退回重提共用的动态表单渲染组件 */
function DynamicFormFields({
  testIdPrefix,
  schema,
  formData,
  setFormData,
  fieldAttachments,
  setFieldAttachments,
  oaUsers,
  departments,
  userFieldKeywords,
  onUserFieldKeywordChange,
  uploading,
  uploadProgress,
  uploadFileName,
  onAttachmentUpload,
}: DynamicFormFieldsProps) {
  const tid = (suffix: string) => `${testIdPrefix}-${suffix}`;
  const radioGroupPrefix = testIdPrefix === 'oa' ? 'oa-radio' : `${testIdPrefix}-radio`;

  return (
    <>
      {/* v20.18.0：栅格布局（桌面端 6 列按 colSpan，移动端强制整行） */}
      <style>{`@media (max-width: 767px) { .oa-dynamic-form-grid > [data-col-span] { grid-column: span 6 / span 6 !important; } }`}</style>
      <div className="mb-5 grid grid-cols-6 gap-4 oa-dynamic-form-grid">
        {schema.map((field) => {
          const colSpan = normalizeColSpan(field.colSpan);
          const isDescription = field.type === 'description';
          return (
            <div
              key={field.key}
              data-testid={tid(`form-field-${field.key}`)}
              data-col-span={colSpan}
              style={{ gridColumn: `span ${colSpan} / span ${colSpan}` }}
              className="min-w-0"
            >
              {isDescription ? (
                <div
                  data-testid={tid(`form-description-${field.key}`)}
                  className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5 text-xs text-slate-500 whitespace-pre-wrap"
                >
                  {field.placeholder || field.title}
                </div>
              ) : (
                <>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    {field.title}
                    {field.required && <span className="text-red-400"> *</span>}
                  </label>

                  {field.type === 'text' && (
                    <input
                      type="text"
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${inputClass} w-full`}
                      placeholder={field.placeholder || `请输入${field.title}`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'textarea' && (
                    <textarea
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${textareaClass} w-full h-20`}
                      placeholder={field.placeholder || `请输入${field.title}`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'number' && (
                    <input
                      type="number"
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${inputClass} w-full`}
                      placeholder={field.placeholder || `请输入${field.title}`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'date' && (
                    <input
                      type="date"
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${inputClass} w-full`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'select' && (
                    <div className="flex gap-2 flex-wrap">
                      {(field.options || []).map(option => (
                        <button
                          key={option}
                          type="button"
                          data-testid={tid(`form-option-${field.key}-${option}`)}
                          onClick={() => setFormData(prev => ({ ...prev, [field.key]: option }))}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                            formData[field.key] === option
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                              : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  )}

                  {field.type === 'radio' && (
                    <div className="flex gap-4 flex-wrap py-1.5">
                      {(field.options || []).map(option => (
                        <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                          <input
                            type="radio"
                            name={`${radioGroupPrefix}-${field.key}`}
                            data-testid={tid(`form-radio-${field.key}-${option}`)}
                            checked={formData[field.key] === option}
                            onChange={() => setFormData(prev => ({ ...prev, [field.key]: option }))}
                            className="accent-emerald-600"
                          />
                          {option}
                        </label>
                      ))}
                    </div>
                  )}

                  {field.type === 'checkbox' && (
                    <div className="flex gap-4 flex-wrap py-1.5">
                      {(field.options || []).map(option => {
                        const selected: string[] = Array.isArray(formData[field.key]) ? formData[field.key] : [];
                        return (
                          <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              data-testid={tid(`form-checkbox-${field.key}-${option}`)}
                              checked={selected.includes(option)}
                              onChange={e => {
                                const next = e.target.checked
                                  ? [...selected, option]
                                  : selected.filter(item => item !== option);
                                setFormData(prev => ({ ...prev, [field.key]: next }));
                              }}
                              className="accent-emerald-600"
                            />
                            {option}
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {field.type === 'dateRange' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        data-testid={tid(`form-daterange-start-${field.key}`)}
                        className={`${inputClass} flex-1 min-w-0`}
                        value={formData[field.key]?.start || ''}
                        onChange={e => setFormData(prev => ({
                          ...prev,
                          [field.key]: { start: e.target.value, end: prev[field.key]?.end || '' },
                        }))}
                      />
                      <span className="text-xs text-slate-400 shrink-0">~</span>
                      <input
                        type="date"
                        data-testid={tid(`form-daterange-end-${field.key}`)}
                        className={`${inputClass} flex-1 min-w-0`}
                        value={formData[field.key]?.end || ''}
                        onChange={e => setFormData(prev => ({
                          ...prev,
                          [field.key]: { start: prev[field.key]?.start || '', end: e.target.value },
                        }))}
                      />
                    </div>
                  )}

                  {field.type === 'user' && (() => {
                    const keyword = userFieldKeywords[field.key] || '';
                    const selectedUserId = String(formData[field.key] ?? '');
                    const filteredUsers = oaUsers.filter(
                      (user) => matchesPersonKeyword(user, keyword) || String(user.id) === selectedUserId,
                    );
                    return (
                      <div className="space-y-1.5">
                        <div className="relative">
                          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            data-testid={tid(`form-user-search-${field.key}`)}
                            className={`${inputClass} w-full pl-8 py-1.5 text-xs`}
                            placeholder="搜索姓名 / 拼音全拼 / 首字母（如 zs）"
                            value={keyword}
                            onChange={e => onUserFieldKeywordChange(field.key, e.target.value)}
                          />
                        </div>
                        <select
                          data-testid={tid(`form-user-${field.key}`)}
                          className={`${inputClass} w-full`}
                          value={formData[field.key] || ''}
                          onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                        >
                          <option value="">请选择人员</option>
                          {filteredUsers.map(user => (
                            <option key={user.id} value={String(user.id)}>
                              {user.name}{user.department ? `（${user.department}）` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}

                  {field.type === 'department' && (
                    <select
                      data-testid={tid(`form-department-${field.key}`)}
                      className={`${inputClass} w-full`}
                      value={formData[field.key] || ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    >
                      <option value="">请选择部门</option>
                      {departments.map(dept => (
                        <option key={dept} value={dept}>{dept}</option>
                      ))}
                    </select>
                  )}

                  {field.type === 'table' && (() => {
                    const columns = Array.isArray(field.columns) ? field.columns : [];
                    const rows: Record<string, any>[] = Array.isArray(formData[field.key]) ? formData[field.key] : [];
                    const updateRows = (nextRows: Record<string, any>[]) => {
                      setFormData(prev => ({ ...prev, [field.key]: nextRows }));
                    };
                    const updateCell = (rowIndex: number, colKey: string, value: string) => {
                      updateRows(rows.map((row, i) => (i === rowIndex ? { ...row, [colKey]: value } : row)));
                    };
                    return (
                      <div
                        data-testid={tid(`form-table-${field.key}`)}
                        className="overflow-x-auto rounded-lg border border-slate-200"
                      >
                        <table className="min-w-full text-xs">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              {columns.map(col => (
                                <th key={col.key} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                                  {col.title || col.key}
                                  {col.required && <span className="text-red-400"> *</span>}
                                </th>
                              ))}
                              <th className="px-2 py-2 w-10" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {rows.length === 0 ? (
                              <tr>
                                <td colSpan={columns.length + 1} className="px-3 py-4 text-center text-slate-400">
                                  暂无明细，请点击下方「添加一行」
                                </td>
                              </tr>
                            ) : rows.map((row, rowIndex) => (
                              <tr key={rowIndex} data-testid={tid(`form-table-row-${field.key}-${rowIndex}`)}>
                                {columns.map(col => (
                                  <td key={col.key} className="px-2 py-2 align-top">
                                    {col.type === 'select' ? (
                                      <select
                                        data-testid={tid(`form-table-cell-${field.key}-${rowIndex}-${col.key}`)}
                                        className={`${inputClass} w-full min-w-[100px]`}
                                        value={row[col.key] ?? ''}
                                        onChange={e => updateCell(rowIndex, col.key, e.target.value)}
                                      >
                                        <option value="">请选择</option>
                                        {(col.options || []).map(option => (
                                          <option key={option} value={option}>{option}</option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
                                        data-testid={tid(`form-table-cell-${field.key}-${rowIndex}-${col.key}`)}
                                        className={`${inputClass} w-full min-w-[90px]`}
                                        placeholder={col.title || col.key}
                                        value={row[col.key] ?? ''}
                                        onChange={e => updateCell(rowIndex, col.key, e.target.value)}
                                      />
                                    )}
                                  </td>
                                ))}
                                <td className="px-2 py-2 align-top">
                                  <button
                                    type="button"
                                    data-testid={tid(`form-table-remove-${field.key}-${rowIndex}`)}
                                    onClick={() => updateRows(rows.filter((_, i) => i !== rowIndex))}
                                    title="删除行"
                                    className="p-1.5 rounded-lg text-red-400 hover:bg-red-50"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="border-t border-slate-100 p-2">
                          <button
                            type="button"
                            data-testid={tid(`form-table-add-${field.key}`)}
                            onClick={() => updateRows([...rows, {}])}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                          >
                            <Plus size={13} /> 添加一行
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {field.type === 'attachment' && (
                    <div>
                      {(fieldAttachments[field.key] || []).length > 0 && (
                        <div className="mb-2 space-y-1">
                          {(fieldAttachments[field.key] || []).map(att => (
                            <div key={att.id} className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                              <span className="text-slate-600 truncate max-w-[300px]">{att.file_name}</span>
                              <button
                                type="button"
                                onClick={() => setFieldAttachments(prev => ({
                                  ...prev,
                                  [field.key]: (prev[field.key] || []).filter(a => a.id !== att.id),
                                }))}
                                className="text-red-400 hover:text-red-600 ml-2 shrink-0"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {uploading && uploadFileName ? (
                        <div className="w-full">
                          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                            <span className="truncate max-w-[70%]">{uploadFileName}</span>
                            <span className="font-mono text-emerald-600 font-medium">{uploadProgress}%</span>
                          </div>
                          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                            <div
                              className="bg-emerald-500 h-2 rounded-full transition-all duration-300 ease-out"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed
                          text-xs font-medium cursor-pointer transition-all
                          border-slate-300 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50/30">
                          <Upload size={14} /> 上传附件
                          <input
                            type="file"
                            className="hidden"
                            onChange={e => onAttachmentUpload(e, field.key)}
                          />
                        </label>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

interface ApproverSelectionBlockProps {
  testIdPrefix: FormTestIdPrefix;
  needs: DynamicApproverNeed[];
  selections: Record<string, string>;
  onSelectionChange: (stepKey: string, value: string) => void;
  searchKeywords: Record<string, string>;
  onSearchKeywordChange: (stepKey: string, value: string) => void;
  roleMemberOptions: Record<string, OaUserOption[]>;
  oaUsers: OaUserOption[];
}

/** v20.20.0：动态审批人选择区（v20.21.0 供发起页与退回重提复用） */
function ApproverSelectionBlock({
  testIdPrefix,
  needs,
  selections,
  onSelectionChange,
  searchKeywords,
  onSearchKeywordChange,
  roleMemberOptions,
  oaUsers,
}: ApproverSelectionBlockProps) {
  const tid = (suffix: string) => `${testIdPrefix}-${suffix}`;
  return (
    <div
      data-testid={tid('approver-selection-block')}
      className="mb-5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4"
    >
      <h4 className="text-xs font-semibold text-slate-700 mb-3">审批人选择</h4>
      <div className="space-y-3">
        {needs.map((need) => {
          const options = need.kind === 'role'
            ? (roleMemberOptions[String(need.roleId)] || [])
            : oaUsers;
          const selectId = `${testIdPrefix}-approver-select-${need.stepIndex}`;
          // v20.23.0：approverSelections / 搜索关键词统一用 stepKey 作为 key
          const selectionKey = need.stepKey || String(need.stepIndex);
          const keyword = searchKeywords[selectionKey] || '';
          const selectedUserId = String(selections[selectionKey] || '');
          const filteredOptions = options.filter(
            (user) => matchesPersonKeyword(user, keyword) || String(user.id) === selectedUserId,
          );
          return (
            <div key={selectionKey} data-testid={tid(`approver-need-${need.stepIndex}`)}>
              <label htmlFor={selectId} className="block text-xs font-medium text-slate-600 mb-1.5">
                第 {need.stepIndex + 1} 步 · {need.stepName}
                {need.kind === 'role' && need.roleName ? (
                  <span className="text-slate-400">（角色：{need.roleName}）</span>
                ) : null}
              </label>
              <div className="relative max-w-md mb-1.5">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  data-testid={tid(`approver-search-${need.stepIndex}`)}
                  className={`${inputClass} w-full pl-8 py-1.5 text-xs`}
                  placeholder="搜索姓名 / 拼音全拼 / 首字母（如 zs）"
                  value={keyword}
                  onChange={(e) => onSearchKeywordChange(selectionKey, e.target.value)}
                />
              </div>
              <select
                id={selectId}
                data-testid={selectId}
                className={`${inputClass} w-full max-w-md`}
                value={selections[selectionKey] || ''}
                onChange={(e) => onSelectionChange(selectionKey, e.target.value)}
              >
                <option value="">{need.kind === 'role' ? '请选择角色成员' : '请选择审批人'}</option>
                {filteredOptions.map((user) => (
                  <option key={String(user.id)} value={String(user.id)}>
                    {user.name}{user.department ? `（${user.department}）` : ''}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function buildLegacySteps(item: OAApproval): ApprovalStep[] {
  const stepStatus = item.status === 'approved'
    ? 'approved'
    : item.status === 'rejected'
      ? 'rejected'
      : item.status === 'pending'
        ? 'pending'
        : 'cancelled';
  return [{
    id: -Math.abs(Number(item.id) || 1),
    request_id: item.id,
    step_index: 0,
    approver_id: item.current_approver_id || '',
    approver_name: item.currentApproverName || item.current_approver_id || '历史审批人',
    action: item.status === 'approved' ? 'approve' : item.status === 'rejected' ? 'reject' : null,
    acted_at: null,
    comment: null,
    status: stepStatus,
  }];
}

// ============================================================
// 组件
// ============================================================
export default function OAApproval() {
  const authUser = useAuthUser();
  // 列表
  const [tab, setTab] = useState<'mine' | 'pending' | 'cc'>('mine');
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [approvals, setApprovals] = useState<OAApproval[]>([]);
  const [pagination, setPagination] = useState<PaginationState>({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  // 发起审批（v20.17.1：页内流程卡片选择 → 表单视图，不再弹窗）
  const [createView, setCreateView] = useState<'closed' | 'cards' | 'form'>('closed');
  const [flowSearch, setFlowSearch] = useState('');
  const [createTitle, setCreateTitle] = useState('');
  const [createType, setCreateType] = useState('');
  const [createContent, setCreateContent] = useState('');
  const [creating, setCreating] = useState(false);

  // v20.17.0：审批模板选择 + 动态表单
  const [flowDefs, setFlowDefs] = useState<FlowDefLite[]>([]);
  const [flowsLoading, setFlowsLoading] = useState(false);
  const [selectedFlowId, setSelectedFlowId] = useState('');
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [fieldAttachments, setFieldAttachments] = useState<Record<string, OAAttachment[]>>({});

  // 修改重提弹窗
  const [resubmitItem, setResubmitItem] = useState<OAApproval | null>(null);
  const [resubmitTitle, setResubmitTitle] = useState('');
  const [resubmitContent, setResubmitContent] = useState('');
  const [resubmitting, setResubmitting] = useState(false);
  // v20.21.0：退回重提支持动态表单 + 动态审批人选择
  const [resubmitFlow, setResubmitFlow] = useState<FlowDefLite | null>(null);
  const [resubmitFormData, setResubmitFormData] = useState<Record<string, any>>({});
  const [resubmitFieldAttachments, setResubmitFieldAttachments] = useState<Record<string, OAAttachment[]>>({});
  const [resubmitApproverSelections, setResubmitApproverSelections] = useState<Record<string, string>>({});
  const [resubmitApproverSearchKeywords, setResubmitApproverSearchKeywords] = useState<Record<string, string>>({});
  const [resubmitUserFieldKeywords, setResubmitUserFieldKeywords] = useState<Record<string, string>>({});
  const [resubmitLoading, setResubmitLoading] = useState(false);

  // 附件上传（v16.0：前端直传 OSS，上传链路保持不变）
  const [attachments, setAttachments] = useState<OAAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFileName, setUploadFileName] = useState('');

  // 通过 / 驳回 / 退回修改 弹窗
  const [actionDialog, setActionDialog] = useState<{ mode: 'approve' | 'reject' | 'return'; item: OAApproval } | null>(null);
  const [actionComment, setActionComment] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);

  // 详情抽屉
  const [detailItem, setDetailItem] = useState<OAApproval | null>(null);
  const [detailData, setDetailData] = useState<ApprovalDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // 处理中（撤回/删除）
  const [processing, setProcessing] = useState(false);

  const selectedFlow = flowDefs.find((flow) => String(flow.id) === selectedFlowId) || null;
  const selectedSchema: FlowFormField[] = selectedFlow && Array.isArray(selectedFlow.form_schema)
    ? selectedFlow.form_schema
    : [];
  // v20.20.0：需要发起人选择的动态审批人步骤
  // v20.22.0：按当前 formData 乐观过滤条件步骤
  const dynamicApproverNeeds = getDynamicApproverNeeds(selectedFlow, formData);
  // v20.24.0：步骤执行预览（仅当流程含 conditions 或 branch 节点时显示/计算）
  const selectedFlowHasConditional = useMemo(
    () => flowHasConditionalSteps(selectedFlow),
    [selectedFlow],
  );
  const selectedPreviewSteps = useMemo(
    () => (selectedFlowHasConditional ? previewResolvedSteps(selectedFlow, formData) : []),
    [selectedFlow, selectedFlowHasConditional, formData],
  );

  // v20.21.0：重提弹窗对应的动态表单与动态审批人
  const resubmitSchema: FlowFormField[] = resubmitFlow && Array.isArray(resubmitFlow.form_schema)
    ? resubmitFlow.form_schema
    : [];
  const resubmitApproverNeeds = getDynamicApproverNeeds(resubmitFlow, resubmitFormData);
  const resubmitFlowHasConditional = useMemo(
    () => flowHasConditionalSteps(resubmitFlow),
    [resubmitFlow],
  );
  const resubmitPreviewSteps = useMemo(
    () => (resubmitFlowHasConditional ? previewResolvedSteps(resubmitFlow, resubmitFormData) : []),
    [resubmitFlow, resubmitFlowHasConditional, resubmitFormData],
  );

  // v20.18.0：按流程名模糊搜索 + 按 category 分组（与设计器列表一致的白名单顺序）
  const searchedFlows = flowSearch.trim()
    ? flowDefs.filter((flow) =>
        flow.name.toLowerCase().includes(flowSearch.trim().toLowerCase())
      )
    : flowDefs;
  const groupedFlows = FLOW_CATEGORY_ORDER
    .map((category) => ({
      groupKey: category,
      title: category,
      emoji: FLOW_CATEGORY_EMOJI[category] || '📁',
      flows: searchedFlows.filter((flow) => resolveFlowCategory(flow) === category),
    }))
    .filter((group) => group.flows.length > 0);

  // v20.18.0：user / department 字段选项数据
  const [oaUsers, setOaUsers] = useState<OaUserOption[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  // v20.20.0：动态审批人选择
  const [approverSelections, setApproverSelections] = useState<Record<string, string>>({});
  const [roleMemberOptions, setRoleMemberOptions] = useState<Record<string, OaUserOption[]>>({});
  // v20.20.1：本地拼音搜索关键词（user 字段 / self_select 审批人）
  const [userFieldKeywords, setUserFieldKeywords] = useState<Record<string, string>>({});
  const [approverSearchKeywords, setApproverSearchKeywords] = useState<Record<string, string>>({});

  /** v20.21.0：按流程所需加载 user/department/role 选项（发起页与重提弹窗共用） */
  const loadOptionsForFlow = useCallback(async (flow: FlowDefLite | null) => {
    const schema = flow && Array.isArray(flow.form_schema) ? flow.form_schema : [];
    // 选项加载不按条件过滤，避免表单值变化后缺少可选项
    const needs = getDynamicApproverNeeds(flow, null, true);
    const tasks: Promise<void>[] = [];

    const needsUserOptions = schema.some(field => field.type === 'user')
      || needs.some(need => need.kind === 'self_select');
    if (needsUserOptions) {
      tasks.push(
        fetch('/api/oa/users?limit=200')
          .then(resp => resp.json())
          .then(json => { if (json?.success && Array.isArray(json.data)) setOaUsers(json.data); })
          .catch(() => { /* ignore */ }),
      );
    }
    if (schema.some(field => field.type === 'department')) {
      tasks.push(
        fetch('/api/oa/departments')
          .then(resp => resp.json())
          .then(json => { if (json?.success && Array.isArray(json.data)) setDepartments(json.data); })
          .catch(() => { /* ignore */ }),
      );
    }
    const roleIds = [...new Set(
      needs
        .filter(need => need.kind === 'role' && need.roleId)
        .map(need => String(need.roleId)),
    )];
    for (const roleId of roleIds) {
      tasks.push(
        fetch(`/api/oa/approval-roles/${roleId}/members?forSelect=true`)
          .then(resp => resp.json())
          .then(json => {
            if (json?.success && Array.isArray(json.data)) {
              const options: OaUserOption[] = json.data.map((user: any) => ({
                id: Number(user.id ?? user.user_id),
                name: user.name || String(user.user_id || user.id || ''),
                department: user.department,
                position: user.position,
              }));
              setRoleMemberOptions(prev => ({ ...prev, [roleId]: options }));
            }
          })
          .catch(() => { /* ignore */ }),
      );
    }
    await Promise.all(tasks);
  }, []);

  useEffect(() => {
    if (createView !== 'form') return;
    void loadOptionsForFlow(selectedFlow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createView, selectedFlowId, flowDefs]);

  // ════════════════════════════════════════════════════════
  // 加载启用中的审批流模板（发起审批时选择）
  // ════════════════════════════════════════════════════════
  const loadFlowDefs = useCallback(async () => {
    setFlowsLoading(true);
    try {
      const resp = await fetch('/api/oa/approval-flows');
      const json = await resp.json();
      if (resp.ok && json.success && Array.isArray(json.data)) {
        const list = json.data as FlowDefLite[];
        setFlowDefs(list);
        return list;
      }
    } catch {
      // 模板加载失败时保留旧版表单可用
    } finally {
      setFlowsLoading(false);
    }
    return [] as FlowDefLite[];
  }, []);

  useEffect(() => {
    const pendingLaunchFlowId = sessionStorage.getItem('oa_launch_flow_id');
    if (!pendingLaunchFlowId) return;
    sessionStorage.removeItem('oa_launch_flow_id');
    void loadFlowDefs().then((list) => {
      const flow = list.find((item) => String(item.id) === pendingLaunchFlowId);
      if (!flow) {
        toast.error('未找到指定审批模板，请手动选择');
        return;
      }
      const schema = Array.isArray(flow.form_schema) ? flow.form_schema : [];
      setCreateTitle('');
      setCreateType('');
      setCreateContent('');
      setAttachments([]);
      setFormData(buildInitialFormData(schema));
      setFieldAttachments({});
      setFlowSearch('');
      setApproverSelections({});
      setRoleMemberOptions({});
      setUserFieldKeywords({});
      setApproverSearchKeywords({});
      setSelectedFlowId(String(flow.id));
      if (schema.length === 0) {
        setCreateType(BUSINESS_TO_TYPE_LABEL[flow.business_type] || flow.business_type);
      }
      setCreateView('form');
    });
  }, [loadFlowDefs]);

  // ════════════════════════════════════════════════════════
  // 加载列表：新引擎 API；若引擎 SQL 尚未初始化则回退旧接口
  // ════════════════════════════════════════════════════════
  const loadLegacyFallback = useCallback(async () => {
    if (tab === 'cc') {
      setApprovals([]);
      return;
    }
    try {
      const resp = await fetch(`/api/oa/approvals?tab=${tab}`);
      const json = await resp.json();
      if (resp.ok && json.success) {
        const items: OAApproval[] = (json.data || []).map((row: any) => ({
          ...row,
          source: 'legacy',
          title: row.title || '',
          type: row.type || '',
          content: row.content || '',
          attachments: row.oa_attachments || [],
          totalSteps: 1,
        }));
        setApprovals(items);
        setPagination({ page: 1, limit, total: items.length, totalPages: 1 });
      } else {
        setApprovals([]);
      }
    } catch {
      setApprovals([]);
    }
  }, [tab, limit]);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch(`/api/oa/approval-requests?tab=${tab}&page=${page}&limit=${limit}`);
      const json = await resp.json();
      if (resp.ok && json.success) {
        setApprovals(json.data || []);
        setPagination(json.pagination || {
          page,
          limit,
          total: (json.data || []).length,
          totalPages: 1,
        });
      } else if (json.code === 'ENGINE_NOT_INITIALIZED') {
        await loadLegacyFallback();
      } else {
        toast.error('加载失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('网络错误: ' + (err.message || '无法连接服务器'));
    } finally {
      setLoading(false);
    }
  }, [tab, page, limit, loadLegacyFallback]);

  useEffect(() => { loadApprovals(); }, [loadApprovals]);

  // WebSocket：接收审批抄送事件后刷新列表
  useEffect(() => {
    let socket: WebSocket | null = null;
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'approval_cc' || String(msg.type || '').startsWith('approval_')) {
            loadApprovals();
          }
        } catch {
          // ignore non-json messages
        }
      };
    } catch {
      // WebSocket 不可用时不影响主流程
    }
    return () => {
      try { socket?.close(); } catch { /* ignore */ }
    };
  }, [loadApprovals]);

  // ════════════════════════════════════════════════════════
  // v16.3: 前端直传 OSS — STS 凭证 + 分片上传 + 进度条（保持不变）
  // v20.17.0：支持动态表单 attachment 字段指定 targetFieldKey
  // v20.21.0：支持发起页与退回重提弹窗分别写入各自的字段附件状态
  // ════════════════════════════════════════════════════════
  const handleAttachmentUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetFieldKey?: string,
    context: 'create' | 'resubmit' = 'create',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setUploadProgress(0);
    setUploadFileName(file.name);
    const inputEl = e.target;

    try {
      const tokenResp = await fetch('/api/oa/oss-token');
      const tokenJson = await tokenResp.json();
      if (!tokenJson.success) {
        toast.error('获取上传凭证失败: ' + (tokenJson.error || '未知错误'));
        return;
      }
      const { credentials, region, bucket } = tokenJson;

      const OSS = (await import('ali-oss')).default;
      const client = new OSS({
        region,
        accessKeyId: credentials.accessKeyId,
        accessKeySecret: credentials.accessKeySecret,
        stsToken: credentials.securityToken,
        bucket,
        secure: true,
      });

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const ossKey = `oa_attachments/${year}/${month}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${file.name}`;

      const startTime = Date.now();
      await client.multipartUpload(ossKey, file, {
        progress: (p: number) => {
          setUploadProgress(Math.floor(p * 100));
        },
      });
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      const saveResp = await fetch('/api/oa/attachments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          file_name: file.name,
          oss_key: ossKey,
          file_size: file.size,
        }),
      });
      const saveJson = await saveResp.json();
      if (saveJson.success) {
        if (targetFieldKey) {
          if (context === 'resubmit') {
            setResubmitFieldAttachments(prev => ({
              ...prev,
              [targetFieldKey]: [...(prev[targetFieldKey] || []), saveJson.data],
            }));
          } else {
            setFieldAttachments(prev => ({
              ...prev,
              [targetFieldKey]: [...(prev[targetFieldKey] || []), saveJson.data],
            }));
          }
        } else {
          setAttachments(prev => [...prev, saveJson.data]);
        }
        toast.success('附件上传成功 (' + formatSize(file.size) + ', 耗时 ' + elapsed + 's)');
      } else {
        toast.error('文件已上传但记录失败: ' + (saveJson.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('上传失败: ' + (err.message || '网络错误'));
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadFileName('');
      if (inputEl) inputEl.value = '';
    }
  };

  // ════════════════════════════════════════════════════════
  // 附件下载
  // ════════════════════════════════════════════════════════
  const handleDownload = async (attachment: OAAttachment) => {
    try {
      const resp = await fetch(`/api/oa/attachments/${attachment.id}/download`);
      const json = await resp.json();
      if (json.success && json.signedUrl) {
        const a = document.createElement('a');
        a.href = json.signedUrl;
        a.download = attachment.file_name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        toast.error('下载失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('下载异常: ' + (err.message || '无法连接服务器'));
    }
  };

  // ════════════════════════════════════════════════════════
  // 发起审批（新引擎，v20.17.0 支持模板选择 + 动态表单）
  // ════════════════════════════════════════════════════════
  const resetCreateFormState = () => {
    setCreateTitle('');
    setCreateType('');
    setCreateContent('');
    setAttachments([]);
    setSelectedFlowId('');
    setFlowSearch('');
    setFormData({});
    setFieldAttachments({});
    setApproverSelections({});
    setRoleMemberOptions({});
    setUserFieldKeywords({});
    setApproverSearchKeywords({});
  };

  /** 进入「流程选择」卡片视图 */
  const openCreateModal = () => {
    resetCreateFormState();
    setCreateView('cards');
    void loadFlowDefs();
  };

  const closeCreateView = () => {
    setCreateView('closed');
    resetCreateFormState();
  };

  const handleSelectFlow = (flowIdValue: string) => {
    setSelectedFlowId(flowIdValue);
    setCreateTitle('');
    setCreateType('');
    setCreateContent('');
    setFieldAttachments({});
    setAttachments([]);
    setApproverSelections({});
    setRoleMemberOptions({});
    setUserFieldKeywords({});
    setApproverSearchKeywords({});
    const flow = flowDefs.find((item) => String(item.id) === flowIdValue);
    if (!flow) {
      setFormData({});
      return;
    }
    const schema = Array.isArray(flow.form_schema) ? flow.form_schema : [];
    setFormData(buildInitialFormData(schema));
    if (schema.length === 0) {
      const mappedType = BUSINESS_TO_TYPE_LABEL[flow.business_type];
      if (mappedType) setCreateType(mappedType);
      else if (flow.business_type.startsWith('custom_')) setCreateType(flow.business_type);
    }
  };

  /** 点击流程卡片：直接进入该流程的表单视图（页内切换，不弹窗） */
  const handlePickFlowCard = (flow: FlowDefLite) => {
    handleSelectFlow(String(flow.id));
    setCreateView('form');
  };

  /** 旧版快速发起（不使用模板） */
  const handlePickLegacyQuick = () => {
    handleSelectFlow('');
    setCreateView('form');
  };

  const validateDynamicForm = (): string[] => (
    validateDynamicFormFields(selectedSchema, formData, fieldAttachments)
  );

  const handleCreate = async () => {
    if (uploading) {
      toast.error('请等待附件上传完成后再提交');
      return;
    }

    const usingDynamicForm = Boolean(selectedFlow && selectedSchema.length > 0);

    // v20.20.0：动态审批人选择校验（v20.23.0 用 stepKey 作为 key）
    if (dynamicApproverNeeds.length > 0) {
      const missingNeed = dynamicApproverNeeds.find(
        need => !String(approverSelections[need.stepKey] || '').trim(),
      );
      if (missingNeed) {
        toast.error(`请选择第 ${missingNeed.stepIndex + 1} 步审批人：${missingNeed.stepName}`);
        return;
      }
    }

    if (usingDynamicForm) {
      const missing = validateDynamicForm();
      if (missing.length > 0) {
        toast.error(`缺少必填字段：${missing.join('、')}`);
        return;
      }
    } else {
      if (!createTitle.trim()) { toast.error('请填写审批标题'); return; }
      if (!createType) { toast.error('请选择审批类型'); return; }
    }

    setCreating(true);
    try {
      let requestBody: Record<string, any>;
      if (usingDynamicForm && selectedFlow) {
        const submission = buildDynamicFormSubmission(selectedSchema, formData, fieldAttachments);
        requestBody = {
          flow_id: selectedFlow.id,
          business_type: selectedFlow.business_type,
          title: submission.derivedTitle || selectedFlow.name,
          content: '',
          form_data: submission.formData,
          attachmentIds: submission.attachmentIds,
        };
      } else {
        requestBody = {
          title: createTitle.trim(),
          type: createType,
          content: createContent.trim(),
          attachmentIds: attachments.map(a => a.id),
        };
        if (selectedFlow) requestBody.flow_id = selectedFlow.id;
      }

      if (dynamicApproverNeeds.length > 0) {
        // v20.23.0：approverSelections 的 key 使用 stepKey（老模板无 key 时为展开索引）
        requestBody.approverSelections = Object.fromEntries(
          dynamicApproverNeeds.map(need => [
            need.stepKey,
            String(approverSelections[need.stepKey] || '').trim(),
          ]),
        );
      }

      const resp = await fetch('/api/oa/approval-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success('审批已提交');
        setCreateView('closed');
        resetCreateFormState();
        setTab('mine');
        setPage(1);
        loadApprovals();
      } else {
        toast.error('提交失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('提交异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setCreating(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 修改重提（v20.21.0：支持动态表单 + 动态审批人重新解析）
  // ════════════════════════════════════════════════════════
  const resetResubmitState = () => {
    setResubmitItem(null);
    setResubmitFlow(null);
    setResubmitTitle('');
    setResubmitContent('');
    setResubmitFormData({});
    setResubmitFieldAttachments({});
    setResubmitApproverSelections({});
    setResubmitApproverSearchKeywords({});
    setResubmitUserFieldKeywords({});
    setResubmitLoading(false);
    setAttachments([]);
  };

  const closeResubmitModal = () => {
    resetResubmitState();
  };

  const openResubmitModal = async (item: OAApproval) => {
    const payload: Record<string, any> = isRecord(item.payload) ? item.payload : {};
    setResubmitItem(item);
    setResubmitTitle(String(payload.title || item.title || ''));
    setResubmitContent(String(payload.content ?? item.content ?? ''));
    setAttachments(
      Array.isArray(item.attachments)
        ? item.attachments
        : Array.isArray(payload.attachments)
          ? payload.attachments as OAAttachment[]
          : [],
    );
    setResubmitFlow(null);
    setResubmitFormData({});
    setResubmitFieldAttachments({});
    setResubmitApproverSelections({});
    setResubmitApproverSearchKeywords({});
    setResubmitUserFieldKeywords({});
    setResubmitLoading(true);

    try {
      const rawFlowId = item.flow_id ?? payload.flow_id;
      const flowId = rawFlowId !== undefined && rawFlowId !== null && String(rawFlowId).trim() !== ''
        ? String(rawFlowId).trim()
        : '';
      let flow: FlowDefLite | null = null;

      if (flowId) {
        let list = flowDefs;
        if (list.length === 0) {
          list = await loadFlowDefs();
        }
        flow = list.find((candidate) => String(candidate.id) === flowId) || null;
        if (!flow) {
          try {
            const resp = await fetch(`/api/oa/approval-flow-defs/${flowId}`);
            const json = await resp.json();
            if (resp.ok && json.success && json.data) {
              flow = json.data as FlowDefLite;
            }
          } catch {
            // 模板详情加载失败时走 payload 快照兜底
          }
        }
      }

      if (!flow && (Array.isArray(payload.form_schema) || Array.isArray(payload.resolved_steps))) {
        flow = {
          id: Number(flowId) || 0,
          name: String(payload.flow_name || item.title || ''),
          business_type: String(item.business_type || 'other'),
          steps: [],
          form_schema: Array.isArray(payload.form_schema)
            ? payload.form_schema as FlowFormField[]
            : [],
        };
      }

      setResubmitFlow(flow);

      const schema = flow && Array.isArray(flow.form_schema) ? flow.form_schema : [];
      let initializedFormData: Record<string, any> = isRecord(payload.form_data) ? payload.form_data : {};
      if (schema.length > 0) {
        const saved = isRecord(payload.form_data) ? payload.form_data : {};
        const payloadAttachments: OAAttachment[] = Array.isArray(payload.attachments)
          ? payload.attachments as OAAttachment[]
          : [];
        const nextData: Record<string, any> = buildInitialFormData(schema);
        const nextFieldAttachments: Record<string, OAAttachment[]> = {};
        for (const field of schema) {
          if (field.type === 'description') continue;
          if (Object.prototype.hasOwnProperty.call(saved, field.key)) {
            nextData[field.key] = cloneFormValue(saved[field.key]);
          }
          if (field.type === 'attachment') {
            const rawIds = saved[field.key];
            const ids = (Array.isArray(rawIds) ? rawIds : rawIds !== undefined && rawIds !== null ? [rawIds] : [])
              .map(Number)
              .filter((id) => Number.isInteger(id) && id > 0);
            nextData[field.key] = ids;
            nextFieldAttachments[field.key] = ids
              .map((id) => payloadAttachments.find((att) => Number(att.id) === id))
              .filter((att): att is OAAttachment => Boolean(att));
          }
        }
        initializedFormData = nextData;
        setResubmitFormData(nextData);
        setResubmitFieldAttachments(nextFieldAttachments);
      }

      // v20.22.0：按重提表单值过滤当前需要选择的动态审批人步骤
      // v20.23.0：支持分支节点展开 + 按 stepKey 回填（老模板回退索引位置）
      const needs = getDynamicApproverNeeds(flow, initializedFormData);
      if (needs.length > 0) {
        const resolved = Array.isArray(payload.resolved_steps) ? payload.resolved_steps : [];
        const selections: Record<string, string> = {};
        for (const need of needs) {
          const matchedByKey = resolved.find(
            (candidate: any) => isRecord(candidate) && String(candidate.key ?? '').trim() === need.stepKey,
          );
          const resolvedStep = isRecord(matchedByKey)
            ? matchedByKey
            : (isRecord(resolved[need.stepIndex]) ? resolved[need.stepIndex] : null);
          const approverObj = isRecord(resolvedStep?.approver) ? resolvedStep.approver : null;
          const rawUserId = approverObj?.id
            ?? resolvedStep?.approver_id
            ?? (typeof resolvedStep?.approver === 'string' ? resolvedStep.approver : '');
          if (rawUserId !== undefined && rawUserId !== null && String(rawUserId).trim() !== '') {
            selections[need.stepKey] = String(rawUserId).trim();
          }
        }
        setResubmitApproverSelections(selections);
      }

      void loadOptionsForFlow(flow);
    } finally {
      setResubmitLoading(false);
    }
  };

  const handleResubmit = async () => {
    if (!resubmitItem) return;
    if (uploading) {
      toast.error('请等待附件上传完成后再提交');
      return;
    }

    const usingDynamicForm = Boolean(resubmitFlow && resubmitSchema.length > 0);

    if (resubmitApproverNeeds.length > 0) {
      const missingNeed = resubmitApproverNeeds.find(
        need => !String(resubmitApproverSelections[need.stepKey] || '').trim(),
      );
      if (missingNeed) {
        toast.error(`请选择第 ${missingNeed.stepIndex + 1} 步审批人：${missingNeed.stepName}`);
        return;
      }
    }

    if (usingDynamicForm) {
      const missing = validateDynamicFormFields(resubmitSchema, resubmitFormData, resubmitFieldAttachments);
      if (missing.length > 0) {
        toast.error(`缺少必填字段：${missing.join('、')}`);
        return;
      }
    } else if (!resubmitTitle.trim()) {
      toast.error('请填写审批标题');
      return;
    }

    setResubmitting(true);
    try {
      let requestBody: Record<string, any>;
      if (usingDynamicForm && resubmitFlow) {
        const submission = buildDynamicFormSubmission(
          resubmitSchema,
          resubmitFormData,
          resubmitFieldAttachments,
        );
        requestBody = {
          flow_id: resubmitFlow.id,
          business_type: resubmitFlow.business_type || resubmitItem.business_type,
          title: submission.derivedTitle || resubmitFlow.name || resubmitItem.title,
          form_data: submission.formData,
          attachmentIds: submission.attachmentIds,
        };
      } else {
        requestBody = {
          title: resubmitTitle.trim(),
          content: resubmitContent.trim(),
          attachmentIds: attachments.map(a => a.id),
        };
        if (resubmitFlow) {
          requestBody.flow_id = resubmitFlow.id;
          requestBody.business_type = resubmitFlow.business_type;
        }
      }

      if (resubmitApproverNeeds.length > 0) {
        // v20.23.0：重提时同样以 stepKey 作为 approverSelections key
        requestBody.approverSelections = Object.fromEntries(
          resubmitApproverNeeds.map(need => [
            need.stepKey,
            String(resubmitApproverSelections[need.stepKey] || '').trim(),
          ]),
        );
      }

      const resp = await fetch(`/api/oa/approval-requests/${resubmitItem.id}/resubmit`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.data?.message || '已重新提交');
        closeResubmitModal();
        loadApprovals();
      } else {
        toast.error('重提失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('重提异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setResubmitting(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 通过 / 驳回 / 退回修改（弹窗确认）
  // ════════════════════════════════════════════════════════
  const openActionDialog = (mode: 'approve' | 'reject' | 'return', item: OAApproval) => {
    setActionComment('');
    setActionDialog({ mode, item });
  };

  const submitAction = async () => {
    if (!actionDialog) return;
    const { mode, item } = actionDialog;
    const comment = actionComment.trim();
    const isLegacy = item.source === 'legacy';
    const requiresReason = mode !== 'approve' && !isLegacy;
    if (requiresReason && !comment) {
      toast.error(mode === 'reject' ? '驳回必须填写原因' : '退回修改必须填写原因');
      return;
    }

    setActionSubmitting(true);
    try {
      let resp: Response;
      if (isLegacy) {
        const legacyPath = mode === 'approve' ? 'approve' : 'reject';
        resp = await fetch(`/api/oa/approvals/${item.id}/${legacyPath}`, { method: 'PUT' });
      } else {
        resp = await fetch(`/api/oa/approval-requests/${item.id}/${mode}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ comment, reason: comment }),
        });
      }
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.data?.message || (mode === 'approve' ? '已通过' : mode === 'reject' ? '已驳回' : '已退回修改'));
        setActionDialog(null);
        setActionComment('');
        loadApprovals();
      } else {
        toast.error('操作失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('操作异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setActionSubmitting(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 撤回（新引擎）/ 删除（旧版接口）
  // ════════════════════════════════════════════════════════
  const handleCancel = async (item: OAApproval) => {
    if (processing) return;
    if (!window.confirm('确定要撤回该审批吗？撤回后不可恢复。')) return;
    setProcessing(true);
    try {
      const resp = await fetch(`/api/oa/approval-requests/${item.id}/cancel`, { method: 'POST' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.data?.message || '审批已撤回');
        loadApprovals();
      } else {
        toast.error('撤回失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('撤回异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteLegacy = async (item: OAApproval) => {
    if (processing) return;
    if (!window.confirm('确定要删除该历史审批记录吗？该操作不可逆。')) return;
    setProcessing(true);
    try {
      const resp = await fetch(`/api/oa/approvals/${item.id}`, { method: 'DELETE' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success('审批记录已删除');
        loadApprovals();
      } else {
        toast.error('删除失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('删除异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setProcessing(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 抄送已读
  // ════════════════════════════════════════════════════════
  const markCcRead = async (item: OAApproval) => {
    if (!item.ccId || item.ccReadAt) return;
    try {
      const resp = await fetch(`/api/oa/approval-requests/${item.id}/cc/${item.ccId}/read`, { method: 'POST' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        setApprovals(prev => prev.map(a => (
          a.id === item.id && a.source === item.source
            ? { ...a, ccReadAt: json.data?.read_at || new Date().toISOString() }
            : a
        )));
        if (detailItem && detailItem.id === item.id && detailItem.source === item.source) {
          setDetailItem(prev => (prev ? { ...prev, ccReadAt: json.data?.read_at || new Date().toISOString() } : prev));
        }
      }
    } catch {
      // ignore
    }
  };

  // ════════════════════════════════════════════════════════
  // 审批详情抽屉
  // ════════════════════════════════════════════════════════
  const openDetail = async (item: OAApproval) => {
    setDetailItem(item);
    setDetailData(null);
    setDetailLoading(true);
    try {
      if (item.source === 'legacy') {
        setDetailData({
          request: item,
          steps: buildLegacySteps(item),
          cc: [],
        });
      } else {
        const resp = await fetch(`/api/oa/approval-requests/${item.id}`);
        const json = await resp.json();
        if (!resp.ok || !json.success) {
          throw new Error(json.error || '加载详情失败');
        }
        setDetailData(json.data);
        if (tab === 'cc' && item.ccId && !item.ccReadAt) {
          await markCcRead(item);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || '加载审批详情失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setDetailItem(null);
    setDetailData(null);
    setDetailLoading(false);
  };

  const currentPage = pagination.page || page;
  const totalPages = pagination.totalPages || 1;

  // ============================================================
  // 渲染
  // ============================================================
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {/* ── 标题 ── */}
      <div className="px-4 md:px-6 py-4 md:py-5 border-b border-slate-200 bg-white">
        <div className="flex items-center gap-3">
          <div className="size-9 rounded-xl bg-emerald-50 flex items-center justify-center">
            <ClipboardList size={20} className="text-emerald-600" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">📋 OA 审批</h1>
            <p className="text-xs text-slate-500 mt-0.5">通用审批流引擎 · 多级审批 · 附件存阿里云 OSS</p>
          </div>
          <div className="ml-auto">
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 font-mono font-medium border border-emerald-100">v20.31.2</span>
          </div>
        </div>
      </div>

      <div className="px-4 md:px-6 py-5 max-w-[1200px]">
        {/* Tab + 发起按钮 */}
        <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
          <div className="flex items-center gap-1 bg-white rounded-xl border border-slate-200 p-1">
            <button
              data-testid="oa-tab-mine"
              onClick={() => { setTab('mine'); setPage(1); setCreateView('closed'); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                tab === 'mine' ? 'bg-emerald-50 text-emerald-700' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <FileText size={15} />
              我发起的
            </button>
            <button
              data-testid="oa-tab-pending"
              onClick={() => { setTab('pending'); setPage(1); setCreateView('closed'); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                tab === 'pending' ? 'bg-amber-50 text-amber-700' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Clock size={15} />
              待我审批
              {tab === 'pending' && approvals.filter(a => a.status === 'pending').length > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-200 text-amber-800 font-bold">
                  {approvals.filter(a => a.status === 'pending').length}
                </span>
              )}
            </button>
            <button
              data-testid="oa-tab-cc"
              onClick={() => { setTab('cc'); setPage(1); setCreateView('closed'); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                tab === 'cc' ? 'bg-sky-50 text-sky-700' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Bell size={15} />
              抄送我的
              {tab === 'cc' && approvals.filter(a => !a.ccReadAt).length > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-200 text-sky-800 font-bold">
                  {approvals.filter(a => !a.ccReadAt).length}
                </span>
              )}
            </button>
          </div>

          <button
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-medium
                       hover:bg-emerald-500 transition-all flex items-center gap-2 shadow-sm shadow-emerald-200"
          >
            <Plus size={16} />
            发起审批
          </button>
        </div>

        {/* v20.17.1：流程选择卡片网格（点击卡片直接进入动态表单，不再弹窗） */}
        {createView === 'cards' && (
          <div
            data-testid="oa-flow-picker"
            className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 md:p-6"
          >
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Send size={16} className="text-emerald-600" />
                  选择审批流程
                </h2>
                <p className="text-xs text-slate-500 mt-1">点击流程卡片，直接进入对应表单发起审批</p>
              </div>
              <button
                type="button"
                onClick={closeCreateView}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors"
              >
                <ChevronLeft size={14} />
                返回列表
              </button>
            </div>

            {/* 流程名模糊搜索 */}
            <div className="relative max-w-md mb-5">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                data-testid="oa-flow-search"
                value={flowSearch}
                onChange={e => setFlowSearch(e.target.value)}
                placeholder="搜索流程名称…"
                className={`${inputClass} w-full pl-9`}
              />
            </div>

            {flowsLoading ? (
              <div className="flex items-center justify-center py-16 text-slate-400 gap-2 text-sm">
                <Loader2 size={20} className="animate-spin" />
                正在加载审批流程…
              </div>
            ) : (
              <>
                {groupedFlows.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
                    <ClipboardList size={36} className="text-slate-200" />
                    <p className="text-sm">
                      {flowSearch.trim() ? '未找到匹配的审批流程' : '暂无启用中的审批流程'}
                    </p>
                  </div>
                )}
                {groupedFlows.map(group => (
                  <section
                    key={group.groupKey}
                    data-testid={`oa-flow-group-${group.groupKey}`}
                    className="mb-5 last:mb-2"
                  >
                    <h3 className="text-xs font-medium text-slate-400 mb-2.5 px-0.5 flex items-center gap-1.5">
                      <span>{group.emoji}</span>
                      <span>{group.title}</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {group.flows.map(flow => {
                        const isEmptySchema = !Array.isArray(flow.form_schema) || flow.form_schema.length === 0;
                        return (
                          <button
                            key={flow.id}
                            type="button"
                            data-testid={`oa-flow-card-${flow.id}`}
                            onClick={() => handlePickFlowCard(flow)}
                            className="group text-left p-4 rounded-xl border border-slate-200 bg-white
                                       hover:border-emerald-300 hover:shadow-md hover:bg-emerald-50/20
                                       transition-all flex items-start gap-3"
                          >
                            <div className="size-10 shrink-0 rounded-xl bg-slate-50 group-hover:bg-emerald-50 flex items-center justify-center text-xl">
                              {FLOW_CATEGORY_EMOJI[resolveFlowCategory(flow)] || '📁'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-slate-800 truncate">{flow.name}</span>
                                {isEmptySchema && (
                                  <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                                    旧版表单
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 mt-1 truncate">
                                {flow.description || '暂无流程说明'}
                              </p>
                              <p className="text-[11px] text-slate-400 mt-1.5">
                                {flowStepSummary(flow)}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}

                {/* 旧版快速发起入口（不使用模板） */}
                <button
                  type="button"
                  data-testid="oa-flow-card-legacy-quick"
                  onClick={handlePickLegacyQuick}
                  className="w-full mt-2 text-left p-4 rounded-xl border border-dashed border-slate-300
                             hover:border-emerald-300 hover:bg-emerald-50/20 transition-all flex items-center gap-3"
                >
                  <div className="size-10 shrink-0 rounded-xl bg-slate-50 flex items-center justify-center text-xl">📝</div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-700">旧版快速发起</div>
                    <p className="text-xs text-slate-400 mt-1">不使用审批流模板，直接填写标题 / 类型 / 说明 / 附件</p>
                  </div>
                </button>
              </>
            )}
          </div>
        )}

        {/* 审批列表 */}
        {createView === 'closed' && (
          <>
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={32} className="animate-spin text-slate-300" />
            </div>
          ) : approvals.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-400 gap-3">
              <ClipboardList size={48} className="text-slate-200" />
              <p className="text-sm">
                {tab === 'mine' ? '你还没有发起过审批' : tab === 'pending' ? '没有待审批的事项' : '暂无抄送给你的审批'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {approvals.map(item => {
                const itemAttachments = item.attachments || item.oa_attachments || [];
                const isLegacy = item.source === 'legacy';
                const rowKey = `${item.source || 'engine'}-${item.id}`;
                return (
                  <div key={rowKey} data-testid={`oa-item-${rowKey}`} className="p-5 hover:bg-slate-50/50 transition-colors">
                    <div className="flex items-start justify-between gap-4">
                      {/* 左侧信息 */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openDetail(item)}
                            className="text-sm font-semibold text-slate-800 hover:text-emerald-700 text-left"
                          >
                            {item.title}
                          </button>
                          {isLegacy && (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
                              旧版
                            </span>
                          )}
                          <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                            {item.type}
                          </span>
                          {statusBadge(item.status)}
                          {tab === 'cc' && item.ccId && (
                            item.ccReadAt
                              ? <span className="text-[11px] text-slate-400">已读</span>
                              : <span className="text-[11px] text-sky-600 font-medium">未读</span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-400 mt-1.5 flex-wrap">
                          <span className="flex items-center gap-1">
                            <UserCheck size={12} />
                            {item.applicant_name || item.applicant_id}
                          </span>
                          <span>{formatTime(item.created_at)}</span>
                          {item.current_approver_id && item.status === 'pending' && (
                            <span className="text-amber-600">
                              当前审批人：{item.currentApproverName || item.currentApprover?.name || item.current_approver_id}
                            </span>
                          )}
                          {typeof item.totalSteps === 'number' && item.totalSteps > 0 && !isLegacy && (
                            <span>第 {(item.current_step_index ?? 0) + 1} / {item.totalSteps} 级</span>
                          )}
                        </div>

                        {item.content && (
                          <p className="text-xs text-slate-500 mt-2 bg-slate-50 rounded-lg p-2.5 border border-slate-100 whitespace-pre-wrap">
                            {item.content}
                          </p>
                        )}

                        {item.reject_reason && (
                          <p className="text-xs text-orange-700 mt-2 bg-orange-50 rounded-lg p-2.5 border border-orange-100">
                            {item.status === 'rejected' ? '驳回原因' : '退回原因'}：{item.reject_reason}
                          </p>
                        )}

                        {itemAttachments.length > 0 && (
                          <div className="mt-2 flex items-center gap-2 flex-wrap">
                            {itemAttachments.map(att => (
                              <button
                                key={att.id}
                                onClick={() => handleDownload(att)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs
                                           bg-blue-50 text-blue-600 border border-blue-100
                                           hover:bg-blue-100 transition-colors"
                                title={`下载 ${att.file_name}`}
                              >
                                <File size={12} />
                                <span className="max-w-[120px] truncate">{att.file_name}</span>
                                <Download size={12} />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 右侧操作按钮 */}
                      <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => openDetail(item)}
                          className="px-3 py-1.5 rounded-lg bg-slate-50 text-slate-600 text-xs font-medium hover:bg-slate-100 border border-slate-200 transition-colors"
                        >
                          详情
                        </button>

                        {/* 待我审批：通过 / 驳回 / 退回修改 */}
                        {tab === 'pending' && item.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openActionDialog('approve', item)}
                              disabled={processing}
                              className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-600 text-xs font-medium
                                         hover:bg-emerald-100 border border-emerald-200 transition-colors
                                         flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <CheckCircle size={13} />
                              通过
                            </button>
                            <button
                              type="button"
                              onClick={() => openActionDialog('reject', item)}
                              disabled={processing}
                              className="px-3 py-1.5 rounded-lg bg-red-50 text-red-500 text-xs font-medium
                                         hover:bg-red-100 border border-red-200 transition-colors
                                         flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <Ban size={13} />
                              驳回
                            </button>
                            {!isLegacy && (
                              <button
                                type="button"
                                onClick={() => openActionDialog('return', item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-orange-50 text-orange-600 text-xs font-medium
                                           hover:bg-orange-100 border border-orange-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Undo2 size={13} />
                                退回修改
                              </button>
                            )}
                          </>
                        )}

                        {/* 我发起的 */}
                        {tab === 'mine' && (
                          <>
                            {isLegacy ? (
                              <button
                                type="button"
                                onClick={() => handleDeleteLegacy(item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-red-50 text-red-500 text-xs font-medium
                                           hover:bg-red-100 border border-red-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Trash2 size={13} />
                                删除
                              </button>
                            ) : item.status === 'pending' ? (
                              <button
                                type="button"
                                data-testid="oa-action-cancel"
                                onClick={() => handleCancel(item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-slate-50 text-slate-600 text-xs font-medium
                                           hover:bg-slate-100 border border-slate-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Undo2 size={13} />
                                撤回
                              </button>
                            ) : item.status === 'returned' ? (
                              <button
                                type="button"
                                data-testid="oa-action-resubmit"
                                onClick={() => openResubmitModal(item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-orange-50 text-orange-600 text-xs font-medium
                                           hover:bg-orange-100 border border-orange-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <RotateCcw size={13} />
                                修改重提
                              </button>
                            ) : null}
                          </>
                        )}

                        {/* 抄送我的 */}
                        {tab === 'cc' && item.ccId && !item.ccReadAt && (
                          <button
                            type="button"
                            onClick={() => markCcRead(item)}
                            className="px-3 py-1.5 rounded-lg bg-sky-50 text-sky-600 text-xs font-medium
                                       hover:bg-sky-100 border border-sky-200 transition-colors"
                          >
                            标记已读
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 分页 */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 mt-4 text-xs text-slate-500">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
            >
              <ChevronLeft size={14} /> 上一页
            </button>
            <span>第 {currentPage} / {totalPages} 页（共 {pagination.total} 条）</span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
            >
              下一页 <ChevronRight size={14} />
            </button>
          </div>
        )}
          </>
        )}
      </div>

      {/* ════════════════════════════════════════════════════════ */}
      {/* 发起审批表单视图（v20.17.1：页内视图，非弹窗） */}
      {/* ════════════════════════════════════════════════════════ */}
      {createView === 'form' && (
        <div className="px-4 md:px-6 pb-6 max-w-[1200px]">
          <div
            data-testid="oa-create-form-view"
            className="bg-white rounded-2xl border border-slate-200 shadow-sm max-w-5xl p-6"
          >
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-10 shrink-0 rounded-xl bg-emerald-50 flex items-center justify-center text-xl">
                  {selectedFlow ? (FLOW_CATEGORY_EMOJI[resolveFlowCategory(selectedFlow)] || '📁') : '📝'}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <span className="truncate">{selectedFlow ? selectedFlow.name : '快速发起审批'}</span>
                    {selectedFlow && (
                      <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                        {resolveFlowCategory(selectedFlow)}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {selectedFlow
                      ? (selectedFlow.description || flowStepSummary(selectedFlow))
                      : '旧版默认表单（标题 / 类型 / 说明 / 附件）'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="oa-create-back"
                  onClick={() => setCreateView('cards')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors"
                >
                  <ChevronLeft size={14} />
                  重选流程
                </button>
                <button
                  type="button"
                  onClick={closeCreateView}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                  aria-label="关闭发起审批"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {selectedFlow && selectedSchema.length === 0 && (
              <p className="mb-4 text-[11px] text-amber-600 rounded-lg bg-amber-50 border border-amber-100 px-3 py-2">
                当前模板使用旧版默认表单（标题 / 类型 / 说明 / 附件）
              </p>
            )}

            {selectedFlow && selectedSchema.length > 0 ? (
              <DynamicFormFields
                testIdPrefix="oa"
                schema={selectedSchema}
                formData={formData}
                setFormData={setFormData}
                fieldAttachments={fieldAttachments}
                setFieldAttachments={setFieldAttachments}
                oaUsers={oaUsers}
                departments={departments}
                userFieldKeywords={userFieldKeywords}
                onUserFieldKeywordChange={(fieldKey, value) => setUserFieldKeywords(prev => ({ ...prev, [fieldKey]: value }))}
                uploading={uploading}
                uploadProgress={uploadProgress}
                uploadFileName={uploadFileName}
                onAttachmentUpload={(e, targetFieldKey) => handleAttachmentUpload(e, targetFieldKey, 'create')}
              />
            ) : (
              <>
                <div className="mb-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    审批标题 <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    data-testid="oa-create-title"
                    className={`${inputClass} w-full`}
                    placeholder="请输入审批标题…"
                    value={createTitle}
                    onChange={e => setCreateTitle(e.target.value)}
                    autoFocus
                  />
                </div>

                <div className="mb-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    审批类型 <span className="text-red-400">*</span>
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {APPROVAL_TYPES.map(t => (
                      <button
                        key={t}
                        type="button"
                        data-testid={`oa-create-type-${t}`}
                        onClick={() => setCreateType(t)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                          createType === t
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                            : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mb-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    审批说明
                  </label>
                  <textarea
                    data-testid="oa-create-content"
                    className={`${textareaClass} w-full h-20`}
                    placeholder="可选，补充说明审批内容…"
                    value={createContent}
                    onChange={e => setCreateContent(e.target.value)}
                    maxLength={2000}
                  />
                </div>

                <div className="mb-5">
                  <label className="block text-xs font-medium text-slate-600 mb-2">
                    📎 附件（存阿里云 OSS）
                  </label>
                  {attachments.length > 0 && (
                    <div className="mb-2 space-y-1">
                      {attachments.map(att => (
                        <div key={att.id} className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                          <span className="text-slate-600 truncate max-w-[300px]">{att.file_name}</span>
                          <button
                            onClick={() => setAttachments(prev => prev.filter(a => a.id !== att.id))}
                            className="text-red-400 hover:text-red-600 ml-2 shrink-0"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {uploading && uploadFileName ? (
                    <div className="w-full">
                      <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                        <span className="truncate max-w-[70%]">{uploadFileName}</span>
                        <span className="font-mono text-emerald-600 font-medium">{uploadProgress}%</span>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-emerald-500 h-2 rounded-full transition-all duration-300 ease-out"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed
                      text-xs font-medium cursor-pointer transition-all
                      border-slate-300 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50/30">
                      <Upload size={14} /> 选择文件
                      <input type="file" className="hidden" onChange={handleAttachmentUpload} />
                    </label>
                  )}
                  {!uploading && (
                    <span className="ml-2 text-[11px] text-slate-400">不限大小 · 分片直传 OSS</span>
                  )}
                </div>
              </>
            )}

            {/* v20.24.0：步骤执行预览（表单底部、审批人选择区块上方） */}
            {selectedFlow && selectedFlowHasConditional && (
              <StepPreviewBanner steps={selectedPreviewSteps} />
            )}

            {/* v20.20.0：动态审批人选择区（v20.21.0 移到表单下方，对齐钉钉顺序） */}
            {selectedFlow && dynamicApproverNeeds.length > 0 && (
              <ApproverSelectionBlock
                testIdPrefix="oa"
                needs={dynamicApproverNeeds}
                selections={approverSelections}
                onSelectionChange={(stepKey, value) => setApproverSelections(prev => ({ ...prev, [stepKey]: value }))}
                searchKeywords={approverSearchKeywords}
                onSearchKeywordChange={(stepKey, value) => setApproverSearchKeywords(prev => ({ ...prev, [stepKey]: value }))}
                roleMemberOptions={roleMemberOptions}
                oaUsers={oaUsers}
              />
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={closeCreateView}
                className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100 transition-colors"
              >
                取消
              </button>
              <button
                data-testid="oa-create-submit"
                onClick={handleCreate}
                disabled={creating || uploading || (selectedSchema.length > 0 ? false : (!createTitle.trim() || !createType))}
                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium
                           hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed
                           transition-all flex items-center gap-1.5 shadow-sm shadow-emerald-200"
              >
                {creating ? <Loader2 size={14} className="animate-spin" /> : uploading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                {creating ? '提交中…' : uploading ? '⏳ 附件上传中，请稍候…' : '提交审批'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════ */}
      {/* 修改重提弹窗 */}
      {/* ════════════════════════════════════════════════════════ */}
      {resubmitItem && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeResubmitModal}
        >
          <div
            className={`bg-white rounded-2xl shadow-2xl w-full p-6 max-h-[92vh] overflow-y-auto ${
              resubmitSchema.length > 0 ? 'max-w-3xl' : 'max-w-lg'
            }`}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <RotateCcw size={16} className="text-orange-500" />
                修改并重新提交
              </h3>
              <button
                type="button"
                onClick={closeResubmitModal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                aria-label="关闭修改重提"
              >
                <X size={16} />
              </button>
            </div>

            {resubmitItem.reject_reason && (
              <p className="mb-4 text-xs text-orange-700 bg-orange-50 rounded-lg p-2.5 border border-orange-100">
                退回原因：{resubmitItem.reject_reason}
              </p>
            )}

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                审批类型
              </label>
              <div className="text-sm text-slate-700">{resubmitItem.type}</div>
            </div>

            {resubmitLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 size={22} className="animate-spin text-slate-300" />
              </div>
            ) : (
              <>
                {resubmitSchema.length > 0 ? (
                  <DynamicFormFields
                    testIdPrefix="oa-resubmit"
                    schema={resubmitSchema}
                    formData={resubmitFormData}
                    setFormData={setResubmitFormData}
                    fieldAttachments={resubmitFieldAttachments}
                    setFieldAttachments={setResubmitFieldAttachments}
                    oaUsers={oaUsers}
                    departments={departments}
                    userFieldKeywords={resubmitUserFieldKeywords}
                    onUserFieldKeywordChange={(fieldKey, value) => setResubmitUserFieldKeywords(prev => ({ ...prev, [fieldKey]: value }))}
                    uploading={uploading}
                    uploadProgress={uploadProgress}
                    uploadFileName={uploadFileName}
                    onAttachmentUpload={(e, targetFieldKey) => handleAttachmentUpload(e, targetFieldKey, 'resubmit')}
                  />
                ) : (
                  <>
                    <div className="mb-4">
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        审批标题 <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="text"
                        data-testid="oa-resubmit-title"
                        className={`${inputClass} w-full`}
                        value={resubmitTitle}
                        onChange={e => setResubmitTitle(e.target.value)}
                      />
                    </div>

                    <div className="mb-4">
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        审批说明
                      </label>
                      <textarea
                        data-testid="oa-resubmit-content"
                        className={`${textareaClass} w-full h-20`}
                        value={resubmitContent}
                        onChange={e => setResubmitContent(e.target.value)}
                        maxLength={2000}
                      />
                    </div>

                    <div className="mb-5">
                      <label className="block text-xs font-medium text-slate-600 mb-2">
                        📎 附件（存阿里云 OSS）
                      </label>
                      {attachments.length > 0 && (
                        <div className="mb-2 space-y-1">
                          {attachments.map(att => (
                            <div key={att.id} className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                              <span className="text-slate-600 truncate max-w-[300px]">{att.file_name}</span>
                              <button
                                onClick={() => setAttachments(prev => prev.filter(a => a.id !== att.id))}
                                className="text-red-400 hover:text-red-600 ml-2 shrink-0"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {uploading && uploadFileName ? (
                        <div className="w-full">
                          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                            <span className="truncate max-w-[70%]">{uploadFileName}</span>
                            <span className="font-mono text-emerald-600 font-medium">{uploadProgress}%</span>
                          </div>
                          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                            <div
                              className="bg-emerald-500 h-2 rounded-full transition-all duration-300 ease-out"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed
                          text-xs font-medium cursor-pointer transition-all
                          border-slate-300 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50/30">
                          <Upload size={14} /> 添加附件
                          <input type="file" className="hidden" onChange={e => handleAttachmentUpload(e, undefined, 'resubmit')} />
                        </label>
                      )}
                    </div>
                  </>
                )}

                {resubmitFlow && resubmitFlowHasConditional && (
                  <StepPreviewBanner steps={resubmitPreviewSteps} />
                )}

                {resubmitFlow && resubmitApproverNeeds.length > 0 && (
                  <ApproverSelectionBlock
                    testIdPrefix="oa-resubmit"
                    needs={resubmitApproverNeeds}
                    selections={resubmitApproverSelections}
                    onSelectionChange={(stepKey, value) => setResubmitApproverSelections(prev => ({ ...prev, [stepKey]: value }))}
                    searchKeywords={resubmitApproverSearchKeywords}
                    onSearchKeywordChange={(stepKey, value) => setResubmitApproverSearchKeywords(prev => ({ ...prev, [stepKey]: value }))}
                    roleMemberOptions={roleMemberOptions}
                    oaUsers={oaUsers}
                  />
                )}
              </>
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={closeResubmitModal}
                className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100 transition-colors"
              >
                取消
              </button>
              <button
                data-testid="oa-resubmit-submit"
                onClick={handleResubmit}
                disabled={resubmitting || uploading || resubmitLoading || (resubmitSchema.length > 0 ? false : !resubmitTitle.trim())}
                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium
                           hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed
                           transition-all flex items-center gap-1.5 shadow-sm shadow-emerald-200"
              >
                {resubmitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                {resubmitting ? '提交中…' : '重新提交'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════ */}
      {/* 通过 / 驳回 / 退回修改 确认弹窗 */}
      {/* ════════════════════════════════════════════════════════ */}
      {actionDialog && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActionDialog(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-slate-800 mb-3">
              {actionDialog.mode === 'approve' ? '通过审批' : actionDialog.mode === 'reject' ? '驳回审批' : '退回修改'}
              <span className="ml-2 font-normal text-slate-500">「{actionDialog.item.title}」</span>
            </h3>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              {actionDialog.mode === 'approve' ? '审批意见（可选）' : actionDialog.mode === 'reject' ? '驳回原因（必填）' : '退回原因（必填）'}
            </label>
            <textarea
              data-testid="oa-action-comment"
              className={`${textareaClass} w-full h-24`}
              placeholder={actionDialog.mode === 'approve' ? '可填写审批意见…' : '请填写原因…'}
              value={actionComment}
              onChange={e => setActionComment(e.target.value)}
              maxLength={2000}
              autoFocus
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setActionDialog(null)}
                className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100 transition-colors"
              >
                取消
              </button>
              <button
                data-testid="oa-action-submit"
                onClick={submitAction}
                disabled={actionSubmitting}
                className={`px-5 py-2 rounded-lg text-white text-sm font-medium transition-all flex items-center gap-1.5 disabled:opacity-50 ${
                  actionDialog.mode === 'approve'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : actionDialog.mode === 'reject'
                      ? 'bg-red-500 hover:bg-red-400'
                      : 'bg-orange-500 hover:bg-orange-400'
                }`}
              >
                {actionSubmitting && <Loader2 size={14} className="animate-spin" />}
                确认{actionDialog.mode === 'approve' ? '通过' : actionDialog.mode === 'reject' ? '驳回' : '退回'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════ */}
      {/* 审批详情抽屉 */}
      {/* ════════════════════════════════════════════════════════ */}
      {detailItem && (
        <div
          data-testid="oa-detail-drawer"
          className="fixed inset-0 z-[80] flex justify-end"
        >
          <div className="absolute inset-0 bg-black/40" onClick={closeDetail} />
          <div className="relative h-full w-full max-w-xl bg-white shadow-2xl overflow-y-auto">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-5 py-4 flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-400">审批详情</p>
                <h3 className="text-base font-bold text-slate-800 truncate">{detailItem.title}</h3>
              </div>
              <button
                onClick={closeDetail}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
                aria-label="关闭详情"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {detailLoading ? (
                <div className="flex items-center justify-center py-16">
                  <Loader2 size={28} className="animate-spin text-slate-300" />
                </div>
              ) : detailData ? (
                <>
                  {/* 基本信息 */}
                  <section className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                        {detailData.request.type}
                      </span>
                      {statusBadge(detailData.request.status)}
                      {detailData.request.source === 'legacy' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-500 border border-slate-200">旧版</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 space-y-1">
                      <p>发起人：{detailData.request.applicant_name || detailData.request.applicant_id}</p>
                      <p>发起时间：{formatTime(detailData.request.created_at)}</p>
                      {detailData.request.currentApproverName && detailData.request.status === 'pending' && (
                        <p>当前审批人：{detailData.request.currentApproverName}</p>
                      )}
                      {detailData.request.reject_reason && (
                        <p className="text-orange-700">
                          {detailData.request.status === 'rejected' ? '驳回原因' : '退回原因'}：{detailData.request.reject_reason}
                        </p>
                      )}
                    </div>
                    {detailData.request.content && (
                      <p className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3 border border-slate-100 whitespace-pre-wrap">
                        {detailData.request.content}
                      </p>
                    )}
                  </section>

                  {/* v20.17.0：动态表单字段值（使用 form_schema 的 title 作为 label） */}
                  {(() => {
                    const payload = detailData.request.payload && typeof detailData.request.payload === 'object'
                      ? detailData.request.payload as Record<string, any>
                      : {};
                    const rawFormData = payload.form_data;
                    if (!rawFormData || typeof rawFormData !== 'object' || Array.isArray(rawFormData)) {
                      return null;
                    }
                    const entries = Object.entries(rawFormData);
                    if (entries.length === 0) return null;
                    const schema = Array.isArray(payload.form_schema) ? payload.form_schema : [];
                    const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
                    const userLabels = payload.user_labels && typeof payload.user_labels === 'object'
                      ? payload.user_labels as Record<string, string>
                      : {};
                    const visibleEntries = entries.filter(([key]) => {
                      const fieldDef = schema.find((field: any) => field?.key === key);
                      return fieldDef?.type !== 'description';
                    });
                    if (visibleEntries.length === 0) return null;

                    return (
                      <section>
                        <h4 className="text-xs font-semibold text-slate-600 mb-2">表单信息</h4>
                        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                          {visibleEntries.map(([key, value]) => {
                            const fieldDef = schema.find((field: any) => field?.key === key);
                            const label = fieldDef?.title || key;
                            const fieldType = fieldDef?.type;
                            const isAttachment = fieldType === 'attachment' || (
                              Array.isArray(value) &&
                              value.length > 0 &&
                              value.every((item: any) => typeof item === 'number')
                            );
                            let valueNode: ReactNode;
                            if (isAttachment) {
                              const ids = (Array.isArray(value) ? value : [value])
                                .map(Number)
                                .filter(Number.isFinite);
                              const atts = attachments.filter((att: any) => ids.includes(Number(att?.id)));
                              valueNode = atts.length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                  {atts.map((att: any) => (
                                    <button
                                      key={att.id}
                                      type="button"
                                      onClick={() => handleDownload(att)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-blue-50 text-blue-600 border border-blue-100 hover:bg-blue-100 transition-colors"
                                    >
                                      <File size={12} />
                                      <span className="max-w-[180px] truncate">{att.file_name}</span>
                                      <Download size={12} />
                                    </button>
                                  ))}
                                </div>
                              ) : <span className="text-slate-400">无附件</span>;
                            } else if (fieldType === 'table') {
                              const columns: TableColumnDef[] = Array.isArray(fieldDef?.columns) ? fieldDef.columns : [];
                              const rows: Record<string, any>[] = Array.isArray(value) ? value : [];
                              valueNode = rows.length === 0 ? (
                                <span className="text-slate-400">无明细</span>
                              ) : (
                                <div
                                  data-testid={`oa-detail-table-${key}`}
                                  className="overflow-x-auto rounded-lg border border-slate-200"
                                >
                                  <table className="min-w-full text-xs">
                                    <thead className="bg-slate-50 text-slate-500">
                                      <tr>
                                        {columns.map(col => (
                                          <th key={col.key} className="px-2.5 py-1.5 text-left font-medium whitespace-nowrap">
                                            {col.title || col.key}
                                          </th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {rows.map((row, rowIndex) => (
                                        <tr key={rowIndex} data-testid={`oa-detail-table-row-${key}-${rowIndex}`}>
                                          {columns.map(col => {
                                            const cell = row?.[col.key];
                                            return (
                                              <td key={col.key} className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap">
                                                {cell === undefined || cell === null || cell === '' ? '-' : String(cell)}
                                              </td>
                                            );
                                          })}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              );
                            } else if (
                              fieldType === 'dateRange' ||
                              (value && typeof value === 'object' && !Array.isArray(value) && ('start' in (value as any) || 'end' in (value as any)))
                            ) {
                              const range = value as { start?: string; end?: string };
                              valueNode = range?.start || range?.end
                                ? <span>{range.start || '-'} ~ {range.end || '-'}</span>
                                : <span className="text-slate-400">-</span>;
                            } else if (fieldType === 'user') {
                              const uid = value === undefined || value === null ? '' : String(value);
                              valueNode = uid
                                ? <span>{userLabels[uid] || uid}</span>
                                : <span className="text-slate-400">-</span>;
                            } else if (fieldType === 'checkbox' || Array.isArray(value)) {
                              const list = Array.isArray(value) ? value : [value];
                              valueNode = list.length > 0
                                ? <span>{list.join('、')}</span>
                                : <span className="text-slate-400">-</span>;
                            } else if (value === undefined || value === null || value === '') {
                              valueNode = <span className="text-slate-400">-</span>;
                            } else {
                              valueNode = <span className="whitespace-pre-wrap break-words">{String(value)}</span>;
                            }
                            return (
                              <div key={key} data-testid={`oa-detail-form-${key}`} className="flex gap-3 px-3 py-2 text-xs">
                                <span className="w-24 shrink-0 text-slate-400">{label}</span>
                                <div className="min-w-0 flex-1 text-slate-700">{valueNode}</div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })()}

                  {/* 审批链时间线 */}
                  <section>
                    <h4 className="text-xs font-semibold text-slate-600 mb-2">审批链</h4>
                    {detailData.steps.length === 0 ? (
                      <p className="text-xs text-slate-400">暂无审批步骤</p>
                    ) : (
                      <ol className="space-y-2">
                        {detailData.steps.map(step => (
                          <li key={step.id} className="flex gap-3 rounded-xl border border-slate-200 p-3">
                            <div className="size-6 shrink-0 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold flex items-center justify-center">
                              {step.step_index + 1}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-slate-800">
                                  {step.approver_name || step.approver_id || '审批人'}
                                </span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${stepStatusClass(step.status)}`}>
                                  {stepStatusLabel(step.status)}
                                </span>
                              </div>
                              {step.acted_at && (
                                <p className="text-[11px] text-slate-400 mt-1">处理时间：{formatTime(step.acted_at)}</p>
                              )}
                              {step.comment && (
                                <p className="text-xs text-slate-600 mt-1.5 bg-slate-50 rounded-lg p-2 border border-slate-100 whitespace-pre-wrap">
                                  {step.action === 'return' ? '退回意见：' : step.action === 'reject' ? '驳回原因：' : '审批意见：'}
                                  {step.comment}
                                </p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>

                  {/* 抄送 */}
                  {detailData.cc.length > 0 && (
                    <section>
                      <h4 className="text-xs font-semibold text-slate-600 mb-2">抄送人</h4>
                      <div className="flex flex-wrap gap-2">
                        {detailData.cc.map(cc => (
                          <span key={cc.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-sky-50 text-sky-700 border border-sky-100">
                            <Bell size={12} />
                            {cc.cc_user_name || cc.cc_user_id}
                            <span className="text-[10px] text-slate-400">{cc.read_at ? '已读' : '未读'}</span>
                          </span>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* 附件 */}
                  <section>
                    <h4 className="text-xs font-semibold text-slate-600 mb-2">附件</h4>
                    {(detailData.request.attachments || []).length === 0 ? (
                      <p className="text-xs text-slate-400">无附件</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {(detailData.request.attachments || []).map(att => (
                          <button
                            key={att.id}
                            onClick={() => handleDownload(att)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-blue-50 text-blue-600 border border-blue-100 hover:bg-blue-100 transition-colors"
                          >
                            <File size={12} />
                            <span className="max-w-[200px] truncate">{att.file_name}</span>
                            <span className="text-[10px] text-blue-400">{formatSize(att.file_size)}</span>
                            <Download size={12} />
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* v20.21.0：退回态详情抽屉提供修改重提入口（支持动态表单与审批人） */}
                  {detailData.request.status === 'returned'
                    && detailData.request.source !== 'legacy'
                    && (
                      String(authUser?.id ?? '') === String(detailData.request.applicant_id || '')
                      || tab === 'mine'
                    ) && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          data-testid="oa-detail-resubmit"
                          onClick={() => {
                            const request = detailData.request;
                            closeDetail();
                            void openResubmitModal(request);
                          }}
                          className="px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-medium
                                     hover:bg-orange-400 transition-all flex items-center gap-1.5"
                        >
                          <RotateCcw size={14} />
                          修改重提
                        </button>
                      </div>
                    )}
                </>
              ) : (
                <p className="text-xs text-slate-400">暂无详情</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
