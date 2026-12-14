import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  Search, RefreshCw, ChevronLeft, ChevronRight,
  Loader2, AlertTriangle, ArrowLeft, X, Download, ExternalLink,
  Plus, Edit, Trash2, Receipt,
} from 'lucide-react';

// ============================================================
// 类型定义（v4 完整字段）
// ============================================================
interface ContractListItem {
  id: number;
  contract_code: string | null;
  contract_name: string;
  client_name: string | null;
  amount_total: number | null;
  sign_date: string | null;
  contract_year: number | null;
}

interface ContractDetail {
  id: number;
  contract_code: string | null;
  contract_name: string;
  contract_full_code: string | null;
  total_word_data: string | null;
  total_sequence: string | null;
  contract_year: number | null;
  client_id: number | null;
  client_name: string | null;
  party_b: string | null;
  party_b_manager: string | null;
  party_a_manager: string | null;
  cooperating_unit: string | null;
  sign_date: string | null;
  receive_date: string | null;
  effective_date: string | null;
  expire_date: string | null;
  validity_period: string | null;
  status: string | null;
  settle_status: string | null;
  payment_type: string | null;
  investment_nature: any;
  service_categories: any;
  project_domain: any;
  project_category: any;
  project_scale: string | null;
  project_area: string | null;
  contract_department: string | null;
  contract_type: string | null;
  contract_mode: string | null;
  amount_original: number | null;
  amount_total: number | null;
  amount_contract: number | null;
  investment_amount: number | null;
  amount_management: number | null;
  amount_supervision: number | null;
  amount_tech: number | null;
  amount_bidding: number | null;
  amount_cost: number | null;
  amount_appraisal: number | null;
  service_content: string | null;
  payment_terms: string | null;
  settlement_terms: string | null;
  key_terms: string | null;
  keywords: string | null;
  remarks: string | null;
  attachment_urls: any;
  creator: string | null;
  created_at: string | null;
  updated_at: string | null;
}

interface Supplement {
  id: number;
  contract_id: number;
  supplement_name: string | null;
  project_name: string | null;
  contract_code: string | null;
  client_name: string | null;
  total_investment: number | null;
  scale: string | null;
  validity_period: string | null;
  amount: number | null;
  sign_date: string | null;
  business_line: string | null;
  remark: string | null;
}

interface Receivable {
  id: number;
  contract_id: number;
  invoice_date: string | null;
  invoice_content: string | null;
  invoice_info: string | null;
  invoice_amount: number | null;
  receive_date: string | null;
  receive_amount: number | null;
  client_name: string | null;
  department: string | null;
  business_line: string | null;
  remark: string | null;
}

interface Payable {
  id: number;
  contract_id: number;
  payment_item: string | null;
  invoice_content: string | null;
  invoice_info: string | null;
  payment_condition: string | null;
  payment_ratio: string | null;
  expected_payment_date: string | null;
  amount: number | null;
  paid_amount: number | null;
  remain_amount: number | null;
}

interface FileFee {
  id: number;
  contract_code: string | null;
  company_name: string | null;
  invoice_info: string | null;
  invoice_date: string | null;
  invoice_amount: number | null;
  receive_date: string | null;
  receive_amount: number | null;
  remark: string | null;
  creator: string | null;
  business_line: string | null;
  department: string | null;
}

interface ContractLedgerProps {
  onCreateProject?: (contractId: string | null) => void;
  /** v20.13.0：全局搜索命中合同时，直接打开详情 */
  initialDetailId?: number | null;
  onInitialDetailHandled?: () => void;
}

// ============================================================
// 工具函数
// ============================================================
function formatMoney(amount: number | null): string {
  return Number(amount || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseJsonArray(val: any): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : [val];
    } catch {
      return [val];
    }
  }
  return [];
}

const PAGE_SIZE = 10;

