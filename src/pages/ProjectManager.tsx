import { useState, useEffect, useCallback, useRef, useMemo, type FormEvent } from 'react';
import { toast } from 'sonner';
import { rateLimitedAI } from '../utils/rateLimiter';
import {
  Plus, Search, RefreshCw, Eye, Edit, Trash2, X, FileText, Lock,
  LogOut, LayoutDashboard, Building2, ChevronLeft, ChevronRight,
  Loader2, AlertTriangle, TrendingUp, Bot, Users, DollarSign,
  Send, ShieldCheck, Globe, Settings, Printer, GitBranch, Download
} from 'lucide-react';
import Sidebar, { type PageKey } from '../components/layout/Sidebar';
import SiteHubManager from '../components/site/SiteHubManager';
import PrintAllocation from '../components/print/PrintAllocation';
import KnowledgeBase from './KnowledgeBase';
import MyFiles from './MyFiles';
import OAApproval from './OAApproval';
import InvoiceExtractor from './InvoiceExtractor';
import ContractExtractor from './ContractExtractor';
import ContractLedger from './ContractLedger';
import ErrorBoundary from '../components/ErrorBoundary';
import TaskDetailDrawer from '../components/TaskDetailDrawer';
import StaffQualificationManager from '../components/StaffQualificationManager';
import SiteContentManager from '../components/SiteContentManager';
import SiteCMSManager from '../components/site/SiteCMSManager';
import UserPermissions from './UserPermissions';
import CompanySettings from '../components/CompanySettings';
import ProjectWbsTree from '../components/wbs/ProjectWbsTree';
import { useProjectWbsStatus } from '../hooks/useProjectWbsStatus';
import { exportProjectReport } from '../utils/exportProjectReport';

// ============================================================
// 类型定义
// ============================================================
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
  serviceScope: string | null;
  serviceContent: string | null;
  paymentTerms: string | null;
  plannedStartDate: string | null;
  targetCost: number | null;
  targetProfitRate: number | null;
  actualProjectLeader: string | null;
  projectAddress: string | null;
  projectTeam: string[] | null;
  clientId: number | null;
  businessType: string | null;
  implementationStatus: string | null;
  projectDuration: string | null;
  clientName?: string;
  taskCount: number;
  contractId?: number | null;
  createdAt: string;
  updatedAt: string;
}

interface WeeklyReport {
  id: number;
  projectId: number;
  reportDate: string;
  currentProgress: number;
  weeklySummary: string;
  issuesEncountered: string;
  nextWeekPlan: string;
  riskSelfAssessment: string;
  createdAt: string;
}

interface WeeklyReportFull {
  id: number;
  projectId: number;
  businessType: string | null;
  reportDate: string;
  weekNumber: number | null;
  reportType: string;
  createdBy: string | null;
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
  contractAmount: number | null;
  supplementalAmount: number | null;
  monthlyDirectCost: number | null;
  monthlyDeptCost: number | null;
  monthlyCompanyCost: number | null;
  cumulativeDirectCost: number | null;
  cumulativeDeptCost: number | null;
  cumulativeCompanyCost: number | null;
  monthlyExternalPayment: number | null;
  cumulativeExternalPayment: number | null;
  monthlyTax: number | null;
  cumulativeTax: number | null;
  contractSettlementAmount: number | null;
  documentFee: number | null;
  depositReceived: number | null;
  depositReturned: number | null;
  progressNodes: any | null;
  externalPaymentRatio: number | null;
  createdAt: string;
  updatedAt: string;
}

interface WeeklyReportPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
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

interface UserInfo {
  userId: string;
  name: string;
  loginTime: number;
  /** v18.1 RBAC 角色：super_admin / sys_admin / user / guest */
  role?: string;
  can_view_contract?: boolean;
  can_edit_contract?: boolean;
  /** v18.5 使用权限 */
  can_view_kb?: boolean;
  can_edit_kb?: boolean;
  can_access_print?: boolean;
  can_access_invoice?: boolean;
  /** 模块管理员标记（打印/发票已无管理员概念） */
  can_admin_contract?: boolean;
  can_admin_kb?: boolean;
  /** v18.8 基础数据管理（修改在职人数），仅超级管理员可授予 */
  can_admin_basic_data?: boolean;
  roles?: { dashboard?: boolean; [key: string]: any };
}

interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
}

// ============================================================
// 常量
// ============================================================
const SERVICE_CATEGORIES = ['招标代理', '项目管理', '监理', '技术咨询', '造价咨询', '鉴定'];
const PROJECT_STATUSES = ['进行中', '已结项', '暂停', '规划中'];
const RISK_LEVELS = ['低', '中', '高'];
const BUSINESS_TYPES = ['全过程咨询', '工程咨询', '项目管理', '工程监理', '综合咨询', '招标代理', '政府采购', '造价咨询', '造价鉴定'];
const IMPLEMENTATION_STATUSES = ['未开始', '进行中', '已暂停', '已完工', '已终止'];
const PAGE_SIZE = 15;

// 投标信息（bidding_info）表单初始值
const EMPTY_BIDDING_FORM = {
  biddingDepartment: '',
  projectType: '',
  servicePeriod: '',
  biddingControlPrice: '',
  projectCost: '',
  targetProfit: '',
  biddingPrice: '',
  winningPrice: '',
  biddingCost: '',
};

// v18.6: 合同 → 项目表单导入辅助
// 项目类型推导表（仅当合同的 contract_type 不在 BUSINESS_TYPES 中时使用）
const BUSINESS_TYPE_BY_SERVICE_CATEGORY: Record<string, string> = {
  项目管理: '项目管理',
  监理: '工程监理',
  招标代理: '招标代理',
  造价咨询: '造价咨询',
  技术咨询: '工程咨询',
  鉴定: '造价鉴定',
};

/** 将数据库日期（DATE / ISO 字符串）转成 <input type="date"> 需要的 YYYY-MM-DD */
function toDateInput(value: unknown): string {
  if (!value) return '';
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : '';
}

/** 解析 contract.service_categories（可能是字符串数组或对象数组） */
function parseServiceCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        return (item as any).name || (item as any).label || (item as any).value || '';
      }
      return '';
    })
    .map((item) => String(item).trim())
    .filter(Boolean);
}

// ══════════════════════════════════════════════════════════════
// 模块级样式常量 — 所有子组件均可引用
// ══════════════════════════════════════════════════════════════
const inputClassV2 = "bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-colors";

// ============================================================
// 工具函数
// ============================================================
function getStatusColor(status: string) {
  switch (status) {
    case '进行中': return 'bg-emerald-900/20 border-emerald-500/30 text-slate-200';
    case '已结项': return 'bg-blue-900/20 border-blue-500/30 text-blue-400';
    case '暂停': return 'bg-amber-900/20 border-amber-500/30 text-slate-200';
    case '规划中': return 'bg-slate-700/50 border-slate-500/30 text-slate-400';
    default: return 'bg-slate-700/50 border-slate-500/30 text-slate-400';
  }
}

/** v18.8 工作台浅色主题状态徽标 */
function getStatusColorLight(status: string) {
  switch (status) {
    case '进行中': return 'bg-emerald-50 border-emerald-200 text-emerald-700';
    case '已结项': return 'bg-blue-50 border-blue-200 text-blue-700';
    case '暂停': return 'bg-amber-50 border-amber-200 text-amber-700';
    case '规划中': return 'bg-slate-100 border-slate-200 text-slate-600';
    default: return 'bg-slate-100 border-slate-200 text-slate-600';
  }
}

function getRiskColor(level: string) {
  switch (level) {
    case '极高风险': return 'text-red-400 bg-red-900/20 border-red-500/30';
    case '高风险': return 'text-red-400 bg-red-900/20 border-red-500/30';
    case '中风险': return 'text-slate-200 bg-amber-900/20 border-amber-500/30';
    case '低风险': return 'text-slate-200 bg-emerald-900/20 border-emerald-500/30';
    default: return 'text-slate-400 bg-slate-700/50 border-slate-500/30';
  }
}

function getRiskColorLight(level: string) {
  switch (level) {
    case '极高风险':
    case '高风险':
      return 'text-red-700 bg-red-50 border-red-200';
    case '中风险':
      return 'text-amber-700 bg-amber-50 border-amber-200';
    case '低风险':
      return 'text-emerald-700 bg-emerald-50 border-emerald-200';
    default:
      return 'text-slate-600 bg-slate-50 border-slate-200';
  }
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return '-';
  return dateStr;
}

// 本地日期 YYYY-MM-DD：避免 toISOString() 的 UTC 偏移导致默认日期变成昨天
function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatMoney(amount: number | null) {
  if (amount === null || amount === undefined) return '-';
  return amount.toLocaleString('zh-CN');
}

