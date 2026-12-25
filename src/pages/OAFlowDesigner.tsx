import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  Plus, Edit, Trash2, Copy, ArrowUp, ArrowDown, Loader2, X, Search,
  Settings, Save, ChevronLeft, ChevronRight, ChevronDown, FileText, ListChecks,
  UserCheck, Bell, Sparkles, GripVertical,
} from 'lucide-react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useAuthUser } from '../components/AuthGate';
import FormSchemaPreview from '../components/oa/FormSchemaPreview';
import { useAppNavigation } from '../contexts/AppNavigationContext';
import {
  allowedOpsForFieldType,
  CONDITION_OP_LABEL,
  formatCondition,
  type ApprovalCondition,
  type ConditionOp,
} from '../utils/approvalConditions';

// ============================================================
// 类型
// ============================================================
type FieldType =
  | 'text' | 'textarea' | 'number' | 'date' | 'select' | 'attachment'
  | 'radio' | 'checkbox' | 'dateRange' | 'user' | 'department' | 'description'
  | 'table';

type TableColumnType = 'text' | 'number' | 'date' | 'select';

interface TableColumnDef {
  key: string;
  type: TableColumnType;
  title: string;
  required?: boolean;
  options?: string[];
}

interface FormFieldDef {
  key: string;
  type: FieldType;
  title: string;
  required: boolean;
  colSpan?: number;
  placeholder?: string;
  options?: string[];
  columns?: TableColumnDef[];
  default?: any;
}

type ApproverType = 'user' | 'role' | 'self_select';

interface FlowStepApprover {
  type: ApproverType;
  id?: string;
  name?: string;
  roleId?: number | string;
  roleName?: string;
  selectionMode?: 'auto' | 'manual';
  label?: string;
}

interface FlowBranchDef {
  key: string;
  name: string;
  conditions: ApprovalCondition[];
  isDefault: boolean;
  steps: FlowStepDef[];
}

interface FlowStepDef {
  key?: string;
  kind: 'approval' | 'cc' | 'branch';
  name: string;
  approver?: FlowStepApprover;
  approver_name?: string;
  conditions?: ApprovalCondition[];
  branches?: FlowBranchDef[];
}

interface ApprovalRoleOption {
  id: number;
  name: string;
  is_active: boolean;
}

interface FlowDef {
  id: number;
  name: string;
  description?: string;
  category?: string;
  business_type: string;
  is_active: boolean;
  form_schema: FormFieldDef[];
  steps: FlowStepDef[];
  conditions: any[];
  created_at?: string;
  updated_at?: string;
  steps_count?: number;
  approval_steps_count?: number;
  cc_steps_count?: number;
  form_schema_count?: number;
  steps_summary?: Array<{ index: number; kind: string; name: string; approver_id: string }>;
}

interface ApproverUser {
  id: number;
  name: string;
  department?: string;
  position?: string;
}

interface TableColumnModal {
  key: string;
  type: TableColumnType;
  title: string;
  required: boolean;
  optionsText: string;
}

interface FieldModalState {
  index: number | null;
  type: FieldType;
  title: string;
  key: string;
  keyTouched: boolean;
  required: boolean;
  colSpan: number;
  placeholder: string;
  options: string[];
  columns: TableColumnModal[];
}

interface StepModalState {
  /** v20.23.0：编辑目标为顶层步骤列表或分支弹窗内的步骤草稿 */
  target: 'top' | 'branch';
  branchIndex: number | null;
  /** v20.30.0：target='branch' 且操作泳道卡片时，分支节点在 flowSteps 中的下标；null = branchModal 草稿（分支编辑弹窗内） */
  branchNodeIndex?: number | null;
  index: number | null;
  /** v20.29.0：新建时的插入位置（top：顶层 steps；branch：该分支内 steps）；null = 追加到末尾；仅在 index === null（新建）时生效 */
  insertIndex?: number | null;
  kind: 'approval' | 'cc';
  name: string;
  approverType: ApproverType;
  approverId: string;
  approverName: string;
  roleId: string;
  roleName: string;
  selectionMode: 'auto' | 'manual';
  keyword: string;
  results: ApproverUser[];
  searching: boolean;
  conditions: ApprovalCondition[];
}

interface BranchModalState {
  index: number | null;
  /** v20.29.0：新建时的插入位置；null = 追加到末尾；仅在 index === null（新建）时生效 */
  insertIndex?: number | null;
  name: string;
  branches: FlowBranchDef[];
}

// ============================================================
// v20.31.0：Phase C3 · @dnd-kit 真拖拽排序（顶层卡片链 + 分支内步骤链）
// ============================================================
const topStepSortableId = (step: FlowStepDef, index: number) => step.key || `idx_${index}`;
const branchStepSortableId = (step: FlowStepDef, branchIndex: number, index: number) =>
  step.key || `b_${branchIndex}_${index}`;

type SortableCardHandle = {
  attributes: ReturnType<typeof useSortable>['attributes'];
  listeners: ReturnType<typeof useSortable>['listeners'];
};

/** 可排序卡片外壳：只提供 setNodeRef / transform / data-dragging；拖拽 listeners 由手柄自行挂载 */
function SortableCard({
  id,
  children,
}: {
  id: string;
  children: (handle: SortableCardHandle) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-dragging={isDragging ? 'true' : undefined}
      className={`relative min-w-0 rounded-xl ${
        isDragging ? 'z-20 opacity-60 ring-2 ring-cyan-400/60 shadow-lg' : ''
      }`}
    >
      {children({ attributes, listeners })}
    </div>
  );
}