// ============================================================
// 主组件
// ============================================================
export default function ContractLedger({
  onCreateProject,
  initialDetailId = null,
  onInitialDetailHandled,
}: ContractLedgerProps) {
  // ── 列表状态 ──
  const [contracts, setContracts] = useState<ContractListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ── 筛选状态 ──
  const [keyword, setKeyword] = useState('');
  const [year, setYear] = useState('');
  const [years, setYears] = useState<number[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [keywordInput, setKeywordInput] = useState('');

  // ── 详情状态 ──
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [supplements, setSupplements] = useState<Supplement[]>([]);
  const [receivables, setReceivables] = useState<Receivable[]>([]);
  const [payables, setPayables] = useState<Payable[]>([]);
  const [fileFees, setFileFees] = useState<FileFee[]>([]);
  const [fileFeesLoaded, setFileFeesLoaded] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'info' | 'terms' | 'receivables' | 'payables' | 'filefees'>('info');
  const [tabDataLoading, setTabDataLoading] = useState<Record<string, boolean>>({});
  const [receivablesLoaded, setReceivablesLoaded] = useState(false);
  const [payablesLoaded, setPayablesLoaded] = useState(false);

  // ── CRUD 弹窗状态 ──
  const [formOpen, setFormOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<ContractDetail | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // ── 子记录状态 ──
  const [recFormOpen, setRecFormOpen] = useState(false);
  const [payFormOpen, setPayFormOpen] = useState(false);
  const [suppFormOpen, setSuppFormOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<any>(null);
  const [subFormLoading, setSubFormLoading] = useState(false);
  const [subDeleteId, setSubDeleteId] = useState<{ type: string; id: number } | null>(null);

  // ── 初始加载：年份列表 ──
  useEffect(() => {
    fetch('/api/contracts/years')
      .then(r => r.json())
      .then(d => { if (d.success) setYears(d.data || []); })
      .catch(() => {});
  }, []);

  // ── 拉取合同列表 ──
  const fetchContracts = useCallback(async (p?: number) => {
    const currentPage = p ?? page;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(currentPage));
      params.set('limit', String(PAGE_SIZE));
      if (year) params.set('year', year);
      if (keyword) params.set('keyword', keyword);
      const resp = await fetch(`/api/contracts?${params.toString()}`);
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '获取失败');
      setContracts(result.data || []);
      setTotal(result.total || 0);
    } catch (err: any) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, year, keyword]);

  useEffect(() => { fetchContracts(page); }, [fetchContracts, page]);

  // ── 分页跳转 ──
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const handleJumpPage = () => {
    const target = Number(pageInput);
    if (!pageInput.trim() || !Number.isInteger(target) || target < 1) {
      toast.error('请输入有效的页码');
      setPageInput('');
      return;
    }
    if (target > totalPages) {
      toast.warning(`已跳转到最后一页（第 ${totalPages} 页）`);
      setPage(totalPages);
    } else {
      setPage(target);
    }
    setPageInput('');
  };

  // ── 关键词搜索防抖 ──
  const handleKeywordChange = (val: string) => {
    setKeywordInput(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => { setKeyword(val); setPage(1); }, 300);
  };

  // ── 打开合同详情 ──
  const openDetail = async (id: number) => {
    setSelectedId(id);
    setActiveTab('info');
    setDetailLoading(true);
    setDetail(null);
    setSupplements([]);
    setReceivables([]);
    setPayables([]);
    setFileFees([]);
    setReceivablesLoaded(false);
    setPayablesLoaded(false);
    setFileFeesLoaded(false);
    setTabDataLoading({});
    try {
      const resp = await fetch(`/api/contracts/${id}`);
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '获取失败');
      setDetail(result.data);
      setSupplements(result.supplements || []);
    } catch (err: any) {
      toast.error(err.message);
      setSelectedId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  // v20.13.0：全局搜索命中合同 → 自动打开详情
  useEffect(() => {
    if (!initialDetailId) return;
    void openDetail(initialDetailId);
    onInitialDetailHandled?.();
  }, [initialDetailId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 按需加载 Tab 数据（布尔标志缓存）──
  const loadTabData = async (tab: 'receivables' | 'payables' | 'filefees') => {
    if (!selectedId) return;
    if (tab === 'receivables' && receivablesLoaded) return;
    if (tab === 'payables' && payablesLoaded) return;
    if (tab === 'filefees' && fileFeesLoaded) return;
    setTabDataLoading(prev => ({ ...prev, [tab]: true }));
    try {
      const endpoint = tab === 'filefees' ? 'file-fees' : tab === 'receivables' ? 'receivables' : 'payables';
      const resp = await fetch(`/api/contracts/${selectedId}/${endpoint}`);
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '获取失败');
      if (tab === 'receivables') { setReceivables(result.data || []); setReceivablesLoaded(true); }
      else if (tab === 'payables') { setPayables(result.data || []); setPayablesLoaded(true); }
      else { setFileFees(result.data || []); setFileFeesLoaded(true); }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setTabDataLoading(prev => ({ ...prev, [tab]: false }));
    }
  };

  const handleTabChange = (tab: 'info' | 'terms' | 'receivables' | 'payables' | 'filefees') => {
    setActiveTab(tab);
    if (tab === 'receivables') loadTabData('receivables');
    if (tab === 'payables') loadTabData('payables');
    if (tab === 'filefees') loadTabData('filefees');
  };

  const backToList = () => {
    setSelectedId(null);
    setDetail(null);
    setSupplements([]);
    setReceivables([]);
    setPayables([]);
    setFileFees([]);
    setReceivablesLoaded(false);
    setPayablesLoaded(false);
    setFileFeesLoaded(false);
  };

  // ── 合同 CRUD ──
  const openCreate = () => { setEditingContract(null); setFormOpen(true); };
  const openEdit = () => { setEditingContract(detail); setFormOpen(true); };

  const handleDelete = async () => {
    if (!selectedId) return;
    setDeleteLoading(true);
    try {
      const resp = await fetch(`/api/contracts/${selectedId}`, { method: 'DELETE' });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '删除失败');
      toast.success('已删除');
      setDeleteConfirmOpen(false);
      backToList();
      fetchContracts(page);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleteLoading(false);
    }
  };

  // ── 子记录新增 ──
  const addSubRecord = async (type: 'receivable' | 'payable' | 'supplement', body: Record<string, any>) => {
    if (!selectedId) return false;
    setSubFormLoading(true);
    try {
      const endpoint = type === 'receivable' ? 'receivables' : type === 'payable' ? 'payables' : 'supplements';
      const resp = await fetch(`/api/contracts/${selectedId}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '添加失败');
      toast.success('已添加');
      if (type === 'receivable') { setReceivablesLoaded(false); loadTabData('receivables'); }
      if (type === 'payable') { setPayablesLoaded(false); loadTabData('payables'); }
      if (type === 'supplement') openDetail(selectedId);
      return true;
    } catch (err: any) {
      toast.error(err.message);
      return false;
    } finally {
      setSubFormLoading(false);
    }
  };

  // ── 子记录修改 ──
  const updateSubRecord = async (type: 'receivable' | 'payable' | 'supplement', subId: number, body: Record<string, any>) => {
    setSubFormLoading(true);
    try {
      const endpoint = type === 'receivable' ? 'receivables' : type === 'payable' ? 'payables' : 'supplements';
      const resp = await fetch(`/api/contracts/${selectedId}/${endpoint}/${subId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '修改失败');
      toast.success('已更新');
      if (type === 'receivable') { setReceivablesLoaded(false); loadTabData('receivables'); }
      if (type === 'payable') { setPayablesLoaded(false); loadTabData('payables'); }
      if (type === 'supplement') openDetail(selectedId);
      return true;
    } catch (err: any) {
      toast.error(err.message);
      return false;
    } finally {
      setSubFormLoading(false);
    }
  };

  // ── 子记录删除 ──
  const deleteSubRecord = async () => {
    if (!subDeleteId) return;
    setSubFormLoading(true);
    try {
      const endpoint =
        subDeleteId.type === 'receivable' ? 'receivables' :
        subDeleteId.type === 'payable' ? 'payables' : 'supplements';
      const resp = await fetch(`/api/contracts/${selectedId}/${endpoint}/${subDeleteId.id}`, { method: 'DELETE' });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '删除失败');
      toast.success('已删除');
      setSubDeleteId(null);
      if (subDeleteId.type === 'receivable') { setReceivablesLoaded(false); loadTabData('receivables'); }
      if (subDeleteId.type === 'payable') { setPayablesLoaded(false); loadTabData('payables'); }
      if (subDeleteId.type === 'supplement') openDetail(selectedId);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubFormLoading(false);
    }
  };

  // ── 汇总计算 ──
  const totalInvoice = receivables.reduce((s, r) => s + (r.invoice_amount || 0), 0);
  const totalReceive = receivables.reduce((s, r) => s + (r.receive_amount || 0), 0);
  const totalUnreceived = totalInvoice - totalReceive;
  const totalUninvoiced = (detail?.amount_total || 0) - totalInvoice;
  const totalSuppAmount = supplements.reduce((s, su) => s + (su.amount || 0), 0);

  const inputClass = "bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm focus:outline-none focus:border-slate-300 focus:ring-1 focus:ring-slate-400/20 transition-colors";
  const selectClass = "bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm";

  // ═══════════════════════════════════════════════════════════
  // 渲染
  // ═══════════════════════════════════════════════════════════
  return (
    <div className="flex-1 flex flex-col min-h-screen">
      {/* 头部 */}
      <div className="px-4 md:px-6 py-4 bg-white border-b border-slate-200">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-slate-800">📑 合同台账</h1>
          <span className="text-xs text-slate-400 bg-slate-100 rounded-full px-2 py-0.5">{total} 份合同</span>
          <div className="flex-1" />
          <button
            onClick={openCreate}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white hover:bg-slate-700 transition-all text-sm font-medium"
          >
            <Plus size={16} /> 新建合同
          </button>
        </div>
      </div>

      {/* ── 详情页 ── */}
      {selectedId ? (
        <div className="flex-1 p-4 md:p-6 overflow-y-auto">
          {detailLoading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="size-10 text-slate-400 animate-spin" />
            </div>
          ) : detail ? (
            <div className="max-w-5xl mx-auto space-y-4">
              {/* 返回 + 标题 + 操作 */}
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={backToList}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm text-slate-500 hover:text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft size={16} />返回列表
                </button>
                <div className="flex-1 min-w-0">
                  <h2 className="text-xl font-bold text-slate-800 truncate">{detail.contract_name}</h2>
                  <p className="text-xs text-slate-400">{detail.contract_code || '无编号'}</p>
                </div>
                {onCreateProject && (
                  <button
                    onClick={() => onCreateProject(String(detail.id))}
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-700"
                  >
                    以此合同新建项目
                  </button>
                )}
                <button
                  onClick={openEdit}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-slate-600 text-sm hover:bg-slate-50"
                >
                  <Edit size={15} />编辑
                </button>
                <button
                  onClick={() => setDeleteConfirmOpen(true)}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg border border-red-200 text-red-500 text-sm hover:bg-red-50"
                >
                  <Trash2 size={15} />删除
                </button>
              </div>

              {/* Tab 切页 */}
              <div className="flex border-b border-slate-200 gap-0">
                {[
                  { key: 'info' as const, label: '基础信息' },
                  { key: 'terms' as const, label: '合同条款' },
                  { key: 'receivables' as const, label: '收款(应收)' },
                  { key: 'payables' as const, label: '付款(应付)' },
                  { key: 'filefees' as const, label: '文件费' },
                ].map(tab => (
                  <button
                    key={tab.key}
                    onClick={() => handleTabChange(tab.key)}
                    className={`px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${
                      activeTab === tab.key
                        ? 'border-slate-800 text-slate-900'
                        : 'border-transparent text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                {/* Tab1: 基础信息 */}
                {activeTab === 'info' && (
                  <div className="space-y-6">
                    <Section title="签约主体">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Field label="甲方名称" value={detail.client_name} />
                        <Field label="乙方（我方）" value={detail.party_b} />
                        <Field label="甲方负责人" value={detail.party_a_manager} />
                        <Field label="乙方负责人" value={detail.party_b_manager} />
                        <Field label="合作单位" value={detail.cooperating_unit} />
                      </div>
                    </Section>
                    <Section title="编号与标识">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <Field label="合同编号" value={detail.contract_code} />
                        <Field label="合同总编号" value={detail.contract_full_code} />
                        <Field label="总字数据" value={detail.total_word_data} />
                        <Field label="总顺序号" value={detail.total_sequence} />
                        <Field label="合同年份" value={detail.contract_year != null ? String(detail.contract_year) : null} />
                      </div>
                    </Section>
                    <Section title="时间节点">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <Field label="签订日期" value={formatDate(detail.sign_date)} />
                        <Field label="合同接收日期" value={formatDate(detail.receive_date)} />
                        <Field label="生效日期" value={formatDate(detail.effective_date)} />
                        <Field label="合同结束日期" value={formatDate(detail.expire_date)} />
                        <Field label="有效期" value={detail.validity_period} />
                      </div>
                    </Section>
                    <Section title="状态与分类">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <Field label="合同状态" value={detail.status} />
                        <Field label="结清状态" value={detail.settle_status} />
                        <Field label="收付款类型" value={detail.payment_type} />
                        <Field label="所属部门" value={detail.contract_department} />
                        <Field label="合同类型" value={detail.contract_type} />
                        <Field label="合同模式" value={detail.contract_mode} />
                      </div>
                      <div className="space-y-3 mt-4">
                        <TagsField label="投资性质" val={detail.investment_nature} />
                        <TagsField label="服务类别" val={detail.service_categories} />
                        <TagsField label="项目领域" val={detail.project_domain} />
                        <TagsField label="项目分类" val={detail.project_category} />
                      </div>
                    </Section>
                    <Section title="项目信息">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <Field label="项目规模" value={detail.project_scale} />
                        <Field label="工程所属区域" value={detail.project_area} />
                        <Field label="投资额（元）" value={`¥${formatMoney(detail.investment_amount)}`} />
                      </div>
                    </Section>
                    <Section title="金额明细">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <Field label="框架合同金额" value={`¥${formatMoney(detail.amount_original)}`} />
                        <Field label="最终合同金额 含补充协议" value={`¥${formatMoney(detail.amount_total)}`} mono />
                        <Field label="合同金额" value={`¥${formatMoney(detail.amount_contract)}`} />
                        <Field label="合同包含：项目管理" value={`¥${formatMoney(detail.amount_management)}`} />
                        <Field label="合同包含：监理" value={`¥${formatMoney(detail.amount_supervision)}`} />
                        <Field label="合同包含：技术咨询" value={`¥${formatMoney(detail.amount_tech)}`} />
                        <Field label="合同包含：招标代理" value={`¥${formatMoney(detail.amount_bidding)}`} />
                        <Field label="合同包含：造价咨询" value={`¥${formatMoney(detail.amount_cost)}`} />
                        <Field label="合同包含：鉴定" value={`¥${formatMoney(detail.amount_appraisal)}`} />
                      </div>
                    </Section>
                    <Section title="创建信息">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <Field label="创建人" value={detail.creator} />
                        <Field label="创建时间" value={detail.created_at ? new Date(detail.created_at).toLocaleString('zh-CN') : '-'} />
                      </div>
                    </Section>

                    {/* 补充协议 */}
                    <Section title={`补充协议 ${supplements.length > 0 ? `(${supplements.length}条)` : '(0条)'}`}>
                      {supplements.length === 0 ? (
                        <p className="text-sm text-slate-400">暂无补充协议</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50">
                                <Th>协议名称</Th><Th>工程名称</Th><Th>委托方</Th><Th>总投资</Th>
                                <Th>规模</Th><Th>签订日期</Th><Th>金额</Th><Th>业务线</Th><Th>操作</Th>
                              </tr>
                            </thead>
                            <tbody>
                              {supplements.map(s => (
                                <tr key={s.id} className="border-b border-slate-100 hover:bg-slate-50">
                                  <Td>{s.supplement_name || '-'}</Td>
                                  <Td>{s.project_name || '-'}</Td>
                                  <Td>{s.client_name || '-'}</Td>
                                  <Td>¥{formatMoney(s.total_investment)}</Td>
                                  <Td>{s.scale || '-'}</Td>
                                  <Td>{formatDate(s.sign_date)}</Td>
                                  <Td>¥{formatMoney(s.amount)}</Td>
                                  <Td>{s.business_line || '-'}</Td>
                                  <Td>
                                    <button
                                      onClick={() => setEditingSub({ type: 'supplement', data: s })}
                                      className="text-blue-500 hover:text-blue-700 mr-2"
                                    ><Edit size={13} /></button>
                                    <button
                                      onClick={() => setSubDeleteId({ type: 'supplement', id: s.id })}
                                      className="text-red-400 hover:text-red-600"
                                    ><Trash2 size={13} /></button>
                                  </Td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      <button
                        onClick={() => { setEditingSub(null); setSuppFormOpen(true); }}
                        className="mt-3 flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                      >
                        <Plus size={13} /> 新增补充协议
                      </button>
                    </Section>
                  </div>
                )}

                {/* Tab2: 合同条款 */}
                {activeTab === 'terms' && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-800 mb-2">关键词/标签</h3>
                      {detail.keywords ? (
                        <div className="flex flex-wrap gap-1.5">
                          {detail.keywords.split(/[,，\s]+/).filter(Boolean).map((kw, i) => (
                            <span key={i} className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs border border-slate-200">
                              {kw}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-slate-400">暂无关键词</p>
                      )}
                    </div>
                    <TextBox title="合同约定服务内容" text={detail.service_content} />
                    <TextBox title="支付条款" text={detail.payment_terms} />
                    <TextBox title="结算条款" text={detail.settlement_terms} />
                    <TextBox title="关键条款" text={detail.key_terms} />
                    <TextBox title="条款/备注正文" text={detail.remarks} emptyText="暂无条款内容，详细条款见合同附件原文。" />

                    {/* 附件 */}
                    <div>
                      <h3 className="text-sm font-semibold text-slate-800 mb-2">
                        附件
                        {(() => {
                          const urls = parseJsonArray(detail.attachment_urls);
                          return urls.length > 0 ? <span className="text-slate-400 font-normal">({urls.length}个)</span> : null;
                        })()}
                      </h3>
                      {(() => {
                        const urls = parseJsonArray(detail.attachment_urls);
                        if (urls.length === 0) {
                          return <p className="text-sm text-slate-400">暂无附件</p>;
                        }
                        return (
                          <div className="space-y-2">
                            {urls.map((url, i) => (
                              <div key={i} className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                                <span className="text-xs text-slate-400 shrink-0">📎附件{i + 1}</span>
                                <span className="text-xs text-slate-500 flex-1 truncate font-mono">{url}</span>
                                <a href={url} target="_blank" rel="noopener noreferrer"
                                  className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 shrink-0" download>
                                  <Download size={14} />下载
                                </a>
                                <a href={url} target="_blank" rel="noopener noreferrer"
                                  className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-600 shrink-0">
                                  <ExternalLink size={14} />打开
                                </a>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                      <p className="text-[11px] text-slate-400 mt-2">⚠️ 附件仅供下载查看，禁止前端解析 PDF。</p>
                    </div>
                  </div>
                )}

                {/* Tab3: 收款记录 */}
                {activeTab === 'receivables' && (
                  <div>
                    {/* 汇总卡片 */}
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
                      <SummaryCard color="bg-blue-50 border-blue-200" label="累计开票" value={`¥${formatMoney(totalInvoice)}`} valueColor="text-blue-800" />
                      <SummaryCard color="bg-emerald-50 border-emerald-200" label="累计收款" value={`¥${formatMoney(totalReceive)}`} valueColor="text-emerald-800" />
                      <SummaryCard color="bg-red-50 border-red-200" label="未收金额" value={`¥${formatMoney(totalUnreceived)}`} valueColor="text-red-800" />
                      <SummaryCard color="bg-amber-50 border-amber-200" label="累计未开票" value={`¥${formatMoney(totalUninvoiced)}`} valueColor="text-amber-800" />
                      <SummaryCard color="bg-purple-50 border-purple-200" label="补充协议累计" value={`¥${formatMoney(totalSuppAmount)}`} valueColor="text-purple-800" />
                    </div>

                    <button
                      onClick={() => { setEditingSub(null); setRecFormOpen(true); }}
                      className="mb-3 flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                    >
                      <Plus size={13} /> 新增收款记录
                    </button>

                    {tabDataLoading.receivables ? (
                      <div className="flex items-center justify-center py-16"><Loader2 className="size-8 text-slate-400 animate-spin" /></div>
                    ) : receivables.length === 0 ? (
                      <div className="text-center py-16"><p className="text-slate-400 text-sm">暂无收款记录</p></div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50">
                              <Th>开票日期</Th><Th>开票内容</Th><Th>开票信息</Th><Th right>开票金额</Th>
                              <Th>收款日期</Th><Th right>收款金额</Th><Th>委托方</Th><Th>部门</Th><Th>业务线</Th><Th>操作</Th>
                            </tr>
                          </thead>
                          <tbody>
                            {receivables.map(r => (
                              <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50">
                                <Td>{formatDate(r.invoice_date)}</Td>
                                <Td wide>{r.invoice_content || '-'}</Td>
                                <Td wide>{r.invoice_info || '-'}</Td>
                                <Td right>¥{formatMoney(r.invoice_amount)}</Td>
                                <Td>{formatDate(r.receive_date)}</Td>
                                <Td right>¥{formatMoney(r.receive_amount)}</Td>
                                <Td>{r.client_name || '-'}</Td>
                                <Td>{r.department || '-'}</Td>
                                <Td>{r.business_line || '-'}</Td>
                                <Td>
                                  <button onClick={() => setEditingSub({ type: 'receivable', data: r })}
                                    className="text-blue-500 hover:text-blue-700 mr-2"><Edit size={13} /></button>
                                  <button onClick={() => setSubDeleteId({ type: 'receivable', id: r.id })}
                                    className="text-red-400 hover:text-red-600"><Trash2 size={13} /></button>
                                </Td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab4: 付款记录 */}
                {activeTab === 'payables' && (
                  <div>
                    <button
                      onClick={() => { setEditingSub(null); setPayFormOpen(true); }}
                      className="mb-3 flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                    >
                      <Plus size={13} /> 新增付款记录
                    </button>
                    {tabDataLoading.payables ? (
                      <div className="flex items-center justify-center py-16"><Loader2 className="size-8 text-slate-400 animate-spin" /></div>
                    ) : payables.length === 0 ? (
                      <div className="text-center py-16"><p className="text-slate-400 text-sm">暂无付款记录</p></div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50">
                              <Th>付款项目</Th><Th>开票内容</Th><Th>开票信息</Th><Th>条件</Th><Th>比例</Th>
                              <Th>预计付款</Th><Th right>应付</Th><Th right>已付</Th><Th right>剩余</Th><Th>操作</Th>
                            </tr>
                          </thead>
                          <tbody>
                            {payables.map(p => (
                              <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                                <Td>{p.payment_item || '-'}</Td>
                                <Td wide>{p.invoice_content || '-'}</Td>
                                <Td wide>{p.invoice_info || '-'}</Td>
                                <Td wide>{p.payment_condition || '-'}</Td>
                                <Td>{p.payment_ratio || '-'}</Td>
                                <Td>{formatDate(p.expected_payment_date)}</Td>
                                <Td right>¥{formatMoney(p.amount)}</Td>
                                <Td right>¥{formatMoney(p.paid_amount)}</Td>
                                <Td right>¥{formatMoney(p.remain_amount)}</Td>
                                <Td>
                                  <button onClick={() => setEditingSub({ type: 'payable', data: p })}
                                    className="text-blue-500 hover:text-blue-700 mr-2"><Edit size={13} /></button>
                                  <button onClick={() => setSubDeleteId({ type: 'payable', id: p.id })}
                                    className="text-red-400 hover:text-red-600"><Trash2 size={13} /></button>
                                </Td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab5: 文件费 */}
                {activeTab === 'filefees' && (
                  <div>
                    {tabDataLoading.filefees ? (
                      <div className="flex items-center justify-center py-16"><Loader2 className="size-8 text-slate-400 animate-spin" /></div>
                    ) : fileFees.length === 0 ? (
                      <div className="text-center py-16">
                        <Receipt className="size-12 mx-auto mb-3 text-slate-300" />
                        <p className="text-slate-400 text-sm">暂无文件费记录</p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50">
                              <Th>合同编号</Th><Th>公司名称</Th><Th>开票信息</Th><Th>开票日期</Th><Th right>开票金额</Th>
                              <Th>到账日期</Th><Th right>到账金额</Th><Th>业务线</Th><Th>部门</Th><Th>创建人</Th><Th>备注</Th>
                            </tr>
                          </thead>
                          <tbody>
                            {fileFees.map(f => (
                              <tr key={f.id} className="border-b border-slate-100 hover:bg-slate-50">
                                <Td>{f.contract_code || '-'}</Td>
                                <Td>{f.company_name || '-'}</Td>
                                <Td wide>{f.invoice_info || '-'}</Td>
                                <Td>{formatDate(f.invoice_date)}</Td>
                                <Td right>¥{formatMoney(f.invoice_amount)}</Td>
                                <Td>{formatDate(f.receive_date)}</Td>
                                <Td right>¥{formatMoney(f.receive_amount)}</Td>
                                <Td>{f.business_line || '-'}</Td>
                                <Td>{f.department || '-'}</Td>
                                <Td>{f.creator || '-'}</Td>
                                <Td wide>{f.remark || '-'}</Td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center py-20"><p className="text-slate-400">加载失败</p></div>
          )}
        </div>
      ) : (
        /* ── 列表页 ── */
        <div className="flex-1 p-4 md:p-6 space-y-4 overflow-y-auto">
          {/* 筛选栏 */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[200px] max-w-[360px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
              <input
                type="text"
                className={`${inputClass} pl-9 w-full`}
                placeholder="搜索合同编号/名称/甲方..."
                value={keywordInput}
                onChange={e => handleKeywordChange(e.target.value)}
              />
            </div>
            <select
              className={selectClass}
              value={year}
              onChange={e => { setYear(e.target.value); setPage(1); }}
            >
              <option value="">全部年份</option>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <button
              onClick={() => fetchContracts(page)}
              className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
              title="刷新"
            >
              <RefreshCw size={16} />
            </button>
          </div>

          {/* 表格 */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            {loading ? (
              <div className="flex items-center justify-center py-20"><Loader2 className="size-10 text-slate-400 animate-spin" /></div>
            ) : error ? (
              <div className="text-center py-20">
                <AlertTriangle className="size-12 mx-auto mb-3 text-red-400" />
                <p className="text-red-400 mb-3">{error}</p>
                <button onClick={() => fetchContracts(1)} className="px-4 py-2 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 text-sm">重试</button>
              </div>
            ) : contracts.length === 0 ? (
              <div className="text-center py-20">
                <Search className="size-12 mx-auto mb-3 text-slate-300" />
                <p className="text-slate-400 text-sm">暂无合同数据</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50">
                        <th className="text-left px-5 py-3.5 text-slate-500 text-sm font-medium">合同编号</th>
                        <th className="text-left px-5 py-3.5 text-slate-500 text-sm font-medium">合同名称</th>
                        <th className="text-left px-5 py-3.5 text-slate-500 text-sm font-medium">甲方名称</th>
                        <th className="text-right px-5 py-3.5 text-slate-500 text-sm font-medium">合同总金额</th>
                        <th className="text-left px-5 py-3.5 text-slate-500 text-sm font-medium">签订日期</th>
                      </tr>
                    </thead>
                    <tbody>
                      {contracts.map(c => (
                        <tr
                          key={c.id}
                          onClick={() => openDetail(c.id)}
                          className="border-b border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <td className="px-5 py-3.5"><span className="text-slate-600 text-sm font-mono">{c.contract_code || '-'}</span></td>
                          <td className="px-5 py-3.5"><span className="text-slate-800 text-sm font-medium">{c.contract_name}</span></td>
                          <td className="px-5 py-3.5"><span className="text-slate-600 text-sm">{c.client_name || '-'}</span></td>
                          <td className="px-5 py-3.5 text-right"><span className="text-slate-800 text-sm font-mono">¥{formatMoney(c.amount_total)}</span></td>
                          <td className="px-5 py-3.5"><span className="text-slate-500 text-sm">{formatDate(c.sign_date)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* 分页 */}
                {total > PAGE_SIZE && (
                  <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-100">
                    <span className="text-slate-400 text-sm">
                      共{total}条，第{page}/{Math.ceil(total / PAGE_SIZE)}页
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setPage(p => p - 1)}
                        disabled={page <= 1}
                        className="p-2 rounded-lg border border-slate-200 text-slate-400 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span className="text-slate-500 text-sm px-2">{page}</span>
                      <button
                        onClick={() => setPage(p => p + 1)}
                        disabled={page >= Math.ceil(total / PAGE_SIZE)}
                        className="p-2 rounded-lg border border-slate-200 text-slate-400 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        <ChevronRight size={16} />
                      </button>

                      {/* 分页跳转 */}
                      <div className="flex items-center gap-1.5 ml-2 text-slate-500 text-sm">
                        <span>前往</span>
                        <input
                          type="number"
                          min={1}
                          max={totalPages}
                          value={pageInput}
                          onChange={e => setPageInput(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleJumpPage();
                            }
                          }}
                          placeholder={String(page)}
                          aria-label="跳转页码"
                          className="w-14 px-2 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-sm text-center focus:outline-none focus:border-slate-300 focus:ring-1 focus:ring-slate-400/20"
                        />
                        <span>页</span>
                        <button
                          onClick={handleJumpPage}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-sm"
                        >
                          跳转
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ═══ 弹窗：合同主表 新建/编辑 ═══ */}
      {formOpen && (
        <ContractFormModal
          open={formOpen}
          contract={editingContract}
          onClose={() => setFormOpen(false)}
          onSuccess={() => {
            setFormOpen(false);
            fetchContracts(page);
            if (selectedId) openDetail(selectedId);
          }}
        />
      )}

      {/* ═══ 弹窗：子记录 新增/编辑 ═══ */}
      {recFormOpen && (
        <SubRecordForm
          open={recFormOpen}
          type="receivable"
          editData={editingSub?.type === 'receivable' ? editingSub.data : null}
          onClose={() => { setRecFormOpen(false); setEditingSub(null); }}
          onSubmit={body => editingSub?.type === 'receivable'
            ? updateSubRecord('receivable', editingSub.data.id, body)
            : addSubRecord('receivable', body)}
          loading={subFormLoading}
        />
      )}
      {payFormOpen && (
        <SubRecordForm
          open={payFormOpen}
          type="payable"
          editData={editingSub?.type === 'payable' ? editingSub.data : null}
          onClose={() => { setPayFormOpen(false); setEditingSub(null); }}
          onSubmit={body => editingSub?.type === 'payable'
            ? updateSubRecord('payable', editingSub.data.id, body)
            : addSubRecord('payable', body)}
          loading={subFormLoading}
        />
      )}
      {suppFormOpen && (
        <SubRecordForm
          open={suppFormOpen}
          type="supplement"
          editData={editingSub?.type === 'supplement' ? editingSub.data : null}
          onClose={() => { setSuppFormOpen(false); setEditingSub(null); }}
          onSubmit={body => editingSub?.type === 'supplement'
            ? updateSubRecord('supplement', editingSub.data.id, body)
            : addSubRecord('supplement', body)}
          loading={subFormLoading}
        />
      )}

      {/* ═══ 确认对话框 ═══ */}
      {deleteConfirmOpen && (
        <ConfirmDialog
          title="确认删除"
          message={`确定要删除合同「${detail?.contract_name}」吗？所有关联子表数据将一并删除。`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteConfirmOpen(false)}
          loading={deleteLoading}
        />
      )}
      {subDeleteId && (
        <ConfirmDialog
          title="确认删除"
          message={`确定要删除这条${subDeleteId.type === 'receivable' ? '收款' : subDeleteId.type === 'payable' ? '付款' : '补充协议'}记录吗？`}
          onConfirm={deleteSubRecord}
          onCancel={() => setSubDeleteId(null)}
          loading={subFormLoading}
        />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// 合同主表 新建/编辑 弹窗
// ═══════════════════════════════════════════════════════
function ContractFormModal({
  open, contract, onClose, onSuccess,
}: {
  open: boolean;
  contract: ContractDetail | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const isEdit = !!contract;

  useEffect(() => {
    if (contract) {
      setForm({
        contract_name: contract.contract_name || '',
        contract_code: contract.contract_code || '',
        contract_full_code: contract.contract_full_code || '',
        total_word_data: contract.total_word_data || '',
        total_sequence: contract.total_sequence || '',
        contract_year: contract.contract_year != null ? String(contract.contract_year) : '',
        client_name: contract.client_name || '',
        party_b: contract.party_b || '',
        party_b_manager: contract.party_b_manager || '',
        party_a_manager: contract.party_a_manager || '',
        cooperating_unit: contract.cooperating_unit || '',
        sign_date: contract.sign_date || '',
        receive_date: contract.receive_date || '',
        effective_date: contract.effective_date || '',
        expire_date: contract.expire_date || '',
        validity_period: contract.validity_period || '',
        status: contract.status || '',
        settle_status: contract.settle_status || '',
        payment_type: contract.payment_type || '',
        project_scale: contract.project_scale || '',
        project_area: contract.project_area || '',
        contract_department: contract.contract_department || '',
        contract_type: contract.contract_type || '',
        contract_mode: contract.contract_mode || '',
        amount_original: contract.amount_original != null ? String(contract.amount_original) : '',
        amount_total: contract.amount_total != null ? String(contract.amount_total) : '',
        amount_contract: contract.amount_contract != null ? String(contract.amount_contract) : '',
        investment_amount: contract.investment_amount != null ? String(contract.investment_amount) : '',
        amount_management: contract.amount_management != null ? String(contract.amount_management) : '',
        amount_supervision: contract.amount_supervision != null ? String(contract.amount_supervision) : '',
        amount_tech: contract.amount_tech != null ? String(contract.amount_tech) : '',
        amount_bidding: contract.amount_bidding != null ? String(contract.amount_bidding) : '',
        amount_cost: contract.amount_cost != null ? String(contract.amount_cost) : '',
        amount_appraisal: contract.amount_appraisal != null ? String(contract.amount_appraisal) : '',
        service_content: contract.service_content || '',
        payment_terms: contract.payment_terms || '',
        settlement_terms: contract.settlement_terms || '',
        key_terms: contract.key_terms || '',
        keywords: contract.keywords || '',
        remarks: contract.remarks || '',
        creator: contract.creator || '',
      });
    } else {
      setForm({ contract_name: '', contract_code: '' });
    }
  }, [contract, open]);

  if (!open) return null;

  const inputClass = "w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm";
  const labelClass = "block text-xs text-slate-500 mb-0.5";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.contract_name) { toast.error('合同名称必填'); return; }
    setLoading(true);
    try {
      const body: Record<string, any> = { contract_name: form.contract_name };
      if (form.contract_code) body.contract_code = form.contract_code;
      const numFields = ['contract_year', 'amount_original', 'amount_total', 'amount_contract', 'investment_amount',
        'amount_management', 'amount_supervision', 'amount_tech', 'amount_bidding', 'amount_cost', 'amount_appraisal'];
      const txtFields = ['contract_full_code', 'total_word_data', 'total_sequence', 'client_name', 'party_b',
        'party_b_manager', 'party_a_manager', 'cooperating_unit', 'sign_date', 'receive_date', 'effective_date',
        'expire_date', 'validity_period', 'status', 'settle_status', 'payment_type', 'project_scale', 'project_area',
        'contract_department', 'contract_type', 'contract_mode', 'service_content', 'payment_terms', 'settlement_terms',
        'key_terms', 'keywords', 'remarks', 'creator'];
      for (const f of numFields) { if (form[f]) body[f] = parseFloat(form[f]); }
      for (const f of txtFields) { if (form[f]) body[f] = form[f]; }

      const url = isEdit ? `/api/contracts/${contract!.id}` : '/api/contracts';
      const method = isEdit ? 'PUT' : 'POST';
      const resp = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '保存失败');
      toast.success(isEdit ? '已更新' : '已创建');
      onSuccess();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-start justify-center pt-10 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl mx-4 shadow-2xl my-10">
        <div className="flex justify-between items-center p-6 border-b border-slate-200">
          <h2 className="text-xl font-bold text-slate-800">{isEdit ? '编辑合同' : '新建合同'}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={22} /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>合同名称<span className="text-red-400">*</span></label>
              <input className={inputClass} value={form.contract_name || ''}
                onChange={e => setForm(p => ({ ...p, contract_name: e.target.value }))} placeholder="必填" />
            </div>
            <div>
              <label className={labelClass}>合同编号</label>
              <input className={inputClass} value={form.contract_code || ''}
                onChange={e => setForm(p => ({ ...p, contract_code: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>合同总编号</label>
              <input className={inputClass} value={form.contract_full_code || ''}
                onChange={e => setForm(p => ({ ...p, contract_full_code: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>总顺序号</label>
              <input className={inputClass} value={form.total_sequence || ''}
                onChange={e => setForm(p => ({ ...p, total_sequence: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>合同年份</label>
              <input className={inputClass} type="number" value={form.contract_year || ''}
                onChange={e => setForm(p => ({ ...p, contract_year: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>甲方名称</label>
              <input className={inputClass} value={form.client_name || ''}
                onChange={e => setForm(p => ({ ...p, client_name: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>乙方</label>
              <input className={inputClass} value={form.party_b || ''}
                onChange={e => setForm(p => ({ ...p, party_b: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>合作单位</label>
              <input className={inputClass} value={form.cooperating_unit || ''}
                onChange={e => setForm(p => ({ ...p, cooperating_unit: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>合同状态</label>
              <input className={inputClass} value={form.status || ''}
                onChange={e => setForm(p => ({ ...p, status: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>框架合同金额</label>
              <input className={inputClass} type="number" value={form.amount_original || ''}
                onChange={e => setForm(p => ({ ...p, amount_original: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>最终合同金额</label>
              <input className={inputClass} type="number" value={form.amount_total || ''}
                onChange={e => setForm(p => ({ ...p, amount_total: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>合同金额</label>
              <input className={inputClass} type="number" value={form.amount_contract || ''}
                onChange={e => setForm(p => ({ ...p, amount_contract: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>签订日期</label>
              <input className={inputClass} type="date" value={form.sign_date || ''}
                onChange={e => setForm(p => ({ ...p, sign_date: e.target.value }))} />
            </div>
            <div>
              <label className={labelClass}>备注</label>
              <input className={inputClass} value={form.remarks || ''}
                onChange={e => setForm(p => ({ ...p, remarks: e.target.value }))} />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button type="button" onClick={onClose}
              className="px-5 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">取消</button>
            <button type="submit" disabled={loading}
              className="px-5 py-2 rounded-lg bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-50 flex items-center gap-2">
              {loading && <Loader2 className="size-4 animate-spin" />}
              {isEdit ? '保存修改' : '创建合同'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// 子记录 新增/编辑 弹窗
// ═══════════════════════════════════════════════════════
function SubRecordForm({
  open, type, editData, onClose, onSubmit, loading,
}: {
  open: boolean;
  type: 'receivable' | 'payable' | 'supplement';
  editData: any;
  onClose: () => void;
  onSubmit: (body: Record<string, any>) => Promise<boolean>;
  loading: boolean;
}) {
  const [form, setForm] = useState<Record<string, string>>({});
  const isEdit = !!editData;

  useEffect(() => {
    if (open) {
      if (editData) {
        const f: Record<string, string> = {};
        for (const [k, v] of Object.entries(editData)) {
          if (v !== null && v !== undefined) f[k] = String(v);
        }
        setForm(f);
      } else {
        setForm({});
      }
    }
  }, [open, editData]);

  if (!open) return null;

  const inputClass = "w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm";
  const labelClass = "block text-xs text-slate-500 mb-0.5";
  const title = isEdit ? '编辑记录' : type === 'receivable' ? '新增收款' : type === 'payable' ? '新增付款' : '新增补充协议';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const body: Record<string, any> = {};
    const numFields = type === 'receivable'
      ? ['invoice_amount', 'receive_amount']
      : type === 'payable'
        ? ['amount', 'paid_amount', 'remain_amount']
        : ['amount', 'total_investment'];
    for (const [k, v] of Object.entries(form)) {
      if (v) body[k] = numFields.includes(k) ? parseFloat(v) : v;
    }
    const ok = await onSubmit(body);
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-start justify-center pt-20 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg mx-4 shadow-2xl my-10">
        <div className="flex justify-between items-center p-5 border-b border-slate-200">
          <h3 className="text-lg font-bold text-slate-800">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={20} /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3">
          {type === 'receivable' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>开票日期</label>
                  <input className={inputClass} type="date" value={form.invoice_date || ''}
                    onChange={e => setForm(p => ({ ...p, invoice_date: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>收款日期</label>
                  <input className={inputClass} type="date" value={form.receive_date || ''}
                    onChange={e => setForm(p => ({ ...p, receive_date: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className={labelClass}>开票内容</label>
                <input className={inputClass} value={form.invoice_content || ''}
                  onChange={e => setForm(p => ({ ...p, invoice_content: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>开票信息</label>
                <input className={inputClass} value={form.invoice_info || ''}
                  onChange={e => setForm(p => ({ ...p, invoice_info: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>开票金额</label>
                  <input className={inputClass} type="number" value={form.invoice_amount || ''}
                    onChange={e => setForm(p => ({ ...p, invoice_amount: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>收款金额</label>
                  <input className={inputClass} type="number" value={form.receive_amount || ''}
                    onChange={e => setForm(p => ({ ...p, receive_amount: e.target.value }))} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>委托方</label>
                  <input className={inputClass} value={form.client_name || ''}
                    onChange={e => setForm(p => ({ ...p, client_name: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>所属部门</label>
                  <input className={inputClass} value={form.department || ''}
                    onChange={e => setForm(p => ({ ...p, department: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className={labelClass}>备注</label>
                <input className={inputClass} value={form.remark || ''}
                  onChange={e => setForm(p => ({ ...p, remark: e.target.value }))} />
              </div>
            </>
          )}

          {type === 'payable' && (
            <>
              <div>
                <label className={labelClass}>付款项目</label>
                <input className={inputClass} value={form.payment_item || ''}
                  onChange={e => setForm(p => ({ ...p, payment_item: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>开票内容</label>
                <input className={inputClass} value={form.invoice_content || ''}
                  onChange={e => setForm(p => ({ ...p, invoice_content: e.target.value }))} />
              </div>
              <div>
                <label className={labelClass}>开票信息</label>
                <input className={inputClass} value={form.invoice_info || ''}
                  onChange={e => setForm(p => ({ ...p, invoice_info: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>付款条件</label>
                  <input className={inputClass} value={form.payment_condition || ''}
                    onChange={e => setForm(p => ({ ...p, payment_condition: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>付款比例</label>
                  <input className={inputClass} value={form.payment_ratio || ''}
                    onChange={e => setForm(p => ({ ...p, payment_ratio: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className={labelClass}>预计付款日期</label>
                <input className={inputClass} type="date" value={form.expected_payment_date || ''}
                  onChange={e => setForm(p => ({ ...p, expected_payment_date: e.target.value }))} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelClass}>应付金额</label>
                  <input className={inputClass} type="number" value={form.amount || ''}
                    onChange={e => setForm(p => ({ ...p, amount: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>已付金额</label>
                  <input className={inputClass} type="number" value={form.paid_amount || ''}
                    onChange={e => setForm(p => ({ ...p, paid_amount: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>剩余应付</label>
                  <input className={inputClass} type="number" value={form.remain_amount || ''}
                    onChange={e => setForm(p => ({ ...p, remain_amount: e.target.value }))} />
                </div>
              </div>
            </>
          )}

          {type === 'supplement' && (
            <>
              <div>
                <label className={labelClass}>协议名称</label>
                <input className={inputClass} value={form.supplement_name || ''}
                  onChange={e => setForm(p => ({ ...p, supplement_name: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>工程名称</label>
                  <input className={inputClass} value={form.project_name || ''}
                    onChange={e => setForm(p => ({ ...p, project_name: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>委托方</label>
                  <input className={inputClass} value={form.client_name || ''}
                    onChange={e => setForm(p => ({ ...p, client_name: e.target.value }))} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>签订日期</label>
                  <input className={inputClass} type="date" value={form.sign_date || ''}
                    onChange={e => setForm(p => ({ ...p, sign_date: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>协议金额</label>
                  <input className={inputClass} type="number" value={form.amount || ''}
                    onChange={e => setForm(p => ({ ...p, amount: e.target.value }))} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>业务线</label>
                  <input className={inputClass} value={form.business_line || ''}
                    onChange={e => setForm(p => ({ ...p, business_line: e.target.value }))} />
                </div>
                <div>
                  <label className={labelClass}>备注</label>
                  <input className={inputClass} value={form.remark || ''}
                    onChange={e => setForm(p => ({ ...p, remark: e.target.value }))} />
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button type="button" onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm">取消</button>
            <button type="submit" disabled={loading}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white hover:bg-slate-700 disabled:opacity-50 flex items-center gap-2 text-sm">
              {loading && <Loader2 className="size-4 animate-spin" />}
              {isEdit ? '更新' : '添加'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// 确认对话框
// ═══════════════════════════════════════════════════════
function ConfirmDialog({
  title, message, onConfirm, onCancel, loading,
}: {
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-center justify-center">
      <div className="bg-white border border-red-500/30 rounded-2xl p-6 w-full max-w-md mx-4 shadow-2xl">
        <div className="flex items-center gap-3 mb-4">
          <div className="size-10 rounded-full bg-red-100 flex items-center justify-center">
            <AlertTriangle className="size-5 text-red-500" />
          </div>
          <h3 className="text-lg font-semibold text-slate-800">{title}</h3>
        </div>
        <p className="text-slate-600 text-sm mb-6">{message}</p>
        <div className="flex justify-end gap-3">
          <button onClick={onCancel} disabled={loading}
            className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            取消
          </button>
          <button onClick={onConfirm} disabled={loading}
            className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 flex items-center gap-2">
            {loading && <Loader2 className="size-4 animate-spin" />}
            确认删除
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// 小型子组件
// ═══════════════════════════════════════════════════════
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-800 mb-3 border-b border-slate-100 pb-2">{title}</h3>
      {children}
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-slate-400 mb-0.5">{label}</span>
      <span className={`text-sm text-slate-700 ${mono ? 'font-mono font-medium' : ''}`}>
        {value || '-'}
      </span>
    </div>
  );
}

function TagsField({ label, val }: { label: string; val: any }) {
  const items = parseJsonArray(val);
  if (items.length === 0) {
    return (
      <div className="flex flex-col">
        <span className="text-xs text-slate-400 mb-0.5">{label}</span>
        <span className="text-sm text-slate-400">-</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      <span className="text-xs text-slate-400 mb-1">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item, i) => (
          <span key={i} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-xs border border-slate-200">
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

function TextBox({ title, text, emptyText }: { title: string; text: string | null; emptyText?: string }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-800 mb-2">{title}</h3>
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 min-h-[80px]">
        {text ? (
          <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{text}</p>
        ) : (
          <p className="text-sm text-slate-400">{emptyText || '暂无内容'}</p>
        )}
      </div>
    </div>
  );
}

function SummaryCard({ color, label, value, valueColor }: {
  color: string; label: string; value: string; valueColor: string;
}) {
  return (
    <div className={`${color} border rounded-lg p-3 text-center`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold ${valueColor}`}>{value}</p>
    </div>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return (
    <th className={`px-2 py-2 text-slate-500 font-medium text-xs ${right ? 'text-right' : 'text-left'}`}>
      {children}
    </th>
  );
}

function Td({ children, wide, right }: { children: React.ReactNode; wide?: boolean; right?: boolean }) {
  return (
    <td className={`px-2 py-1.5 text-slate-700 text-xs ${wide ? 'max-w-[150px] truncate' : ''} ${right ? 'text-right font-mono' : ''}`}>
      {children}
    </td>
  );
}