// ============================================================
// ConfirmDialog 子组件
// ============================================================
function ConfirmDialog({
  open, title, message, onConfirm, onCancel, loading
}: {
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-center justify-center">
      <div className="bg-slate-800 border border-red-500/30 rounded-2xl p-6 w-full max-w-md mx-4 shadow-2xl">
        <div className="flex items-center gap-3 mb-4">
          <div className="size-10 rounded-full bg-red-900/30 flex items-center justify-center">
            <AlertTriangle className="size-5 text-red-400" />
          </div>
          <h3 className="text-lg font-semibold text-red-400">{title}</h3>
        </div>
        <p className="text-slate-700 text-sm mb-6">{message}</p>
        <div className="flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2 rounded-lg border border-slate-600 text-slate-300 hover:bg-slate-700 transition-colors disabled:opacity-50"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            disabled={loading}
            className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {loading && <Loader2 className="size-4 animate-spin" />}
            确认删除
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// ProjectFormModal 子组件（新建/编辑）
// ============================================================
function ProjectFormModal({
  open, project, onClose, onSuccess, pendingContractId, autoOpenBidding = false
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
  onSuccess: () => void;
  pendingContractId?: string | null;
  autoOpenBidding?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [clients, setClients] = useState<{ id: number; client_name: string }[]>([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [quickClientOpen, setQuickClientOpen] = useState(false);
  const [quickClientLoading, setQuickClientLoading] = useState(false);
  // ── 合同搜索 Combobox 状态 ──
  const [contractSearchOpen, setContractSearchOpen] = useState(false);
  const [contractSearchKeyword, setContractSearchKeyword] = useState('');
  const [contractSearchResults, setContractSearchResults] = useState<{ id: number; contract_code: string | null; contract_name: string; client_name: string | null }[]>([]);
  const [contractSearchLoading, setContractSearchLoading] = useState(false);
  const [contractSearchError, setContractSearchError] = useState<string | null>(null);
  const [selectedContractId, setSelectedContractId] = useState<string>('');
  const [selectedContractLabel, setSelectedContractLabel] = useState('');
  const [contractImportLoading, setContractImportLoading] = useState(false);
  const contractDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 防止 pendingContractId / StrictMode 重复导入同一合同
  const lastImportedContractIdRef = useRef<string | null>(null);
  // 合同只有 client_name、没有 client_id 时，等客户列表加载后再按名称匹配
  const pendingClientNameRef = useRef<string | null>(null);
  // 供导入函数读取最新客户列表，避免 effect 依赖 clients 导致重复请求
  const clientsRef = useRef<{ id: number; client_name: string }[]>([]);
  const [quickClientForm, setQuickClientForm] = useState({
    client_name: '',
    contact_person: '',
    contact_phone: '',
    responsible_person: '',
  });
  const quickClientNameInputRef = useRef<HTMLInputElement>(null);

  // 快速新增客户弹窗打开时自动聚焦
  useEffect(() => {
    if (quickClientOpen && quickClientNameInputRef.current) {
      setTimeout(() => {
        quickClientNameInputRef.current?.focus();
        console.log('🔍 快速新增客户弹窗已打开，焦点已移至客户名称输入框');
      }, 100);
    }
  }, [quickClientOpen]);

  const [form, setForm] = useState({
    contractNumber: '',
    projectName: '',
    serviceCategory: '',
    contractAmount: '',
    projectLeader: '',
    department: '',
    partnerUnit: '',
    signedDate: '',
    plannedEndDate: '',
    remark: '',
    serviceScope: '',
    serviceContent: '',
    paymentTerms: '',
    plannedStartDate: '',
    targetCost: '',
    targetProfitRate: '',
    actualProjectLeader: '',
    projectAddress: '',
    projectTeam: '',
    clientId: '',
    businessType: '',
    implementationStatus: '',
  });

  const [biddingForm, setBiddingForm] = useState({ ...EMPTY_BIDDING_FORM });
  const [biddingInfoLoading, setBiddingInfoLoading] = useState(false);
  const [biddingPanelOpen, setBiddingPanelOpen] = useState(false);

  // 计算项目工期（显示为"X个月"或"X天"）
  const calculatedDuration = useMemo(() => {
    const start = form.plannedStartDate ? new Date(form.plannedStartDate) : null;
    const end = form.plannedEndDate ? new Date(form.plannedEndDate) : null;
    if (!start || !end || end < start) return '';
    const diffMs = end.getTime() - start.getTime();
    const diffDays = diffMs / (1000 * 60 * 60 * 24);
    if (diffDays < 30) {
      return `${Math.round(diffDays)} 天`;
    } else {
      const months = Math.round(diffDays / 30.44);
      return `${months} 个月`;
    }
  }, [form.plannedStartDate, form.plannedEndDate]);

  // 获取客户列表
  useEffect(() => {
    if (open) {
      console.log('📋 ProjectFormModal 加载客户列表...');
      setClientsLoading(true);
      fetch('/api/clients')
        .then(r => r.json())
        .then(d => {
          if (d.success) {
            setClients(d.data || []);
            console.log('✅ 客户列表加载成功:', d.data?.length || 0, '条');
          }
        })
        .catch(err => console.error('❌ 客户列表加载失败:', err))
        .finally(() => setClientsLoading(false));
    }
  }, [open]);

  // 保持 clientsRef 与最新客户列表同步（供合同导入时按名称匹配客户）
  useEffect(() => {
    clientsRef.current = clients;
  }, [clients]);

  // 刷新客户列表（快速新增客户后调用）
  const fetchClients = () => {
    fetch('/api/clients')
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          setClients(d.data || []);
        }
      })
      .catch(err => console.error('❌ 刷新客户列表失败:', err));
  };

  // 快速新增客户
  const handleQuickClientSubmit = async () => {
    if (!quickClientForm.client_name.trim()) {
      toast.error('请输入客户名称');
      return;
    }
    setQuickClientLoading(true);
    try {
      console.log('📤 快速新增客户:', quickClientForm);
      const resp = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(quickClientForm),
      });
      const result = await resp.json();
      if (result.success) {
        console.log('✅ 快速新增客户成功:', result.data.client_name);
        toast.success('客户创建成功');
        setQuickClientOpen(false);
        // 刷新客户列表
        const listResp = await fetch('/api/clients');
        const listResult = await listResp.json();
        if (listResult.success) {
          setClients(listResult.data || []);
          // 自动选中新客户
          updateField('clientId', String(result.data.id));
        }
        setQuickClientForm({ client_name: '', contact_person: '', contact_phone: '', responsible_person: '' });
      } else {
        console.error('❌ 快速新增客户失败:', result.error);
        toast.error(result.error || '创建失败');
      }
    } catch (err: any) {
      console.error('❌ 快速新增客户失败:', err);
      toast.error('网络错误，请重试');
    } finally {
      setQuickClientLoading(false);
    }
  };

  // ── 合同搜索（防抖）──
  const searchContracts = useCallback((kw: string) => {
    if (!kw.trim()) {
      setContractSearchResults([]);
      setContractSearchError(null);
      return;
    }
    setContractSearchLoading(true);
    setContractSearchError(null);
    fetch(`/api/contracts/search?keyword=${encodeURIComponent(kw.trim())}&limit=20`)
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          setContractSearchResults(d.data || []);
        } else {
          setContractSearchError(d.error || '搜索失败');
          setContractSearchResults([]);
        }
      })
      .catch(err => {
        setContractSearchError(err.message);
        setContractSearchResults([]);
      })
      .finally(() => setContractSearchLoading(false));
  }, []);

  // ── 合同 → 项目表单填充（仅覆盖非空值，保留用户手填内容）──
  const applyContractToForm = useCallback((contract: any) => {
    const updates: Record<string, string> = {};
    const setIf = (field: string, value: unknown) => {
      if (value === null || value === undefined) return;
      const text = String(value).trim();
      if (!text) return;
      updates[field] = text;
    };

    // 合同编号：contract_code → contract_full_code
    setIf('contractNumber', contract.contract_code || contract.contract_full_code);
    // 项目名称 = 合同名称
    setIf('projectName', contract.contract_name);

    // 合同金额：amount_total → amount_contract → amount_original（跳过 0 / 空）
    const amount = [contract.amount_total, contract.amount_contract, contract.amount_original]
      .find((v) => v !== null && v !== undefined && Number(v) !== 0);
    if (amount !== undefined) updates.contractAmount = String(amount);

    // 服务类别：取第一个能匹配项目表单选项的值
    const categories = parseServiceCategories(contract.service_categories);
    const matchedCategory = categories.find((c) => SERVICE_CATEGORIES.includes(c)) || '';
    if (matchedCategory) updates.serviceCategory = matchedCategory;

    // 项目类型：contract_type 命中则直接用，否则按服务类别推导
    const contractType =
      typeof contract.contract_type === 'string' ? contract.contract_type.trim() : '';
    const derivedBusinessType = BUSINESS_TYPES.includes(contractType)
      ? contractType
      : BUSINESS_TYPE_BY_SERVICE_CATEGORY[matchedCategory] || '';
    if (derivedBusinessType) updates.businessType = derivedBusinessType;

    // 项目负责人：不由合同自动预填（经办人 ≠ 驻场项目负责人），必须由用户手填或下拉选择

    setIf('department', contract.contract_department);
    setIf('partnerUnit', contract.cooperating_unit);

    // 日期：空就留空，绝不回退签订日期
    setIf('signedDate', toDateInput(contract.sign_date));
    setIf('plannedStartDate', toDateInput(contract.effective_date));
    setIf('plannedEndDate', toDateInput(contract.expire_date));

    // 文本字段
    setIf('serviceContent', contract.service_content);
    setIf('paymentTerms', contract.payment_terms);
    setIf('remark', contract.remarks);

    // 客户：优先 client_id；否则按 client_name 在客户列表中匹配
    if (contract.client_id !== null && contract.client_id !== undefined) {
      updates.clientId = String(contract.client_id);
      pendingClientNameRef.current = null;
    } else if (contract.client_name) {
      const match = clientsRef.current.find(
        (c) => c.client_name === contract.client_name
      );
      if (match) {
        updates.clientId = String(match.id);
        pendingClientNameRef.current = null;
      } else {
        pendingClientNameRef.current = String(contract.client_name);
      }
    }

    // 仅覆盖合同中有值的字段；空值不清空用户已填内容
    if (Object.keys(updates).length > 0) {
      setForm((prev) => ({ ...prev, ...updates }));
    }
  }, []);

  const loadContractAndFill = useCallback(
    async (rawId: string) => {
      const id = String(rawId);
      lastImportedContractIdRef.current = id;
      setContractImportLoading(true);
      try {
        const resp = await fetch(`/api/contracts/${id}`);
        const result = await resp.json();
        if (!resp.ok || !result.success || !result.data) {
          throw new Error(result.error || '合同详情加载失败');
        }
        const contract = result.data;
        setSelectedContractId(String(contract.id ?? id));
        setSelectedContractLabel(
          `${contract.contract_code || contract.contract_full_code || '无编号'} — ${contract.contract_name || ''}`
        );
        applyContractToForm(contract);
      } catch (err: any) {
        lastImportedContractIdRef.current = null;
        toast.error(err?.message || '合同数据导入失败，请重试');
      } finally {
        setContractImportLoading(false);
      }
    },
    [applyContractToForm]
  );

  const resetContractSelection = () => {
    setSelectedContractId('');
    setSelectedContractLabel('');
    setContractSearchKeyword('');
    setContractSearchResults([]);
    setContractSearchOpen(false);
    setContractSearchError(null);
    lastImportedContractIdRef.current = null;
    pendingClientNameRef.current = null;
  };

  // ── 弹窗打开时重置合同搜索 UI；关闭时允许下次重新导入同一合同 ──
  useEffect(() => {
    if (!open) {
      lastImportedContractIdRef.current = null;
      return;
    }
    setContractSearchKeyword('');
    setContractSearchResults([]);
    setContractSearchOpen(false);
    setContractSearchError(null);
  }, [open]);

  // ── 外部传入 pendingContractId → 拉取合同详情并填充表单 ──
  useEffect(() => {
    if (!open || !pendingContractId) return;
    const id = String(pendingContractId);
    if (lastImportedContractIdRef.current === id) return;
    void loadContractAndFill(id);
  }, [open, pendingContractId, loadContractAndFill]);

  // ── 合同无 client_id 时，等客户列表加载完再按名称匹配 ──
  useEffect(() => {
    const name = pendingClientNameRef.current;
    if (!name) return;
    const match = clients.find((c) => c.client_name === name);
    if (match) {
      setForm((prev) => (prev.clientId ? prev : { ...prev, clientId: String(match.id) }));
      pendingClientNameRef.current = null;
    }
  }, [clients]);

  // ── 弹窗打开时，若没有预填合同需求，清空已选合同（防止跨次状态泄漏）──
  useEffect(() => {
    if (open && !project && !pendingContractId) {
      setSelectedContractId('');
      setSelectedContractLabel('');
    }
  }, [open, project, pendingContractId]);

  useEffect(() => {
    if (project) {
      console.log('📋 编辑模式回填数据:', project);
      setForm({
        contractNumber: project.contractNumber || '',
        projectName: project.projectName || '',
        serviceCategory: project.serviceCategory || '',
        contractAmount: project.contractAmount?.toString() || '',
        projectLeader: project.projectLeader || '',
        department: project.department || '',
        partnerUnit: project.partnerUnit || '',
        signedDate: project.signedDate || '',
        plannedEndDate: project.plannedEndDate || '',
        remark: project.remark || '',
        serviceScope: project.serviceScope || '',
        serviceContent: project.serviceContent || '',
        paymentTerms: project.paymentTerms || '',
        plannedStartDate: project.plannedStartDate || '',
        targetCost: project.targetCost?.toString() || '',
        targetProfitRate: project.targetProfitRate?.toString() || '',
        actualProjectLeader: project.actualProjectLeader || '',
        projectAddress: project.projectAddress || '',
        projectTeam: Array.isArray(project.projectTeam) ? project.projectTeam.join(', ') : (project.projectTeam || ''),
        clientId: project.clientId?.toString() || '',
        businessType: project.businessType || '',
        implementationStatus: project.implementationStatus || '未开始',
      });
      // 如果项目已关联合同，回填合同选择
      if ((project as any).contractId) {
        setSelectedContractId(String((project as any).contractId));
        // 尝试反查合同标签
        fetch(`/api/contracts/${(project as any).contractId}`)
          .then(r => r.json())
          .then(d => {
            if (d.success && d.data) {
              setSelectedContractLabel(`${d.data.contract_code || ''} — ${d.data.contract_name}`);
            }
          })
          .catch(() => {});
      } else {
        setSelectedContractId('');
        setSelectedContractLabel('');
      }
    } else {
      setForm({
        contractNumber: '',
        projectName: '',
        serviceCategory: '',
        contractAmount: '',
        projectLeader: '',
        department: '',
        partnerUnit: '',
        signedDate: '',
        plannedEndDate: '',
        remark: '',
        serviceScope: '',
        serviceContent: '',
        paymentTerms: '',
        plannedStartDate: '',
        targetCost: '',
        targetProfitRate: '',
        actualProjectLeader: '',
        projectAddress: '',
        projectTeam: '',
        clientId: '',
        businessType: '',
        implementationStatus: '',
      });
      if (!pendingContractId) {
        setSelectedContractId('');
        setSelectedContractLabel('');
      }
    }
  }, [project, open]);

  // 编辑项目时加载投标信息；新建项目时清空
  useEffect(() => {
    if (!open) return;

    if (!project?.id) {
      setBiddingForm({ ...EMPTY_BIDDING_FORM });
      return;
    }

    const controller = new AbortController();
    let active = true;

    // 防止从项目 A 切换到项目 B 时残留上一项目的投标数据
    setBiddingForm({ ...EMPTY_BIDDING_FORM });
    setBiddingInfoLoading(true);

    (async () => {
      try {
        const resp = await fetch(`/api/projects/${project.id}/bidding-info`, {
          signal: controller.signal,
        });
        const result = await resp.json();
        if (!active || !result.success || !result.data) return;

        const data = result.data;
        setBiddingForm({
          biddingDepartment: data.biddingDepartment || '',
          projectType: data.projectType || '',
          servicePeriod: data.servicePeriod || '',
          biddingControlPrice: data.biddingControlPrice?.toString() || '',
          projectCost: data.projectCost?.toString() || '',
          targetProfit: data.targetProfit?.toString() || '',
          biddingPrice: data.biddingPrice?.toString() || '',
          winningPrice: data.winningPrice?.toString() || '',
          biddingCost: data.biddingCost?.toString() || '',
        });
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (active) console.error('❌ 加载投标信息失败:', err);
      } finally {
        if (active) setBiddingInfoLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, project?.id]);

  // 从“项目详情 → 去补录”进入时，自动展开投标信息面板
  useEffect(() => {
    if (open) {
      setBiddingPanelOpen(Boolean(autoOpenBidding));
    }
  }, [open, autoOpenBidding, project?.id]);

  if (!open) return null;

  const isEdit = !!project;
  const title = isEdit ? '编辑项目' : '新建项目';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    // 必填校验
    if (!form.contractNumber || !form.projectName || !form.serviceCategory || !form.contractAmount || !form.projectLeader) {
      toast.error('请填写所有必填字段（合同编号、项目名称、服务类别、合同金额、项目负责人）');
      return;
    }

    setLoading(true);
    try {
      const body: Record<string, unknown> = {
        contractNumber: form.contractNumber,
        projectName: form.projectName,
        serviceCategory: form.serviceCategory,
        contractAmount: parseFloat(form.contractAmount),
        projectLeader: form.projectLeader,
        department: form.department || undefined,
        partnerUnit: form.partnerUnit || undefined,
        signedDate: form.signedDate || undefined,
        plannedEndDate: form.plannedEndDate || undefined,
        remark: form.remark || undefined,
        serviceScope: form.serviceScope || null,
        serviceContent: form.serviceContent || null,
        paymentTerms: form.paymentTerms || null,
        plannedStartDate: form.plannedStartDate || null,
        targetCost: form.targetCost ? parseFloat(form.targetCost) : null,
        targetProfitRate: form.targetProfitRate ? parseFloat(form.targetProfitRate) : null,
        actualProjectLeader: form.actualProjectLeader || null,
        projectAddress: form.projectAddress || null,
        projectTeam: form.projectTeam ? form.projectTeam.split(',').map(s => s.trim()).filter(Boolean) : null,
        clientId: form.clientId ? parseInt(form.clientId) : null,
        businessType: form.businessType || null,
        implementationStatus: form.implementationStatus || null,
      };

      console.log('📤 提交项目表单:', body);

      // 关联合同：selectedContractId 为空字符串时不关联（null），避免 Number('') → 0
      body.contract_id = selectedContractId ? Number(selectedContractId) : null;

      const url = isEdit ? `/api/projects/${project.id}` : '/api/projects';
      const method = isEdit ? 'PUT' : 'POST';

      const resp = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await resp.json();

      if (!resp.ok || !result.success) {
        throw new Error(result.error || '操作失败');
      }

      // 项目保存成功后，再把投标信息挂到 project_id 写入 bidding_info
      const savedProjectId = isEdit ? project.id : result.data?.id;
      const hasBiddingData = Object.values(biddingForm).some(value => String(value).trim() !== '');
      let biddingWarning = '';

      if (savedProjectId && hasBiddingData) {
        try {
          const toOptionalNumber = (value: string) =>
            String(value).trim() === '' ? null : Number(value);

          const biddingResp = await fetch(`/api/projects/${savedProjectId}/bidding-info`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              biddingDepartment: biddingForm.biddingDepartment || null,
              projectType: biddingForm.projectType || null,
              servicePeriod: biddingForm.servicePeriod || null,
              biddingControlPrice: toOptionalNumber(biddingForm.biddingControlPrice),
              projectCost: toOptionalNumber(biddingForm.projectCost),
              targetProfit: toOptionalNumber(biddingForm.targetProfit),
              biddingPrice: toOptionalNumber(biddingForm.biddingPrice),
              winningPrice: toOptionalNumber(biddingForm.winningPrice),
              biddingCost: toOptionalNumber(biddingForm.biddingCost),
            }),
          });
          const biddingResult = await biddingResp.json().catch(() => ({}));
          if (!biddingResp.ok || !biddingResult.success) {
            biddingWarning = biddingResult.error || '投标信息保存失败';
          }
        } catch (biddingErr: any) {
          biddingWarning = biddingErr.message || '投标信息保存失败';
        }
      }

      if (biddingWarning) {
        toast.error(`项目已保存，但投标信息保存失败：${biddingWarning}`);
      } else {
        toast.success(
          hasBiddingData
            ? (isEdit ? '项目及投标信息更新成功' : '项目及投标信息创建成功')
            : (isEdit ? '项目更新成功' : '项目创建成功')
        );
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || '操作失败');
    } finally {
      setLoading(false);
    }
  };

  const updateField = (field: string, value: string) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const updateBiddingField = (field: string, value: string) => {
    setBiddingForm(prev => ({ ...prev, [field]: value }));
  };

  const inputClass = "w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-colors";
  const labelClass = "block text-sm text-slate-500 mb-1";

  // ── 合同远程搜索 Combobox（顶部导入 & 编辑模式底部关联共用）──
  // fillForm=true：选中后拉取详情并填充表单（新建项目导入）
  // fillForm=false：仅关联合同，不改动已有项目数据（编辑模式）
  const renderContractPicker = (fillForm = true) => (
    <div className="relative">
      {/* 搜索输入框 */}
      <div className="flex items-center gap-2">
        <div className="flex-1 relative">
          <input
            type="text"
            className={inputClass}
            value={selectedContractId ? selectedContractLabel : contractSearchKeyword}
            disabled={contractImportLoading}
            onChange={e => {
              if (selectedContractId) {
                // 用户修改 → 清除已选
                setSelectedContractId('');
                setSelectedContractLabel('');
              }
              setContractSearchKeyword(e.target.value);
              if (contractDebounceRef.current) clearTimeout(contractDebounceRef.current);
              contractDebounceRef.current = setTimeout(() => {
                searchContracts(e.target.value);
              }, 300);
              setContractSearchOpen(true);
            }}
            onFocus={() => {
              if (contractSearchResults.length > 0 || contractSearchKeyword.trim()) {
                setContractSearchOpen(true);
              }
            }}
            placeholder="按合同编号 / 名称 / 甲方搜索..."
          />
          {(contractSearchLoading || contractImportLoading) && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2">
              <Loader2 className="size-4 animate-spin text-slate-500" />
            </div>
          )}
        </div>
        {selectedContractId && (
          <button
            type="button"
            onClick={resetContractSelection}
            className="p-2 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
            title="清除选择"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* 下拉结果列表 */}
      {contractSearchOpen && !selectedContractId && (
        <div className="absolute z-20 mt-1 w-full bg-white border border-slate-300 rounded-lg shadow-xl max-h-60 overflow-y-auto">
          {contractSearchError ? (
            <p className="px-4 py-3 text-sm text-red-400">{contractSearchError}</p>
          ) : contractSearchResults.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-500">
              {contractSearchKeyword.trim() ? '未找到匹配合同' : '输入关键词搜索'}
            </p>
          ) : (
            contractSearchResults.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setContractSearchKeyword('');
                  setContractSearchOpen(false);
                  setContractSearchResults([]);
                  if (fillForm) {
                    void loadContractAndFill(String(c.id));
                  } else {
                    // 编辑模式：只建立关联，不覆盖现有项目字段
                    setSelectedContractId(String(c.id));
                    setSelectedContractLabel(
                      `${c.contract_code || '无编号'} — ${c.contract_name}`
                    );
                  }
                }}
                className="w-full text-left px-4 py-2.5 hover:bg-slate-100 transition-colors border-b border-slate-200 last:border-0"
              >
                <div className="flex items-center justify-between">
                  <span className="text-slate-900 text-sm font-medium truncate flex-1">{c.contract_name}</span>
                  <span className="text-slate-500 text-xs ml-2 shrink-0">{c.contract_code || '-'}</span>
                </div>
                {c.client_name && (
                  <p className="text-slate-500 text-xs mt-0.5 truncate">{c.client_name}</p>
                )}
              </button>
            ))
          )}
        </div>
      )}
      {/* 点击外部关闭下拉 */}
      {contractSearchOpen && !selectedContractId && (
        <div
          className="fixed inset-0 z-10"
          onClick={() => setContractSearchOpen(false)}
        />
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-start justify-center pt-10 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl mx-4 shadow-2xl my-10">
        <div className="flex justify-between items-center p-6 border-b border-slate-200">
          <h2 className="text-xl font-bold text-slate-900">{title}</h2>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-900 transition-colors">
            <X size={22} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* v18.6: 从已有合同导入数据（仅新建项目） */}
          {!isEdit && (
            <div className="rounded-xl border border-blue-300 bg-cyan-500/5 p-4 space-y-2">
              <div className="flex items-center gap-2">
                <FileText className="size-4 text-blue-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  从已有合同导入数据
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                选择合同后自动填充项目信息，并锁定关联合同。
              </p>

              {selectedContractId ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="size-4 text-emerald-400 shrink-0" />
                    <span className="text-sm text-slate-900 truncate">
                      {selectedContractLabel || '已选择合同'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={resetContractSelection}
                    className="text-xs text-slate-500 hover:text-slate-900 shrink-0 transition-colors"
                  >
                    重新选择
                  </button>
                </div>
              ) : (
                renderContractPicker()
              )}

              {contractImportLoading && (
                <p className="text-xs text-blue-600 flex items-center gap-1.5">
                  <Loader2 className="size-3.5 animate-spin" />
                  正在导入合同数据…
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>合同编号 <span className="text-red-400">*</span></label>
              <input type="text" className={inputClass} value={form.contractNumber}
                onChange={e => updateField('contractNumber', e.target.value)} placeholder="请输入合同编号" />
            </div>
            <div>
              <label className={labelClass}>项目名称 <span className="text-red-400">*</span></label>
              <input type="text" className={inputClass} value={form.projectName}
                onChange={e => updateField('projectName', e.target.value)} placeholder="请输入项目名称" />
            </div>
            <div>
              <label className={labelClass}>服务类别 <span className="text-red-400">*</span></label>
              <select className={inputClass} value={form.serviceCategory}
                onChange={e => updateField('serviceCategory', e.target.value)}>
                <option value="">请选择</option>
                {SERVICE_CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>合同金额 <span className="text-red-400">*</span></label>
              <input type="number" className={inputClass} value={form.contractAmount}
                onChange={e => updateField('contractAmount', e.target.value)} placeholder="请输入合同金额" />
            </div>
            <div>
              <label className={labelClass}>项目负责人 <span className="text-red-400">*</span></label>
              <input type="text" className={inputClass} value={form.projectLeader}
                onChange={e => updateField('projectLeader', e.target.value)} placeholder="请输入项目负责人" />
            </div>
            <div>
              <label className={labelClass}>所属部门</label>
              <input type="text" className={inputClass} value={form.department}
                onChange={e => updateField('department', e.target.value)} placeholder="请输入所属部门" />
            </div>
            <div>
              <label className={labelClass}>合作单位</label>
              <input type="text" className={inputClass} value={form.partnerUnit}
                onChange={e => updateField('partnerUnit', e.target.value)} placeholder="请输入合作单位" />
            </div>
            <div>
              <label className={labelClass}>签订日期</label>
              <input type="date" className={inputClass} value={form.signedDate}
                onChange={e => updateField('signedDate', e.target.value)} />
            </div>
          </div>

          {/* 第一组：基础信息 */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm text-slate-900 font-semibold mb-3">📋 基础信息</h3>
            <div className="space-y-3">
              <div>
                <label className={labelClass}>服务范围</label>
                <input type="text" className={inputClass} value={form.serviceScope}
                  onChange={e => updateField('serviceScope', e.target.value)} placeholder="请输入服务范围" />
              </div>
              <div>
                <label className={labelClass}>服务内容</label>
                <textarea className={inputClass} rows={3} value={form.serviceContent}
                  onChange={e => updateField('serviceContent', e.target.value)} placeholder="请输入服务内容" />
              </div>
              <div>
                <label className={labelClass}>付款条款</label>
                <textarea className={inputClass} rows={3} value={form.paymentTerms}
                  onChange={e => updateField('paymentTerms', e.target.value)} placeholder="请输入付款条款" />
              </div>
            </div>
          </div>

          {/* 第二组：时间与成本 */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm text-slate-900 font-semibold mb-3">💰 时间与成本</h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>计划开始时间</label>
                <input type="date" className={inputClass} value={form.plannedStartDate}
                  onChange={e => updateField('plannedStartDate', e.target.value)} />
              </div>
              <div>
                <label className={labelClass}>计划完成时间</label>
                <input type="date" className={inputClass} value={form.plannedEndDate}
                  onChange={e => updateField('plannedEndDate', e.target.value)} />
              </div>
              <div>
                <label className={labelClass}>目标成本</label>
                <input type="number" className={inputClass} value={form.targetCost}
                  onChange={e => updateField('targetCost', e.target.value)} placeholder="请输入目标成本" />
              </div>
              <div>
                <label className={labelClass}>目标利润率 (%)</label>
                <input type="number" className={inputClass} value={form.targetProfitRate}
                  onChange={e => updateField('targetProfitRate', e.target.value)} placeholder="请输入目标利润率" />
              </div>
            </div>
            <div className="mt-4">
              <label className={labelClass}>项目工期</label>
              <input type="text" className={`${inputClassV2} bg-slate-50 text-slate-500 cursor-not-allowed`}
                value={calculatedDuration} readOnly disabled
                placeholder="由计划时间自动计算" />
            </div>
          </div>

          {/* 第三组：人员与地址 */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm text-slate-900 font-semibold mb-3">👥 人员与地址</h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>实际项目负责人</label>
                <input type="text" className={inputClass} value={form.actualProjectLeader}
                  onChange={e => updateField('actualProjectLeader', e.target.value)} placeholder="请输入实际项目负责人" />
              </div>
              <div></div>
              <div className="col-span-2">
                <label className={labelClass}>项目地址</label>
                <input type="text" className={inputClass} value={form.projectAddress}
                  onChange={e => updateField('projectAddress', e.target.value)} placeholder="请输入项目地址" />
              </div>
              <div className="col-span-2">
                <label className={labelClass}>项目人员组成</label>
                <textarea className={inputClass} rows={2} value={form.projectTeam}
                  onChange={e => updateField('projectTeam', e.target.value)}
                  placeholder="请输入人员姓名，用逗号分隔，如：张三, 李四, 王五" />
              </div>
            </div>
          </div>

          {/* 关联合同：新建项目锁定为只读；编辑模式保留可更换 */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm text-slate-900 font-semibold mb-3">
              📑 关联合同{isEdit ? '（选填）' : ''}
            </h3>
            {isEdit ? (
              renderContractPicker(false)
            ) : selectedContractId ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2">
                <Lock className="size-4 text-emerald-400 shrink-0" />
                <span className="text-sm text-slate-900 truncate">
                  {selectedContractLabel || '已关联合同'}
                </span>
                <span className="ml-auto text-xs text-emerald-400 shrink-0">已锁定</span>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                尚未关联合同。可在页面顶部「从已有合同导入数据」搜索并导入。
              </p>
            )}
          </div>

          {/* 第四组：分类与客户 */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm text-slate-900 font-semibold mb-3">🏢 分类与客户</h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>项目类型 <span className="text-red-400">*</span></label>
                <select className={inputClass} value={form.businessType}
                  onChange={e => updateField('businessType', e.target.value)}>
                  <option value="">请选择</option>
                  {BUSINESS_TYPES.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>项目实施状态 <span className="text-red-400">*</span></label>
                <select className={inputClass} value={form.implementationStatus || '未开始'}
                  onChange={e => updateField('implementationStatus', e.target.value)}>
                  {IMPLEMENTATION_STATUSES.map(status => (
                    <option key={status} value={status}>{status}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>客户 <span className="text-red-400">*</span></label>
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <select className={inputClass} value={form.clientId}
                      onChange={e => updateField('clientId', e.target.value)}
                      disabled={clientsLoading}>
                      <option value="">请选择</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.client_name}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      console.log('📋 打开快速新增客户弹窗');
                      setQuickClientOpen(true);
                    }}
                    className="px-3 py-2 rounded-lg border border-blue-300 text-slate-900 hover:bg-blue-50 transition-colors shrink-0"
                    title="新增客户"
                  >
                    <Plus size={18} />
                  </button>
                </div>
                {clientsLoading && (
                  <p className="text-xs text-slate-500 mt-1">加载客户列表中...</p>
                )}
              </div>
            </div>
          </div>

          {/* 投标信息（bidding_info）：折叠面板，选填 */}
          <div className="border-t border-slate-200 pt-4">
            <details
              className="group"
              open={biddingPanelOpen}
              onToggle={e => setBiddingPanelOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary className="list-none cursor-pointer flex items-center justify-between gap-3 select-none">
                <div>
                  <h3 className="text-sm text-slate-900 font-semibold">📑 投标信息</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    选填；保存后自动关联当前项目（bidding_info.project_id）
                  </p>
                </div>
                <ChevronRight
                  size={18}
                  className="text-slate-500 transition-transform duration-200 group-open:rotate-90 shrink-0"
                />
              </summary>

              <div className="mt-4 space-y-4">
                {biddingInfoLoading && (
                  <p className="text-xs text-blue-600">加载投标信息中...</p>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>投标部门</label>
                    <input type="text" className={inputClass} value={biddingForm.biddingDepartment}
                      onChange={e => updateBiddingField('biddingDepartment', e.target.value)}
                      placeholder="请输入投标部门" />
                  </div>
                  <div>
                    <label className={labelClass}>投标项目类型</label>
                    <select className={inputClass} value={biddingForm.projectType}
                      onChange={e => updateBiddingField('projectType', e.target.value)}>
                      <option value="">请选择</option>
                      {BUSINESS_TYPES.map(type => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>服务周期</label>
                    <input type="text" className={inputClass} value={biddingForm.servicePeriod}
                      onChange={e => updateBiddingField('servicePeriod', e.target.value)}
                      placeholder="如：2026-01 至 2027-12" />
                  </div>
                  <div>
                    <label className={labelClass}>招标控制价（元）</label>
                    <input type="number" className={inputClass} value={biddingForm.biddingControlPrice}
                      onChange={e => updateBiddingField('biddingControlPrice', e.target.value)}
                      placeholder="请输入招标控制价" />
                  </div>
                  <div>
                    <label className={labelClass}>项目成本（元）</label>
                    <input type="number" className={inputClass} value={biddingForm.projectCost}
                      onChange={e => updateBiddingField('projectCost', e.target.value)}
                      placeholder="请输入项目成本" />
                  </div>
                  <div>
                    <label className={labelClass}>目标利润（元）</label>
                    <input type="number" className={inputClass} value={biddingForm.targetProfit}
                      onChange={e => updateBiddingField('targetProfit', e.target.value)}
                      placeholder="请输入目标利润" />
                  </div>
                  <div>
                    <label className={labelClass}>投标报价（元）</label>
                    <input type="number" className={inputClass} value={biddingForm.biddingPrice}
                      onChange={e => updateBiddingField('biddingPrice', e.target.value)}
                      placeholder="请输入投标报价" />
                  </div>
                  <div>
                    <label className={labelClass}>中标价（元）</label>
                    <input type="number" className={inputClass} value={biddingForm.winningPrice}
                      onChange={e => updateBiddingField('winningPrice', e.target.value)}
                      placeholder="请输入中标价" />
                  </div>
                  <div>
                    <label className={labelClass}>投标成本（元）</label>
                    <input type="number" className={inputClass} value={biddingForm.biddingCost}
                      onChange={e => updateBiddingField('biddingCost', e.target.value)}
                      placeholder="文件费/代理费/专家费等合计" />
                  </div>
                </div>
              </div>
            </details>
          </div>

          <div>
            <label className={labelClass}>备注</label>
            <textarea className={inputClass} rows={3} value={form.remark}
              onChange={e => updateField('remark', e.target.value)} placeholder="请输入备注" />
          </div>

          <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] leading-relaxed text-blue-700">
            提示：如需拆解项目执行计划（WBS），请在项目列表操作列点击 WBS 图标进行配置。
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button type="button" onClick={onClose}
              className="px-5 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 transition-colors">
              取消
            </button>
            <button type="submit" disabled={loading}
              className="px-5 py-2 rounded-lg bg-blue-600 text-white hover:bg-slate-100 transition-all disabled:opacity-50 flex items-center gap-2">
              {loading && <Loader2 className="size-4 animate-spin" />}
              {isEdit ? '保存修改' : '创建项目'}
            </button>
          </div>
        </form>
      </div>

      {/* 快速新增客户弹窗 */}
      {quickClientOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[60] flex items-center justify-center">
          <div className="bg-white border border-blue-300 rounded-2xl w-full max-w-md mx-4 shadow-2xl">
            <div className="flex justify-between items-center p-5 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-900">新增客户</h3>
              <button
                onClick={() => {
                  setQuickClientOpen(false);
                  setQuickClientForm({ client_name: '', contact_person: '', contact_phone: '', responsible_person: '' });
                }}
                className="text-slate-500 hover:text-slate-900 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className={labelClass}>客户名称 <span className="text-red-400">*</span></label>
                <input
                  ref={quickClientNameInputRef}
                  type="text" className={inputClass} value={quickClientForm.client_name}
                  onChange={e => setQuickClientForm(prev => ({ ...prev, client_name: e.target.value }))}
                  placeholder="请输入客户名称" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>联系人</label>
                  <input type="text" className={inputClass} value={quickClientForm.contact_person}
                    onChange={e => setQuickClientForm(prev => ({ ...prev, contact_person: e.target.value }))}
                    placeholder="请输入联系人" />
                </div>
                <div>
                  <label className={labelClass}>联系电话</label>
                  <input type="text" className={inputClass} value={quickClientForm.contact_phone}
                    onChange={e => setQuickClientForm(prev => ({ ...prev, contact_phone: e.target.value }))}
                    placeholder="请输入联系电话" />
                </div>
              </div>
              <div>
                <label className={labelClass}>负责人</label>
                <input type="text" className={inputClass} value={quickClientForm.responsible_person}
                  onChange={e => setQuickClientForm(prev => ({ ...prev, responsible_person: e.target.value }))}
                  placeholder="请输入负责人" />
              </div>
            </div>

            <div className="flex justify-end gap-3 px-5 pb-5">
              <button
                onClick={() => {
                  setQuickClientOpen(false);
                  setQuickClientForm({ client_name: '', contact_person: '', contact_phone: '', responsible_person: '' });
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 transition-colors text-sm"
              >
                取消
              </button>
              <button
                onClick={handleQuickClientSubmit}
                disabled={quickClientLoading}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-slate-100 transition-all disabled:opacity-50 flex items-center gap-2 text-sm"
              >
                {quickClientLoading && <Loader2 className="size-4 animate-spin" />}
                创建
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// WeeklyReportModal 子组件
// ============================================================
function WeeklyReportModal({
  open, projectId, projectName, onClose, onSuccess
}: {
  open: boolean;
  projectId: number;
  projectName: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    reportDate: getTodayDateString(),
    currentProgress: '',
    weeklySummary: '',
    issuesEncountered: '',
    nextWeekPlan: '',
    riskSelfAssessment: '',
  });

  useEffect(() => {
    if (open) {
      setForm({
        reportDate: getTodayDateString(),
        currentProgress: '',
        weeklySummary: '',
        issuesEncountered: '',
        nextWeekPlan: '',
        riskSelfAssessment: '',
      });
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (!form.reportDate || form.currentProgress === '' || !form.weeklySummary) {
      toast.error('请填写周报日期、当前进度和本周工作总结');
      return;
    }

    const progress = parseFloat(form.currentProgress);
    if (isNaN(progress) || progress < 0 || progress > 100) {
      toast.error('当前进度需为 0-100 之间的数字');
      return;
    }

    setLoading(true);
    try {
      const body = {
        reportDate: form.reportDate,
        currentProgress: progress,
        weeklySummary: form.weeklySummary,
        issuesEncountered: form.issuesEncountered || undefined,
        nextWeekPlan: form.nextWeekPlan || undefined,
        riskSelfAssessment: form.riskSelfAssessment || undefined,
      };

      const resp = await fetch(`/api/projects/${projectId}/weekly-report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await resp.json();

      if (!resp.ok || !result.success) {
        throw new Error(result.error || '提交失败');
      }

      toast.success('周报提交成功');
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || '提交失败');
    } finally {
      setLoading(false);
    }
  };

  const inputClass = "w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 text-sm placeholder:text-slate-400 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-colors";
  const labelClass = "block text-sm text-slate-500 mb-1";

  return (
    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[100] flex items-start justify-center pt-10 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl mx-4 shadow-2xl my-10">
        <div className="flex justify-between items-center p-6 border-b border-slate-200">
          <h2 className="text-xl font-bold text-slate-900">
            提交周报 — {projectName}
          </h2>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-900 transition-colors">
            <X size={22} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>周报日期 <span className="text-red-400">*</span></label>
              <input type="date" className={inputClass} value={form.reportDate}
                onChange={e => setForm(prev => ({ ...prev, reportDate: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>当前进度 (%) <span className="text-red-400">*</span></label>
              <input type="number" className={inputClass} min="0" max="100" value={form.currentProgress}
                onChange={e => setForm(prev => ({ ...prev, currentProgress: e.target.value }))}
                placeholder="0-100" />
            </div>
          </div>
          <div>
            <label className={labelClass}>本周工作总结 <span className="text-red-400">*</span></label>
            <textarea className={inputClass} rows={3} value={form.weeklySummary}
              onChange={e => setForm(prev => ({ ...prev, weeklySummary: e.target.value }))}
              placeholder="请描述本周完成的主要工作" />
          </div>
          <div>
            <label className={labelClass}>遇到的问题</label>
            <textarea className={inputClass} rows={2} value={form.issuesEncountered}
              onChange={e => setForm(prev => ({ ...prev, issuesEncountered: e.target.value }))}
              placeholder="请描述遇到的问题（如有）" />
          </div>
          <div>
            <label className={labelClass}>下周计划</label>
            <textarea className={inputClass} rows={2} value={form.nextWeekPlan}
              onChange={e => setForm(prev => ({ ...prev, nextWeekPlan: e.target.value }))}
              placeholder="请描述下周工作计划（如有）" />
          </div>
          <div>
            <label className={labelClass}>风险自评</label>
            <select className={inputClass} value={form.riskSelfAssessment}
              onChange={e => setForm(prev => ({ ...prev, riskSelfAssessment: e.target.value }))}>
              <option value="">请选择</option>
              {RISK_LEVELS.map(level => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button type="button" onClick={onClose}
              className="px-5 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors">
              取消
            </button>
            <button type="submit" disabled={loading}
              className="px-5 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-all disabled:opacity-50 flex items-center gap-2">
              {loading && <Loader2 className="size-4 animate-spin" />}
              提交周报
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================
// ProjectDetailDrawer 子组件
// ============================================================
function ProjectDetailDrawer({
  open, project, onClose, onEdit, onEditWithBidding, onWeeklyReport, onRefresh
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
  onEdit: () => void;
  onEditWithBidding: () => void;
  onWeeklyReport: () => void;
  onRefresh: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'info' | 'wbs' | 'reports' | 'ai'>('info');
  const { wbsEnabled, setWbsEnabled } = useProjectWbsStatus(
    open ? project?.id ?? null : null,
  );
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [weeklyReports, setWeeklyReports] = useState<WeeklyReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [triggeringAI, setTriggeringAI] = useState(false);
  const [biddingInfo, setBiddingInfo] = useState<any>(null);
  const [biddingLoading, setBiddingLoading] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  // v20.10.0：AI 项目智能诊断
  const [diagnosisLoading, setDiagnosisLoading] = useState(false);
  const [diagnosisReport, setDiagnosisReport] = useState('');
  const [diagnosisGeneratedAt, setDiagnosisGeneratedAt] = useState<string | null>(null);
  const activeProjectIdRef = useRef<number | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open || !project) return;

    const projectId = project.id;
    const controller = new AbortController();
    let active = true;

    activeProjectIdRef.current = projectId;
    aiAbortRef.current?.abort();

    // 切换项目时先清空上一个项目的数据，避免闪现旧数据
    setActiveTab('info');
    setDetail(null);
    setWeeklyReports([]);
    setBiddingInfo(null);
    setAiAnalysis(null);
    setTriggeringAI(false);
    setExportingReport(false);
    setDiagnosisLoading(false);
    setDiagnosisReport('');
    setDiagnosisGeneratedAt(null);

    const loadDetail = async () => {
      setLoading(true);
      try {
        const resp = await fetch(`/api/projects/${projectId}`, { signal: controller.signal });
        const result = await resp.json();
        if (!active) return;

        if (result.success) {
          setDetail(result.data);

          const snapshot = result.data?.aiAnalysisResult;
          const parsedSnapshot =
            typeof snapshot === 'string'
              ? (() => {
                  try {
                    return JSON.parse(snapshot);
                  } catch {
                    return null;
                  }
                })()
              : snapshot;

          if (parsedSnapshot) {
            setAiAnalysis(parsedSnapshot);

            // v20.10.0：回填历史 AI 诊断简报
            const savedDiagnosis = parsedSnapshot.executiveDiagnosis;
            if (savedDiagnosis?.report) {
              setDiagnosisReport(String(savedDiagnosis.report));
              setDiagnosisGeneratedAt(
                savedDiagnosis.generatedAt
                  ? String(savedDiagnosis.generatedAt)
                  : null,
              );
            }
          }
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (active) console.error('获取项目详情失败:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    const loadWeeklyReports = async () => {
      setReportsLoading(true);
      try {
        const resp = await fetch(`/api/projects/${projectId}/weekly-reports`, { signal: controller.signal });
        const result = await resp.json();
        if (!active) return;
        if (result.success) {
          setWeeklyReports(result.data || []);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (active) console.error('获取周报历史失败:', err);
      } finally {
        if (active) setReportsLoading(false);
      }
    };

    const loadBiddingInfo = async () => {
      setBiddingLoading(true);
      try {
        const resp = await fetch(`/api/projects/${projectId}/bidding-info`, { signal: controller.signal });
        const result = await resp.json();
        if (!active) return;
        if (result.success) {
          setBiddingInfo(result.data || null);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (active) {
          console.error('获取投标信息失败:', err);
          setBiddingInfo(null);
        }
      } finally {
        if (active) setBiddingLoading(false);
      }
    };

    void loadDetail();
    void loadWeeklyReports();
    void loadBiddingInfo();

    return () => {
      active = false;
      controller.abort();
      aiAbortRef.current?.abort();
      if (activeProjectIdRef.current === projectId) {
        activeProjectIdRef.current = null;
      }
    };
  }, [open, project?.id]);

  const triggerAIAnalysis = async () => {
    if (!project) return;

    const targetProjectId = project.id;
    const controller = new AbortController();
    aiAbortRef.current?.abort();
    aiAbortRef.current = controller;
    setTriggeringAI(true);

    try {
      // v16.4: 限流排队，避免并发 AI 调用触发 429
      const resp = await rateLimitedAI(() =>
        fetch(`/api/ai/project-analysis/${targetProjectId}`, {
          method: 'POST',
          signal: controller.signal,
        })
      );
      const result = await resp.json();

      // 请求期间用户已切换项目/关闭抽屉，丢弃旧结果
      if (activeProjectIdRef.current !== targetProjectId) return;

      if (result.success && result.data) {
        setAiAnalysis(result.data);
        toast.success('AI 分析完成');
      } else {
        toast.error(result.error || 'AI 分析失败');
      }
    } catch (err: any) {
      if ((err as Error).name === 'AbortError') return;
      if (activeProjectIdRef.current !== targetProjectId) return;
      toast.error(err.message || 'AI 分析触发失败');
    } finally {
      if (activeProjectIdRef.current === targetProjectId) {
        setTriggeringAI(false);
      }
    }
  };

  const handleExportReport = async () => {
    if (!project || exportingReport) return;

    setExportingReport(true);
    try {
      await exportProjectReport({
        projectId: project.id,
        fallbackProjectName: detail?.projectName || project.projectName || undefined,
      });
      toast.success('项目报告已生成，开始下载');
    } catch (err: any) {
      toast.error(err?.message || '导出报告失败，请稍后重试');
    } finally {
      setExportingReport(false);
    }
  };

  // v20.10.0：一键生成 AI 项目诊断简报
  const handleGenerateDiagnosis = async () => {
    if (!project || diagnosisLoading) return;

    setDiagnosisLoading(true);
    try {
      const resp = await rateLimitedAI(() =>
        fetch('/api/ai/diagnose-project', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId: project.id }),
        }),
      );
      const result = await resp.json();

      if (!resp.ok || !result.success) {
        throw new Error(result.error || 'AI 诊断失败');
      }

      const report = String(result.data?.report || '').trim();
      if (!report) throw new Error('AI 未返回有效诊断内容');

      setDiagnosisReport(report);
      setDiagnosisGeneratedAt(
        result.data?.generatedAt ? String(result.data.generatedAt) : new Date().toISOString(),
      );
      toast.success('AI 诊断简报已生成');
    } catch (err: any) {
      toast.error(err?.message || 'AI 诊断失败，请稍后重试');
    } finally {
      setDiagnosisLoading(false);
    }
  };

  if (!open || !project) return null;

  const tabs = [
    { key: 'info' as const, label: '基本信息', icon: Building2 },
    { key: 'wbs' as const, label: 'WBS 拆解', icon: GitBranch },
    { key: 'reports' as const, label: '周报历史', icon: FileText },
    { key: 'ai' as const, label: 'AI 分析', icon: Bot },
  ];

  const fieldClass = "flex justify-between py-2.5 border-b border-slate-100";
  const fieldLabelClass = "text-slate-500 text-sm";
  const fieldValueClass = "text-slate-900 text-sm text-right max-w-[55%]";

  const biddingCoreFields = [
    'biddingDepartment',
    'biddingControlPrice',
    'projectCost',
    'targetProfit',
    'biddingPrice',
    'winningPrice',
    'biddingCost',
  ];
  const biddingMissing =
    !biddingInfo ||
    biddingCoreFields.some(field => {
      const value = biddingInfo[field];
      return value === null || value === undefined || String(value).trim() === '';
    });

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed top-0 right-0 w-[600px] max-w-[90vw] h-full bg-white border-l border-slate-200 z-50 shadow-2xl shadow-slate-900/10 overflow-y-auto text-slate-700">
        {/* Header */}
        <div className="flex justify-between items-center p-6 border-b border-slate-200 bg-white/95 sticky top-0 backdrop-blur-md z-10">
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-bold text-slate-900 truncate">
              {project.projectName || '项目详情'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">合同编号: {project.contractNumber || '-'}</p>
          </div>
          <button onClick={onClose}
            className="w-10 h-10 rounded-full border-2 border-slate-200 text-slate-900 hover:bg-slate-100 hover:border-slate-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center shrink-0 ml-4">
            <X size={22} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-200">
          {tabs.map(tab => (
            <button key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${
                activeTab === tab.key
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-600'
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
                <Loader2 className="size-8 text-slate-900 animate-spin" />
              </div>
            ) : detail ? (
              <>
                {wbsEnabled && (
                  <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    <span>
                      该项目已启用 WBS 进度汇总，周报中的进度将被忽略，项目进度以 WBS 自动汇总为准。
                    </span>
                  </div>
                )}

                {/* v20.10.0：AI 项目智能诊断 */}
                <div
                  data-testid="ai-diagnosis-block"
                  className="mb-4 overflow-hidden rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-4 shadow-lg shadow-slate-900/10"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-700 shadow-md">
                        <Bot className="size-5 text-white" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-white">AI 项目智能诊断</h3>
                        <p className="text-[11px] text-slate-400">
                          高管简报 · 健康度 / 风险 / 建议
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleGenerateDiagnosis()}
                      disabled={diagnosisLoading}
                      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-900/30 transition-all hover:from-cyan-400 hover:to-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {diagnosisLoading ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <span aria-hidden="true">🤖</span>
                      )}
                      {diagnosisLoading
                        ? 'AI 正在阅卷分析中...'
                        : diagnosisReport
                          ? '重新生成简报'
                          : '一键生成 AI 诊断简报'}
                    </button>
                  </div>

                  {diagnosisReport ? (
                    <div className="mt-3 rounded-xl border border-cyan-500/20 bg-slate-950/70 p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-cyan-300">
                          AI 高管诊断简报
                        </span>
                        {diagnosisGeneratedAt && (
                          <span className="text-[10px] text-slate-500">
                            {new Date(diagnosisGeneratedAt).toLocaleString('zh-CN')}
                          </span>
                        )}
                      </div>
                      <p
                        data-testid="ai-diagnosis-report"
                        className="whitespace-pre-wrap text-sm leading-7 text-slate-200"
                      >
                        {diagnosisReport}
                      </p>
                      <p className="mt-2 text-[10px] text-slate-500">
                        AI 生成内容，关键决策请人工复核。
                      </p>
                    </div>
                  ) : (
                    <p className="mt-3 text-[11px] text-slate-400">
                      点击上方按钮，AI 将结合项目基本信息、WBS 进度与最近周报生成高管诊断简报。
                    </p>
                  )}
                </div>

                <div className="space-y-1 bg-white border border-slate-200 rounded-xl p-5">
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
                  <span className={`px-2 py-0.5 rounded text-xs border ${getStatusColorLight(detail.projectStatus || '')}`}>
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
                  <span className={fieldValueClass}>{formatDate(detail.signedDate)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>计划结束日期</span>
                  <span className={fieldValueClass}>{formatDate(detail.plannedEndDate)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>最近周报日期</span>
                  <span className={fieldValueClass}>{formatDate(detail.lastWeeklyReportAt)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>关联任务数</span>
                  <span className={fieldValueClass}>{detail.taskCount ?? 0}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>服务范围</span>
                  <span className={fieldValueClass}>{detail.serviceScope || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>服务内容</span>
                  <span className={fieldValueClass}>{detail.serviceContent || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>付款条款</span>
                  <span className={fieldValueClass}>{detail.paymentTerms || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>计划开始时间</span>
                  <span className={fieldValueClass}>{formatDate(detail.plannedStartDate)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>目标成本</span>
                  <span className={fieldValueClass}>{detail.targetCost != null ? `¥${formatMoney(detail.targetCost)}` : '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>目标利润率</span>
                  <span className={fieldValueClass}>{detail.targetProfitRate != null ? `${detail.targetProfitRate}%` : '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>实际项目负责人</span>
                  <span className={fieldValueClass}>{detail.actualProjectLeader || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目地址</span>
                  <span className={fieldValueClass}>{detail.projectAddress || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目人员组成</span>
                  <span className={fieldValueClass}>
                    {Array.isArray(detail.projectTeam) ? detail.projectTeam.join(', ') : (detail.projectTeam || '-')}
                  </span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目类型</span>
                  <span className={fieldValueClass}>{detail.businessType || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目实施状态</span>
                  <span className={fieldValueClass}>{detail.implementationStatus || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目工期</span>
                  <span className={fieldValueClass}>{detail.projectDuration || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>客户</span>
                  <span className={fieldValueClass}>{detail.clientName || (detail.clientId ? `ID: ${detail.clientId}` : '-')}</span>
                </div>
                <div className="pt-2.5">
                  <span className={fieldLabelClass}>备注</span>
                  <p className="text-slate-600 text-sm mt-1">{detail.remark || '无'}</p>
                </div>

                {/* 投标信息只读区块 */}
                <div className="pt-5 mt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <span className="text-sm font-semibold text-slate-900">📑 投标信息</span>
                    {!biddingLoading && biddingMissing && (
                      <button
                        type="button"
                        onClick={onEditWithBidding}
                        className="px-3 py-1.5 rounded-lg border border-blue-300 text-blue-600 text-xs hover:bg-blue-50 transition-colors"
                      >
                        去补录
                      </button>
                    )}
                  </div>

                  {biddingLoading ? (
                    <div className="flex items-center gap-2 text-slate-500 text-sm">
                      <Loader2 className="size-4 animate-spin" />
                      加载投标信息中...
                    </div>
                  ) : biddingInfo ? (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <div>
                        <span className="text-slate-500">投标部门：</span>
                        <span className="text-slate-600">{biddingInfo.biddingDepartment || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">项目类型：</span>
                        <span className="text-slate-600">{biddingInfo.projectType || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">服务周期：</span>
                        <span className="text-slate-600">{biddingInfo.servicePeriod || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">招标控制价：</span>
                        <span className="text-slate-600">
                          {biddingInfo.biddingControlPrice != null ? `¥${formatMoney(biddingInfo.biddingControlPrice)}` : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">项目成本：</span>
                        <span className="text-slate-600">
                          {biddingInfo.projectCost != null ? `¥${formatMoney(biddingInfo.projectCost)}` : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">目标利润：</span>
                        <span className="text-slate-600">
                          {biddingInfo.targetProfit != null ? `¥${formatMoney(biddingInfo.targetProfit)}` : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">投标报价：</span>
                        <span className="text-slate-600">
                          {biddingInfo.biddingPrice != null ? `¥${formatMoney(biddingInfo.biddingPrice)}` : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">中标价：</span>
                        <span className="text-slate-600">
                          {biddingInfo.winningPrice != null ? `¥${formatMoney(biddingInfo.winningPrice)}` : '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">投标成本：</span>
                        <span className="text-slate-600">
                          {biddingInfo.biddingCost != null ? `¥${formatMoney(biddingInfo.biddingCost)}` : '-'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-500 text-sm">暂无投标信息，建议补录投标部门、控制价、中标价等核心数据。</p>
                  )}
                </div>
                </div>
              </>
            ) : (
              <div className="text-center py-20 text-slate-500">加载失败</div>
            )
          )}

          {/* WBS 拆解 Tab（详情页只读） */}
          {activeTab === 'wbs' && (
            <ProjectWbsTree
              projectId={project.id}
              readOnly
              onHasWbsChange={setWbsEnabled}
              onProgressChanged={onRefresh}
            />
          )}

          {/* 周报历史 Tab */}
          {activeTab === 'reports' && (
            reportsLoading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="size-8 text-slate-900 animate-spin" />
              </div>
            ) : weeklyReports.length === 0 ? (
              <div className="text-center py-20 text-slate-500">
                <FileText className="size-12 mx-auto mb-3 text-slate-500" />
                <p>暂无周报记录</p>
              </div>
            ) : (
              <div className="space-y-4">
                {weeklyReports.map((report) => (
                  <div key={report.id} className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="flex justify-between items-center mb-3">
                      <span className="text-slate-900 font-semibold text-sm">{report.reportDate}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-500 text-xs">进度: {report.currentProgress ?? 0}%</span>
                        {report.riskSelfAssessment && (
                          <span className={`px-2 py-0.5 rounded text-xs border ${
                            report.riskSelfAssessment === '高' ? 'border-red-200 text-red-400 bg-red-50' :
                            report.riskSelfAssessment === '中' ? 'border-amber-200 text-slate-900 bg-amber-50' :
                            'border-emerald-200 text-slate-900 bg-emerald-50'
                          }`}>
                            风险: {report.riskSelfAssessment}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="w-full bg-slate-600/50 rounded-full h-2 mb-3">
                      <div className="bg-blue-600 h-2 rounded-full transition-all"
                        style={{ width: `${report.currentProgress ?? 0}%` }} />
                    </div>
                    <div className="space-y-2 text-sm">
                      <div>
                        <span className="text-slate-500">本周总结：</span>
                        <p className="text-slate-600 mt-0.5">{report.weeklySummary || '无'}</p>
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
                          <p className="text-slate-500 mt-0.5">{report.nextWeekPlan}</p>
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
              {aiAnalysis ? (
                <>
                  {/* 风险评分 */}
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-slate-900 font-semibold">风险评分</h3>
                      <span className={`px-3 py-1 rounded-lg text-sm font-bold border ${getRiskColorLight(aiAnalysis.riskLevel)}`}>
                        {aiAnalysis.riskLevel}
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-4xl font-bold text-slate-900">{aiAnalysis.riskScore}</div>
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
                    <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-blue-600 rounded-r-xl p-5">
                      <p className="text-slate-900 text-sm leading-relaxed">💡 {aiAnalysis.analysisSummary}</p>
                    </div>
                  )}

                  {/* 风险预警 */}
                  {aiAnalysis.riskAlerts && aiAnalysis.riskAlerts.length > 0 && (
                    <div className="bg-red-900/10 border border-red-200 rounded-xl p-5">
                      <h3 className="text-red-400 font-semibold mb-3 flex items-center gap-2">
                        <AlertTriangle size={16} /> 风险预警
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
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-5">
                      <h3 className="text-blue-400 font-semibold mb-3 flex items-center gap-2">
                        <TrendingUp size={16} /> AI 建议
                      </h3>
                      <ul className="space-y-2">
                        {aiAnalysis.suggestions.map((s, i) => (
                          <li key={i} className="text-slate-500 text-sm flex items-start gap-2">
                            <span className="text-blue-400 mt-0.5">💡</span> {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {aiAnalysis.analyzedAt && (
                    <p className="text-xs text-slate-500 text-right">
                      分析时间: {new Date(aiAnalysis.analyzedAt).toLocaleString('zh-CN')}
                    </p>
                  )}
                </>
              ) : (
                <div className="text-center py-16">
                  <Bot className="size-16 mx-auto mb-4 text-slate-500" />
                  <p className="text-slate-500 mb-4">暂无 AI 分析结果</p>
                </div>
              )}

              <button onClick={triggerAIAnalysis} disabled={triggeringAI}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 text-white hover:from-purple-500 hover:to-blue-500 transition-all disabled:opacity-50 flex items-center justify-center gap-2 font-medium">
                {triggeringAI ? (
                  <><Loader2 className="size-4 animate-spin" /> AI 分析中...</>
                ) : (
                  <><Bot size={18} /> {aiAnalysis ? '重新触发 AI 分析' : '手动触发 AI 分析'}</>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Bottom Actions */}
        <div className="sticky bottom-0 p-4 border-t border-slate-200 bg-white/95 backdrop-blur-md space-y-2.5">
          <button
            type="button"
            onClick={() => void handleExportReport()}
            disabled={exportingReport}
            className="w-full py-2.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors flex items-center justify-center gap-2 font-medium disabled:opacity-50"
          >
            {exportingReport && <Loader2 size={16} className="animate-spin" />}
            {exportingReport ? '正在生成报告...' : '📥 导出项目周报/月报'}
          </button>
          <div className="flex gap-3">
            <button onClick={onEdit}
              className="flex-1 py-2.5 rounded-lg border border-blue-300 text-slate-900 hover:bg-blue-50 transition-colors flex items-center justify-center gap-2">
              <Edit size={16} /> 编辑
            </button>
            <button onClick={onWeeklyReport}
              className="flex-1 py-2.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-all flex items-center justify-center gap-2">
              <FileText size={16} /> 提交周报
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ============================================================
// 业务类型常量（用于周报动态字段）
// ============================================================
const ENGINEERING_TYPES = ['全过程咨询', '工程咨询', '项目管理', '工程监理', '综合咨询'];
const BIDDING_TYPES = ['招标代理', '政府采购'];
const CONSULTING_TYPES = ['造价咨询', '造价鉴定'];

// ============================================================
// ProjectWbsDrawer 子组件（项目列表操作列 → 独立 WBS 编辑）
// ============================================================
function ProjectWbsDrawer({
  open,
  project,
  onClose,
  onChanged,
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  if (!open || !project) return null;

  return (
    <>
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[90]"
        onClick={onClose}
      />
      <div className="fixed top-0 right-0 w-[680px] max-w-[94vw] h-full bg-white border-l border-slate-200 z-[100] shadow-2xl shadow-slate-900/10 overflow-y-auto text-slate-700">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-white/95 px-6 py-5 backdrop-blur">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <GitBranch size={16} />
              </span>
              <h2 className="truncate text-lg font-bold text-slate-900">
                WBS 拆解
              </h2>
            </div>
            <p className="mt-1 truncate text-xs text-slate-500">
              {project.projectName || '未命名项目'} ·{' '}
              {project.contractNumber || '无合同编号'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            aria-label="关闭 WBS 抽屉"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5">
          <ProjectWbsTree
            projectId={project.id}
            readOnly={false}
            onProgressChanged={onChanged}
          />
        </div>
      </div>
    </>
  );
}

// ============================================================
// WeeklyReportFormModal 子组件（新建/编辑/查看周报）
// ============================================================
function WeeklyReportFormModal({
  open, mode, report, projectId, projectBusinessType, onClose, onSuccess
}: {
  open: boolean;
  mode: 'create' | 'edit' | 'view';
  report: WeeklyReportFull | null;
  projectId: number;
  projectBusinessType: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    reportDate: getTodayDateString(),
    reportType: 'weekly',
    currentProgress: '',
    weeklySummary: '',
    issuesEncountered: '',
    nextWeekPlan: '',
    riskSelfAssessment: '低',
    weekNumber: '',
    monthlyCompletedValue: '',
    cumulativeCompletedValue: '',
    monthlyInvoicedAmount: '',
    cumulativeInvoicedAmount: '',
    monthlyReceivedAmount: '',
    cumulativeReceivedAmount: '',
    contractAmount: '',
    supplementalAmount: '',
    monthlyExternalPayment: '',
    cumulativeExternalPayment: '',
    contractSettlementAmount: '',
    documentFee: '',
    depositReceived: '',
    depositReturned: '',
    progressNodes: '',
    externalPaymentRatio: '',
    // 财务字段（本月成本可编辑；累计成本只读）
    monthlyDirectCost: '',
    monthlyDeptCost: '',
    monthlyCompanyCost: '',
    cumulativeDirectCost: '',
    cumulativeDeptCost: '',
    cumulativeCompanyCost: '',
    monthlyTax: '',
    cumulativeTax: '',
  });

  const { wbsEnabled } = useProjectWbsStatus(open ? projectId : null);
  const isView = mode === 'view';
  const isEdit = mode === 'edit';
  const isMonthly = form.reportType === 'monthly';
  const isEngineering = ENGINEERING_TYPES.includes(projectBusinessType);
  const isBidding = BIDDING_TYPES.includes(projectBusinessType);
  const isConsulting = CONSULTING_TYPES.includes(projectBusinessType);

  useEffect(() => {
    if (open) {
      if (report) {
        console.log('📋 周报弹窗回填数据:', report);
        setForm({
          reportDate: report.reportDate || '',
          reportType: report.reportType || 'weekly',
          currentProgress: report.currentProgress?.toString() || '',
          weeklySummary: report.weeklySummary || '',
          issuesEncountered: report.issuesEncountered || '',
          nextWeekPlan: report.nextWeekPlan || '',
          riskSelfAssessment: report.riskSelfAssessment || '低',
          weekNumber: report.weekNumber?.toString() || '',
          monthlyCompletedValue: report.monthlyCompletedValue?.toString() || '',
          cumulativeCompletedValue: report.cumulativeCompletedValue?.toString() || '',
          monthlyInvoicedAmount: report.monthlyInvoicedAmount?.toString() || '',
          cumulativeInvoicedAmount: report.cumulativeInvoicedAmount?.toString() || '',
          monthlyReceivedAmount: report.monthlyReceivedAmount?.toString() || '',
          cumulativeReceivedAmount: report.cumulativeReceivedAmount?.toString() || '',
          contractAmount: report.contractAmount?.toString() || '',
          supplementalAmount: report.supplementalAmount?.toString() || '',
          monthlyExternalPayment: report.monthlyExternalPayment?.toString() || '',
          cumulativeExternalPayment: report.cumulativeExternalPayment?.toString() || '',
          contractSettlementAmount: report.contractSettlementAmount?.toString() || '',
          documentFee: report.documentFee?.toString() || '',
          depositReceived: report.depositReceived?.toString() || '',
          depositReturned: report.depositReturned?.toString() || '',
          progressNodes: report.progressNodes ? (typeof report.progressNodes === 'string' ? report.progressNodes : JSON.stringify(report.progressNodes)) : '',
          externalPaymentRatio: report.externalPaymentRatio?.toString() || '',
          monthlyDirectCost: report.monthlyDirectCost?.toString() || '',
          monthlyDeptCost: report.monthlyDeptCost?.toString() || '',
          monthlyCompanyCost: report.monthlyCompanyCost?.toString() || '',
          cumulativeDirectCost: report.cumulativeDirectCost?.toString() || '',
          cumulativeDeptCost: report.cumulativeDeptCost?.toString() || '',
          cumulativeCompanyCost: report.cumulativeCompanyCost?.toString() || '',
          monthlyTax: report.monthlyTax?.toString() || '',
          cumulativeTax: report.cumulativeTax?.toString() || '',
        });
      } else {
        setForm({
          reportDate: getTodayDateString(),
          reportType: 'weekly',
          currentProgress: '',
          weeklySummary: '',
          issuesEncountered: '',
          nextWeekPlan: '',
          riskSelfAssessment: '低',
          weekNumber: '',
          monthlyCompletedValue: '',
          cumulativeCompletedValue: '',
          monthlyInvoicedAmount: '',
          cumulativeInvoicedAmount: '',
          monthlyReceivedAmount: '',
          cumulativeReceivedAmount: '',
          contractAmount: '',
          supplementalAmount: '',
          monthlyExternalPayment: '',
          cumulativeExternalPayment: '',
          contractSettlementAmount: '',
          documentFee: '',
          depositReceived: '',
          depositReturned: '',
          progressNodes: '',
          externalPaymentRatio: '',
          monthlyDirectCost: '',
          monthlyDeptCost: '',
          monthlyCompanyCost: '',
          cumulativeDirectCost: '',
          cumulativeDeptCost: '',
          cumulativeCompanyCost: '',
          monthlyTax: '',
          cumulativeTax: '',
        });
      }
    }
  }, [open, report]);

  if (!open) return null;

  console.log('📋 WeeklyReportFormModal 渲染 — mode:', mode, 'projectId:', projectId, 'isMobile:', window.innerWidth < 768);

  const title = isView ? '周报详情' : isEdit ? '编辑周报' : '新建周报';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.weeklySummary) {
      toast.error('请填写本周总结');
      return;
    }
    setLoading(true);
    try {
      const body: Record<string, unknown> = {
        projectId,
        businessType: projectBusinessType,
        reportDate: form.reportDate,
        reportType: form.reportType,
        createdBy: 'user',
        currentProgress: form.currentProgress ? parseFloat(form.currentProgress) : null,
        weeklySummary: form.weeklySummary,
        issuesEncountered: form.issuesEncountered || null,
        nextWeekPlan: form.nextWeekPlan || null,
        riskSelfAssessment: form.riskSelfAssessment || null,
      };

      if (form.reportType === 'monthly') {
        body.weekNumber = form.weekNumber ? parseInt(form.weekNumber) : null;
        body.monthlyCompletedValue = form.monthlyCompletedValue ? parseFloat(form.monthlyCompletedValue) : null;
        body.cumulativeCompletedValue = form.cumulativeCompletedValue ? parseFloat(form.cumulativeCompletedValue) : null;
        body.monthlyInvoicedAmount = form.monthlyInvoicedAmount ? parseFloat(form.monthlyInvoicedAmount) : null;
        body.cumulativeInvoicedAmount = form.cumulativeInvoicedAmount ? parseFloat(form.cumulativeInvoicedAmount) : null;
        body.monthlyReceivedAmount = form.monthlyReceivedAmount ? parseFloat(form.monthlyReceivedAmount) : null;
        body.cumulativeReceivedAmount = form.cumulativeReceivedAmount ? parseFloat(form.cumulativeReceivedAmount) : null;

        // 成本与税金：所有月报通用，用于计算真实毛利润率
        body.monthlyDirectCost = form.monthlyDirectCost ? parseFloat(form.monthlyDirectCost) : null;
        body.monthlyDeptCost = form.monthlyDeptCost ? parseFloat(form.monthlyDeptCost) : null;
        body.monthlyCompanyCost = form.monthlyCompanyCost ? parseFloat(form.monthlyCompanyCost) : null;
        body.monthlyExternalPayment = form.monthlyExternalPayment ? parseFloat(form.monthlyExternalPayment) : null;
        body.monthlyTax = form.monthlyTax ? parseFloat(form.monthlyTax) : null;

        if (isEngineering || isConsulting) {
          body.contractAmount = form.contractAmount ? parseFloat(form.contractAmount) : null;
          body.supplementalAmount = form.supplementalAmount ? parseFloat(form.supplementalAmount) : null;
          body.cumulativeExternalPayment = form.cumulativeExternalPayment ? parseFloat(form.cumulativeExternalPayment) : null;
        }
        if (isBidding) {
          body.contractSettlementAmount = form.contractSettlementAmount ? parseFloat(form.contractSettlementAmount) : null;
          body.documentFee = form.documentFee ? parseFloat(form.documentFee) : null;
          body.depositReceived = form.depositReceived ? parseFloat(form.depositReceived) : null;
          body.depositReturned = form.depositReturned ? parseFloat(form.depositReturned) : null;
          body.progressNodes = form.progressNodes || null;
        }
        if (isConsulting) {
          body.externalPaymentRatio = form.externalPaymentRatio ? parseFloat(form.externalPaymentRatio) : null;
        }
      }

      console.log('📤 提交周报表单:', body);

      const url = isEdit ? `/api/weekly-reports/${report!.id}` : '/api/weekly-reports';
      const method = isEdit ? 'PUT' : 'POST';

      const resp = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '操作失败');

      toast.success(isEdit ? '周报更新成功' : '周报创建成功');
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || '操作失败');
    } finally {
      setLoading(false);
    }
  };

  const update = (f: string, v: string) => setForm(p => ({ ...p, [f]: v }));
  const inputClass = "w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-slate-900 text-base placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-colors";
  const readOnlyClass = "w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-slate-500 text-base cursor-not-allowed";
  const labelClass = "block text-sm text-slate-500 mb-1";
  const sectionClass = "border-t border-slate-200 pt-4";
  const sectionTitleClass = "text-sm text-slate-900 font-semibold mb-3";

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-white md:bg-slate-900/40 md:backdrop-blur-sm overflow-y-auto">
      <div className="w-full h-full flex flex-col md:h-auto md:max-h-[85vh] md:w-[800px] md:m-auto md:rounded-2xl border border-slate-200 shadow-2xl bg-white overflow-hidden">
        <div className="flex justify-between items-center p-6 border-b border-slate-200">
          <h2 className="text-xl font-bold text-slate-900">{title}</h2>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-900 transition-colors"><X size={22} /></button>
        </div>

        <form onSubmit={isView ? (e) => e.preventDefault() : handleSubmit} className="flex flex-col h-full min-h-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {wbsEnabled && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-700">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>
                该项目已启用 WBS 进度汇总，周报中的进度将被忽略，项目进度以 WBS 自动汇总为准。
              </span>
            </div>
          )}
          {/* 基础字段 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>周报日期 <span className="text-red-400">*</span></label>
              <input type="date" className={isView ? readOnlyClass : inputClass} value={form.reportDate}
                onChange={e => update('reportDate', e.target.value)} disabled={isView} />
            </div>
            <div>
              <label className={labelClass}>周报类型 <span className="text-red-400">*</span></label>
              <div className="flex gap-4 pt-2">
                <label className="flex items-center gap-2 text-slate-700 text-sm">
                  <input type="radio" value="weekly" checked={form.reportType === 'weekly'}
                    onChange={e => update('reportType', e.target.value)} disabled={isView || isEdit} />
                  周报
                </label>
                <label className="flex items-center gap-2 text-slate-700 text-sm">
                  <input type="radio" value="monthly" checked={form.reportType === 'monthly'}
                    onChange={e => update('reportType', e.target.value)} disabled={isView || isEdit} />
                  月报
                </label>
              </div>
            </div>
            <div>
              <label className={labelClass}>当前进度 (%)</label>
              <input type="number" className={isView ? readOnlyClass : inputClass} min="0" max="100"
                value={form.currentProgress} onChange={e => update('currentProgress', e.target.value)}
                disabled={isView} placeholder="0-100" />
            </div>
            <div>
              <label className={labelClass}>风险自评</label>
              <select className={isView ? readOnlyClass : inputClass} value={form.riskSelfAssessment}
                onChange={e => update('riskSelfAssessment', e.target.value)} disabled={isView}>
                {RISK_LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={labelClass}>本周总结 <span className="text-red-400">*</span></label>
            <textarea className={isView ? readOnlyClass : inputClass} rows={3} value={form.weeklySummary}
              onChange={e => update('weeklySummary', e.target.value)} disabled={isView} placeholder="请描述本周完成的主要工作" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>遇到的问题</label>
              <textarea className={isView ? readOnlyClass : inputClass} rows={2} value={form.issuesEncountered}
                onChange={e => update('issuesEncountered', e.target.value)} disabled={isView} placeholder="请描述遇到的问题" />
            </div>
            <div>
              <label className={labelClass}>下周计划</label>
              <textarea className={isView ? readOnlyClass : inputClass} rows={2} value={form.nextWeekPlan}
                onChange={e => update('nextWeekPlan', e.target.value)} disabled={isView} placeholder="请描述下周计划" />
            </div>
          </div>

          {/* 月报字段 */}
          {isMonthly && (
            <>
              <div className={sectionClass}>
                <h3 className={sectionTitleClass}>📊 月报产值数据</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div><label className={labelClass}>本月完成产值</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.monthlyCompletedValue} onChange={e => update('monthlyCompletedValue', e.target.value)} disabled={isView} /></div>
                  <div><label className={labelClass}>累计完成产值</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.cumulativeCompletedValue} onChange={e => update('cumulativeCompletedValue', e.target.value)} disabled={isView} /></div>
                  <div><label className={labelClass}>本月开票金额</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.monthlyInvoicedAmount} onChange={e => update('monthlyInvoicedAmount', e.target.value)} disabled={isView} /></div>
                  <div><label className={labelClass}>累计开票额</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.cumulativeInvoicedAmount} onChange={e => update('cumulativeInvoicedAmount', e.target.value)} disabled={isView} /></div>
                  <div><label className={labelClass}>本月回款金额</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.monthlyReceivedAmount} onChange={e => update('monthlyReceivedAmount', e.target.value)} disabled={isView} /></div>
                  <div><label className={labelClass}>累计回款额</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.cumulativeReceivedAmount} onChange={e => update('cumulativeReceivedAmount', e.target.value)} disabled={isView} /></div>
                </div>
              </div>

              {/* 工程咨询/项目管理专用 */}
              {(isEngineering || isConsulting) && (
                <div className={sectionClass}>
                  <h3 className={sectionTitleClass}>{isEngineering ? '🏗️ 工程咨询/项目管理' : '📐 造价咨询'}专用字段</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div><label className={labelClass}>合同额</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.contractAmount} onChange={e => update('contractAmount', e.target.value)} disabled={isView} /></div>
                    <div><label className={labelClass}>补充协议金额</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.supplementalAmount} onChange={e => update('supplementalAmount', e.target.value)} disabled={isView} /></div>
                    <div><label className={labelClass}>累计外部委托付款</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.cumulativeExternalPayment} onChange={e => update('cumulativeExternalPayment', e.target.value)} disabled={isView} /></div>
                    {isConsulting && (
                      <div><label className={labelClass}>外部委托应付款比例 (%)</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.externalPaymentRatio} onChange={e => update('externalPaymentRatio', e.target.value)} disabled={isView} /></div>
                    )}
                  </div>
                </div>
              )}

              {/* 招标代理专用 */}
              {isBidding && (
                <div className={sectionClass}>
                  <h3 className={sectionTitleClass}>📋 招标代理专用字段</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div><label className={labelClass}>合同结算金额</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.contractSettlementAmount} onChange={e => update('contractSettlementAmount', e.target.value)} disabled={isView} placeholder="中标代理费" /></div>
                    <div><label className={labelClass}>文件费</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.documentFee} onChange={e => update('documentFee', e.target.value)} disabled={isView} /></div>
                    <div><label className={labelClass}>实收保证金</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.depositReceived} onChange={e => update('depositReceived', e.target.value)} disabled={isView} /></div>
                    <div><label className={labelClass}>实退保证金</label><input type="number" className={isView ? readOnlyClass : inputClass} value={form.depositReturned} onChange={e => update('depositReturned', e.target.value)} disabled={isView} /></div>
                    <div className="col-span-2">
                      <label className={labelClass}>进度节点</label>
                      <textarea className={isView ? readOnlyClass : inputClass} rows={2} value={form.progressNodes} onChange={e => update('progressNodes', e.target.value)} disabled={isView} placeholder="JSON 格式，如：{&quot;node1&quot;: &quot;完成&quot;}" />
                    </div>
                  </div>
                </div>
              )}

              {/* 成本与税金：可编辑，用于计算真实毛利润率 */}
              <div className={sectionClass}>
                <h3 className={sectionTitleClass}>
                  💰 成本与税金
                  <span className="text-xs text-slate-500 font-normal ml-1">（本月实际发生额）</span>
                </h3>
                <p className="text-xs text-slate-500 mb-3">
                  用于计算真实毛利润率；若本月产值为正但成本未录入，系统不会计算利润率。
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>本月直接成本</label>
                    <input type="number" className={isView ? readOnlyClass : inputClass}
                      value={form.monthlyDirectCost}
                      onChange={e => update('monthlyDirectCost', e.target.value)}
                      disabled={isView}
                      placeholder="请输入本月直接成本" />
                  </div>
                  <div>
                    <label className={labelClass}>本月部门管理成本</label>
                    <input type="number" className={isView ? readOnlyClass : inputClass}
                      value={form.monthlyDeptCost}
                      onChange={e => update('monthlyDeptCost', e.target.value)}
                      disabled={isView}
                      placeholder="请输入本月部门管理成本" />
                  </div>
                  <div>
                    <label className={labelClass}>本月公司分摊成本</label>
                    <input type="number" className={isView ? readOnlyClass : inputClass}
                      value={form.monthlyCompanyCost}
                      onChange={e => update('monthlyCompanyCost', e.target.value)}
                      disabled={isView}
                      placeholder="请输入本月公司分摊成本" />
                  </div>
                  <div>
                    <label className={labelClass}>本月外部委托付款</label>
                    <input type="number" className={isView ? readOnlyClass : inputClass}
                      value={form.monthlyExternalPayment}
                      onChange={e => update('monthlyExternalPayment', e.target.value)}
                      disabled={isView}
                      placeholder="请输入本月外部委托付款" />
                  </div>
                  <div>
                    <label className={labelClass}>本月税金</label>
                    <input type="number" className={isView ? readOnlyClass : inputClass}
                      value={form.monthlyTax}
                      onChange={e => update('monthlyTax', e.target.value)}
                      disabled={isView}
                      placeholder="请输入本月税金" />
                  </div>
                </div>
                <p className="text-xs text-amber-600 mt-2">
                  若本月确实无成本发生，请填 0；但无成本的月份系统不会计算真实利润率。
                </p>
              </div>

              {/* 累计财务字段（只读，财务部维护） */}
              <div className={sectionClass}>
                <h3 className={sectionTitleClass}>🏦 累计财务字段 <span className="text-xs text-slate-500 font-normal">（财务部维护，不可编辑）</span></h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div><label className={labelClass}>累计直接成本</label><input type="number" className={readOnlyClass} value={form.cumulativeDirectCost} readOnly disabled /></div>
                  <div><label className={labelClass}>累计部门管理成本</label><input type="number" className={readOnlyClass} value={form.cumulativeDeptCost} readOnly disabled /></div>
                  <div><label className={labelClass}>累计公司分摊成本</label><input type="number" className={readOnlyClass} value={form.cumulativeCompanyCost} readOnly disabled /></div>
                  <div><label className={labelClass}>累计税金</label><input type="number" className={readOnlyClass} value={form.cumulativeTax} readOnly disabled /></div>
                </div>
              </div>
            </>
          )}

          </div>
          {!isView && (
            <div className="shrink-0 flex justify-end gap-3 p-4 border-t border-slate-200 bg-white/95 backdrop-blur-sm">
              <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 transition-colors">取消</button>
              <button type="submit" disabled={loading}
                className="px-5 py-2.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-all disabled:opacity-50 flex items-center gap-2">
                {loading && <Loader2 className="size-4 animate-spin" />}
                {isEdit ? '保存修改' : '提交周报'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

// ============================================================
// WeeklyReportManager 子组件（周报管理区块）
// ============================================================
function WeeklyReportManager({
  projects, user, onModalOpenChange, onProjectUpdated
}: {
  projects: Project[];
  user: UserInfo | null;
  onModalOpenChange?: (open: boolean) => void;
  onProjectUpdated?: () => void;
}) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [reports, setReports] = useState<WeeklyReportFull[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsPage, setReportsPage] = useState(1);
  const [reportsPagination, setReportsPagination] = useState<WeeklyReportPagination>({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportModalMode, setReportModalMode] = useState<'create' | 'edit' | 'view'>('create');
  const [editingReport, setEditingReport] = useState<WeeklyReportFull | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingReport, setDeletingReport] = useState<WeeklyReportFull | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [collapsed, setCollapsed] = useState(true);

  // 同步周报管理区的弹窗状态给父组件，用于隐藏 AI 悬浮球
  useEffect(() => {
    onModalOpenChange?.(reportModalOpen || deleteConfirmOpen);
  }, [reportModalOpen, deleteConfirmOpen, onModalOpenChange]);

  const selectedProject = projects.find(p => p.id.toString() === selectedProjectId);
  const projectBusinessType = selectedProject?.businessType || '';

  const fetchReports = useCallback(async (page = 1) => {
    if (!selectedProjectId) return;
    setReportsLoading(true);
    try {
      console.log(`📋 GET /api/weekly-reports - projectId=${selectedProjectId} page=${page}`);
      const resp = await fetch(`/api/weekly-reports?projectId=${selectedProjectId}&page=${page}&limit=20`);
      const result = await resp.json();
      if (result.success) {
        setReports(result.data || []);
        setReportsPagination(result.pagination || { page: 1, limit: 20, total: 0, totalPages: 0 });
        console.log(`✅ 周报列表返回 ${result.data?.length || 0} 条`);
      }
    } catch (err: any) {
      console.error('❌ 获取周报列表失败:', err);
    } finally {
      setReportsLoading(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    if (selectedProjectId) {
      setReportsPage(1);
      fetchReports(1);
    }
  }, [selectedProjectId, fetchReports]);

  const handleCreate = () => {
    setEditingReport(null);
    setReportModalMode('create');
    setReportModalOpen(true);
  };

  const handleView = (report: WeeklyReportFull) => {
    setEditingReport(report);
    setReportModalMode('view');
    setReportModalOpen(true);
  };

  const handleEdit = (report: WeeklyReportFull) => {
    setEditingReport(report);
    setReportModalMode('edit');
    setReportModalOpen(true);
  };

  const handleDeleteClick = (report: WeeklyReportFull) => {
    setDeletingReport(report);
    setDeleteConfirmOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingReport) return;
    setDeleting(true);
    try {
      console.log(`📋 DELETE /api/weekly-reports/${deletingReport.id}`);
      const resp = await fetch(`/api/weekly-reports/${deletingReport.id}`, { method: 'DELETE' });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '删除失败');
      console.log('✅ 周报已删除:', deletingReport.id);
      toast.success('周报已删除');
      setDeleteConfirmOpen(false);
      setDeletingReport(null);
      fetchReports(reportsPage);
    } catch (err: any) {
      toast.error(err.message || '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  const inputClass = "bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-colors";

  return (
    <div className="px-4 md:px-6 pb-4">
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        {/* Header */}
        <button
          data-expand-toggle="weekly-report"
          onClick={() => {
            console.log('📋 [WeeklyReportManager] 切换折叠 — collapsed:', collapsed, '→', !collapsed, '| innerWidth:', window.innerWidth);
            setCollapsed(!collapsed);
          }}
          className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-slate-50 transition-colors duration-200"
        >
          <div className="flex items-center gap-3">
            <FileText className="size-4 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">周报管理</h2>
          </div>
          <ChevronRight size={18} className={`text-slate-400 transition-transform ${collapsed ? '' : 'rotate-90'}`} />
        </button>

        {!collapsed && (
          <div className="border-t border-slate-200 px-5 py-4 space-y-4">
            {/* 项目选择器 */}
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              <div className="w-full md:flex-1 md:max-w-sm">
                <select className={`${inputClassV2} w-full`} value={selectedProjectId}
                  onChange={e => setSelectedProjectId(e.target.value)}>
                  <option value="">请选择项目</option>
                  {projects.filter(p => p.projectStatus !== '已删除').map(p => (
                    <option key={p.id} value={p.id}>{p.projectName || p.contractNumber}</option>
                  ))}
                </select>
              </div>
              {selectedProjectId && (
                <button onClick={handleCreate}
                  className="saas-btn-primary w-full md:w-auto">
                  <Plus size={16} /> 新建周报
                </button>
              )}
            </div>

            {/* 周报列表 */}
            {selectedProjectId && (
              reportsLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="size-6 text-blue-600 animate-spin" />
                </div>
              ) : reports.length === 0 ? (
                <div className="text-center py-10 text-slate-600 text-sm">暂无周报记录</div>
              ) : (
                <>
                  <div className="overflow-x-auto hidden md:block">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50">
                          <th className="text-left px-4 py-2.5 text-slate-600 text-xs font-semibold">报告日期</th>
                          <th className="text-left px-4 py-2.5 text-slate-600 text-xs font-semibold">类型</th>
                          <th className="text-left px-4 py-2.5 text-slate-600 text-xs font-semibold">进度</th>
                          <th className="text-left px-4 py-2.5 text-slate-600 text-xs font-semibold">本周总结</th>
                          <th className="text-right px-4 py-2.5 text-slate-600 text-xs font-semibold">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reports.map(r => (
                          <tr key={r.id} className="border-b border-slate-100 hover:bg-blue-50/60 transition-colors">
                            <td className="px-4 py-2.5 text-slate-900 text-sm font-medium">{r.reportDate}</td>
                            <td className="px-4 py-2.5">
                              <span className={`px-2 py-0.5 rounded border text-xs ${r.reportType === 'monthly' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-cyan-50 text-cyan-700 border-cyan-200'}`}>
                                {r.reportType === 'monthly' ? '月报' : '周报'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-slate-700 text-sm">{r.currentProgress ?? '-'}%</td>
                            <td className="px-4 py-2.5 text-slate-600 text-sm max-w-[200px] truncate">{r.weeklySummary || '-'}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center justify-end gap-1">
                                <button onClick={() => handleView(r)} className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors" title="查看"><Eye size={14} /></button>
                                <button onClick={() => handleEdit(r)} className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors" title="编辑"><Edit size={14} /></button>
                                <button onClick={() => handleDeleteClick(r)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors" title="删除"><Trash2 size={14} /></button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 移动端卡片列表 */}
                  <div className="md:hidden space-y-3">
                    {reports.map(r => (
                      <div key={r.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-900 text-sm font-medium">{r.reportDate}</span>
                          <span className={`px-2 py-0.5 rounded border text-xs ${r.reportType === 'monthly' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-cyan-50 text-cyan-700 border-cyan-200'}`}>
                            {r.reportType === 'monthly' ? '月报' : '周报'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-600">
                          <span>进度</span>
                          <span className="font-medium text-slate-900">{r.currentProgress ?? '-'}%</span>
                        </div>
                        <div className="text-xs text-slate-600">
                          <span>本周总结：</span>
                          <span className="text-slate-700">{r.weeklySummary || '-'}</span>
                        </div>
                        <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                          <button onClick={() => handleView(r)} className="flex-1 py-1.5 rounded text-slate-600 text-xs border border-slate-200 hover:bg-slate-50 transition-colors">查看</button>
                          <button onClick={() => handleEdit(r)} className="flex-1 py-1.5 rounded text-blue-600 text-xs border border-blue-200 hover:bg-blue-50 transition-colors">编辑</button>
                          <button onClick={() => handleDeleteClick(r)} className="flex-1 py-1.5 rounded text-red-600 text-xs border border-red-200 hover:bg-red-50 transition-colors">删除</button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {reportsPagination.totalPages > 1 && (
                    <div className="flex items-center justify-between pt-2">
                      <span className="text-slate-500 text-xs">共 {reportsPagination.total} 条</span>
                      <div className="flex items-center gap-1">
                        <button onClick={() => { setReportsPage(reportsPagination.page - 1); fetchReports(reportsPagination.page - 1); }}
                          disabled={reportsPagination.page <= 1}
                          className="p-1 rounded border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-30"><ChevronLeft size={14} /></button>
                        <span className="text-slate-600 text-xs px-1">{reportsPagination.page}</span>
                        <button onClick={() => { setReportsPage(reportsPagination.page + 1); fetchReports(reportsPagination.page + 1); }}
                          disabled={reportsPagination.page >= reportsPagination.totalPages}
                          className="p-1 rounded border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-30"><ChevronRight size={14} /></button>
                      </div>
                    </div>
                  )}
                </>
              )
            )}
          </div>
        )}
      </div>

      {/* 周报弹窗 */}
      <ErrorBoundary fallbackLabel="周报表单">
        <WeeklyReportFormModal
          open={reportModalOpen}
        mode={reportModalMode}
        report={editingReport}
        projectId={parseInt(selectedProjectId) || 0}
        projectBusinessType={projectBusinessType}
        onClose={() => { setReportModalOpen(false); setEditingReport(null); }}
        onSuccess={() => {
          fetchReports(reportsPage);
          // 新周报/月报已回写 projects.当前进度 / 最近周报日期，通知父级立即刷新项目列表
          onProjectUpdated?.();
        }}
        />
      </ErrorBoundary>

      {/* 删除确认 */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-center justify-center">
          <div className="bg-slate-800 border border-red-500/30 rounded-2xl p-6 w-full max-w-md mx-4 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="size-10 rounded-full bg-red-900/30 flex items-center justify-center"><AlertTriangle className="size-5 text-red-400" /></div>
              <h3 className="text-lg font-semibold text-red-400">确认删除</h3>
            </div>
            <p className="text-slate-700 text-sm mb-6">确定要删除「{deletingReport?.reportDate}」的周报记录吗？此操作不可撤销。</p>
            <div className="flex justify-end gap-3">
              <button onClick={() => { setDeleteConfirmOpen(false); setDeletingReport(null); }} disabled={deleting}
                className="px-4 py-2 rounded-lg border border-slate-600 text-slate-300 hover:bg-slate-700 transition-colors disabled:opacity-50">取消</button>
              <button onClick={handleDeleteConfirm} disabled={deleting}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50 flex items-center gap-2">
                {deleting && <Loader2 className="size-4 animate-spin" />}确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 主页面组件 ProjectManager
// ============================================================
export default function ProjectManager() {
  // ── 临时测试后门：自动为所有 fetch 请求注入 x-test-bypass 头 ──
  useEffect(() => {
    const isTestBypass = new URLSearchParams(window.location.search).get('test_bypass') === '1';
    if (isTestBypass) {
      console.log('⚠️ [ProjectManager] 检测到测试参数，已开启 fetch 后门自动注入');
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

  // 数据状态
  const [projects, setProjects] = useState<Project[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 筛选状态
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterCategory, setFilterCategory] = useState('');

  // 弹窗/抽屉状态
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [autoOpenBidding, setAutoOpenBidding] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [wbsDrawerOpen, setWbsDrawerOpen] = useState(false);
  const [wbsProject, setWbsProject] = useState<Project | null>(null);
  const [weeklyReportModalOpen, setWeeklyReportModalOpen] = useState(false);
  const [weeklyReportProject, setWeeklyReportProject] = useState<Project | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  // ---- 人员资质查询 ----
  const [qualModalOpen, setQualModalOpen] = useState(false);
  const [reportManagerModalOpen, setReportManagerModalOpen] = useState(false);
  const [staffQualManagerOpen, setStaffQualManagerOpen] = useState(false);

  // ── 合同台账 → 新建项目关联 ──
  const [pendingContractId, setPendingContractId] = useState<string | null>(null);

  // ---- 侧边栏导航（F5 刷新保持当前页）----
  const [activePage, setActivePage] = useState<PageKey>(() => {
    const saved = sessionStorage.getItem('activePage');
    console.log('🔄 [Router] 初始化读取 sessionStorage:', saved);
    return (saved as PageKey) || 'home';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // 导航时同步到 sessionStorage
  const navigateTo = useCallback((page: PageKey) => {
    // v16.5: 上传中拦截 — 全局标记 + 确认弹窗
    if ((window as any).__isUploading) {
      const confirmed = window.confirm('⚠️ 文件正在上传中，切换页面会导致上传中断，是否确定离开？');
      if (!confirmed) return;
      (window as any).__isUploading = false;
    }
    console.log('🔄 [Router] 导航到:', page);
    sessionStorage.setItem('activePage', page);
    setActivePage(page);
  }, []);

  // 挂载后打印当前页面（方便 F12 确认）
  useEffect(() => {
    console.log('🔄 [Router] 当前渲染页面:', activePage);
  }, [activePage]);

    const [qualifications, setQualifications] = useState<any[]>([]);
  const [qualTotal, setQualTotal] = useState(0);
  const [qualKeyword, setQualKeyword] = useState('');
  const [qualLoading, setQualLoading] = useState(false);
  const [qualSearched, setQualSearched] = useState(false);  // 是否已执行过搜索
  const [qualAiLoading, setQualAiLoading] = useState(false); // 是否正在 AI 搜索

  // ---- AI 智能问答助手 ----
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('AI 正在理解您的问题...');
  const [chatHistory, setChatHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);

  // AI 触发标记：任务面板关闭后自动恢复聊天窗口
  const wasAiTriggered = useRef<boolean>(false);

  // 任务详情抽屉（AI 触发 OPEN_TASK 时使用）
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  const [selectedTaskForDrawer, setSelectedTaskForDrawer] = useState<any>(null);

  // 用户状态
  const [user, setUser] = useState<UserInfo | null>(null);

  // 获取当前用户
  useEffect(() => {
    fetch('/api/dingtalk/me')
      .then(r => r.json())
      .then(d => { if (d.success) setUser(d.user); })
      .catch(() => {});
  }, []);

  // 公告数据
  const [announcements, setAnnouncements] = useState<any[]>([]);

  // 获取钉钉企业公告
  useEffect(() => {
    fetch('/api/dingtalk/announcements')
      .then(r => r.json())
      .then(d => { if (d.success && d.announcements) setAnnouncements(d.announcements); })
      .catch(() => {});
  }, []);

  // ---- AI 智能问答：发送消息 ----
  const handleSendChat = useCallback(async () => {
    const question = chatInput.trim();
    if (!question || chatLoading) return;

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
        body: JSON.stringify({ question, mode: 'workspace' }),
      });
      const result = await resp.json();

      if (result.success) {
        let aiText = result.data.answer;
        console.log('🔍 [工作台] 前端已收到 AI 回复:', aiText);

        // OPEN_KPI —— 工作台不支持效能面板，强制覆盖为警告
        const kpiMatch = aiText.match(/\[ACTION:OPEN_KPI:(.*?)\]/);
        if (kpiMatch) {
          aiText = '⚠️ 您当前处于员工工作台，无权限访问人员效能面板。如需查阅，请前往指挥大屏。';
        }

        // OPEN_OVERVIEW —— 工作台不支持经营总看板，强制覆盖为警告
        if (aiText.includes('[ACTION:OPEN_OVERVIEW]')) {
          aiText = '⚠️ 您当前处于员工工作台，无权限访问经营总看板。如需查阅，请前往指挥大屏。';
        }

        // OPEN_TASK —— 打开任务详情
        const taskMatch = aiText.match(/\[ACTION:OPEN_TASK:(.*?)\]/);
        if (taskMatch) {
          const taskName = taskMatch[1].trim();
          console.log(`🤖 [工作台] 成功解析动作：打开任务详情 ${taskName}`);

          // 标记 AI 触发了面板，关闭后需恢复聊天
          wasAiTriggered.current = true;
          setChatOpen(false);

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

        // v20.11.0：OPEN_PROJECT —— 按项目名搜索并打开项目详情
        const projectMatches = [...aiText.matchAll(/\[ACTION:OPEN_PROJECT:(.+?)\]/g)];
        if (projectMatches.length > 0) {
          setChatOpen(false);

          for (const match of projectMatches) {
            const projectName = match[1].trim();
            if (!projectName) continue;

            toast.info(`正在为您打开项目：${projectName}`);

            try {
              const resp = await fetch(
                `/api/projects?search=${encodeURIComponent(projectName)}&page=1&limit=20`,
              );
              const data = await resp.json();
              const rows =
                data.success && Array.isArray(data.data) ? data.data : [];

              if (rows.length === 0) {
                toast.error(`未找到项目：${projectName}`);
                continue;
              }

              const exact = rows.find(
                (item: any) => item.projectName === projectName,
              );
              const target = exact || rows[0];
              console.log(
                `🤖 [工作台] 成功解析动作：打开项目详情 ${target.projectName || projectName}`,
              );
              // 项目抽屉关闭后自动恢复聊天
              wasAiTriggered.current = true;
              handleView(target);
              break;
            } catch (err: any) {
              console.error('❌ [工作台] 打开项目失败:', err?.message || err);
              toast.error(`打开项目失败：${projectName}`);
            }
          }
        }

        // v20.11.1：NAVIGATE —— 页面跳转（仅接受下列白名单路由键）
        const navigateMatches = [...aiText.matchAll(/\[ACTION:NAVIGATE:(.+?)\]/g)];
        if (navigateMatches.length > 0) {
          const NAVIGATE_PAGE_MAP: Record<
            string,
            { page: PageKey; label: string }
          > = {
            // 工作台首页
            home: { page: 'home', label: '工作台首页' },
            dashboard: { page: 'home', label: '工作台首页' },
            workspace: { page: 'home', label: '工作台首页' },
            工作台: { page: 'home', label: '工作台首页' },
            工作台首页: { page: 'home', label: '工作台首页' },

            // 人员资质
            qualifications: { page: 'qualifications', label: '人员资质' },
            qualification: { page: 'qualifications', label: '人员资质' },
            personnel: { page: 'qualifications', label: '人员资质' },
            人员资质: { page: 'qualifications', label: '人员资质' },

            // 官网管理
            sitehub: { page: 'siteHub', label: '官网管理' },
            website: { page: 'siteHub', label: '官网管理' },
            site: { page: 'siteHub', label: '官网管理' },
            官网管理: { page: 'siteHub', label: '官网管理' },

            // 打印分摊
            print: { page: 'print', label: '打印分摊' },
            printdist: { page: 'print', label: '打印分摊' },
            printdistribution: { page: 'print', label: '打印分摊' },
            printing: { page: 'print', label: '打印分摊' },
            打印分摊: { page: 'print', label: '打印分摊' },

            // 企业知识库
            knowledge: { page: 'knowledgeBase', label: '企业知识库' },
            knowledgebase: { page: 'knowledgeBase', label: '企业知识库' },
            enterpriseknowledge: { page: 'knowledgeBase', label: '企业知识库' },
            kb: { page: 'knowledgeBase', label: '企业知识库' },
            企业知识库: { page: 'knowledgeBase', label: '企业知识库' },

            // 个人知识库
            myfiles: { page: 'myFiles', label: '个人知识库' },
            personalfiles: { page: 'myFiles', label: '个人知识库' },
            personalknowledge: { page: 'myFiles', label: '个人知识库' },
            personalknowledgebase: { page: 'myFiles', label: '个人知识库' },
            个人知识库: { page: 'myFiles', label: '个人知识库' },

            // OA 审批
            oa: { page: 'oaApproval', label: 'OA 审批' },
            oaapproval: { page: 'oaApproval', label: 'OA 审批' },
            approval: { page: 'oaApproval', label: 'OA 审批' },
            审批: { page: 'oaApproval', label: 'OA 审批' },
            oa审批: { page: 'oaApproval', label: 'OA 审批' },

            // 发票提取器
            invoice: { page: 'invoiceExtractor', label: '发票提取器' },
            invoiceextractor: { page: 'invoiceExtractor', label: '发票提取器' },
            发票提取器: { page: 'invoiceExtractor', label: '发票提取器' },

            // 合同提取
            contractextractor: { page: 'contractExtractor', label: '合同提取' },
            extractor: { page: 'contractExtractor', label: '合同提取' },
            合同提取: { page: 'contractExtractor', label: '合同提取' },

            // 合同台账
            contract: { page: 'contractLedger', label: '合同台账' },
            contracts: { page: 'contractLedger', label: '合同台账' },
            contractledger: { page: 'contractLedger', label: '合同台账' },
            ledger: { page: 'contractLedger', label: '合同台账' },
            合同台账: { page: 'contractLedger', label: '合同台账' },

            // 系统设置
            settings: { page: 'settings', label: '系统设置' },
            system: { page: 'settings', label: '系统设置' },
            系统设置: { page: 'settings', label: '系统设置' },
          };

          setChatOpen(false);

          for (const match of navigateMatches) {
            const rawTarget = match[1].trim();
            // 兼容大小写、空格、下划线与连字符（如 OA_Approval / print-dist）
            const normalizedKey = rawTarget
              .toLowerCase()
              .replace(/[\s_-]/g, '');
            const config =
              NAVIGATE_PAGE_MAP[normalizedKey] || NAVIGATE_PAGE_MAP[rawTarget];

            if (!config) {
              toast.error(`暂不支持跳转：${rawTarget}`);
              continue;
            }

            toast.info(`正在为您打开${config.label}...`);
            console.log(
              `🤖 [工作台] 成功解析动作：跳转 ${config.page}（${rawTarget}）`,
            );
            navigateTo(config.page);
            break;
          }
        }

        // 统一清除所有隐藏动作标记，避免出现在 AI 气泡中
        aiText = aiText.replace(/\[ACTION:[^\]]*\]/g, '').trim();

        if (aiText) {
          setChatMessages(prev => [...prev, { role: 'ai', content: aiText }]);
        }
      } else {
        setChatMessages(prev => [...prev, { role: 'ai', content: '抱歉，AI 回答暂时不可用，请稍后重试。' }]);
      }
    } catch (err: any) {
      console.error('❌ [工作台] AI 问答请求失败:', err.message);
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

  // 获取项目列表
  const fetchProjects = useCallback(async (page = 1) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(PAGE_SIZE));
      if (search) params.set('search', search);
      if (filterStatus) params.set('status', filterStatus);
      if (filterCategory) params.set('category', filterCategory);

      const resp = await fetch(`/api/projects?${params.toString()}`);
      const result = await resp.json();

      if (!resp.ok || !result.success) {
        throw new Error(result.error || '获取项目列表失败');
      }

      setProjects(result.data || []);
      setPagination(result.pagination || { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });
    } catch (err: any) {
      setError(err.message);
      toast.error(err.message || '获取项目列表失败');
    } finally {
      setLoading(false);
    }
  }, [search, filterStatus, filterCategory]);

  // 周报/月报提交成功：立即刷新工作台项目列表，进度条和“最近周报”无需 F5
  const handleReportSubmitted = useCallback(() => {
    console.log('📋 周报提交成功，立即刷新项目列表');
    fetchProjects(pagination.page);
  }, [fetchProjects, pagination.page]);

  useEffect(() => {
    fetchProjects(1);
  }, [fetchProjects]);

  // 搜索
  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    fetchProjects(1);
  };

  // 打开新建弹窗
  const handleCreate = () => {
    setEditingProject(null);
    setAutoOpenBidding(false);
    setFormModalOpen(true);
  };

  // ── 合同台账 → 新建项目 → 预填 contractId（React 18 自动批处理，无需 setTimeout）──
  const handleCreateFromContract = (contractId: string | null) => {
    if (contractId) setPendingContractId(contractId);
    setEditingProject(null);
    setAutoOpenBidding(false);
    setFormModalOpen(true);
    setActivePage('home');
  };

  // 打开编辑弹窗
  const handleEdit = (project: Project) => {
    setEditingProject(project);
    setAutoOpenBidding(false);
    setDetailDrawerOpen(false);
    setFormModalOpen(true);
  };

  // 项目详情 → 去补录：打开编辑弹窗并自动展开投标信息
  const handleEditWithBidding = (project: Project) => {
    setEditingProject(project);
    setAutoOpenBidding(true);
    setDetailDrawerOpen(false);
    setFormModalOpen(true);
  };

  // 打开详情抽屉
  const handleView = (project: Project) => {
    setSelectedProject(project);
    setDetailDrawerOpen(true);
  };

  // 打开独立 WBS 编辑抽屉（操作列 WBS 图标）
  const handleOpenWbs = (project: Project) => {
    setWbsProject(project);
    setWbsDrawerOpen(true);
  };

  // 打开周报弹窗
  const handleWeeklyReport = (project?: Project) => {
    const target = project || weeklyReportProject || selectedProject;
    if (target) {
      setWeeklyReportProject(target);
      setWeeklyReportModalOpen(true);
    }
  };

  // 打开删除确认
  const handleDeleteClick = (project: Project) => {
    setDeletingProject(project);
    setDeleteConfirmOpen(true);
  };

  // 确认删除
  const handleDeleteConfirm = async () => {
    if (!deletingProject) return;
    setDeleting(true);
    try {
      const resp = await fetch(`/api/projects/${deletingProject.id}`, { method: 'DELETE' });
      const result = await resp.json();
      if (!resp.ok || !result.success) {
        throw new Error(result.error || '删除失败');
      }
      toast.success('项目已删除');
      setDeleteConfirmOpen(false);
      setDeletingProject(null);
      fetchProjects(pagination.page);
    } catch (err: any) {
      toast.error(err.message || '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  // 人员资质搜索（空关键词 = 拉取全部）
  // 认证说明：GET 和 POST 均为同源请求，cookie 中的 token 由浏览器自动携带，
  // 与 authMiddleware 的 req.cookies?.token 对应，两条路径认证完全一致。
  // 空输入处理：forcedKeyword === '' 是 modal 打开时的"加载全部"信号，直接放行；
  // forcedKeyword === undefined 是用户点击搜索按钮 → 弹出 toast 提示后，
  // 内联拉取全量数据并 return，不穿透到通用逻辑，确保 toast 不受后续状态更新干扰。
  const handleQualSearch = useCallback(async (forcedKeyword?: string) => {
    // 防御性 trim：防止 onClick 误传 MouseEvent 等非字符串值导致 TypeError
    const keyword = String(forcedKeyword ?? qualKeyword ?? '').trim();

    console.log('🔍 [搜索触发] 当前 keyword:', keyword, '| 长度:', keyword.length);
    console.log('🔍 [条件判断] forcedKeyword 类型:', typeof forcedKeyword, '| 值:', forcedKeyword);

    if (forcedKeyword !== '' && !keyword) {
      console.log('✅ [进入空输入拦截分支] 准备弹出 toast');

      // ① 先发 toast（在任何 setState 之前，确保 Sonner 收到调度）
      toast.warning('请输入搜索内容', { duration: 4000 });
      console.log('✅ [已调用 toast.warning]');

      // ② 同步清空输入框状态
      setQualKeyword('');

      // ③ 内联拉取全量数据恢复视图，完成后直接 return
      setQualLoading(true);
      setQualSearched(true);
      try {
        const resp = await fetch('/api/staff/qualifications', { credentials: 'same-origin' });
        const result = await resp.json();
        if (result.success) {
          setQualifications(result.data || []);
          setQualTotal(result.total || 0);
        } else {
          setQualifications([]);
          setQualTotal(0);
          toast.error(result.error || result.message || '加载失败');
        }
      } catch (err: any) {
        console.error('❌ 恢复全量人员失败:', err.message);
        setQualifications([]);
        setQualTotal(0);
        toast.error('网络异常，请稍后重试');
      } finally {
        setQualLoading(false);
        setQualAiLoading(false);
      }
      return; // 不走通用逻辑，避免重复设置 loading / 结果被覆盖
    }

    console.log(`📋 人员资质查询: keyword="${keyword || '(全部)'}"`);
    setQualLoading(true);
    setQualSearched(true);

    // 长句（>8 字符）走 AI 搜索，短词走普通 LIKE 搜索
    // 注意：只有长句才触发 qualAiLoading，短词 GET 不会显示 "AI 正在理解"
    const isLongQuery = keyword.length > 8;
    if (isLongQuery) setQualAiLoading(true);

    try {
      let result: { success: boolean; data?: any[]; total?: number; error?: string; message?: string; aiKeyword?: string };

      if (isLongQuery) {
        // AI 自然语言搜索（POST，cookie 自动携带 token，与 GET 认证一致）
        console.log('🤖 使用 AI 搜索:', keyword);
        const resp = await fetch('/api/staff/ai-search', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: keyword }),
        });
        result = await resp.json();
        if (result.aiKeyword) {
          console.log('🔑 AI 提取关键词:', result.aiKeyword);
        }
      } else {
        // 普通关键词搜索（GET，cookie 自动携带 token）
        const url = keyword
          ? `/api/staff/qualifications?keyword=${encodeURIComponent(keyword)}`
          : '/api/staff/qualifications';
        const resp = await fetch(url, { credentials: 'same-origin' });
        result = await resp.json();
      }

      if (result.success) {
        setQualifications(result.data || []);
        setQualTotal(result.total || 0);
        console.log(`✅ 人员资质查询成功: total=${result.total}, data=${result.data?.length || 0}`);
      } else {
        // 失败：记录日志、清空列表、通过 toast 向用户显示具体原因
        const failMsg = result.error || result.message || '查询失败';
        console.error('❌ 人员资质查询失败:', failMsg);
        setQualifications([]);
        setQualTotal(0);
        toast.error(failMsg);
      }
    } catch (err: any) {
      console.error('❌ 人员资质查询异常:', err.message);
      setQualifications([]);
      setQualTotal(0);
      toast.error('网络异常，请稍后重试');
    } finally {
      // 无论成功/失败/异常，必须复位两个 loading 状态
      setQualLoading(false);
      setQualAiLoading(false);
    }
  }, [qualKeyword]);

  // 弹窗打开时重置并拉取全部数据，关闭时清理状态
  useEffect(() => {
    if (qualModalOpen) {
      console.log('📋 资质查询弹窗已打开，重置搜索并拉取全部人员数据');
      setQualKeyword('');
      handleQualSearch('');
    } else {
      setQualKeyword('');
      setQualifications([]);
      setQualTotal(0);
      setQualSearched(false);
    }
  // handleQualSearch('') 中 forcedKeyword='' 会直接覆盖 qualKeyword 闭包值，
  // 不需要把 handleQualSearch 纳入依赖，避免 qualKeyword 变化引发二次 fetch。
  }, [qualModalOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // 登出
  const handleLogout = async () => {
    try {
      await fetch('/api/dingtalk/logout', { method: 'POST' });
    } catch (err) {
      // 即使登出 API 失败也跳转
    }
    window.location.href = '/';
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-slate-50 text-slate-700">
      {/* ── 侧边栏 ── */}
      <Sidebar
        activePage={activePage}
        onNavigate={navigateTo}
        userName={user?.name}
        userRole={user?.role}
        moduleAdminFlags={{
          can_admin_contract: user?.can_admin_contract,
          can_admin_kb: user?.can_admin_kb,
          can_admin_basic_data: user?.can_admin_basic_data,
        }}
        onLogout={handleLogout}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(c => !c)}
      />

      {/* ── 主内容区 ── */}
      <div className={`transition-[margin] duration-300 lg:ml-[240px] ${sidebarCollapsed ? 'lg:ml-[72px]' : ''}`}>
        {activePage === 'home' && (
          <>
      {/* ============================================================ */}
      {/* Toolbar */}
      {/* ============================================================ */}
      <div className="py-3 pl-14 pr-4 md:px-6 md:py-4 bg-white border-b border-slate-200 shadow-sm">
        <div className="flex items-center gap-2 flex-wrap">
          {/* 搜索框 */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
            <input type="text" className={`${inputClassV2} pl-9 w-full`}
              placeholder="搜索项目名称/合同编号..."
              value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <button type="submit" onClick={handleSearch}
            className="saas-btn-primary whitespace-nowrap">
            搜索
          </button>

          <select className={`${inputClassV2} flex-shrink-0`} value={filterCategory}
            onChange={e => { setFilterCategory(e.target.value); }}>
            <option value="">全部类别</option>
            {SERVICE_CATEGORIES.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>

          <select className={`${inputClassV2} flex-shrink-0`} value={filterStatus}
            onChange={e => { setFilterStatus(e.target.value); }}>
            <option value="">全部状态</option>
            {PROJECT_STATUSES.map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <button onClick={() => fetchProjects(pagination.page)}
            className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-blue-50 hover:border-blue-200 transition-colors"
            title="刷新">
            <RefreshCw size={16} />
          </button>

          <button onClick={handleCreate}
            className="saas-btn-primary flex-shrink-0">
            <Plus size={16} />
            新建项目
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* 个人数据看板 */}
      {/* ============================================================ */}
      <div className="px-4 md:px-6 pb-4 space-y-4">
        {/* 公告横幅 */}
        {announcements.length > 0 ? (
          (() => {
            const latest = announcements[0];
            const dateStr = latest.date
              ? new Date(latest.date).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
              : '';
            return (
              <div
                className="bg-white border border-slate-200 border-l-4 border-l-blue-500 rounded-xl p-3 flex items-center gap-2 text-slate-700 text-sm cursor-pointer hover:bg-slate-50 hover:shadow-sm transition-all duration-300"
                onClick={() => toast.info('请前往钉钉工作台查看公告详情')}
                title="点击查看详情提示"
              >
                📢 <span className="font-semibold text-slate-900">最新公告：</span>
                <span className="flex-1 truncate">{latest.title}</span>
                {dateStr && <span className="text-slate-500 text-xs whitespace-nowrap">({dateStr})</span>}
              </div>
            );
          })()
        ) : (
          <div className="bg-white border border-slate-200 border-l-4 border-l-blue-500 rounded-xl p-3 flex items-center gap-2 text-slate-700 text-sm">
            📢 集团公告：欢迎使用全新的森宇员工工作台，如有系统问题请联系信息部。
          </div>
        )}

        {/* 数据卡片 */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* 卡片一：我的项目 */}
          <div className="saas-card p-4">
            <div className="flex items-center gap-3 mb-3">
              <div className="size-10 rounded-xl bg-blue-50 flex items-center justify-center">
                <Building2 className="size-5 text-blue-600" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">我的项目</h3>
            </div>
            <p className="text-3xl font-bold text-blue-600 leading-none">{pagination.total}</p>
            <p className="text-xs text-slate-600 mt-1.5">查看我负责的所有项目</p>
          </div>

          {/* 卡片二：快捷填报 */}
          <div
            className="saas-card group p-4 cursor-pointer"
            onClick={() => {
              console.log('📋 快捷填报：打开周报管理');
              const el = document.getElementById('weekly-report-manager');
              if (!el) { console.warn('⚠️ weekly-report-manager not found'); return; }
              // 先展开面板，再滚动
              const btn = el.querySelector('[data-expand-toggle]');
              if (btn instanceof HTMLButtonElement) {
                console.log('📋 找到展开按钮，直接点击展开');
                btn.click();
              } else {
                console.warn('⚠️ 未找到 data-expand-toggle 按钮，尝试 fallback');
                const fallback = el.querySelector('button');
                if (fallback instanceof HTMLButtonElement) fallback.click();
              }
              // 短暂延迟后滚动，确保 DOM 更新
              setTimeout(() => {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 150);
            }}
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="size-10 rounded-xl bg-blue-50 flex items-center justify-center transition-colors duration-300 group-hover:bg-blue-100">
                <FileText className="size-5 text-blue-600" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">快捷填报</h3>
            </div>
            <p className="text-xl font-semibold text-slate-900">填写周报</p>
            <p className="text-xs text-slate-600 mt-1.5">点击直接填报我的项目周报</p>
          </div>

          {/* 卡片三：AI 智能助理 */}
          <div
            className="saas-card group p-4 cursor-pointer"
            onClick={() => {
              console.log('🤖 用户点击 AI 智能助理卡片');
              setChatOpen(true);
            }}
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="size-10 rounded-xl bg-cyan-50 flex items-center justify-center transition-colors duration-300 group-hover:bg-cyan-100">
                <Bot className="size-5 text-cyan-600" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">AI 智能助理</h3>
            </div>
            <p className="text-xl font-semibold text-slate-900">需要帮忙？</p>
            <p className="text-xs text-slate-600 mt-1.5">点击右下角蓝球，随时向我提问</p>
          </div>

          {/* 卡片四：资质查询 */}
          <div
            className="saas-card group p-4 cursor-pointer"
            onClick={() => {
              console.log('🔍 用户点击资质查询卡片');
              setQualModalOpen(true);
            }}
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="size-10 rounded-xl bg-blue-50 flex items-center justify-center transition-colors duration-300 group-hover:bg-blue-100">
                <Search className="size-5 text-blue-600" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">🔍 资质查询</h3>
            </div>
            <p className="text-xl font-semibold text-slate-900">人员资质</p>
            <p className="text-xs text-slate-600 mt-1.5">查询集团人员证书、职称等资质信息</p>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* Weekly Report Manager */}
      {/* ============================================================ */}
      <div id="weekly-report-manager">
      <ErrorBoundary fallbackLabel="周报管理">
        <WeeklyReportManager
          projects={projects}
          user={user}
          onModalOpenChange={setReportManagerModalOpen}
          onProjectUpdated={handleReportSubmitted}
        />
      </ErrorBoundary>
      </div>

      {/* ============================================================ */}
      {/* Project Table */}
      {/* ============================================================ */}
      <div className="px-4 md:px-6 pb-6">
        <div className="saas-panel overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="size-10 text-blue-600 animate-spin" />
            </div>
          ) : error ? (
            <div className="text-center py-20">
              <AlertTriangle className="size-12 mx-auto mb-3 text-red-400" />
              <p className="text-red-500 mb-3">{error}</p>
              <button onClick={() => fetchProjects(1)} className="saas-btn-primary">
                重试
              </button>
            </div>
          ) : projects.length === 0 ? (
            <div className="text-center py-20">
              <Building2 className="size-12 mx-auto mb-3 text-slate-400" />
              <p className="text-slate-600 mb-4">暂无项目数据</p>
              <button onClick={handleCreate} className="saas-btn-primary">
                创建第一个项目
              </button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[800px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50">
                      <th className="text-left px-5 py-3.5 text-slate-600 text-sm font-semibold">项目名称</th>
                      <th className="text-left px-5 py-3.5 text-slate-600 text-sm font-semibold">服务类别</th>
                      <th className="text-left px-5 py-3.5 text-slate-600 text-sm font-semibold">项目负责人</th>
                      <th className="text-left px-5 py-3.5 text-slate-600 text-sm font-semibold">当前进度</th>
                      <th className="text-left px-5 py-3.5 text-slate-600 text-sm font-semibold">项目状态</th>
                      <th className="text-left px-5 py-3.5 text-slate-600 text-sm font-semibold">最近周报</th>
                      <th className="text-right px-5 py-3.5 text-slate-600 text-sm font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projects.map(project => (
                      <tr key={project.id}
                        className="border-b border-slate-100 hover:bg-blue-50/60 transition-colors">
                        <td className="px-5 py-3.5">
                          <div>
                            <p className="text-slate-900 text-sm font-semibold">{project.projectName || '-'}</p>
                            <p className="text-slate-500 text-xs mt-0.5">{project.contractNumber || '-'}</p>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="text-slate-700 text-sm">{project.serviceCategory || '-'}</span>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="text-slate-700 text-sm">{project.projectLeader || '-'}</span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2 min-w-[120px]">
                            <div className="flex-1 bg-slate-200 rounded-full h-2">
                              <div className="bg-blue-600 h-2 rounded-full transition-all"
                                style={{ width: `${project.currentProgress || 0}%` }} />
                            </div>
                            <span className="text-blue-700 text-xs font-semibold w-10 text-right">
                              {project.currentProgress ?? 0}%
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`px-2.5 py-1 rounded-lg text-xs border font-medium ${getStatusColorLight(project.projectStatus || '')}`}>
                            {project.projectStatus || '-'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="text-slate-500 text-sm">{formatDate(project.lastWeeklyReportAt)}</span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button onClick={() => handleView(project)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                              title="查看详情">
                              <Eye size={16} />
                            </button>
                            <button onClick={() => handleEdit(project)}
                              className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors"
                              title="编辑">
                              <Edit size={16} />
                            </button>
                            <button onClick={() => handleOpenWbs(project)}
                              className="p-1.5 rounded-lg text-violet-600 hover:bg-violet-50 transition-colors"
                              title="WBS 拆解">
                              <GitBranch size={16} />
                            </button>
                            <button onClick={() => {
                              setWeeklyReportProject(project);
                              setWeeklyReportModalOpen(true);
                            }}
                              className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors"
                              title="提交周报">
                              <FileText size={16} />
                            </button>
                            <button onClick={() => handleDeleteClick(project)}
                              className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                              title="删除">
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-200">
                  <span className="text-slate-500 text-sm">
                    共 {pagination.total} 条记录，第 {pagination.page} / {pagination.totalPages} 页
                  </span>
                  <div className="flex items-center gap-2">
                    <button onClick={() => fetchProjects(pagination.page - 1)}
                      disabled={pagination.page <= 1}
                      className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-blue-50 hover:border-blue-200 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                      <ChevronLeft size={16} />
                    </button>
                    <span className="text-slate-600 text-sm px-2">{pagination.page}</span>
                    <button onClick={() => fetchProjects(pagination.page + 1)}
                      disabled={pagination.page >= pagination.totalPages}
                      className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-blue-50 hover:border-blue-200 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ============================================================ */}
      {/* Modals & Drawers */}
      {/* ============================================================ */}
      <ProjectFormModal
        open={formModalOpen}
        project={editingProject}
        onClose={() => {
          setFormModalOpen(false);
          setEditingProject(null);
          setPendingContractId(null);
          setAutoOpenBidding(false);
        }}
        onSuccess={() => {
          fetchProjects(pagination.page);
          setPendingContractId(null);
          setAutoOpenBidding(false);
        }}
        pendingContractId={pendingContractId}
        autoOpenBidding={autoOpenBidding}
      />

      <ProjectDetailDrawer
        open={detailDrawerOpen}
        project={selectedProject}
        onClose={() => {
          setDetailDrawerOpen(false);
          setSelectedProject(null);
          // AI 触发的项目详情关闭后，自动恢复聊天窗口
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
        onEdit={() => selectedProject && handleEdit(selectedProject)}
        onEditWithBidding={() => selectedProject && handleEditWithBidding(selectedProject)}
        onWeeklyReport={() => {
          if (selectedProject) {
            setWeeklyReportProject(selectedProject);
            setWeeklyReportModalOpen(true);
          }
        }}
        onRefresh={() => fetchProjects(pagination.page)}
      />

      <ProjectWbsDrawer
        open={wbsDrawerOpen}
        project={wbsProject}
        onClose={() => {
          setWbsDrawerOpen(false);
          setWbsProject(null);
        }}
        onChanged={() => fetchProjects(pagination.page)}
      />

      <WeeklyReportModal
        open={weeklyReportModalOpen}
        projectId={weeklyReportProject?.id || 0}
        projectName={weeklyReportProject?.projectName || ''}
        onClose={() => { setWeeklyReportModalOpen(false); setWeeklyReportProject(null); }}
        onSuccess={handleReportSubmitted}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="确认删除"
        message={`确定要删除项目「${deletingProject?.projectName || ''}」吗？此操作为软删除，删除后项目状态将变为"已删除"。`}
        onConfirm={handleDeleteConfirm}
        onCancel={() => { setDeleteConfirmOpen(false); setDeletingProject(null); }}
        loading={deleting}
      />

      {/* ============================================================ */}
      {/* AI 智能问答助手 —— 悬浮球 + 聊天面板 */}
      {/* ============================================================ */}

      {/* AI 悬浮球 —— 弹窗/面板打开时隐身 */}
      <button
        onClick={() => setChatOpen(true)}
        className={`fixed z-[9999] w-14 h-14 rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 shadow-lg shadow-blue-500/40 flex items-center justify-center transition-all duration-300 hover:scale-110 hover:shadow-blue-500/60 group bottom-20 right-8 ${
          chatOpen || weeklyReportModalOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        title="AI 智能助手"
      >
        <span className="absolute inset-0 rounded-full bg-cyan-400/30 animate-ping [animation-duration:3s]" />
        <Bot className="size-7 text-white relative z-10" />
        <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white animate-pulse" />
      </button>

      {/* Chat Panel */}
      {chatOpen && (
        <>
          {/* Overlay */}
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40"
            onClick={() => setChatOpen(false)}
          />

          {/* Panel */}
          <div className="fixed bottom-24 right-8 w-[420px] max-w-[90vw] h-[600px] max-h-[70vh] bg-white border border-slate-200 rounded-2xl z-50 shadow-2xl shadow-slate-900/10 flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center">
                  <Bot className="size-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 leading-tight">
                    🤖 森宇专属智能助手
                  </h3>
                  <p className="text-[10px] text-slate-500">Powered by 通义千问</p>
                </div>
              </div>
              <button
                onClick={() => setChatOpen(false)}
                className="w-7 h-7 rounded-full border border-slate-200 text-slate-500 hover:text-slate-900 hover:border-slate-300 transition-all duration-200 flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin scrollbar-thumb-slate-300 scrollbar-track-transparent">
              {chatMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
                  <Bot className="size-10 text-slate-300 mb-2" />
                  <p className="text-slate-500 text-sm">我是你的专属智能助手</p>
                  <p className="text-slate-400 text-xs mt-1">可以问我关于公司、项目或系统的问题</p>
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
                          ? 'bg-blue-600 text-white rounded-br-md'
                          : 'bg-slate-50 text-slate-800 rounded-bl-md border border-slate-200'
                      }`}
                    >
                      {msg.content}
                    </div>
                    {msg.role === 'user' && (
                      <div className="w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center shrink-0 ml-2 mt-1">
                        <Users className="size-3.5 text-slate-600" />
                      </div>
                    )}
                  </div>
                ))
              )}
              {chatLoading && (
                <div className="flex items-center gap-2 text-slate-500 text-xs pl-9 animate-pulse">
                  <Loader2 className="size-3 animate-spin" />
                  <span>{loadingText}</span>
                </div>
              )}
              <div ref={chatMessagesEndRef} />
            </div>

            {/* 免责声明 */}
            <div className="text-[10px] text-slate-400 text-center pb-2">
              本回答基于系统检索生成，以现行规范原文与公司正式制度为准，关键决策须人工复核。
            </div>

            {/* Input */}
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 shrink-0">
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
                  className="flex-1 px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-all disabled:opacity-50"
                />
                <button
                  onClick={handleSendChat}
                  disabled={!chatInput.trim() || chatLoading}
                  className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 hover:bg-blue-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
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

      {/* ============================================================ */}
      {/* 人员资质查询弹窗 */}
      {/* ============================================================ */}
      {qualModalOpen && (
        <>
          {/* Overlay */}
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40"
            onClick={() => { setQualModalOpen(false); setQualSearched(false); }}
          />

          {/* Panel */}
          <div className="fixed inset-0 z-[100] flex items-start justify-center pt-10 overflow-y-auto">
            <div className="relative w-full max-w-5xl mx-4 bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border border-cyan-500/30 rounded-2xl shadow-2xl shadow-blue-900/50 overflow-hidden">
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-cyan-500/30 bg-slate-800/50">
                <div className="flex items-center gap-3">
                  <div className="size-8 rounded-lg bg-slate-100 flex items-center justify-center">
                    <Search className="size-4 text-slate-600" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-800">🔍 集团人员资质库</h3>
                    <p className="text-xs text-slate-400">按姓名、职称、证书或专业搜索集团人员资质信息</p>
                  </div>
                </div>
                <button
                  onClick={() => { setQualModalOpen(false); setQualSearched(false); }}
                  className="w-8 h-8 rounded-full border border-slate-600/50 text-slate-400 hover:text-slate-700 hover:border-slate-500 transition-all flex items-center justify-center"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 space-y-4">
                {/* Search Bar */}
                <div className="flex gap-3">
                  <input
                    type="text"
                    value={qualKeyword}
                    onChange={e => setQualKeyword(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleQualSearch(); }}
                    placeholder="输入姓名、职称、证书或专业，如：土建、高级工程师..."
                    className="flex-1 bg-slate-700/50 border border-slate-600 rounded-xl px-4 py-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-colors"
                  />
                  <button
                    onClick={() => handleQualSearch()}
                    disabled={qualLoading}
                    className="px-6 py-3 rounded-xl bg-slate-900 text-white font-medium hover:from-cyan-500 hover:to-blue-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
                  >
                    {qualLoading ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        {qualAiLoading ? '🤖 AI 正在理解并检索...' : '搜索中...'}
                      </>
                    ) : (
                      <>
                        <Search className="size-4" />
                        搜索
                      </>
                    )}
                  </button>
                </div>

                {/* Result Stats */}
                {qualSearched && !qualLoading && (
                  <div className="flex items-center gap-2">
                    <div className="h-px flex-1 bg-gradient-to-r from-transparent via-slate-600 to-transparent" />
                    <span className="text-sm text-slate-400 whitespace-nowrap">
                      {qualTotal > 0 ? (
                        <>共计找到 <span className="text-slate-800 font-bold text-lg">{qualTotal}</span> 名匹配人员</>
                      ) : (
                        '未找到符合条件的人员'
                      )}
                    </span>
                    <div className="h-px flex-1 bg-gradient-to-r from-transparent via-slate-600 to-transparent" />
                  </div>
                )}

                {/* Loading */}
                {qualLoading && (
                  <div className="flex items-center justify-center py-20">
                    <Loader2 className="size-10 text-slate-800 animate-spin" />
                  </div>
                )}

                {/* Empty State */}
                {qualSearched && !qualLoading && qualTotal === 0 && (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <Search className="size-14 text-slate-600 mb-4" />
                    <p className="text-slate-400 text-lg font-medium mb-1">未找到符合条件的人员</p>
                    <p className="text-slate-600 text-sm">请尝试更换关键词后重新搜索</p>
                  </div>
                )}

                {/* Result Grid */}
                {qualSearched && !qualLoading && qualifications.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[60vh] overflow-y-auto pr-1 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent">
                    {qualifications.map((q: any) => (
                      <div
                        key={q.id}
                        className="bg-slate-800/60 border border-blue-900/30 rounded-xl p-4 hover:border-slate-300 hover:shadow-md transition-colors"
                      >
                        {/* 姓名 + 职称 */}
                        <div className="flex items-center justify-between mb-2">
                          <h4 className="text-base font-bold text-slate-800">{q.name}</h4>
                          {q.title && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-900/40 text-slate-700 border border-blue-500/30">
                              {q.title}
                            </span>
                          )}
                        </div>

                        {/* 证书类型 + 人员状态 */}
                        <div className="flex items-center gap-2 mb-3 text-xs text-slate-400">
                          {q.cert_type && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-cyan-300 border border-cyan-500/20">
                              {q.cert_type}
                            </span>
                          )}
                          {q.status && (
                            <span className={`px-2 py-0.5 rounded-md border ${
                              q.status === '公司在职'
                                ? 'bg-emerald-900/20 text-slate-200 border-emerald-500/20'
                                : 'bg-slate-700/50 text-slate-400 border-slate-600/30'
                            }`}>
                              {q.status}
                            </span>
                          )}
                        </div>

                        {/* 专业标签 */}
                        <div className="flex flex-wrap gap-1.5 mb-3">
                          {q.cert_major && (
                            <span className="text-xs px-2 py-0.5 rounded-md bg-amber-900/20 text-amber-300 border border-amber-500/20">
                              📌 {q.cert_major}
                            </span>
                          )}
                          {q.register_major && (
                            <span className="text-xs px-2 py-0.5 rounded-md bg-purple-900/20 text-purple-300 border border-purple-500/20">
                              🏷 {q.register_major}
                            </span>
                          )}
                        </div>

                        {/* 学历 + 证书状态 + 有效期 */}
                        <div className="space-y-1 text-xs text-slate-400">
                          {q.education && (
                            <div className="flex justify-between">
                              <span>学历</span>
                              <span className="text-slate-400">{q.education}</span>
                            </div>
                          )}
                          {q.cert_status && (
                            <div className="flex justify-between">
                              <span>证书状态</span>
                              <span className={q.cert_status === '正常注册' ? 'text-slate-800' : 'text-yellow-400'}>
                                {q.cert_status}
                              </span>
                            </div>
                          )}
                          {q.cert_expire_date && (
                            <div className="flex justify-between">
                              <span>有效期至</span>
                              <span className="text-slate-400">{q.cert_expire_date}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* 任务详情抽屉（AI 触发 OPEN_TASK 时使用） */}
      <TaskDetailDrawer
        open={taskDrawerOpen}
        task={selectedTaskForDrawer}
        onClose={() => {
          setTaskDrawerOpen(false);
          setSelectedTaskForDrawer(null);
          // AI 触发的任务面板关闭后，自动恢复聊天窗口
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
      />

          </>
        )}

        {/* 人员资质管理弹窗 — 全局渲染，所有页面均可触发 */}
        <StaffQualificationManager
          open={staffQualManagerOpen}
          onClose={() => setStaffQualManagerOpen(false)}
        />

        {/* ── 官网管理页面 ── */}
        {activePage === 'siteHub' && (
          <div className="flex-1 flex flex-col min-h-screen">
            <SiteHubManager />
          </div>
        )}

        {/* ── 人员资质页面 ── */}
        {activePage === 'qualifications' && (
          <div className="p-6">
            <div className="max-w-5xl mx-auto">
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
                <div className="flex items-center gap-3 mb-6">
                  <div className="size-8 rounded-lg bg-slate-100 flex items-center justify-center">
                    <ShieldCheck className="size-4 text-slate-600" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-800">人员资质查询</h2>
                    <p className="text-sm text-slate-500">查询集团人员证书、职称等资质信息</p>
                  </div>
                  {/* 仅管理员可见：人员资质管理入口 */}
                  {/* v18.0 RBAC: 可编辑合同台账 = 管理人员资质 */}
                  {(user?.can_edit_contract === true || user?.role === 'super_admin') && (
                    <button
                      onClick={() => setStaffQualManagerOpen(true)}
                      className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-700 transition-all shrink-0"
                    >
                      <Settings size={15} />
                      人员资质管理
                    </button>
                  )}
                </div>

                {/* Search Bar */}
                <div className="flex gap-3 mb-4">
                  <input
                    type="text"
                    value={qualKeyword}
                    onChange={e => setQualKeyword(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleQualSearch(); }}
                    placeholder="输入姓名、职称、证书或专业，如：土建、高级工程师..."
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-700 placeholder-slate-400 focus:outline-none focus:border-slate-300 focus:ring-1 focus:ring-slate-400/20 transition-colors"
                  />
                  <button
                    onClick={() => handleQualSearch()}
                    disabled={qualLoading}
                    className="px-6 py-3 rounded-xl bg-slate-900 text-white font-medium hover:bg-slate-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
                  >
                    {qualLoading ? (
                      <><Loader2 className="size-4 animate-spin" /> {qualAiLoading ? '🤖 AI 正在理解并检索...' : '搜索中...'}</>
                    ) : (
                      <><Search className="size-4" /> 搜索</>
                    )}
                  </button>
                </div>

                {/* Result Stats */}
                {qualSearched && !qualLoading && (
                  <div className="flex items-center gap-2 mb-4">
                    <div className="h-px flex-1 bg-gradient-to-r from-transparent via-slate-200 to-transparent" />
                    <span className="text-sm text-slate-500 whitespace-nowrap">
                      {qualTotal > 0 ? (
                        <>共计找到 <span className="text-slate-800 font-bold text-lg">{qualTotal}</span> 名匹配人员</>
                      ) : '未找到符合条件的人员'}
                    </span>
                    <div className="h-px flex-1 bg-gradient-to-r from-transparent via-slate-200 to-transparent" />
                  </div>
                )}

                {/* Loading */}
                {qualLoading && (
                  <div className="flex items-center justify-center py-20">
                    <Loader2 className="size-10 text-slate-500 animate-spin" />
                  </div>
                )}

                {/* Empty */}
                {qualSearched && !qualLoading && qualTotal === 0 && (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <Search className="size-14 text-slate-300 mb-4" />
                    <p className="text-slate-500 text-lg font-medium mb-1">未找到符合条件的人员</p>
                    <p className="text-slate-400 text-sm">请尝试更换关键词后重新搜索</p>
                  </div>
                )}

                {/* Result Grid */}
                {qualSearched && !qualLoading && qualifications.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[60vh] overflow-y-auto pr-1">
                    {qualifications.map((q: any) => (
                      <div
                        key={q.id}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-4 hover:border-slate-300 hover:shadow-sm transition-all"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <h4 className="text-base font-bold text-slate-800">{q.name}</h4>
                          {q.title && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
                              {q.title}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mb-3 text-xs text-slate-500">
                          {q.cert_type && (
                            <span className="px-2 py-0.5 rounded-md bg-cyan-50 text-slate-800 border border-cyan-200">
                              {q.cert_type}
                            </span>
                          )}
                          {q.status && (
                            <span className={`px-2 py-0.5 rounded-md border ${
                              q.status === '公司在职'
                                ? 'bg-emerald-50 text-slate-800 border-emerald-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}>
                              {q.status}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5 mb-3">
                          {q.cert_major && (
                            <span className="text-xs px-2 py-0.5 rounded-md bg-amber-50 text-slate-800 border border-amber-200">
                              📌 {q.cert_major}
                            </span>
                          )}
                          {q.register_major && (
                            <span className="text-xs px-2 py-0.5 rounded-md bg-purple-50 text-slate-800 border border-purple-200">
                              🏷 {q.register_major}
                            </span>
                          )}
                        </div>
                        <div className="space-y-1 text-xs text-slate-500">
                          {q.education && (
                            <div className="flex justify-between">
                              <span>学历</span>
                              <span className="text-slate-700">{q.education}</span>
                            </div>
                          )}
                          {q.cert_status && (
                            <div className="flex justify-between">
                              <span>证书状态</span>
                              <span className={q.cert_status === '正常注册' ? 'text-slate-800' : 'text-yellow-600'}>
                                {q.cert_status}
                              </span>
                            </div>
                          )}
                          {q.cert_expire_date && (
                            <div className="flex justify-between">
                              <span>有效期至</span>
                              <span className="text-slate-700">{q.cert_expire_date}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── 打印费分摊页面 ── */}
        {activePage === 'print' && (
          <div className="flex-1 flex flex-col min-h-screen">
            <PrintAllocation />
          </div>
        )}

        {/* ── 企业知识库页面 ── */}
        {activePage === 'knowledgeBase' && (
          <div className="flex-1 flex flex-col min-h-screen">
            <KnowledgeBase />
          </div>
        )}

        {/* ── 个人知识库页面 v12.4 ── */}
        {activePage === 'myFiles' && (
          <div className="flex-1 flex flex-col min-h-screen">
            <MyFiles />
          </div>
        )}

        {/* ── OA 审批页面 v15.0 ── */}
        {activePage === 'oaApproval' && (
          <div className="flex-1 flex flex-col min-h-screen">
            <OAApproval />
          </div>
        )}

        {/* ── 发票提取器 v16.5 ── */}
        {activePage === 'invoiceExtractor' && (
          <div className="flex-1 flex flex-col min-h-screen">
            <InvoiceExtractor />
          </div>
        )}

        {/* ── 合同提取 v16.10 ── */}
        {activePage === 'contractExtractor' && (
          <div className="flex-1 flex flex-col min-h-screen">
            <ContractExtractor />
          </div>
        )}

        {/* ── 合同台账 v17.2 ── */}
        {activePage === 'contractLedger' && (
          <ContractLedger onCreateProject={handleCreateFromContract} />
        )}

        {/* ── 系统设置 → 人员权限管理 v18.1 ── */}
        {activePage === 'settings' && (
          <>
            {(user?.role === 'super_admin' || user?.can_admin_basic_data === true) && (
              <div className="px-4 md:px-6 pt-4 md:pt-6">
                <div className="max-w-6xl mx-auto">
                  <CompanySettings />
                </div>
              </div>
            )}
            {(user?.role === 'super_admin' ||
              user?.can_admin_contract === true ||
              user?.can_admin_kb === true) && <UserPermissions />}
          </>
        )}
      </div>
    </div>
  );
}