/** 分支泳道独立 DndContext（内层事件系统，与外层顶层排序互不干扰） */
function BranchLaneSortable({
  dndId,
  nodeIndex,
  branchIndex,
  items,
  onDragEnd,
  children,
}: {
  dndId: string;
  nodeIndex: number;
  branchIndex: number;
  items: string[];
  onDragEnd: (nodeIndex: number, branchIndex: number, event: DragEndEvent) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={(event) => onDragEnd(nodeIndex, branchIndex, event)}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

const FIELD_TYPES: Array<{ value: FieldType; label: string; icon: string }> = [
  { value: 'text', label: '单行文本', icon: 'Ab' },
  { value: 'textarea', label: '多行文本', icon: '¶' },
  { value: 'number', label: '数字', icon: '#' },
  { value: 'date', label: '日期', icon: '📅' },
  { value: 'select', label: '下拉单选', icon: '◉' },
  { value: 'radio', label: '单选按钮组', icon: '🔘' },
  { value: 'checkbox', label: '多选', icon: '☑️' },
  { value: 'dateRange', label: '日期区间', icon: '📆' },
  { value: 'user', label: '人员选择', icon: '👤' },
  { value: 'department', label: '部门选择', icon: '🏢' },
  { value: 'description', label: '说明文字', icon: 'ℹ️' },
  { value: 'table', label: '明细表格', icon: '▦' },
  { value: 'attachment', label: '附件', icon: '📎' },
];

const FIELD_TYPE_LABEL: Record<string, string> = {
  text: '单行文本',
  textarea: '多行文本',
  number: '数字',
  date: '日期',
  select: '下拉单选',
  radio: '单选按钮组',
  checkbox: '多选',
  dateRange: '日期区间',
  user: '人员选择',
  department: '部门选择',
  description: '说明文字',
  table: '明细表格',
  attachment: '附件',
};

const TABLE_COLUMN_TYPE_OPTIONS: Array<{ value: TableColumnType; label: string }> = [
  { value: 'text', label: '单行文本' },
  { value: 'number', label: '数字' },
  { value: 'date', label: '日期' },
  { value: 'select', label: '下拉单选' },
];

function nextTableColumnKey(columns: Array<{ key: string }>): string {
  const used = new Set(columns.map((col) => col.key));
  let index = columns.length + 1;
  let candidate = `col_${index}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `col_${index}`;
  }
  return candidate;
}

function createEmptyTableColumn(columns: Array<{ key: string }>): TableColumnModal {
  return {
    key: nextTableColumnKey(columns),
    type: 'text',
    title: '',
    required: false,
    optionsText: '',
  };
}

// v20.18.0：审批流展示分类（与 business_type 解耦）
const FLOW_CATEGORIES = ['行政管理', '人力资源', '项目管理', '采购管理', '财务管理', '其他'] as const;
const FLOW_CATEGORY_EMOJI: Record<string, string> = {
  行政管理: '🏛️',
  人力资源: '👥',
  项目管理: '📊',
  采购管理: '🛒',
  财务管理: '💰',
  其他: '📁',
};

const FIELD_COLSPAN_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 6, label: '6 - 整行（默认）' },
  { value: 3, label: '3 - 半行（两列）' },
  { value: 2, label: '2 - 一行三列' },
  { value: 1, label: '1 - 一行六列' },
];

const OPTIONS_FIELD_TYPES: FieldType[] = ['select', 'radio', 'checkbox'];

function normalizeColSpan(value: any): number {
  const num = Number(value);
  return [1, 2, 3, 6].includes(num) ? num : 6;
}

const BUSINESS_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'reimbursement', label: '报销' },
  { value: 'contract', label: '合同' },
  { value: 'seal', label: '用印' },
  { value: 'leave', label: '请假' },
  { value: 'other', label: '其他' },
];

const BUSINESS_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  BUSINESS_TYPE_OPTIONS.map((item) => [item.value, item.label]),
);

const FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,39}$/;
const BUSINESS_TYPE_REGEX = /^(reimbursement|contract|seal|leave|other|custom_[A-Za-z0-9]+)$/;

const DEFAULT_BUSINESS_TYPE = 'other';

const inputClass = 'w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/20 transition-colors';

function formatTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN');
}

function businessTypeLabel(type: string): string {
  if (BUSINESS_TYPE_LABEL[type]) return BUSINESS_TYPE_LABEL[type];
  if (type.startsWith('custom_')) return `自定义 (${type})`;
  return type;
}

function suggestKey(title: string, existing: string[], ignoreIndex: number | null): string {
  const used = new Set(existing.filter((_, index) => index !== ignoreIndex));
  let base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!base) base = 'field';
  if (!/^[a-z]/.test(base)) base = `f_${base}`;
  base = base.slice(0, 32);
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 36)}_${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function normApproverId(step: FlowStepDef): string {
  const approver = step?.approver && typeof step.approver === 'object' ? step.approver : null;
  if (approver && approver.type && approver.type !== 'user') return '';
  const raw = approver
    ? approver.id
    : (step as any)?.approver_id ?? (step as any)?.approver;
  return raw === undefined || raw === null ? '' : String(raw);
}

function getStepApproverType(step: FlowStepDef): ApproverType {
  const type = step?.approver?.type;
  if (type === 'role' || type === 'self_select') return type;
  return 'user';
}

function stepApproverSummary(step: FlowStepDef): string {
  const approver = step?.approver;
  if (approver?.type === 'role') {
    const roleName = approver.roleName || (approver.roleId !== undefined ? `#${approver.roleId}` : '未选择角色');
    return `角色：${roleName}（${approver.selectionMode === 'manual' ? '发起人选' : '自动选'}）`;
  }
  if (approver?.type === 'self_select') {
    return '发起人自选';
  }
  return `审批人：${step.approver_name || approver?.name || normApproverId(step) || '未选择'}`;
}

function buildStepApproverPayload(step: FlowStepDef): FlowStepApprover {
  const approver = step?.approver;
  if (approver?.type === 'role') {
    return {
      type: 'role',
      roleId: Number(approver.roleId),
      roleName: approver.roleName || '',
      selectionMode: approver.selectionMode === 'manual' ? 'manual' : 'auto',
    };
  }
  if (approver?.type === 'self_select') {
    return {
      type: 'self_select',
      label: approver.label || '请选择审批人',
    };
  }
  return {
    type: 'user',
    id: normApproverId(step),
    ...(approver?.name ? { name: approver.name } : {}),
  };
}

// v20.23.0：分支节点相关辅助函数
function genBranchKey(prefix = 'branch'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeConditionFromApi(cond: any): ApprovalCondition {
  return {
    field: cond?.field || '',
    op: cond?.op || 'eq',
    value: Array.isArray(cond?.value) ? [...cond.value] : cond?.value,
  };
}

function normalizeStepFromApi(step: any): FlowStepDef {
  const rawKind = String(step?.kind || 'approval').trim();
  if (rawKind === 'branch') {
    return {
      key: step?.key,
      kind: 'branch',
      name: step?.name || '',
      branches: (Array.isArray(step?.branches) ? step.branches : []).map((branch: any) => ({
        key: String(branch?.key || genBranchKey()),
        name: branch?.name || '',
        isDefault: Boolean(branch?.isDefault),
        conditions: (Array.isArray(branch?.conditions) ? branch.conditions : []).map(normalizeConditionFromApi),
        steps: (Array.isArray(branch?.steps) ? branch.steps : []).map(normalizeStepFromApi),
      })),
    };
  }

  const rawApprover = step?.approver && typeof step.approver === 'object' ? step.approver : {};
  const approverType = rawApprover.type === 'role'
    ? 'role'
    : rawApprover.type === 'self_select'
      ? 'self_select'
      : 'user';
  let approver: FlowStepApprover;
  if (approverType === 'role') {
    approver = {
      type: 'role',
      roleId: rawApprover.roleId ?? rawApprover.role_id,
      roleName: rawApprover.roleName || rawApprover.role_name || '',
      selectionMode: rawApprover.selectionMode === 'manual' ? 'manual' : 'auto',
    };
  } else if (approverType === 'self_select') {
    approver = {
      type: 'self_select',
      label: rawApprover.label || '请选择审批人',
    };
  } else {
    approver = {
      type: 'user',
      id: normApproverId(step),
      ...(rawApprover.name ? { name: rawApprover.name } : {}),
    };
  }
  return {
    key: step?.key,
    kind: rawKind === 'cc' ? 'cc' : 'approval',
    name: step?.name || '',
    approver,
    approver_name: step?.approver_name || '',
    ...(Array.isArray(step?.conditions) && step.conditions.length > 0
      ? { conditions: step.conditions.map(normalizeConditionFromApi) }
      : {}),
  };
}

/** 收集所有叶子步骤（顶层步骤 + 分支内部步骤），用于审批步骤数统计与审批人校验 */
function collectLeafSteps(steps: FlowStepDef[]): FlowStepDef[] {
  const result: FlowStepDef[] = [];
  for (const step of steps) {
    if (step.kind === 'branch') {
      for (const branch of step.branches || []) {
        for (const subStep of branch.steps || []) {
          result.push(subStep);
        }
      }
    } else {
      result.push(step);
    }
  }
  return result;
}

function createEmptyBranchDraft(): FlowBranchDef {
  return {
    key: genBranchKey(),
    name: '',
    conditions: [],
    isDefault: false,
    steps: [],
  };
}

export default function OAFlowDesigner() {
  const user = useAuthUser();
  const { navigateTo } = useAppNavigation();
  const isAdmin = user?.role === 'super_admin';

  // 视图模式
  const [mode, setMode] = useState<'list' | 'editor'>('list');
  const [editingId, setEditingId] = useState<number | null>(null);

  // 列表
  const [flows, setFlows] = useState<FlowDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [lastCreated, setLastCreated] = useState<{ id: number; name: string } | null>(null);

  // 编辑器
  const [editorTab, setEditorTab] = useState<1 | 2 | 3 | 4>(1);
  const [saving, setSaving] = useState(false);
  const [refName, setRefName] = useState('');
  const [refDescription, setRefDescription] = useState('');
  const [refCategory, setRefCategory] = useState<string>('其他');
  // v20.19.0：业务类型 UI 隐藏；编辑已有模板时保留原值，新建统一 'other'
  const [refBusinessType, setRefBusinessType] = useState(DEFAULT_BUSINESS_TYPE);
  const [refIsActive, setRefIsActive] = useState(true);
  const [formFields, setFormFields] = useState<FormFieldDef[]>([]);
  const [flowSteps, setFlowSteps] = useState<FlowStepDef[]>([]);

  // 字段弹窗
  const [fieldModal, setFieldModal] = useState<FieldModalState | null>(null);
  // 步骤弹窗
  const [stepModal, setStepModal] = useState<StepModalState | null>(null);
  const [conditionsExpanded, setConditionsExpanded] = useState(false);
  // v20.23.0：分支节点弹窗 + 卡片展开状态
  const [branchModal, setBranchModal] = useState<BranchModalState | null>(null);
  /** v20.29.0：节点间「+」插入菜单当前展开位置（0 = 发起人之后） */
  const [insertMenuIndex, setInsertMenuIndex] = useState<number | null>(null);
  /** v20.30.0：泳道分支内「+」插入菜单当前展开位置 */
  const [branchInsertMenu, setBranchInsertMenu] = useState<{
    nodeIndex: number;
    branchIndex: number;
    insertIndex: number;
  } | null>(null);
  const [expandedBranchNodes, setExpandedBranchNodes] = useState<Record<string, boolean>>({});
  // v20.20.0：审批角色选项
  const [approvalRoles, setApprovalRoles] = useState<ApprovalRoleOption[]>([]);
  // v20.31.0：顶层拖拽传感器（Pointer 移动 8px 才激活防误触 + 键盘可访问性）
  const topSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const loadFlows = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch(`/api/oa/approval-flow-defs?page=${page}&limit=${limit}`);
      const json = await resp.json();
      if (resp.ok && json.success) {
        setFlows(json.data || []);
        setPagination(json.pagination || { page, limit, total: (json.data || []).length, totalPages: 1 });
      } else {
        toast.error(json.error || '加载审批流模板失败');
        setFlows([]);
      }
    } catch (err: any) {
      toast.error('网络错误: ' + (err.message || '无法连接服务器'));
    } finally {
      setLoading(false);
    }
  }, [page, limit]);

  useEffect(() => {
    if (mode === 'list') void loadFlows();
  }, [mode, loadFlows]);

  const resetEditor = () => {
    setEditingId(null);
    setEditorTab(1);
    setRefName('');
    setRefDescription('');
    setRefCategory('其他');
    setRefBusinessType(DEFAULT_BUSINESS_TYPE);
    setRefIsActive(true);
    setFormFields([]);
    setFlowSteps([]);
    setFieldModal(null);
    setStepModal(null);
    setConditionsExpanded(false);
    setBranchModal(null);
    setExpandedBranchNodes({});
  };

  const openCreate = () => {
    if (!isAdmin) {
      toast.error('仅超级管理员可新建审批流模板');
      return;
    }
    resetEditor();
    setMode('editor');
  };

  const openEdit = async (flowId: number) => {
    try {
      const resp = await fetch(`/api/oa/approval-flow-defs/${flowId}`);
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        toast.error(json.error || '加载模板详情失败');
        return;
      }
      const detail: FlowDef = json.data;
      setEditingId(detail.id);
      setRefName(detail.name || '');
      setRefDescription(detail.description || '');
      setRefCategory(
        detail.category && (FLOW_CATEGORIES as readonly string[]).includes(detail.category)
          ? detail.category
          : '其他'
      );
      setRefBusinessType(
        detail.business_type && BUSINESS_TYPE_REGEX.test(detail.business_type)
          ? detail.business_type
          : DEFAULT_BUSINESS_TYPE
      );
      setRefIsActive(detail.is_active !== false);
      setFormFields(
        (Array.isArray(detail.form_schema) ? detail.form_schema : []).map((field) => ({
          ...field,
          type: field.type as FieldType,
          colSpan: normalizeColSpan(field.colSpan),
        })),
      );
      setFlowSteps(
        (Array.isArray(detail.steps) ? detail.steps : []).map((step: any) => normalizeStepFromApi(step)),
      );
      setEditorTab(1);
      setMode('editor');
    } catch (err: any) {
      toast.error('加载模板详情异常: ' + (err.message || '未知错误'));
    }
  };

  // v20.24.0：复制模板——读取详情 → 预填新建编辑器（保留原 step/branch key）
  const openDuplicate = async (flowId: number) => {
    if (!isAdmin) {
      toast.error('仅超级管理员可复制审批流模板');
      return;
    }
    try {
      const resp = await fetch(`/api/oa/approval-flow-defs/${flowId}`);
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        toast.error(json.error || '加载模板详情失败');
        return;
      }
      const detail: FlowDef = json.data;
      resetEditor();
      setEditingId(null);
      setRefName(`${detail.name || '未命名模板'}（副本）`.slice(0, 100));
      setRefDescription(detail.description || '');
      setRefCategory(
        detail.category && (FLOW_CATEGORIES as readonly string[]).includes(detail.category)
          ? detail.category
          : '其他'
      );
      setRefBusinessType(
        detail.business_type && BUSINESS_TYPE_REGEX.test(detail.business_type)
          ? detail.business_type
          : DEFAULT_BUSINESS_TYPE
      );
      setRefIsActive(true);
      setFormFields(
        (Array.isArray(detail.form_schema) ? detail.form_schema : []).map((field) => ({
          ...field,
          type: field.type as FieldType,
          colSpan: normalizeColSpan(field.colSpan),
        })),
      );
      setFlowSteps(
        (Array.isArray(detail.steps) ? detail.steps : []).map((step: any) => normalizeStepFromApi(step)),
      );
      setEditorTab(1);
      setMode('editor');
    } catch (err: any) {
      toast.error('复制模板异常: ' + (err.message || '未知错误'));
    }
  };

  const handleToggleFlow = async (flow: FlowDef) => {
    if (!isAdmin) return;
    try {
      const resp = await fetch(`/api/oa/approval-flow-defs/${flow.id}/toggle`, { method: 'POST' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.message || (flow.is_active ? '已停用' : '已启用'));
        void loadFlows();
      } else {
        toast.error(json.error || '切换状态失败');
      }
    } catch (err: any) {
      toast.error('切换状态异常: ' + (err.message || '未知错误'));
    }
  };

  const handleDeleteFlow = async (flow: FlowDef) => {
    if (!isAdmin) return;
    if (!window.confirm(`确定删除「${flow.name}」吗？删除为软删除（停用），历史审批记录保留。`)) return;
    try {
      const resp = await fetch(`/api/oa/approval-flow-defs/${flow.id}`, { method: 'DELETE' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.message || '已删除');
        void loadFlows();
      } else {
        toast.error(json.error || '删除失败');
      }
    } catch (err: any) {
      toast.error('删除异常: ' + (err.message || '未知错误'));
    }
  };

  const launchWithFlow = (flowId: number) => {
    sessionStorage.setItem('oa_launch_flow_id', String(flowId));
    navigateTo('oaApproval');
  };

  // ════════════════════════════════════════════════════════
  // 表单字段弹窗
  // ════════════════════════════════════════════════════════
  const openAddField = () => {
    setFieldModal({
      index: null,
      type: 'text',
      title: '',
      key: suggestKey('field', formFields.map((f) => f.key), null),
      keyTouched: false,
      required: false,
      colSpan: 6,
      placeholder: '',
      options: [''],
      columns: [],
    });
  };

  const openEditField = (index: number) => {
    const field = formFields[index];
    const columns: TableColumnModal[] = (Array.isArray(field.columns) ? field.columns : []).map((col) => ({
      key: col.key,
      type: (TABLE_COLUMN_TYPE_OPTIONS.some((item) => item.value === col.type) ? col.type : 'text') as TableColumnType,
      title: col.title || '',
      required: Boolean(col.required),
      optionsText: Array.isArray(col.options) ? col.options.join(',') : '',
    }));
    setFieldModal({
      index,
      type: field.type,
      title: field.title,
      key: field.key,
      keyTouched: true,
      required: Boolean(field.required),
      colSpan: normalizeColSpan(field.colSpan),
      placeholder: field.placeholder || '',
      options: Array.isArray(field.options) && field.options.length > 0 ? [...field.options] : [''],
      columns: field.type === 'table' && columns.length === 0
        ? [createEmptyTableColumn([])]
        : columns,
    });
  };

  const updateFieldTitle = (title: string) => {
    setFieldModal((prev) => {
      if (!prev) return prev;
      const nextKey = prev.keyTouched
        ? prev.key
        : suggestKey(title, formFields.map((f) => f.key), prev.index);
      return { ...prev, title, key: nextKey };
    });
  };

  const saveFieldModal = () => {
    if (!fieldModal) return;
    const title = fieldModal.title.trim();
    const key = fieldModal.key.trim();
    if (!title) {
      toast.error('请填写字段标题');
      return;
    }
    if (!FIELD_KEY_REGEX.test(key)) {
      toast.error('字段 key 需以小写字母开头，仅含小写字母/数字/下划线，最长 40 位');
      return;
    }
    const duplicate = formFields.some((field, index) => field.key === key && index !== fieldModal.index);
    if (duplicate) {
      toast.error(`字段 key「${key}」已存在`);
      return;
    }
    const options = fieldModal.options
      .map((item) => item.trim())
      .filter(Boolean);
    if (OPTIONS_FIELD_TYPES.includes(fieldModal.type) && options.length === 0) {
      toast.error('该字段类型必须至少配置一个选项');
      return;
    }
    // v20.19.0：明细表格列配置校验
    let tableColumns: TableColumnDef[] | undefined;
    if (fieldModal.type === 'table') {
      if (fieldModal.columns.length === 0) {
        toast.error('明细表格至少需要配置 1 列');
        return;
      }
      const colKeys = new Set<string>();
      tableColumns = [];
      for (let colIndex = 0; colIndex < fieldModal.columns.length; colIndex++) {
        const col = fieldModal.columns[colIndex];
        const colKey = col.key.trim();
        const colTitle = col.title.trim();
        if (!FIELD_KEY_REGEX.test(colKey)) {
          toast.error(`第 ${colIndex + 1} 列的 key 不合法（小写字母开头，仅含小写字母/数字/下划线）`);
          return;
        }
        if (colKeys.has(colKey)) {
          toast.error(`第 ${colIndex + 1} 列的 key「${colKey}」重复`);
          return;
        }
        colKeys.add(colKey);
        if (!colTitle) {
          toast.error(`请填写第 ${colIndex + 1} 列的标题`);
          return;
        }
        const colOptions = col.optionsText
          .split(/[,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean);
        if (col.type === 'select' && colOptions.length === 0) {
          toast.error(`第 ${colIndex + 1} 列为下拉单选，必须至少配置一个选项`);
          return;
        }
        tableColumns.push({
          key: colKey,
          type: col.type,
          title: colTitle,
          required: col.required,
          ...(col.type === 'select' ? { options: colOptions } : {}),
        });
      }
    }

    const nextField: FormFieldDef = {
      key,
      type: fieldModal.type,
      title,
      required: fieldModal.type === 'description' ? false : fieldModal.required,
      colSpan: normalizeColSpan(fieldModal.colSpan),
    };
    if (fieldModal.placeholder.trim()) nextField.placeholder = fieldModal.placeholder.trim();
    if (OPTIONS_FIELD_TYPES.includes(fieldModal.type)) nextField.options = options;
    if (fieldModal.type === 'table' && tableColumns) nextField.columns = tableColumns;

    setFormFields((prev) => {
      if (fieldModal.index === null) return [...prev, nextField];
      return prev.map((field, index) => (index === fieldModal.index ? nextField : field));
    });
    setFieldModal(null);
  };

  const moveField = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= formFields.length) return;
    setFormFields((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  };

  const removeField = (index: number) => {
    setFormFields((prev) => prev.filter((_, i) => i !== index));
  };

  // ════════════════════════════════════════════════════════
  // 流程步骤弹窗
  // ════════════════════════════════════════════════════════
  const fetchApprovers = async (keyword: string) => {
    try {
      const resp = await fetch(`/api/oa/approvers?keyword=${encodeURIComponent(keyword)}`);
      const json = await resp.json();
      if (resp.ok && json.success) return (json.data || []) as ApproverUser[];
    } catch {
      // ignore
    }
    return [];
  };

  const fetchApprovalRoles = async (): Promise<ApprovalRoleOption[]> => {
    try {
      const resp = await fetch('/api/oa/approval-roles');
      const json = await resp.json();
      if (resp.ok && json.success && Array.isArray(json.data)) {
        const activeRoles = (json.data as ApprovalRoleOption[]).filter((role) => role.is_active !== false);
        setApprovalRoles(activeRoles);
        return activeRoles;
      }
    } catch {
      // ignore
    }
    setApprovalRoles([]);
    return [];
  };

  const openStepModalFor = async (
    step: FlowStepDef | null,
    kind: 'approval' | 'cc',
    index: number | null,
    target: 'top' | 'branch',
    branchIndex: number | null,
    insertIndex: number | null = null,
    branchNodeIndex: number | null = null,
  ) => {
    const [results, roles] = await Promise.all([fetchApprovers(''), fetchApprovalRoles()]);
    const id = step ? normApproverId(step) : '';
    const approverType = step ? getStepApproverType(step) : 'user';
    const roleId = step?.approver?.roleId !== undefined && step?.approver?.roleId !== null
      ? String(step.approver.roleId)
      : '';
    const matchedRole = roles.find((role) => String(role.id) === roleId);
    const existingConditions: ApprovalCondition[] = Array.isArray(step?.conditions)
      ? step.conditions.map((cond) => ({
          field: cond.field || '',
          op: cond.op || 'eq',
          value: Array.isArray(cond.value) ? [...cond.value] : cond.value,
        }))
      : [];
    setStepModal({
      target,
      branchIndex,
      branchNodeIndex: target === 'branch' ? branchNodeIndex : null,
      index,
      insertIndex: index === null ? insertIndex : null,
      kind,
      name: step?.name || '',
      approverType,
      approverId: id,
      approverName: step?.approver_name || step?.approver?.name || '',
      roleId,
      roleName: step?.approver?.roleName || matchedRole?.name || '',
      selectionMode: step?.approver?.selectionMode === 'manual' ? 'manual' : 'auto',
      keyword: '',
      results,
      searching: false,
      conditions: existingConditions,
    });
    setConditionsExpanded(existingConditions.length > 0);
  };

  const openAddStep = async (kind: 'approval' | 'cc', insertIndex?: number) => {
    await openStepModalFor(null, kind, null, 'top', null, insertIndex ?? null);
  };

  const openEditStep = async (index: number) => {
    const step = flowSteps[index];
    if (!step || step.kind === 'branch') return;
    await openStepModalFor(step, step.kind, index, 'top', null);
  };

  const openAddBranchStep = async (branchIndex: number, kind: 'approval' | 'cc', insertIndex?: number) => {
    await openStepModalFor(null, kind, null, 'branch', branchIndex, insertIndex ?? null, null);
  };

  const openEditBranchStep = async (branchIndex: number, stepIndex: number) => {
    const step = branchModal?.branches[branchIndex]?.steps[stepIndex];
    if (!step) return;
    await openStepModalFor(step, step.kind === 'cc' ? 'cc' : 'approval', stepIndex, 'branch', branchIndex);
  };

  // v20.30.0：泳道卡片内分支步骤的新增（带插入位置）/ 编辑（写回 flowSteps 分支节点）
  const openAddLaneBranchStep = async (
    nodeIndex: number,
    branchIndex: number,
    kind: 'approval' | 'cc',
    insertIndex?: number,
  ) => {
    setBranchInsertMenu(null);
    await openStepModalFor(null, kind, null, 'branch', branchIndex, insertIndex ?? null, nodeIndex);
  };

  const openEditLaneBranchStep = async (nodeIndex: number, branchIndex: number, stepIndex: number) => {
    const node = flowSteps[nodeIndex];
    if (!node || node.kind !== 'branch') return;
    const step = node.branches?.[branchIndex]?.steps?.[stepIndex];
    if (!step) return;
    await openStepModalFor(
      step,
      step.kind === 'cc' ? 'cc' : 'approval',
      stepIndex,
      'branch',
      branchIndex,
      null,
      nodeIndex,
    );
  };

  const removeLaneBranchStep = (nodeIndex: number, branchIndex: number, stepIndex: number) => {
    setFlowSteps((prev) => prev.map((step, index) => {
      if (index !== nodeIndex || step.kind !== 'branch') return step;
      return {
        ...step,
        branches: (step.branches || []).map((branch, bi) => (
          bi === branchIndex
            ? { ...branch, steps: (branch.steps || []).filter((_, si) => si !== stepIndex) }
            : branch
        )),
      };
    }));
  };

  const addStepCondition = () => {
    setStepModal((prev) => (
      prev
        ? { ...prev, conditions: [...prev.conditions, { field: '', op: '', value: '' }] }
        : prev
    ));
  };

  const updateStepCondition = (index: number, patch: Partial<ApprovalCondition>) => {
    setStepModal((prev) => (
      prev
        ? {
            ...prev,
            conditions: prev.conditions.map((cond, idx) => (
              idx === index ? { ...cond, ...patch } : cond
            )),
          }
        : prev
    ));
  };

  const removeStepCondition = (index: number) => {
    setStepModal((prev) => (
      prev ? { ...prev, conditions: prev.conditions.filter((_, idx) => idx !== index) } : prev
    ));
  };

  const handleConditionFieldChange = (index: number, fieldKey: string) => {
    if (!stepModal) return;
    const prevCond = stepModal.conditions[index];
    const fieldDef = formFields.find((field) => field.key === fieldKey);
    const allowedOps = allowedOpsForFieldType(fieldDef?.type);
    const prevOp = String(prevCond?.op || '');
    const nextOp = (allowedOps as string[]).includes(prevOp) ? prevOp : (allowedOps[0] || '');
    const nextValue = nextOp === 'in' ? [] : nextOp === 'exists' ? true : '';
    updateStepCondition(index, { field: fieldKey, op: nextOp, value: nextValue });
  };

  const handleConditionOpChange = (index: number, op: string) => {
    const nextValue = op === 'in' ? [] : op === 'exists' ? true : '';
    updateStepCondition(index, { op: op as ConditionOp, value: nextValue });
  };

  const searchStepApprovers = async (keyword: string) => {
    setStepModal((prev) => (prev ? { ...prev, keyword, searching: true } : prev));
    const results = await fetchApprovers(keyword);
    setStepModal((prev) => (prev ? { ...prev, keyword, results, searching: false } : prev));
  };

  const normalizeConditionList = (
    rawConditions: ApprovalCondition[],
    scopeLabel = '',
  ): ApprovalCondition[] | null => {
    const nextConditions: ApprovalCondition[] = [];
    for (let i = 0; i < rawConditions.length; i++) {
      const cond = rawConditions[i];
      const fieldKey = String(cond.field || '').trim();
      const op = String(cond.op || '').trim();
      if (!fieldKey || !op) {
        toast.error(`${scopeLabel}请完善第 ${i + 1} 条条件分支`);
        return null;
      }
      const fieldDef = formFields.find((field) => field.key === fieldKey);
      if (op === 'exists') {
        nextConditions.push({ field: fieldKey, op, value: cond.value === false ? false : true });
      } else if (op === 'in') {
        const list = Array.isArray(cond.value) ? cond.value.map(String).filter(Boolean) : [];
        if (list.length === 0) {
          toast.error(`${scopeLabel}请选择第 ${i + 1} 条条件分支的比较值`);
          return null;
        }
        nextConditions.push({ field: fieldKey, op, value: list });
      } else {
        const raw = cond.value;
        if (raw === undefined || raw === null || String(raw).trim() === '') {
          toast.error(`${scopeLabel}请填写第 ${i + 1} 条条件分支的比较值`);
          return null;
        }
        let value: any = raw;
        if (fieldDef?.type === 'number') {
          const num = Number(raw);
          if (!Number.isFinite(num)) {
            toast.error(`${scopeLabel}第 ${i + 1} 条条件分支的比较值必须为数字`);
            return null;
          }
          value = num;
        } else if (fieldDef?.type === 'date') {
          const dateStr = String(raw).trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || Number.isNaN(Date.parse(dateStr))) {
            toast.error(`${scopeLabel}第 ${i + 1} 条条件分支的比较值必须为 YYYY-MM-DD`);
            return null;
          }
          value = dateStr;
        }
        nextConditions.push({ field: fieldKey, op, value });
      }
    }
    return nextConditions;
  };

  const saveStepModal = () => {
    if (!stepModal) return;
    const canUseDynamic = stepModal.kind === 'approval';
    const approverType = canUseDynamic ? stepModal.approverType : 'user';
    let approver: FlowStepApprover;
    let approverName = stepModal.approverName;
    if (approverType === 'role') {
      const role = approvalRoles.find((item) => String(item.id) === stepModal.roleId);
      if (!stepModal.roleId || !role) {
        toast.error('请选择角色');
        return;
      }
      approver = {
        type: 'role',
        roleId: role.id,
        roleName: role.name,
        selectionMode: stepModal.selectionMode === 'manual' ? 'manual' : 'auto',
      };
      approverName = `${role.name}（${approver.selectionMode === 'manual' ? '发起人选' : '自动选'}）`;
    } else if (approverType === 'self_select') {
      approver = { type: 'self_select', label: '请选择审批人' };
      approverName = '发起人自选';
    } else {
      if (!stepModal.approverId) {
        toast.error('请选择审批人');
        return;
      }
      approver = {
        type: 'user',
        id: stepModal.approverId,
        ...(stepModal.approverName ? { name: stepModal.approverName } : {}),
      };
    }

    // v20.22.0：校验并规范化条件分支（AND 关系）
    const nextConditions = normalizeConditionList(stepModal.conditions);
    if (!nextConditions) return;

    const name = stepModal.name.trim() || (stepModal.kind === 'approval' ? '审批步骤' : '抄送步骤');
    // v20.30.0：分支步骤可能来自泳道卡片（flowSteps 中的分支节点）或分支编辑弹窗草稿（branchModal）
    const isLaneBranch = stepModal.target === 'branch'
      && stepModal.branchNodeIndex !== null
      && stepModal.branchNodeIndex !== undefined;
    const laneNode = isLaneBranch ? flowSteps[stepModal.branchNodeIndex as number] : null;
    const targetBranch = stepModal.target === 'branch' && stepModal.branchIndex !== null
      ? (isLaneBranch
          ? laneNode?.branches?.[stepModal.branchIndex]
          : branchModal?.branches[stepModal.branchIndex])
      : null;
    const existingKey = stepModal.index !== null
      ? (stepModal.target === 'branch' ? targetBranch?.steps?.[stepModal.index]?.key : flowSteps[stepModal.index]?.key)
      : undefined;
    const keyPrefix = stepModal.target === 'branch' ? 'branch_step' : 'step';
    const nextStep: FlowStepDef = {
      key: existingKey || `${keyPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      kind: stepModal.kind,
      name,
      approver,
      approver_name: approverName,
      ...(nextConditions.length > 0 ? { conditions: nextConditions } : {}),
    };

    if (stepModal.target === 'branch' && stepModal.branchIndex !== null) {
      const branchIndex = stepModal.branchIndex;
      const editIndex = stepModal.index;
      const insertIndex = stepModal.insertIndex;
      // 编辑替换原位置；新建时 insertIndex 有值 → 插入到该位置，否则追加到末尾
      const applyToBranch = (branch: FlowBranchDef): FlowBranchDef => {
        const steps = Array.isArray(branch.steps) ? branch.steps : [];
        if (editIndex !== null) {
          return {
            ...branch,
            steps: steps.map((item, stepIndex) => (stepIndex === editIndex ? nextStep : item)),
          };
        }
        if (insertIndex !== null && insertIndex !== undefined) {
          const pos = Math.min(Math.max(insertIndex, 0), steps.length);
          return { ...branch, steps: [...steps.slice(0, pos), nextStep, ...steps.slice(pos)] };
        }
        return { ...branch, steps: [...steps, nextStep] };
      };
      if (isLaneBranch) {
        const nodeIndex = stepModal.branchNodeIndex as number;
        setFlowSteps((prev) => prev.map((node, index) => {
          if (index !== nodeIndex || node.kind !== 'branch') return node;
          return {
            ...node,
            branches: (node.branches || []).map((branch, bi) => (
              bi === branchIndex ? applyToBranch(branch) : branch
            )),
          };
        }));
      } else {
        setBranchModal((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            branches: prev.branches.map((branch, index) => (
              index === branchIndex ? applyToBranch(branch) : branch
            )),
          };
        });
      }
    } else {
      setFlowSteps((prev) => {
        if (stepModal.index !== null) {
          return prev.map((step, index) => (index === stepModal.index ? nextStep : step));
        }
        // v20.29.0：新建时若指定 insertIndex 则插入到该位置，否则追加到末尾
        if (stepModal.insertIndex !== null && stepModal.insertIndex !== undefined) {
          const pos = Math.min(Math.max(stepModal.insertIndex, 0), prev.length);
          return [...prev.slice(0, pos), nextStep, ...prev.slice(pos)];
        }
        return [...prev, nextStep];
      });
    }
    setStepModal(null);
    setConditionsExpanded(false);
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= flowSteps.length) return;
    setFlowSteps((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  };

  const removeStep = (index: number) => {
    setFlowSteps((prev) => prev.filter((_, i) => i !== index));
  };

  // v20.31.0：顶层卡片链拖拽结束 → arrayMove 写回 flowSteps 顺序
  const handleTopDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = flowSteps.findIndex((step, index) => topStepSortableId(step, index) === active.id);
    const newIndex = flowSteps.findIndex((step, index) => topStepSortableId(step, index) === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    setFlowSteps((prev) => arrayMove(prev, oldIndex, newIndex));
  };

  // v20.31.0：分支泳道内拖拽结束 → arrayMove 写回 flowSteps[nodeIndex].branches[branchIndex].steps
  const handleBranchDragEnd = (nodeIndex: number, branchIndex: number, event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setFlowSteps((prev) => prev.map((node, index) => {
      if (index !== nodeIndex || node.kind !== 'branch') return node;
      return {
        ...node,
        branches: (node.branches || []).map((branch, bi) => {
          if (bi !== branchIndex) return branch;
          const steps = Array.isArray(branch.steps) ? branch.steps : [];
          const oldIndex = steps.findIndex((step, si) => branchStepSortableId(step, branchIndex, si) === active.id);
          const newIndex = steps.findIndex((step, si) => branchStepSortableId(step, branchIndex, si) === over.id);
          if (oldIndex === -1 || newIndex === -1) return branch;
          return { ...branch, steps: arrayMove(steps, oldIndex, newIndex) };
        }),
      };
    }));
  };

  // ════════════════════════════════════════════════════════
  // v20.23.0：分支节点编辑
  // ════════════════════════════════════════════════════════
  const openAddBranchNode = (insertIndex: number | null = null) => {
    setInsertMenuIndex(null);
    setBranchModal({
      index: null,
      insertIndex,
      name: '分支节点',
      branches: [createEmptyBranchDraft()],
    });
  };

  const openEditBranchNode = (index: number) => {
    const node = flowSteps[index];
    if (!node || node.kind !== 'branch') return;
    setBranchModal({
      index,
      insertIndex: null,
      name: node.name || '',
      branches: (node.branches || []).map((branch) => ({
        key: branch.key || genBranchKey(),
        name: branch.name || '',
        isDefault: Boolean(branch.isDefault),
        conditions: (branch.conditions || []).map((cond) => ({
          field: cond.field || '',
          op: cond.op || 'eq',
          value: Array.isArray(cond.value) ? [...cond.value] : cond.value,
        })),
        steps: (branch.steps || []).map((step) => normalizeStepFromApi(step)),
      })),
    });
  };

  const removeBranchNode = (index: number) => {
    setFlowSteps((prev) => prev.filter((_, i) => i !== index));
  };

  const removeBranchFromNode = (nodeIndex: number, branchIndex: number) => {
    setFlowSteps((prev) => prev.map((step, index) => {
      if (index !== nodeIndex || step.kind !== 'branch') return step;
      return {
        ...step,
        branches: (step.branches || []).filter((_, idx) => idx !== branchIndex),
      };
    }));
  };

  const toggleBranchNodeExpanded = (key: string) => {
    setExpandedBranchNodes((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const updateBranchModal = (updater: (prev: BranchModalState) => BranchModalState) => {
    setBranchModal((prev) => (prev ? updater(prev) : prev));
  };

  const addBranchDraft = () => {
    updateBranchModal((prev) => ({ ...prev, branches: [...prev.branches, createEmptyBranchDraft()] }));
  };

  const removeBranchDraft = (branchIndex: number) => {
    updateBranchModal((prev) => ({
      ...prev,
      branches: prev.branches.filter((_, index) => index !== branchIndex),
    }));
  };

  const updateBranchDraft = (branchIndex: number, patch: Partial<FlowBranchDef>) => {
    updateBranchModal((prev) => ({
      ...prev,
      branches: prev.branches.map((branch, index) => (
        index === branchIndex ? { ...branch, ...patch } : branch
      )),
    }));
  };

  const addBranchCondition = (branchIndex: number) => {
    updateBranchModal((prev) => ({
      ...prev,
      branches: prev.branches.map((branch, index) => (
        index === branchIndex
          ? { ...branch, conditions: [...branch.conditions, { field: '', op: '', value: '' }] }
          : branch
      )),
    }));
  };

  const updateBranchCondition = (branchIndex: number, condIndex: number, patch: Partial<ApprovalCondition>) => {
    updateBranchModal((prev) => ({
      ...prev,
      branches: prev.branches.map((branch, index) => (
        index === branchIndex
          ? {
              ...branch,
              conditions: branch.conditions.map((cond, idx) => (
                idx === condIndex ? { ...cond, ...patch } : cond
              )),
            }
          : branch
      )),
    }));
  };

  const removeBranchCondition = (branchIndex: number, condIndex: number) => {
    updateBranchModal((prev) => ({
      ...prev,
      branches: prev.branches.map((branch, index) => (
        index === branchIndex
          ? { ...branch, conditions: branch.conditions.filter((_, idx) => idx !== condIndex) }
          : branch
      )),
    }));
  };

  const handleBranchConditionFieldChange = (branchIndex: number, condIndex: number, fieldKey: string) => {
    const branch = branchModal?.branches[branchIndex];
    const prevCond = branch?.conditions[condIndex];
    const fieldDef = formFields.find((field) => field.key === fieldKey);
    const allowedOps = allowedOpsForFieldType(fieldDef?.type);
    const prevOp = String(prevCond?.op || '');
    const nextOp = (allowedOps as string[]).includes(prevOp) ? prevOp : (allowedOps[0] || '');
    const nextValue = nextOp === 'in' ? [] : nextOp === 'exists' ? true : '';
    updateBranchCondition(branchIndex, condIndex, { field: fieldKey, op: nextOp, value: nextValue });
  };

  const handleBranchConditionOpChange = (branchIndex: number, condIndex: number, op: string) => {
    const nextValue = op === 'in' ? [] : op === 'exists' ? true : '';
    updateBranchCondition(branchIndex, condIndex, { op: op as ConditionOp, value: nextValue });
  };

  const removeBranchStep = (branchIndex: number, stepIndex: number) => {
    updateBranchModal((prev) => ({
      ...prev,
      branches: prev.branches.map((branch, index) => (
        index === branchIndex
          ? { ...branch, steps: branch.steps.filter((_, idx) => idx !== stepIndex) }
          : branch
      )),
    }));
  };

  const saveBranchModal = () => {
    if (!branchModal) return;
    const nodeName = branchModal.name.trim();
    if (!nodeName) {
      toast.error('请填写分支节点名称');
      return;
    }
    if (branchModal.branches.length < 2) {
      toast.error('分支节点至少需要 2 个分支');
      return;
    }
    const defaultCount = branchModal.branches.filter((branch) => branch.isDefault).length;
    if (defaultCount > 1) {
      toast.error('分支节点最多只能有一个默认分支');
      return;
    }
    if (!branchModal.branches.some((branch) => !branch.isDefault)) {
      toast.error('至少需要 1 个非默认分支');
      return;
    }

    const normalizedBranches: FlowBranchDef[] = [];
    const usedBranchKeys = new Set<string>();
    for (let branchIndex = 0; branchIndex < branchModal.branches.length; branchIndex++) {
      const branch = branchModal.branches[branchIndex];
      const branchName = branch.name.trim();
      if (!branchName) {
        toast.error(`请填写第 ${branchIndex + 1} 个分支的名称`);
        return;
      }
      if (!Array.isArray(branch.steps) || branch.steps.length === 0) {
        toast.error(`分支「${branchName}」至少需要 1 个步骤`);
        return;
      }
      if (!branch.steps.some((step) => step.kind === 'approval')) {
        toast.error(`分支「${branchName}」至少需要 1 个审批步骤`);
        return;
      }
      let branchKey = String(branch.key || '').trim();
      if (!branchKey || usedBranchKeys.has(branchKey)) branchKey = genBranchKey();
      usedBranchKeys.add(branchKey);

      let conditions: ApprovalCondition[] = [];
      if (!branch.isDefault) {
        if (!Array.isArray(branch.conditions) || branch.conditions.length === 0) {
          toast.error(`分支「${branchName}」至少需要配置 1 条条件`);
          return;
        }
        const normalizedConditions = normalizeConditionList(branch.conditions, `分支「${branchName}」`);
        if (!normalizedConditions) return;
        conditions = normalizedConditions;
      }
      normalizedBranches.push({
        key: branchKey,
        name: branchName,
        conditions,
        isDefault: Boolean(branch.isDefault),
        steps: branch.steps,
      });
    }

    const existingNode = branchModal.index !== null ? flowSteps[branchModal.index] : null;
    const nextNode: FlowStepDef = {
      key: existingNode?.key || genBranchKey(),
      kind: 'branch',
      name: nodeName,
      branches: normalizedBranches,
    };
    setFlowSteps((prev) => {
      if (branchModal.index !== null) {
        return prev.map((step, index) => (index === branchModal.index ? nextNode : step));
      }
      // v20.29.0：新建分支节点时支持指定插入位置
      if (branchModal.insertIndex !== null && branchModal.insertIndex !== undefined) {
        const pos = Math.min(Math.max(branchModal.insertIndex, 0), prev.length);
        return [...prev.slice(0, pos), nextNode, ...prev.slice(pos)];
      }
      return [...prev, nextNode];
    });
    setBranchModal(null);
  };

  // ════════════════════════════════════════════════════════
  // 保存模板
  // ════════════════════════════════════════════════════════
  const handleSaveFlow = async () => {
    if (!isAdmin) {
      toast.error('仅超级管理员可保存审批流模板');
      return;
    }
    const name = refName.trim();
    if (!name) { toast.error('请填写模板名称'); return; }
    if (name.length > 100) { toast.error('模板名称不能超过 100 个字符'); return; }
    if (!(FLOW_CATEGORIES as readonly string[]).includes(refCategory)) {
      toast.error('请选择所属分类');
      return;
    }

    // v20.19.0：方案 B — 业务类型 UI 隐藏，新建默认 other，编辑保留原值
    const businessType = editingId && BUSINESS_TYPE_REGEX.test(refBusinessType)
      ? refBusinessType
      : DEFAULT_BUSINESS_TYPE;

    const keys = new Set<string>();
    for (const field of formFields) {
      if (!FIELD_KEY_REGEX.test(field.key)) {
        toast.error(`字段「${field.title}」的 key 不合法`);
        return;
      }
      if (keys.has(field.key)) {
        toast.error(`字段 key「${field.key}」重复`);
        return;
      }
      keys.add(field.key);
      if (OPTIONS_FIELD_TYPES.includes(field.type) && (!Array.isArray(field.options) || field.options.length === 0)) {
        toast.error(`字段「${field.title}」必须配置选项`);
        return;
      }
      if (field.type === 'table') {
        const cols = Array.isArray(field.columns) ? field.columns : [];
        if (cols.length === 0) {
          toast.error(`明细表格「${field.title}」至少需要配置 1 列`);
          return;
        }
        const colKeys = new Set<string>();
        for (const col of cols) {
          if (!FIELD_KEY_REGEX.test(col.key)) {
            toast.error(`明细表格「${field.title}」存在不合法的列 key`);
            return;
          }
          if (colKeys.has(col.key)) {
            toast.error(`明细表格「${field.title}」列 key「${col.key}」重复`);
            return;
          }
          colKeys.add(col.key);
          if (!col.title.trim()) {
            toast.error(`明细表格「${field.title}」存在未填写标题的列`);
            return;
          }
          if (col.type === 'select' && (!Array.isArray(col.options) || col.options.length === 0)) {
            toast.error(`明细表格「${field.title}」的下拉列「${col.title}」必须配置选项`);
            return;
          }
        }
      }
    }

    // v20.23.0：分支内部步骤同样计入审批步骤数与审批人校验
    const leafSteps = collectLeafSteps(flowSteps);
    if (!leafSteps.some((step) => step.kind === 'approval')) {
      toast.error('审批流程至少需要 1 个审批步骤');
      return;
    }
    if (leafSteps.some((step) => {
      const type = getStepApproverType(step);
      if (step.kind === 'cc') return type !== 'user' || !normApproverId(step);
      if (type === 'user') return !normApproverId(step);
      if (type === 'role') return !step.approver?.roleId;
      return false; // self_select 无需配置
    })) {
      toast.error('每个流程步骤都必须配置审批人');
      return;
    }

    const serializeLeafStep = (step: FlowStepDef) => ({
      key: step.key,
      kind: step.kind,
      name: step.name,
      approver: buildStepApproverPayload(step),
      ...(Array.isArray(step.conditions) && step.conditions.length > 0
        ? { conditions: step.conditions }
        : {}),
    });

    const payload = {
      name,
      description: refDescription.trim(),
      category: refCategory,
      business_type: businessType,
      is_active: refIsActive,
      form_schema: formFields.map((field) => ({
        ...field,
        colSpan: normalizeColSpan(field.colSpan),
        required: field.type === 'description' ? false : Boolean(field.required),
        ...(OPTIONS_FIELD_TYPES.includes(field.type) ? { options: field.options || [] } : {}),
        ...(field.type === 'table' ? {
          columns: (field.columns || []).map((col) => ({
            key: col.key,
            type: col.type,
            title: col.title,
            required: Boolean(col.required),
            ...(col.type === 'select' ? { options: col.options || [] } : {}),
          })),
        } : {}),
      })),
      steps: flowSteps.map((step) => {
        if (step.kind === 'branch') {
          return {
            key: step.key,
            kind: 'branch',
            name: step.name,
            branches: (step.branches || []).map((branch) => ({
              key: branch.key,
              name: branch.name,
              conditions: branch.isDefault ? [] : branch.conditions,
              isDefault: Boolean(branch.isDefault),
              steps: (branch.steps || []).map(serializeLeafStep),
            })),
          };
        }
        return serializeLeafStep(step);
      }),
      conditions: [],
    };

    setSaving(true);
    try {
      const url = editingId
        ? `/api/oa/approval-flow-defs/${editingId}`
        : '/api/oa/approval-flow-defs';
      const resp = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        toast.error(json.error || '保存失败');
        return;
      }
      toast.success(editingId ? '模板已更新' : '模板已创建');
      if (!editingId && json.data?.id) {
        setLastCreated({ id: json.data.id, name: json.data.name || name });
      }
      setMode('list');
      setEditingId(null);
      setPage(1);
    } catch (err: any) {
      toast.error('保存异常: ' + (err.message || '未知错误'));
    } finally {
      setSaving(false);
    }
  };

  // ============================================================
  // 渲染：列表页
  // ============================================================
  if (mode === 'list') {
    const totalPages = pagination.totalPages || 1;
    const groupedFlows = FLOW_CATEGORIES
      .map((category) => ({
        category,
        flows: flows.filter((flow) => {
          const flowCategory = flow.category && (FLOW_CATEGORIES as readonly string[]).includes(flow.category)
            ? flow.category
            : '其他';
          return flowCategory === category;
        }),
      }))
      .filter((group) => group.flows.length > 0);
    return (
      <div className="min-h-screen bg-slate-50 text-slate-800">
        <div className="px-4 md:px-6 py-4 md:py-5 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-xl bg-slate-100 flex items-center justify-center">
              <Settings size={20} className="text-slate-600" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">⚙️ 审批流设计</h1>
              <p className="text-xs text-slate-500 mt-0.5">自助配置审批模板、表单字段与审批步骤</p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigateTo('oaApproval')}
                className="px-3 py-2 rounded-lg text-xs text-slate-600 border border-slate-200 bg-white hover:bg-slate-50"
              >
                返回 OA 审批
              </button>
              {isAdmin && (
                <button
                  type="button"
                  data-testid="oa-flow-new"
                  onClick={openCreate}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 transition-all flex items-center gap-2 shadow-sm shadow-emerald-200"
                >
                  <Plus size={16} />
                  新建审批流
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="px-4 md:px-6 py-5 max-w-[1200px]">
          {!isAdmin && (
            <div className="mb-4 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              当前为只读视图：仅超级管理员可新建、编辑、启用/停用或删除审批流模板。
            </div>
          )}

          {lastCreated && (
            <div
              data-testid="oa-flow-created-banner"
              className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <span>模板「{lastCreated.name}」已创建，可以立即用它发起审批。</span>
              <button
                type="button"
                onClick={() => launchWithFlow(lastCreated.id)}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 flex items-center gap-1.5"
              >
                <Sparkles size={13} />
                用此模板发起审批
              </button>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 size={30} className="animate-spin text-slate-300" />
              </div>
            ) : flows.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-slate-400 gap-3">
                <FileText size={44} className="text-slate-200" />
                <p className="text-sm">暂无审批流模板</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {groupedFlows.map((group) => (
                  <section key={group.category} data-testid={`oa-flow-category-${group.category}`}>
                    <div className="px-4 md:px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center gap-2">
                      <span className="text-sm">{FLOW_CATEGORY_EMOJI[group.category] || '📁'}</span>
                      <h2 className="text-xs font-semibold text-slate-600">{group.category}的流程</h2>
                      <span className="text-[11px] text-slate-400">（{group.flows.length}）</span>
                    </div>
                    <div className="divide-y divide-slate-100">
                {group.flows.map((flow) => (
                  <div key={flow.id} data-testid={`oa-flow-row-${flow.id}`} className="p-4 md:p-5 flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-slate-800">{flow.name}</h3>
                        <span className="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 text-slate-600 border border-slate-200">
                          {flow.category && (FLOW_CATEGORIES as readonly string[]).includes(flow.category) ? flow.category : '其他'}
                        </span>
                        {flow.is_active ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-50 text-green-700 border border-green-200">启用</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">停用</span>
                        )}
                      </div>
                      {flow.description && (
                        <p className="text-xs text-slate-500 mt-1.5">{flow.description}</p>
                      )}
                      <div className="flex items-center gap-4 text-xs text-slate-400 mt-2 flex-wrap">
                        <span>审批步骤 {flow.steps_count ?? 0} 个（审批 {flow.approval_steps_count ?? 0} / 抄送 {flow.cc_steps_count ?? 0}）</span>
                        <span>表单字段 {flow.form_schema_count ?? (flow.form_schema?.length || 0)} 个</span>
                        <span>更新于 {formatTime(flow.updated_at)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                      {flow.is_active && (
                        <button
                          type="button"
                          onClick={() => launchWithFlow(flow.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200 hover:bg-emerald-100"
                        >
                          发起审批
                        </button>
                      )}
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(flow.id)}
                            className="px-3 py-1.5 rounded-lg bg-white text-slate-600 text-xs font-medium border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-1"
                          >
                            <Edit size={13} /> 编辑
                          </button>
                          <button
                            type="button"
                            data-testid={`oa-flow-duplicate-${flow.id}`}
                            onClick={() => void openDuplicate(flow.id)}
                            className="px-3 py-1.5 rounded-lg bg-violet-50 text-violet-700 text-xs font-medium border border-violet-200 hover:bg-violet-100 inline-flex items-center gap-1"
                          >
                            <Copy size={13} /> 复制模板
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleFlow(flow)}
                            className="px-3 py-1.5 rounded-lg bg-white text-slate-600 text-xs font-medium border border-slate-200 hover:bg-slate-50"
                          >
                            {flow.is_active ? '停用' : '启用'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteFlow(flow)}
                            className="px-3 py-1.5 rounded-lg bg-red-50 text-red-500 text-xs font-medium border border-red-200 hover:bg-red-100 inline-flex items-center gap-1"
                          >
                            <Trash2 size={13} /> 删除
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 mt-4 text-xs text-slate-500">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
              >
                <ChevronLeft size={14} /> 上一页
              </button>
              <span>第 {page} / {totalPages} 页（共 {pagination.total} 条）</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
              >
                下一页 <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================
  // v20.29.0：流程卡片链 · 节点间「+」插入槽（连接线 + 圆形按钮 + 插入菜单）
  // ============================================================
  const renderInsertSlot = (insertIndex: number) => {
    const menuOpen = insertMenuIndex === insertIndex;
    const pick = (action: () => void | Promise<void>) => {
      setInsertMenuIndex(null);
      void action();
    };
    return (
      <div className="relative flex flex-col items-center" data-flow-insert-slot={insertIndex}>
        <div className="h-3 border-l-2 border-slate-300" />
        <button
          type="button"
          data-testid={`oa-flow-insert-btn-${insertIndex}`}
          aria-label={`在位置 ${insertIndex + 1} 插入步骤`}
          aria-expanded={menuOpen}
          onClick={() => setInsertMenuIndex((prev) => (prev === insertIndex ? null : insertIndex))}
          className="relative z-10 flex size-6 items-center justify-center rounded-full border-2 border-slate-300 bg-white text-slate-500 shadow-sm transition-colors hover:border-emerald-500 hover:text-emerald-600"
        >
          <Plus size={14} />
        </button>
        <div className="h-3 border-l-2 border-slate-300" />
        {menuOpen && (
          <>
            <div
              data-testid="oa-flow-insert-menu-backdrop"
              className="fixed inset-0 z-[15]"
              onClick={() => setInsertMenuIndex(null)}
            />
            <div
              data-testid="oa-flow-insert-menu"
              className="absolute left-1/2 top-full z-20 mt-1 flex w-40 -translate-x-1/2 flex-col gap-0.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
            >
              <button
                type="button"
                data-testid="oa-flow-insert-menu-approval"
                onClick={() => pick(() => openAddStep('approval', insertIndex))}
                className="rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
              >
                ➕ 审批步骤
              </button>
              <button
                type="button"
                data-testid="oa-flow-insert-menu-cc"
                onClick={() => pick(() => openAddStep('cc', insertIndex))}
                className="rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-sky-50 hover:text-sky-700"
              >
                📤 抄送步骤
              </button>
              <button
                type="button"
                data-testid="oa-flow-insert-menu-branch"
                onClick={() => pick(() => openAddBranchNode(insertIndex))}
                className="rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-violet-50 hover:text-violet-700"
              >
                📁 条件分支
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  // ============================================================
  // v20.30.0：泳道分支内「+」插入槽（小型圆按钮 + 内联菜单：仅审批/抄送，不允许嵌套分支）
  // ============================================================
  const renderBranchInsertSlot = (nodeIndex: number, branchIndex: number, insertIndex: number) => {
    const menuOpen =
      branchInsertMenu?.nodeIndex === nodeIndex &&
      branchInsertMenu?.branchIndex === branchIndex &&
      branchInsertMenu?.insertIndex === insertIndex;
    const pick = (action: () => void | Promise<void>) => {
      setBranchInsertMenu(null);
      void action();
    };
    return (
      <div className="flex flex-col items-center py-0.5">
        <button
          type="button"
          data-testid={`oa-branch-insert-btn-${nodeIndex}-${branchIndex}-${insertIndex}`}
          aria-label={`在分支位置 ${insertIndex + 1} 插入步骤`}
          aria-expanded={menuOpen}
          onClick={() => setBranchInsertMenu((prev) => (
            prev &&
            prev.nodeIndex === nodeIndex &&
            prev.branchIndex === branchIndex &&
            prev.insertIndex === insertIndex
              ? null
              : { nodeIndex, branchIndex, insertIndex }
          ))}
          className="flex size-5 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 shadow-sm transition-colors hover:border-emerald-500 hover:text-emerald-600"
        >
          <Plus size={12} />
        </button>
        {menuOpen && (
          <div
            data-testid="oa-branch-insert-menu"
            className="mt-1 flex w-36 flex-col gap-0.5 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
          >
            <button
              type="button"
              data-testid="oa-branch-insert-menu-approval"
              onClick={() => pick(() => openAddLaneBranchStep(nodeIndex, branchIndex, 'approval', insertIndex))}
              className="rounded-md px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
            >
              ➕ 审批步骤
            </button>
            <button
              type="button"
              data-testid="oa-branch-insert-menu-cc"
              onClick={() => pick(() => openAddLaneBranchStep(nodeIndex, branchIndex, 'cc', insertIndex))}
              className="rounded-md px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-sky-50 hover:text-sky-700"
            >
              📤 抄送步骤
            </button>
          </div>
        )}
      </div>
    );
  };

  // ============================================================
  // 渲染：编辑页
  // ============================================================
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <div className="sticky top-0 z-30 px-4 md:px-6 py-3.5 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex items-center gap-3 max-w-[1100px] mx-auto">
          <button
            type="button"
            onClick={() => { setMode('list'); resetEditor(); }}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="返回列表"
          >
            <ChevronLeft size={18} />
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 truncate">
              {editingId ? `编辑审批流：${refName || '未命名'}` : '新建审批流'}
            </h1>
            <p className="text-[11px] text-slate-400">Phase A · 列表式表单与流程设计（不支持拖拽）</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setMode('list'); resetEditor(); }}
              className="px-3 py-2 rounded-lg text-xs text-slate-600 border border-slate-200 bg-white hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="button"
              data-testid="oa-flow-save"
              onClick={handleSaveFlow}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? '保存中…' : '保存模板'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 max-w-[1100px] mx-auto mt-3 overflow-x-auto">
          {[
            { id: 1 as const, label: '基础信息' },
            { id: 2 as const, label: `表单设计 (${formFields.length})` },
            { id: 3 as const, label: `流程设计 (${flowSteps.length})` },
            { id: 4 as const, label: '高级设置' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`oa-flow-tab-${item.id}`}
              onClick={() => setEditorTab(item.id)}
              className={`px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                editorTab === item.id
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 md:px-6 py-5 max-w-[1100px] mx-auto">
        {/* Tab 1 基础信息 */}
        {editorTab === 1 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 max-w-2xl">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                模板名称 <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                data-testid="oa-flow-name"
                className={inputClass}
                maxLength={100}
                placeholder="例如：报销审批流"
                value={refName}
                onChange={(e) => setRefName(e.target.value)}
              />
              <p className="text-[11px] text-slate-400 mt-1">{refName.length}/100</p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">模板说明</label>
              <textarea
                className={`${inputClass} h-20 resize-none`}
                placeholder="可选，说明该审批流的适用场景"
                value={refDescription}
                onChange={(e) => setRefDescription(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                所属分类 <span className="text-red-400">*</span>
              </label>
              <select
                data-testid="oa-flow-category"
                className={inputClass}
                value={refCategory}
                onChange={(e) => setRefCategory(e.target.value)}
              >
                {FLOW_CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400 mt-1">
                所属分类用于分组展示；业务类型已隐藏，系统自动使用默认业务标识
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setRefIsActive((v) => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${refIsActive ? 'bg-emerald-500' : 'bg-slate-300'}`}
                aria-label="启用状态"
              >
                <span className={`inline-block size-4 transform rounded-full bg-white transition-transform ${refIsActive ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
              <span className="text-sm text-slate-700">{refIsActive ? '启用' : '停用'}</span>
            </div>
          </div>
        )}

        {/* Tab 2 表单设计 */}
        {editorTab === 2 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {/* 左栏：字段设计器 */}
            <div className="space-y-4 min-w-0">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">表单字段设计</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">form_schema 为空时，发起审批将使用旧版 title / type / content 默认表单</p>
                </div>
                <button
                  type="button"
                  data-testid="oa-flow-add-field"
                  onClick={openAddField}
                  className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> 添加字段
                </button>
              </div>

              {/* v20.18.0：排版提示 */}
              <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-[11px] text-sky-700 leading-relaxed">
                列表形式按字段顺序排列，实际渲染时按列宽（colSpan）布局；6 为整行，3 为半行，2 为一行三列，1 为一行六列
              </div>

              {formFields.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-14 text-center text-slate-400 text-sm">
                  暂未配置表单字段，发起审批时将使用旧版默认表单
                </div>
              ) : (
                <div className="space-y-2">
                  {formFields.map((field, index) => (
                    <div key={`${field.key}-${index}`} data-testid={`oa-field-row-${field.key}`} className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="size-8 shrink-0 rounded-lg bg-slate-100 text-slate-500 text-xs font-bold flex items-center justify-center">
                          {FIELD_TYPES.find((t) => t.value === field.type)?.icon || '•'}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-slate-800">{field.title}</span>
                            <code className="text-[11px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">{field.key}</code>
                            <span className="text-[11px] text-slate-500">{FIELD_TYPE_LABEL[field.type] || field.type}</span>
                            <span
                              data-testid={`oa-field-colspan-${field.key}`}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-600 border border-sky-100"
                            >
                              列宽：{normalizeColSpan(field.colSpan)}
                            </span>
                            {field.type === 'table' && (
                              <span
                                data-testid={`oa-field-columns-count-${field.key}`}
                                className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-100"
                              >
                                {Array.isArray(field.columns) ? field.columns.length : 0} 列
                              </span>
                            )}
                            {field.required && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-50 text-red-500 border border-red-100">必填</span>
                            )}
                          </div>
                          {OPTIONS_FIELD_TYPES.includes(field.type) && Array.isArray(field.options) && field.options.length > 0 && (
                            <p className="text-[11px] text-slate-400 mt-1">选项：{field.options.join(' / ')}</p>
                          )}
                          {field.type === 'description' && field.placeholder && (
                            <p className="text-[11px] text-slate-400 mt-1">说明：{field.placeholder}</p>
                          )}
                          {field.type === 'table' && Array.isArray(field.columns) && field.columns.length > 0 && (
                            <p className="text-[11px] text-slate-400 mt-1">
                              列：{field.columns.map((col) => `${col.title}(${FIELD_TYPE_LABEL[col.type] || col.type}${col.required ? '·必填' : ''})`).join(' / ')}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => moveField(index, -1)} disabled={index === 0} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="上移">
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" onClick={() => moveField(index, 1)} disabled={index === formFields.length - 1} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="下移">
                          <ArrowDown size={14} />
                        </button>
                        <button type="button" onClick={() => openEditField(index)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" title="编辑">
                          <Edit size={14} />
                        </button>
                        <button type="button" onClick={() => removeField(index)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50" title="删除">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 右栏：实时预览（v20.31.8） */}
            <div className="min-w-0 lg:sticky lg:top-4">
              <FormSchemaPreview schema={formFields} />
            </div>
          </div>
        )}

        {/* Tab 3 流程设计 */}
        {editorTab === 3 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">审批流程设计</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">串行审批：至少 1 个审批步骤；抄送步骤仅在最终通过时发送通知；点击节点间 + 可在任意位置插入</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="oa-flow-add-approval"
                  onClick={() => openAddStep('approval')}
                  className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> 添加审批步骤
                </button>
                <button
                  type="button"
                  data-testid="oa-flow-add-cc"
                  onClick={() => openAddStep('cc')}
                  className="px-3 py-2 rounded-lg bg-sky-600 text-white text-xs font-medium hover:bg-sky-500 inline-flex items-center gap-1.5"
                >
                  <Bell size={14} /> 添加抄送步骤
                </button>
                <button
                  type="button"
                  data-testid="oa-flow-add-branch"
                  onClick={() => openAddBranchNode()}
                  className="px-3 py-2 rounded-lg bg-violet-600 text-white text-xs font-medium hover:bg-violet-500 inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> 添加分支节点
                </button>
              </div>
            </div>

            {/* v20.29.0：垂直卡片链（发起人锚点 → 节点/插入槽 → 结束锚点），顶部 3 个追加按钮保留兼容 */}
            {/* v20.31.0：顶层真拖拽排序 DndContext + SortableContext（仅手柄可拖，插入槽不参与排序） */}
            <DndContext
              id="top-flow-dnd"
              sensors={topSensors}
              collisionDetection={closestCenter}
              onDragEnd={handleTopDragEnd}
            >
            <SortableContext
              items={flowSteps.map((step, index) => topStepSortableId(step, index))}
              strategy={verticalListSortingStrategy}
            >
            <div className="mx-auto flex w-full max-w-3xl flex-col items-stretch">
              <div
                data-testid="oa-flow-start-anchor"
                className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm">
                  👤
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-800">发起人</div>
                  <div className="text-[11px] text-slate-400">提交审批后进入流程</div>
                </div>
              </div>

              {flowSteps.length === 0 ? (
                <>
                  {renderInsertSlot(0)}
                  <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-10 text-center text-slate-400 text-sm">
                    暂未配置流程步骤，请至少添加 1 个审批步骤
                  </div>
                </>
              ) : (
                flowSteps.map((step, index) => {
                  if (step.kind === 'branch') {
                    const nodeKey = String(step.key || index);
                    const expanded = Boolean(expandedBranchNodes[nodeKey]);
                    const branches = Array.isArray(step.branches) ? step.branches : [];
                    const innerStepCount = branches.reduce(
                      (sum, branch) => sum + (Array.isArray(branch.steps) ? branch.steps.length : 0),
                      0,
                    );
                    // v20.30.0：默认分支排最后（仅渲染排序，数据数组与分支下标不变；非默认分支保持原顺序）
                    const sortedBranches = branches
                      .map((branch, branchIndex) => ({ branch, branchIndex }))
                      .sort((a, b) => Number(Boolean(a.branch.isDefault)) - Number(Boolean(b.branch.isDefault)));
                    return (
                      <Fragment key={`branch-${nodeKey}-${index}`}>
                        {renderInsertSlot(index)}
                        <SortableCard id={topStepSortableId(step, index)}>
                          {(handle) => (
                        <div
                          data-testid={`oa-branch-node-${index}`}
                          className="bg-white rounded-xl border border-violet-200 overflow-hidden"
                        >
                        <div className="px-4 py-3 flex items-center justify-between gap-3 bg-violet-50/40">
                          <button
                            type="button"
                            {...handle.attributes}
                            {...handle.listeners}
                            data-testid={`oa-step-drag-handle-${index}`}
                            aria-label="拖拽排序"
                            title="拖拽排序"
                            className="flex shrink-0 cursor-grab touch-none items-center justify-center rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
                          >
                            <GripVertical size={14} />
                          </button>
                          <button
                            type="button"
                            data-testid={`oa-branch-toggle-${index}`}
                            onClick={() => toggleBranchNodeExpanded(nodeKey)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left"
                            aria-expanded={expanded}
                          >
                            <span className="size-7 shrink-0 rounded-full bg-violet-100 text-violet-700 text-xs font-bold flex items-center justify-center">
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-slate-800">📁 {step.name}</span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border bg-violet-50 text-violet-700 border-violet-200">
                                  分支节点
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {branches.length} 个分支 · {innerStepCount} 个步骤
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400 mt-1">
                                按条件命中分支执行内部步骤；条件都不满足时走默认分支
                              </p>
                            </div>
                            <span className="ml-auto text-slate-400 shrink-0">
                              {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button type="button" onClick={() => moveStep(index, -1)} disabled={index === 0} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="上移">
                              <ArrowUp size={14} />
                            </button>
                            <button type="button" onClick={() => moveStep(index, 1)} disabled={index === flowSteps.length - 1} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="下移">
                              <ArrowDown size={14} />
                            </button>
                            <button
                              type="button"
                              data-testid={`oa-branch-edit-node-${index}`}
                              onClick={() => openEditBranchNode(index)}
                              className="px-2 py-1 rounded-lg text-[11px] text-slate-600 border border-slate-200 hover:bg-slate-50"
                            >
                              编辑节点
                            </button>
                            <button
                              type="button"
                              data-testid={`oa-branch-delete-node-${index}`}
                              onClick={() => removeBranchNode(index)}
                              className="px-2 py-1 rounded-lg text-[11px] text-red-500 border border-red-200 hover:bg-red-50"
                            >
                              删除节点
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="p-3 border-t border-violet-100 bg-slate-50/50">
                            {/* v20.30.0：if-else 泳道卡片——多分支横向并排，内部步骤链可内联编辑/删除/插入 */}
                            <div className="flex gap-3 overflow-x-auto pb-1">
                              {sortedBranches.map(({ branch, branchIndex }, displayIndex) => {
                                const branchSteps = Array.isArray(branch.steps) ? branch.steps : [];
                                return (
                                  <div
                                    key={branch.key || branchIndex}
                                    data-testid={`oa-branch-card-${index}-${branchIndex}`}
                                    className="flex min-w-[200px] flex-1 flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="text-xs font-semibold text-slate-800">
                                            {branch.isDefault
                                              ? `默认：${branch.name}`
                                              : `分支 ${displayIndex + 1}：${branch.name}`}
                                          </span>
                                          {branch.isDefault && (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium border bg-amber-50 text-amber-700 border-amber-200">
                                              默认分支
                                            </span>
                                          )}
                                        </div>
                                        <p
                                          data-testid={`oa-branch-conditions-${index}-${branchIndex}`}
                                          className="text-[11px] text-violet-600 mt-1 flex items-start gap-1"
                                        >
                                          <ListChecks size={12} className="shrink-0 mt-0.5" />
                                          <span>
                                            {branch.isDefault
                                              ? '默认分支（条件都不满足时执行）'
                                              : `条件：${(branch.conditions || []).map((cond) => formatCondition(
                                                  cond,
                                                  formFields.find((field) => field.key === cond.field),
                                                )).join(' 且 ')}`}
                                          </span>
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-0.5 shrink-0">
                                        <button
                                          type="button"
                                          data-testid={`oa-branch-edit-branch-${index}-${branchIndex}`}
                                          onClick={() => openEditBranchNode(index)}
                                          className="px-1.5 py-0.5 rounded-md text-[10px] text-slate-600 border border-slate-200 hover:bg-slate-50"
                                        >
                                          编辑分支
                                        </button>
                                        <button
                                          type="button"
                                          data-testid={`oa-branch-delete-branch-${index}-${branchIndex}`}
                                          onClick={() => removeBranchFromNode(index, branchIndex)}
                                          className="px-1.5 py-0.5 rounded-md text-[10px] text-red-500 border border-red-200 hover:bg-red-50"
                                        >
                                          删除分支
                                        </button>
                                      </div>
                                    </div>

                                    <BranchLaneSortable
                                      dndId={`branch-lane-dnd-${index}-${branchIndex}`}
                                      nodeIndex={index}
                                      branchIndex={branchIndex}
                                      items={branchSteps.map((subStep, subIndex) => branchStepSortableId(subStep, branchIndex, subIndex))}
                                      onDragEnd={handleBranchDragEnd}
                                    >
                                    <div className="flex flex-col">
                                      {/* v20.30.1：与顶层一致，有步骤时也渲染 0 号槽（第一个步骤前可插入） */}
                                      {branchSteps.length > 0 && renderBranchInsertSlot(index, branchIndex, 0)}
                                      {branchSteps.length === 0 ? (
                                        <p className="rounded-lg border border-dashed border-slate-200 py-3 text-center text-[11px] text-slate-400">
                                          本分支暂无步骤——点下方 + 添加
                                        </p>
                                      ) : (
                                        branchSteps.map((subStep, subIndex) => (
                                          <Fragment key={`${subStep.key || subIndex}-${subIndex}`}>
                                            <SortableCard
                                              id={branchStepSortableId(subStep, branchIndex, subIndex)}
                                            >
                                              {(handle) => (
                                            <div
                                              data-testid={`oa-branch-step-${index}-${branchIndex}-${subIndex}`}
                                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 flex items-start justify-between gap-1.5"
                                            >
                                              <div className="flex items-start gap-1.5 min-w-0">
                                                <button
                                                  type="button"
                                                  {...handle.attributes}
                                                  {...handle.listeners}
                                                  data-testid={`oa-branch-step-drag-handle-${index}-${branchIndex}-${subIndex}`}
                                                  aria-label="拖拽排序"
                                                  title="拖拽排序"
                                                  className="mt-0.5 flex size-4 shrink-0 cursor-grab touch-none items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
                                                >
                                                  <GripVertical size={12} />
                                                </button>
                                                <span className="text-[11px] text-slate-400 shrink-0 mt-0.5">{subIndex + 1}.</span>
                                                <div className="min-w-0">
                                                  <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-xs font-medium text-slate-700 break-words">{subStep.name}</span>
                                                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border ${
                                                      subStep.kind === 'cc'
                                                        ? 'bg-sky-50 text-sky-700 border-sky-200'
                                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                    }`}>
                                                      {subStep.kind === 'cc' ? '抄送' : '审批'}
                                                    </span>
                                                  </div>
                                                  <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                                                    <UserCheck size={12} className="shrink-0" />
                                                    <span className="break-words">{stepApproverSummary(subStep)}</span>
                                                  </p>
                                                  {Array.isArray(subStep.conditions) && subStep.conditions.length > 0 && (
                                                    <p className="text-[11px] text-violet-600 mt-0.5 flex items-start gap-1">
                                                      <ListChecks size={12} className="shrink-0 mt-0.5" />
                                                      <span>
                                                        条件：{subStep.conditions.map((cond) => formatCondition(
                                                          cond,
                                                          formFields.find((field) => field.key === cond.field),
                                                        )).join(' 且 ')}
                                                      </span>
                                                    </p>
                                                  )}
                                                </div>
                                              </div>
                                              <div className="flex items-center gap-0.5 shrink-0">
                                                <button
                                                  type="button"
                                                  data-testid={`oa-branch-step-edit-${index}-${branchIndex}-${subIndex}`}
                                                  onClick={() => void openEditLaneBranchStep(index, branchIndex, subIndex)}
                                                  title="编辑步骤"
                                                  className="p-1 rounded-md text-slate-500 hover:bg-slate-100"
                                                >
                                                  <Edit size={12} />
                                                </button>
                                                <button
                                                  type="button"
                                                  data-testid={`oa-branch-step-delete-${index}-${branchIndex}-${subIndex}`}
                                                  onClick={() => removeLaneBranchStep(index, branchIndex, subIndex)}
                                                  title="删除步骤"
                                                  className="p-1 rounded-md text-red-400 hover:bg-red-50"
                                                >
                                                  <Trash2 size={12} />
                                                </button>
                                              </div>
                                            </div>
                                              )}
                                            </SortableCard>
                                            {renderBranchInsertSlot(index, branchIndex, subIndex + 1)}
                                          </Fragment>
                                        ))
                                      )}
                                      {branchSteps.length === 0 && renderBranchInsertSlot(index, branchIndex, 0)}
                                    </div>
                                    </BranchLaneSortable>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                          )}
                        </SortableCard>
                      </Fragment>
                    );
                  }
                  return (
                    <Fragment key={`step-${step.key || index}-${index}`}>
                      {renderInsertSlot(index)}
                      <SortableCard id={topStepSortableId(step, index)}>
                        {(handle) => (
                      <div data-testid={`oa-step-row-${index}`} className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        {...handle.attributes}
                        {...handle.listeners}
                        data-testid={`oa-step-drag-handle-${index}`}
                        aria-label="拖拽排序"
                        title="拖拽排序"
                        className="flex shrink-0 cursor-grab touch-none items-center justify-center rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
                      >
                        <GripVertical size={14} />
                      </button>
                      <span className="size-7 shrink-0 rounded-full bg-slate-100 text-slate-500 text-xs font-bold flex items-center justify-center">
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-slate-800">{step.name}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                            step.kind === 'cc'
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}>
                            {step.kind === 'cc' ? '抄送' : '审批'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                          <UserCheck size={12} />
                          {stepApproverSummary(step)}
                        </p>
                        {Array.isArray(step.conditions) && step.conditions.length > 0 && (
                          <p
                            data-testid={`oa-step-conditions-summary-${index}`}
                            className="text-[11px] text-violet-600 mt-1 flex items-start gap-1"
                          >
                            <ListChecks size={12} className="shrink-0 mt-0.5" />
                            <span>
                              条件：{step.conditions.map((cond) => formatCondition(
                                cond,
                                formFields.find((field) => field.key === cond.field),
                              )).join(' 且 ')}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" onClick={() => moveStep(index, -1)} disabled={index === 0} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="上移">
                        <ArrowUp size={14} />
                      </button>
                      <button type="button" onClick={() => moveStep(index, 1)} disabled={index === flowSteps.length - 1} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" title="下移">
                        <ArrowDown size={14} />
                      </button>
                      <button type="button" onClick={() => openEditStep(index)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" title="编辑">
                        <Edit size={14} />
                      </button>
                      <button type="button" onClick={() => removeStep(index)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50" title="删除">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                        )}
                      </SortableCard>
                    </Fragment>
                  );
                })
              )}

              {flowSteps.length > 0 && renderInsertSlot(flowSteps.length)}

              {/* v20.29.0：结束只读锚点 */}
              <div
                data-testid="oa-flow-end-anchor"
                className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm">
                  🏁
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-800">结束</div>
                  <div className="text-[11px] text-slate-400">流程结束</div>
                </div>
              </div>
            </div>
            </SortableContext>
            </DndContext>
          </div>
        )}

        {/* Tab 4 高级设置 */}
        {editorTab === 4 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
            <ListChecks size={40} className="mx-auto text-slate-200" />
            <p className="mt-3 text-sm text-slate-500">步骤级条件分支 + 分支节点已支持</p>
            <p className="mt-1 text-xs text-slate-400">在「流程设计」中可添加分支节点（kind=branch）按条件分流，也可在步骤/分支上配置 AND 条件</p>
          </div>
        )}
      </div>

      {/* 字段弹窗 */}
      {fieldModal && (
        <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setFieldModal(null)}>
          <div className={`bg-white rounded-2xl shadow-2xl ${fieldModal.type === 'table' ? 'max-w-2xl' : 'max-w-lg'} w-full p-6 max-h-[90vh] overflow-y-auto`} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-800">{fieldModal.index === null ? '添加表单字段' : '编辑表单字段'}</h3>
              <button type="button" onClick={() => setFieldModal(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">字段类型</label>
                <div className="flex flex-wrap gap-2">
                  {FIELD_TYPES.map((type) => (
                    <button
                      key={type.value}
                      type="button"
                      onClick={() => setFieldModal((prev) => {
                        if (!prev) return prev;
                        const nextColumns = type.value === 'table' && prev.columns.length === 0
                          ? [createEmptyTableColumn([])]
                          : prev.columns;
                        return {
                          ...prev,
                          type: type.value,
                          required: type.value === 'description' ? false : prev.required,
                          columns: nextColumns,
                        };
                      })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                        fieldModal.type === type.value
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {type.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">字段标题 <span className="text-red-400">*</span></label>
                <input
                  type="text"
                  className={inputClass}
                  placeholder="例如：报销金额"
                  value={fieldModal.title}
                  onChange={(e) => updateFieldTitle(e.target.value)}
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">字段 key <span className="text-red-400">*</span></label>
                <input
                  type="text"
                  className={inputClass}
                  placeholder="例如：amount"
                  value={fieldModal.key}
                  onChange={(e) => setFieldModal((prev) => (prev ? { ...prev, key: e.target.value, keyTouched: true } : prev))}
                />
                <p className="text-[11px] text-slate-400 mt-1">小写字母开头，仅含小写字母、数字、下划线，最长 40 位</p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">列宽（colSpan）</label>
                <select
                  data-testid="oa-field-colspan"
                  className={inputClass}
                  value={fieldModal.colSpan}
                  onChange={(e) => setFieldModal((prev) => (prev ? { ...prev, colSpan: normalizeColSpan(e.target.value) } : prev))}
                >
                  {FIELD_COLSPAN_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>

              {fieldModal.type !== 'description' && (
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fieldModal.required}
                    onChange={(e) => setFieldModal((prev) => (prev ? { ...prev, required: e.target.checked } : prev))}
                  />
                  必填字段
                </label>
              )}

              {fieldModal.type !== 'attachment' && fieldModal.type !== 'table' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    {fieldModal.type === 'description' ? '说明文字' : '占位提示（placeholder）'}
                  </label>
                  <input
                    type="text"
                    className={inputClass}
                    placeholder={fieldModal.type === 'description' ? '请输入展示给填表人的说明文字' : '选填'}
                    value={fieldModal.placeholder}
                    onChange={(e) => setFieldModal((prev) => (prev ? { ...prev, placeholder: e.target.value } : prev))}
                  />
                </div>
              )}

              {OPTIONS_FIELD_TYPES.includes(fieldModal.type) && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    选项 <span className="text-red-400">*</span>
                  </label>
                  <div className="space-y-2">
                    {fieldModal.options.map((option, optionIndex) => (
                      <div key={optionIndex} className="flex items-center gap-2">
                        <input
                          type="text"
                          data-testid={`oa-field-option-${optionIndex}`}
                          className={`${inputClass} flex-1`}
                          placeholder={`选项 ${optionIndex + 1}`}
                          value={option}
                          onChange={(e) => setFieldModal((prev) => {
                            if (!prev) return prev;
                            const next = [...prev.options];
                            next[optionIndex] = e.target.value;
                            return { ...prev, options: next };
                          })}
                        />
                        <button
                          type="button"
                          onClick={() => setFieldModal((prev) => {
                            if (!prev) return prev;
                            const next = prev.options.filter((_, i) => i !== optionIndex);
                            return { ...prev, options: next.length > 0 ? next : [''] };
                          })}
                          className="p-1.5 rounded-lg text-red-400 hover:bg-red-50"
                          title="删除选项"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      data-testid="oa-field-add-option"
                      onClick={() => setFieldModal((prev) => (prev ? { ...prev, options: [...prev.options, ''] } : prev))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                    >
                      <Plus size={13} /> 添加选项
                    </button>
                  </div>
                </div>
              )}

              {/* v20.19.0：明细表格列配置 */}
              {fieldModal.type === 'table' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-semibold text-slate-700">表格列配置</h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">至少 1 列；每列配置 key / 类型 / 标题 / 必填 / 选项</p>
                    </div>
                    <button
                      type="button"
                      data-testid="oa-table-column-add"
                      onClick={() => setFieldModal((prev) => (prev ? {
                        ...prev,
                        columns: [...prev.columns, createEmptyTableColumn(prev.columns)],
                      } : prev))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                    >
                      <Plus size={13} /> 添加列
                    </button>
                  </div>

                  <div className="space-y-2">
                    {fieldModal.columns.map((col, colIndex) => (
                      <div
                        key={colIndex}
                        data-testid={`oa-table-column-${colIndex}`}
                        className="rounded-lg border border-slate-200 bg-white p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-slate-500">第 {colIndex + 1} 列</span>
                          <button
                            type="button"
                            data-testid={`oa-table-column-remove-${colIndex}`}
                            onClick={() => setFieldModal((prev) => {
                              if (!prev) return prev;
                              const next = prev.columns.filter((_, i) => i !== colIndex);
                              return { ...prev, columns: next.length > 0 ? next : [] };
                            })}
                            className="p-1 rounded-lg text-red-400 hover:bg-red-50"
                            title="删除列"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">列 key <span className="text-red-400">*</span></label>
                            <input
                              type="text"
                              data-testid={`oa-table-col-key-${colIndex}`}
                              className={`${inputClass} text-xs`}
                              placeholder="col_key"
                              value={col.key}
                              onChange={(e) => setFieldModal((prev) => {
                                if (!prev) return prev;
                                const next = [...prev.columns];
                                next[colIndex] = { ...next[colIndex], key: e.target.value };
                                return { ...prev, columns: next };
                              })}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">列类型</label>
                            <select
                              data-testid={`oa-table-col-type-${colIndex}`}
                              className={`${inputClass} text-xs`}
                              value={col.type}
                              onChange={(e) => setFieldModal((prev) => {
                                if (!prev) return prev;
                                const next = [...prev.columns];
                                next[colIndex] = { ...next[colIndex], type: e.target.value as TableColumnType };
                                return { ...prev, columns: next };
                              })}
                            >
                              {TABLE_COLUMN_TYPE_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">列标题 <span className="text-red-400">*</span></label>
                            <input
                              type="text"
                              data-testid={`oa-table-col-title-${colIndex}`}
                              className={`${inputClass} text-xs`}
                              placeholder="例如：项目"
                              value={col.title}
                              onChange={(e) => setFieldModal((prev) => {
                                if (!prev) return prev;
                                const next = [...prev.columns];
                                next[colIndex] = { ...next[colIndex], title: e.target.value };
                                return { ...prev, columns: next };
                              })}
                            />
                          </div>
                          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer self-end pb-2">
                            <input
                              type="checkbox"
                              data-testid={`oa-table-col-required-${colIndex}`}
                              checked={col.required}
                              onChange={(e) => setFieldModal((prev) => {
                                if (!prev) return prev;
                                const next = [...prev.columns];
                                next[colIndex] = { ...next[colIndex], required: e.target.checked };
                                return { ...prev, columns: next };
                              })}
                            />
                            该列必填
                          </label>
                        </div>
                        {col.type === 'select' && (
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">选项（逗号分隔）<span className="text-red-400"> *</span></label>
                            <input
                              type="text"
                              data-testid={`oa-table-col-options-${colIndex}`}
                              className={`${inputClass} text-xs`}
                              placeholder="差旅,办公"
                              value={col.optionsText}
                              onChange={(e) => setFieldModal((prev) => {
                                if (!prev) return prev;
                                const next = [...prev.columns];
                                next[colIndex] = { ...next[colIndex], optionsText: e.target.value };
                                return { ...prev, columns: next };
                              })}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                    {fieldModal.columns.length === 0 && (
                      <p className="text-[11px] text-amber-600">明细表格至少需要添加 1 列</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button type="button" onClick={() => setFieldModal(null)} className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100">取消</button>
              <button type="button" data-testid="oa-field-save" onClick={saveFieldModal} className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500">确定</button>
            </div>
          </div>
        </div>
      )}

      {/* v20.23.0：分支节点编辑弹窗 */}
      {branchModal && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setBranchModal(null)}
        >
          <div
            data-testid="oa-branch-modal"
            className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full p-6 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-800">
                {branchModal.index === null ? '添加分支节点' : '编辑分支节点'}
              </h3>
              <button type="button" onClick={() => setBranchModal(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  分支节点名称 <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  data-testid="oa-branch-node-name"
                  className={inputClass}
                  placeholder="例如：按部门分流"
                  value={branchModal.name}
                  onChange={(e) => updateBranchModal((prev) => ({ ...prev, name: e.target.value }))}
                />
              </div>

              <div className="space-y-3">
                {branchModal.branches.map((branch, branchIndex) => (
                  <div
                    key={branch.key || branchIndex}
                    data-testid={`oa-branch-modal-branch-${branchIndex}`}
                    className="rounded-xl border border-violet-200 bg-violet-50/20 p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="text-xs font-semibold text-slate-700 shrink-0">分支 {branchIndex + 1}</span>
                        <input
                          type="text"
                          data-testid={`oa-branch-name-${branchIndex}`}
                          className={`${inputClass} flex-1 py-1.5 text-xs`}
                          placeholder="分支名称，如：行政部"
                          value={branch.name}
                          onChange={(e) => updateBranchDraft(branchIndex, { name: e.target.value })}
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          data-testid={`oa-branch-default-${branchIndex}`}
                          checked={branch.isDefault}
                          onChange={(e) => updateBranchDraft(branchIndex, { isDefault: e.target.checked })}
                          className="accent-violet-600"
                        />
                        默认分支
                      </label>
                      <button
                        type="button"
                        data-testid={`oa-branch-remove-${branchIndex}`}
                        onClick={() => removeBranchDraft(branchIndex)}
                        className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 shrink-0"
                        title="删除分支"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {/* 分支条件配置 */}
                    {branch.isDefault ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-[11px] text-amber-700">
                        默认分支：其他分支条件都不满足时执行，忽略 conditions 配置。
                      </div>
                    ) : (
                      <div className="rounded-lg border border-violet-100 bg-white p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-violet-700">分支条件（AND 关系，至少 1 条）</span>
                          <button
                            type="button"
                            data-testid={`oa-branch-cond-add-${branchIndex}`}
                            onClick={() => addBranchCondition(branchIndex)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-violet-700 bg-white border border-violet-200 hover:bg-violet-50"
                          >
                            <Plus size={12} /> 添加条件
                          </button>
                        </div>
                        {branch.conditions.length === 0 ? (
                          <p className="text-[11px] text-slate-400">暂未配置条件，请至少添加 1 条</p>
                        ) : branch.conditions.map((cond, condIndex) => {
                          const fieldDef = formFields.find((field) => field.key === cond.field);
                          const allowedOps = allowedOpsForFieldType(fieldDef?.type);
                          const op = String(cond.op || '');
                          const isIn = op === 'in';
                          const isExists = op === 'exists';
                          const selectedInValues: string[] = Array.isArray(cond.value) ? cond.value.map(String) : [];
                          return (
                            <div
                              key={condIndex}
                              data-testid={`oa-branch-cond-row-${branchIndex}-${condIndex}`}
                              className="rounded-lg border border-violet-100 bg-violet-50/20 p-2 space-y-2"
                            >
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                <select
                                  data-testid={`oa-branch-cond-field-${branchIndex}-${condIndex}`}
                                  className={`${inputClass} py-1.5 text-xs`}
                                  value={cond.field || ''}
                                  onChange={(e) => handleBranchConditionFieldChange(branchIndex, condIndex, e.target.value)}
                                >
                                  <option value="">选择字段</option>
                                  {formFields.map((field) => (
                                    <option key={field.key} value={field.key}>
                                      {field.title || field.key}（{field.key} · {FIELD_TYPE_LABEL[field.type] || field.type}）
                                    </option>
                                  ))}
                                </select>
                                <select
                                  data-testid={`oa-branch-cond-op-${branchIndex}-${condIndex}`}
                                  className={`${inputClass} py-1.5 text-xs`}
                                  value={op}
                                  disabled={!fieldDef || allowedOps.length === 0}
                                  onChange={(e) => handleBranchConditionOpChange(branchIndex, condIndex, e.target.value)}
                                >
                                  {!fieldDef ? <option value="">先选择字段</option> : null}
                                  {fieldDef && allowedOps.length === 0 ? <option value="">该字段类型不支持条件</option> : null}
                                  {(fieldDef ? allowedOps : []).map((item) => (
                                    <option key={item} value={item}>{CONDITION_OP_LABEL[item] || item}</option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-start gap-2">
                                <div className="flex-1 min-w-0">
                                  {isExists ? (
                                    <select
                                      data-testid={`oa-branch-cond-value-${branchIndex}-${condIndex}`}
                                      className={`${inputClass} py-1.5 text-xs`}
                                      value={cond.value === false ? 'false' : 'true'}
                                      onChange={(e) => updateBranchCondition(branchIndex, condIndex, { value: e.target.value === 'true' })}
                                    >
                                      <option value="true">字段存在（有值）</option>
                                      <option value="false">字段不存在（为空）</option>
                                    </select>
                                  ) : isIn ? (
                                    <div
                                      data-testid={`oa-branch-cond-value-${branchIndex}-${condIndex}`}
                                      className="flex flex-wrap gap-2 py-1"
                                    >
                                      {(fieldDef?.options || []).map((option) => (
                                        <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={selectedInValues.includes(option)}
                                            onChange={(e) => {
                                              const next = e.target.checked
                                                ? [...selectedInValues, option]
                                                : selectedInValues.filter((item) => item !== option);
                                              updateBranchCondition(branchIndex, condIndex, { value: [...new Set(next)] });
                                            }}
                                            className="accent-violet-600"
                                          />
                                          {option}
                                        </label>
                                      ))}
                                      {(!fieldDef?.options || fieldDef.options.length === 0) && (
                                        <span className="text-[11px] text-slate-400">该字段未配置可选项</span>
                                      )}
                                    </div>
                                  ) : fieldDef?.type === 'number' ? (
                                    <input
                                      type="number"
                                      data-testid={`oa-branch-cond-value-${branchIndex}-${condIndex}`}
                                      className={`${inputClass} py-1.5 text-xs`}
                                      value={cond.value ?? ''}
                                      placeholder="输入数值"
                                      onChange={(e) => updateBranchCondition(branchIndex, condIndex, { value: e.target.value })}
                                    />
                                  ) : fieldDef?.type === 'date' ? (
                                    <input
                                      type="date"
                                      data-testid={`oa-branch-cond-value-${branchIndex}-${condIndex}`}
                                      className={`${inputClass} py-1.5 text-xs`}
                                      value={cond.value ?? ''}
                                      onChange={(e) => updateBranchCondition(branchIndex, condIndex, { value: e.target.value })}
                                    />
                                  ) : fieldDef?.type === 'select' ? (
                                    <select
                                      data-testid={`oa-branch-cond-value-${branchIndex}-${condIndex}`}
                                      className={`${inputClass} py-1.5 text-xs`}
                                      value={cond.value ?? ''}
                                      onChange={(e) => updateBranchCondition(branchIndex, condIndex, { value: e.target.value })}
                                    >
                                      <option value="">请选择值</option>
                                      {(fieldDef.options || []).map((option) => (
                                        <option key={option} value={option}>{option}</option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      data-testid={`oa-branch-cond-value-${branchIndex}-${condIndex}`}
                                      className={`${inputClass} py-1.5 text-xs`}
                                      value={cond.value ?? ''}
                                      placeholder="输入比较值"
                                      onChange={(e) => updateBranchCondition(branchIndex, condIndex, { value: e.target.value })}
                                    />
                                  )}
                                </div>
                                <button
                                  type="button"
                                  data-testid={`oa-branch-cond-delete-${branchIndex}-${condIndex}`}
                                  onClick={() => removeBranchCondition(branchIndex, condIndex)}
                                  title="删除条件"
                                  className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 shrink-0"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* 分支内部步骤 */}
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-600">
                          内部步骤（{branch.steps.length}）
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`oa-branch-add-approval-${branchIndex}`}
                            onClick={() => void openAddBranchStep(branchIndex, 'approval')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                          >
                            <Plus size={12} /> 添加审批步骤
                          </button>
                          <button
                            type="button"
                            data-testid={`oa-branch-add-cc-${branchIndex}`}
                            onClick={() => void openAddBranchStep(branchIndex, 'cc')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100"
                          >
                            <Plus size={12} /> 添加抄送步骤
                          </button>
                        </div>
                      </div>

                      {branch.steps.length === 0 ? (
                        <p className="text-[11px] text-slate-400">暂未配置内部步骤，至少添加 1 个审批步骤</p>
                      ) : branch.steps.map((subStep, subIndex) => (
                        <div
                          key={`${subStep.key || subIndex}-${subIndex}`}
                          data-testid={`oa-branch-modal-step-${branchIndex}-${subIndex}`}
                          className="rounded-lg border border-slate-200 px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-medium text-slate-700">{subStep.name}</span>
                              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border ${
                                subStep.kind === 'cc'
                                  ? 'bg-sky-50 text-sky-700 border-sky-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}>
                                {subStep.kind === 'cc' ? '抄送' : '审批'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">{stepApproverSummary(subStep)}</p>
                            {Array.isArray(subStep.conditions) && subStep.conditions.length > 0 && (
                              <p className="text-[11px] text-violet-600 mt-0.5">
                                条件：{subStep.conditions.map((cond) => formatCondition(
                                  cond,
                                  formFields.find((field) => field.key === cond.field),
                                )).join(' 且 ')}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              data-testid={`oa-branch-modal-step-edit-${branchIndex}-${subIndex}`}
                              onClick={() => void openEditBranchStep(branchIndex, subIndex)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                              title="编辑步骤"
                            >
                              <Edit size={13} />
                            </button>
                            <button
                              type="button"
                              data-testid={`oa-branch-modal-step-delete-${branchIndex}-${subIndex}`}
                              onClick={() => removeBranchStep(branchIndex, subIndex)}
                              className="p-1.5 rounded-lg text-red-400 hover:bg-red-50"
                              title="删除步骤"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                data-testid="oa-branch-add-branch"
                onClick={addBranchDraft}
                className="w-full px-3 py-2 rounded-lg border border-dashed border-violet-300 text-xs font-medium text-violet-700 hover:bg-violet-50 inline-flex items-center justify-center gap-1.5"
              >
                <Plus size={14} /> 添加分支
              </button>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button type="button" onClick={() => setBranchModal(null)} className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100">取消</button>
              <button
                type="button"
                data-testid="oa-branch-save"
                onClick={saveBranchModal}
                className="px-5 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium hover:bg-violet-500"
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 步骤弹窗 */}
      {stepModal && (
        <div className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setStepModal(null)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-800">
                {stepModal.index === null ? '添加' : '编辑'}{stepModal.kind === 'cc' ? '抄送步骤' : '审批步骤'}
              </h3>
              <button type="button" onClick={() => setStepModal(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">步骤名称 <span className="text-red-400">*</span></label>
                <input
                  type="text"
                  className={inputClass}
                  placeholder={stepModal.kind === 'cc' ? '例如：抄送存档' : '例如：部门负责人审批'}
                  value={stepModal.name}
                  onChange={(e) => setStepModal((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
                  autoFocus
                />
              </div>

              {stepModal.kind === 'approval' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">审批人类型</label>
                  <div className="flex gap-2 flex-wrap">
                    {([
                      { value: 'user' as ApproverType, label: '指定用户' },
                      { value: 'role' as ApproverType, label: '角色引用' },
                      { value: 'self_select' as ApproverType, label: '发起人自选' },
                    ]).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        data-testid={`oa-step-approver-type-${opt.value}`}
                        onClick={() => setStepModal((prev) => (prev ? {
                          ...prev,
                          approverType: opt.value,
                          selectionMode: prev.selectionMode === 'manual' ? 'manual' : 'auto',
                        } : prev))}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                          stepModal.approverType === opt.value
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                            : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {stepModal.kind !== 'approval' || stepModal.approverType === 'user' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    {stepModal.kind === 'cc' ? '抄送人' : '审批人'} <span className="text-red-400">*</span>
                  </label>
                  {stepModal.approverId && (
                    <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">
                      <UserCheck size={13} />
                      已选择：{stepModal.approverName || stepModal.approverId}（ID: {stepModal.approverId}）
                      <button
                        type="button"
                        onClick={() => setStepModal((prev) => (prev ? { ...prev, approverId: '', approverName: '' } : prev))}
                        className="text-emerald-500 hover:text-emerald-700"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      className={`${inputClass} pl-8`}
                      placeholder="按姓名搜索 active 用户…"
                      value={stepModal.keyword}
                      onChange={(e) => void searchStepApprovers(e.target.value)}
                    />
                  </div>
                  <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {stepModal.searching ? (
                      <div className="py-4 text-center text-xs text-slate-400"><Loader2 size={14} className="inline animate-spin mr-1" />搜索中…</div>
                    ) : stepModal.results.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-400">未找到匹配的审批人</div>
                    ) : (
                      stepModal.results.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setStepModal((prev) => (prev ? {
                            ...prev,
                            approverId: String(item.id),
                            approverName: item.name,
                          } : prev))}
                          className={`w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between gap-2 ${
                            stepModal.approverId === String(item.id) ? 'bg-emerald-50' : ''
                          }`}
                        >
                          <span className="text-xs text-slate-700">{item.name} <span className="text-slate-400">（ID: {item.id}）</span></span>
                          <span className="text-[10px] text-slate-400 truncate max-w-[180px]">{item.department || ''}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : stepModal.approverType === 'role' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">
                      选择角色 <span className="text-red-400">*</span>
                    </label>
                    <select
                      data-testid="oa-step-role-select"
                      className={inputClass}
                      value={stepModal.roleId}
                      onChange={(e) => {
                        const role = approvalRoles.find((item) => String(item.id) === e.target.value);
                        setStepModal((prev) => (prev ? {
                          ...prev,
                          roleId: e.target.value,
                          roleName: role?.name || '',
                        } : prev));
                      }}
                    >
                      <option value="">请选择角色</option>
                      {approvalRoles.map((role) => (
                        <option key={role.id} value={String(role.id)}>{role.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1.5">选择方式</label>
                    <div className="flex flex-col gap-2">
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input
                          type="radio"
                          name="oa-step-selection-mode"
                          data-testid="oa-step-selection-auto"
                          checked={stepModal.selectionMode === 'auto'}
                          onChange={() => setStepModal((prev) => (prev ? { ...prev, selectionMode: 'auto' } : prev))}
                        />
                        自动选（角色仅 1 人时可用）
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input
                          type="radio"
                          name="oa-step-selection-mode"
                          data-testid="oa-step-selection-manual"
                          checked={stepModal.selectionMode === 'manual'}
                          onChange={() => setStepModal((prev) => (prev ? { ...prev, selectionMode: 'manual' } : prev))}
                        />
                        发起人从成员里选
                      </label>
                    </div>
                    <p className="text-[11px] text-amber-600 mt-1.5">
                      选「自动选」时，发起时角色只有 1 个成员才可通过；多个成员请改为「发起人从成员里选」
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  <p className="font-medium text-slate-700 mb-1">发起人自选</p>
                  <p>发起时可从所有 active 用户中选择</p>
                </div>
              )}

              {/* v20.22.0：条件分支（可选折叠块，AND 关系） */}
              <div className="rounded-xl border border-violet-100 bg-violet-50/30 p-3" data-testid="oa-step-conditions-block">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="oa-step-conditions-toggle"
                    onClick={() => setConditionsExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-700"
                  >
                    <ListChecks size={13} />
                    条件分支（可选）
                    {stepModal.conditions.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-violet-100 text-[10px] text-violet-700">
                        已配置 {stepModal.conditions.length} 条
                      </span>
                    )}
                    {conditionsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {conditionsExpanded && (
                    <button
                      type="button"
                      data-testid="oa-step-condition-add"
                      onClick={addStepCondition}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-violet-700 bg-white border border-violet-200 hover:bg-violet-50"
                    >
                      <Plus size={13} /> 添加条件
                    </button>
                  )}
                </div>

                {conditionsExpanded && (
                  <div className="mt-3 space-y-2">
                    {stepModal.conditions.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        未配置条件：该步骤始终执行；多条条件之间为 AND（全部满足才执行）。
                      </p>
                    ) : stepModal.conditions.map((cond, condIndex) => {
                      const fieldDef = formFields.find((field) => field.key === cond.field);
                      const allowedOps = allowedOpsForFieldType(fieldDef?.type);
                      const op = String(cond.op || '');
                      const isIn = op === 'in';
                      const isExists = op === 'exists';
                      const selectedInValues: string[] = Array.isArray(cond.value) ? cond.value.map(String) : [];
                      return (
                        <div
                          key={condIndex}
                          data-testid={`oa-step-condition-row-${condIndex}`}
                          className="rounded-lg border border-violet-100 bg-white p-2.5 space-y-2"
                        >
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            <select
                              data-testid={`oa-step-condition-field-${condIndex}`}
                              className={inputClass}
                              value={cond.field || ''}
                              onChange={e => handleConditionFieldChange(condIndex, e.target.value)}
                            >
                              <option value="">选择字段</option>
                              {formFields.map((field) => (
                                <option key={field.key} value={field.key}>
                                  {field.title || field.key}（{field.key} · {FIELD_TYPE_LABEL[field.type] || field.type}）
                                </option>
                              ))}
                            </select>
                            <select
                              data-testid={`oa-step-condition-op-${condIndex}`}
                              className={inputClass}
                              value={op}
                              disabled={!fieldDef || allowedOps.length === 0}
                              onChange={e => handleConditionOpChange(condIndex, e.target.value)}
                            >
                              {!fieldDef ? <option value="">先选择字段</option> : null}
                              {fieldDef && allowedOps.length === 0 ? <option value="">该字段类型不支持条件</option> : null}
                              {(fieldDef ? allowedOps : []).map((item) => (
                                <option key={item} value={item}>{CONDITION_OP_LABEL[item] || item}</option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-start gap-2">
                            <div className="flex-1 min-w-0">
                              {isExists ? (
                                <select
                                  data-testid={`oa-step-condition-value-${condIndex}`}
                                  className={inputClass}
                                  value={cond.value === false ? 'false' : 'true'}
                                  onChange={e => updateStepCondition(condIndex, { value: e.target.value === 'true' })}
                                >
                                  <option value="true">字段存在（有值）</option>
                                  <option value="false">字段不存在（为空）</option>
                                </select>
                              ) : isIn ? (
                                <div
                                  data-testid={`oa-step-condition-value-${condIndex}`}
                                  className="flex flex-wrap gap-2 py-1"
                                >
                                  {(fieldDef?.options || []).map((option) => (
                                    <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        data-testid={`oa-step-condition-in-${condIndex}-${option}`}
                                        checked={selectedInValues.includes(option)}
                                        onChange={e => {
                                          const next = e.target.checked
                                            ? [...selectedInValues, option]
                                            : selectedInValues.filter((item) => item !== option);
                                          updateStepCondition(condIndex, { value: [...new Set(next)] });
                                        }}
                                        className="accent-violet-600"
                                      />
                                      {option}
                                    </label>
                                  ))}
                                  {(!fieldDef?.options || fieldDef.options.length === 0) && (
                                    <span className="text-[11px] text-slate-400">该字段未配置可选项</span>
                                  )}
                                </div>
                              ) : fieldDef?.type === 'number' ? (
                                <input
                                  type="number"
                                  data-testid={`oa-step-condition-value-${condIndex}`}
                                  className={inputClass}
                                  value={cond.value ?? ''}
                                  placeholder="输入数值"
                                  onChange={e => updateStepCondition(condIndex, { value: e.target.value })}
                                />
                              ) : fieldDef?.type === 'date' ? (
                                <input
                                  type="date"
                                  data-testid={`oa-step-condition-value-${condIndex}`}
                                  className={inputClass}
                                  value={cond.value ?? ''}
                                  onChange={e => updateStepCondition(condIndex, { value: e.target.value })}
                                />
                              ) : fieldDef?.type === 'select' ? (
                                <select
                                  data-testid={`oa-step-condition-value-${condIndex}`}
                                  className={inputClass}
                                  value={cond.value ?? ''}
                                  onChange={e => updateStepCondition(condIndex, { value: e.target.value })}
                                >
                                  <option value="">请选择值</option>
                                  {(fieldDef.options || []).map((option) => (
                                    <option key={option} value={option}>{option}</option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  data-testid={`oa-step-condition-value-${condIndex}`}
                                  className={inputClass}
                                  value={cond.value ?? ''}
                                  placeholder="输入比较值"
                                  onChange={e => updateStepCondition(condIndex, { value: e.target.value })}
                                />
                              )}
                            </div>
                            <button
                              type="button"
                              data-testid={`oa-step-condition-delete-${condIndex}`}
                              onClick={() => removeStepCondition(condIndex)}
                              title="删除条件"
                              className="p-2 rounded-lg text-red-400 hover:bg-red-50 shrink-0"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button type="button" onClick={() => setStepModal(null)} className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100">取消</button>
              <button type="button" data-testid="oa-step-save" onClick={saveStepModal} disabled={stepModal.searching} className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 disabled:opacity-50">确定</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
