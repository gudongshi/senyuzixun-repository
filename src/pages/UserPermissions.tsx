import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  FileText,
  Loader2,
  Pencil,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';

import { useAuthUser, type UserInfo } from '../components/AuthGate';
import { fetchSysUsers, updateSysUser, type SysUser } from '../lib/api';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Switch } from '../components/ui/switch';
import { Badge } from '../components/ui/badge';
import { Checkbox } from '../components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';

// ============================================================
// 人员与权限管理（v18.5 — 权限模块精简）
//
// 两个视角：
//   Tab 1 按人员查看 — 编辑某个员工的权限（模块管理员仅能改自己模块的字段）
//   Tab 2 按功能查看 — 左侧模块树 → 查看/添加/移除拥有该权限的人员
//
// 五个平级模块：
//   合同管理      → 合同查看 / 合同编辑 / 合同管理员
//   知识库管理    → 知识库查看 / 知识库编辑 / 知识库管理员
//   打印分摊管理  → 单项开关 can_access_print
//   发票管理      → 单项开关 can_access_invoice
//   人员角色管理  → 管理员（role === 'sys_admin'）
//
// 模块隔离：
//   合同管理员    → 只见「合同管理」中的查看/编辑
//   知识库管理员  → 只见「知识库管理」中的查看/编辑
//   超级管理员    → 可见全部模块，并可授予打印/发票使用权限与管理员角色
//
// 入口：系统设置 → 人员权限管理
// 权限：super_admin 或 can_admin_contract / can_admin_kb
// 接口：GET /api/sys-users（fetchSysUsers）
//       PUT /api/sys-users/:id（updateSysUser）
// ============================================================

const ROLE_OPTIONS: { value: SysUser['role']; label: string }[] = [
  { value: 'super_admin', label: '超级管理员' },
  { value: 'sys_admin', label: '系统管理员' },
  { value: 'user', label: '普通用户' },
  { value: 'guest', label: '访客' },
];

const ROLE_BADGE_CLASS: Record<SysUser['role'], string> = {
  super_admin: 'border-red-200 bg-red-50 text-red-700',
  sys_admin: 'border-amber-200 bg-amber-50 text-amber-700',
  user: 'border-blue-200 bg-blue-50 text-blue-700',
  guest: 'border-slate-200 bg-slate-100 text-slate-600',
};

const STATUS_OPTIONS: { value: SysUser['status']; label: string }[] = [
  { value: 'active', label: '正常' },
  { value: 'inactive', label: '停用' },
];

// ── 功能键（对应 sys_users 字段；user_admin 对应 role === 'sys_admin'）──
type FeatureKey =
  | 'can_view_contract'
  | 'can_edit_contract'
  | 'can_admin_contract'
  | 'can_view_kb'
  | 'can_edit_kb'
  | 'can_admin_kb'
  | 'can_access_print'
  | 'can_access_invoice'
  | 'can_admin_basic_data'
  | 'user_admin';

interface FeatureDef {
  key: FeatureKey;
  label: string;
  description: string;
  icon: typeof Eye;
}

interface FeatureGroup {
  key: 'contract' | 'kb' | 'print' | 'invoice' | 'basicData' | 'roles';
  label: string;
  icon: typeof Eye;
  features: FeatureDef[];
  /** 无子项的单项模块（打印/发票）：直接作为一级开关渲染 */
  leaf?: boolean;
}

// v18.5: 5 个平级模块
const FEATURE_GROUPS: FeatureGroup[] = [
  {
    key: 'contract',
    label: '合同管理',
    icon: FileText,
    features: [
      {
        key: 'can_view_contract',
        label: '合同查看',
        description: '可查看合同台账与经营大屏',
        icon: Eye,
      },
      {
        key: 'can_edit_contract',
        label: '合同编辑',
        description: '可新增、修改与删除合同数据',
        icon: Pencil,
      },
      {
        key: 'can_admin_contract',
        label: '合同管理员',
        description: '可管理他人的合同查看/编辑授权（仅超级管理员可授予）',
        icon: ShieldCheck,
      },
    ],
  },
  {
    key: 'kb',
    label: '知识库管理',
    icon: BookOpen,
    features: [
      {
        key: 'can_view_kb',
        label: '知识库查看',
        description: '可查看企业知识库内容',
        icon: Eye,
      },
      {
        key: 'can_edit_kb',
        label: '知识库编辑',
        description: '可新增、修改与删除知识库内容',
        icon: Pencil,
      },
      {
        key: 'can_admin_kb',
        label: '知识库管理员',
        description: '可管理他人的知识库查看/编辑授权（仅超级管理员可授予）',
        icon: ShieldCheck,
      },
    ],
  },
  {
    key: 'print',
    label: '打印分摊管理',
    icon: Printer,
    leaf: true,
    features: [
      {
        key: 'can_access_print',
        label: '打印分摊管理',
        description: '允许使用打印分摊功能',
        icon: Printer,
      },
    ],
  },
  {
    key: 'invoice',
    label: '发票管理',
    icon: Receipt,
    leaf: true,
    features: [
      {
        key: 'can_access_invoice',
        label: '发票管理',
        description: '允许使用发票管理功能',
        icon: Receipt,
      },
    ],
  },
  {
    key: 'basicData',
    label: '基础数据管理',
    icon: Database,
    leaf: true,
    features: [
      {
        key: 'can_admin_basic_data',
        label: '修改在职人数',
        description: '可修改工作台系统设置中的在职人数等基础数据（仅超级管理员可授予）',
        icon: Database,
      },
    ],
  },
  {
    key: 'roles',
    label: '人员角色管理',
    icon: Users,
    features: [
      {
        key: 'user_admin',
        label: '管理员',
        description: '系统管理员角色（sys_admin）',
        icon: ShieldCheck,
      },
    ],
  },
];

const ALL_FEATURES = FEATURE_GROUPS.flatMap((g) => g.features);

type UpdatePayload = Partial<
  Pick<
    SysUser,
    | 'role'
    | 'status'
    | 'can_view_contract'
    | 'can_edit_contract'
    | 'can_view_kb'
    | 'can_edit_kb'
    | 'can_access_print'
    | 'can_access_invoice'
    | 'can_admin_contract'
    | 'can_admin_kb'
    | 'can_admin_basic_data'
  >
>;

/**
 * 当前登录人能否「管理」某个功能节点。
 * - 合同管理员：仅合同查看/编辑
 * - 知识库管理员：仅知识库查看/编辑
 * - 打印/发票/模块管理员授予/角色管理：仅超级管理员
 */
function canManageFeature(user: UserInfo | null, key: FeatureKey): boolean {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  switch (key) {
    case 'can_view_contract':
    case 'can_edit_contract':
      return user.can_admin_contract === true;
    case 'can_view_kb':
    case 'can_edit_kb':
      return user.can_admin_kb === true;
    case 'can_admin_contract':
    case 'can_admin_kb':
    case 'can_access_print':
    case 'can_access_invoice':
    case 'can_admin_basic_data':
    case 'user_admin':
      return false;
  }
}

/** 判断某人是否拥有某功能权限 */
function hasFeature(user: SysUser, key: FeatureKey): boolean {
  if (key === 'user_admin') return user.role === 'sys_admin';
  if (key === 'can_view_contract') return !!user.can_view_contract;
  if (key === 'can_edit_contract') return !!user.can_edit_contract;
  if (key === 'can_admin_contract') return !!user.can_admin_contract;
  if (key === 'can_view_kb') return !!user.can_view_kb;
  if (key === 'can_edit_kb') return !!user.can_edit_kb;
  if (key === 'can_admin_kb') return !!user.can_admin_kb;
  if (key === 'can_access_print') return !!user.can_access_print;
  if (key === 'can_admin_basic_data') return !!user.can_admin_basic_data;
  return !!user.can_access_invoice;
}

/**
 * 添加弹窗中是否应禁用勾选。
 * user_admin 特殊：super_admin 已拥有更高权限，不能通过“添加”把其降级为 sys_admin。
 */
function isGrantLocked(user: SysUser, key: FeatureKey): boolean {
  if (key === 'user_admin') {
    return user.role === 'sys_admin' || user.role === 'super_admin';
  }
  return hasFeature(user, key);
}

/** 构建「开通权限」请求体 */
function buildGrantPayload(key: FeatureKey, user: SysUser): UpdatePayload {
  if (key === 'user_admin') {
    // 不应把超管降级为 sys_admin（正常 UI 已禁用该勾选，这里再做兜底）
    return user.role === 'super_admin' ? {} : { role: 'sys_admin' };
  }
  if (key === 'can_view_contract') return { can_view_contract: true };
  if (key === 'can_edit_contract') return { can_edit_contract: true };
  if (key === 'can_admin_contract') return { can_admin_contract: true };
  if (key === 'can_view_kb') return { can_view_kb: true };
  if (key === 'can_edit_kb') return { can_edit_kb: true };
  if (key === 'can_admin_kb') return { can_admin_kb: true };
  if (key === 'can_access_print') return { can_access_print: true };
  if (key === 'can_admin_basic_data') return { can_admin_basic_data: true };
  return { can_access_invoice: true };
}

/** 构建「移除权限」请求体（角色管理降为普通用户） */
function buildRevokePayload(key: FeatureKey): UpdatePayload {
  if (key === 'user_admin') return { role: 'user' };
  if (key === 'can_view_contract') return { can_view_contract: false };
  if (key === 'can_edit_contract') return { can_edit_contract: false };
  if (key === 'can_admin_contract') return { can_admin_contract: false };
  if (key === 'can_view_kb') return { can_view_kb: false };
  if (key === 'can_edit_kb') return { can_edit_kb: false };
  if (key === 'can_admin_kb') return { can_admin_kb: false };
  if (key === 'can_access_print') return { can_access_print: false };
  if (key === 'can_admin_basic_data') return { can_admin_basic_data: false };
  return { can_access_invoice: false };
}

function roleLabel(role: SysUser['role']): string {
  return ROLE_OPTIONS.find((o) => o.value === role)?.label || role;
}

function statusLabel(status: SysUser['status']): string {
  return STATUS_OPTIONS.find((o) => o.value === status)?.label || status;
}

interface EditForm {
  role: SysUser['role'];
  status: SysUser['status'];
  can_view_contract: boolean;
  can_edit_contract: boolean;
  can_view_kb: boolean;
  can_edit_kb: boolean;
  can_access_print: boolean;
  can_access_invoice: boolean;
  can_admin_contract: boolean;
  can_admin_kb: boolean;
  can_admin_basic_data: boolean;
}

type TabKey = 'byUser' | 'byFeature';

/** Tab 1 保存时按当前登录人的权限裁剪字段，防止越权提交 */
function buildTab1Payload(
  form: EditForm,
  isSuperAdmin: boolean,
  currentUser: UserInfo | null
): UpdatePayload {
  if (isSuperAdmin) {
    return {
      role: form.role,
      status: form.status,
      can_view_contract: form.can_view_contract,
      can_edit_contract: form.can_edit_contract,
      can_view_kb: form.can_view_kb,
      can_edit_kb: form.can_edit_kb,
      can_access_print: form.can_access_print,
      can_access_invoice: form.can_access_invoice,
      can_admin_contract: form.can_admin_contract,
      can_admin_kb: form.can_admin_kb,
      can_admin_basic_data: form.can_admin_basic_data,
    };
  }

  const payload: UpdatePayload = {};
  if (currentUser?.can_admin_contract) {
    payload.can_view_contract = form.can_view_contract;
    payload.can_edit_contract = form.can_edit_contract;
  }
  if (currentUser?.can_admin_kb) {
    payload.can_view_kb = form.can_view_kb;
    payload.can_edit_kb = form.can_edit_kb;
  }
  return payload;
}

export default function UserPermissions() {
  const currentUser = useAuthUser();
  const isSuperAdmin = currentUser?.role === 'super_admin';

  // 页面权限：超级管理员、合同模块管理员或知识库模块管理员
  const canAccess =
    isSuperAdmin ||
    currentUser?.can_admin_contract === true ||
    currentUser?.can_admin_kb === true;

  // v18.5.1: 「按人员查看」包含全公司花名册与角色状态，仅超级管理员可见。
  // 模块管理员只能进入「按功能查看」，且不显示 Tab 外壳。
  const showPeopleTab = isSuperAdmin;

  const [tab, setTab] = useState<TabKey>(showPeopleTab ? 'byUser' : 'byFeature');

  // ── Tab 1：按人员查看 ──
  const [keyword, setKeyword] = useState('');
  const [users, setUsers] = useState<SysUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editing, setEditing] = useState<SysUser | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);

  const requestSeq = useRef(0);

  const loadUsers = useCallback(async (kw: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchSysUsers(kw);
      if (seq !== requestSeq.current) return;
      setUsers(data);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setLoadError(err instanceof Error ? err.message : '获取人员列表失败');
      setUsers([]);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  // 搜索防抖（含首次加载）— 模块管理员不加载花名册
  useEffect(() => {
    if (!canAccess || !showPeopleTab) return;
    const timer = setTimeout(() => {
      loadUsers(keyword);
    }, 350);
    return () => clearTimeout(timer);
  }, [keyword, canAccess, showPeopleTab, loadUsers]);

  // 模块管理员强制停留在「按功能查看」
  useEffect(() => {
    if (!showPeopleTab && tab !== 'byFeature') {
      setTab('byFeature');
    }
  }, [showPeopleTab, tab]);

  // ── Tab 2：按功能查看 ──
  const [selectedFeature, setSelectedFeature] =
    useState<FeatureKey>('can_view_contract');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    contract: true,
    kb: true,
    roles: true,
  });

  const [featureUsers, setFeatureUsers] = useState<SysUser[]>([]);
  const [featureLoading, setFeatureLoading] = useState(false);
  const [featureError, setFeatureError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);

  const featureSeq = useRef(0);

  const loadFeatureUsers = useCallback(async () => {
    const seq = ++featureSeq.current;
    setFeatureLoading(true);
    setFeatureError(null);
    try {
      const data = await fetchSysUsers();
      if (seq !== featureSeq.current) return;
      setFeatureUsers(data);
    } catch (err) {
      if (seq !== featureSeq.current) return;
      setFeatureError(err instanceof Error ? err.message : '获取人员列表失败');
      setFeatureUsers([]);
    } finally {
      if (seq === featureSeq.current) setFeatureLoading(false);
    }
  }, []);

  // 切到功能视角时加载全量人员
  useEffect(() => {
    if (!canAccess || tab !== 'byFeature') return;
    loadFeatureUsers();
  }, [canAccess, tab, loadFeatureUsers]);

  // ── 模块级隔离：只展示当前用户有权管理的功能节点 ──
  const visibleGroups = FEATURE_GROUPS.map((group) => ({
    ...group,
    features: group.features.filter((f) => canManageFeature(currentUser, f.key)),
  })).filter((group) => group.features.length > 0);

  const visibleFeatureKeys = visibleGroups.flatMap((g) =>
    g.features.map((f) => f.key)
  );

  // 当前选中项若不在可管理范围，自动回退到第一个可见功能
  const effectiveFeatureKey: FeatureKey = visibleFeatureKeys.includes(selectedFeature)
    ? selectedFeature
    : visibleFeatureKeys[0] || selectedFeature;

  const currentFeature =
    ALL_FEATURES.find((f) => f.key === effectiveFeatureKey) || ALL_FEATURES[0];

  const visibleKeySignature = visibleFeatureKeys.join('|');

  useEffect(() => {
    if (!canAccess) return;
    const keys = visibleKeySignature
      ? (visibleKeySignature.split('|') as FeatureKey[])
      : [];
    if (keys.length > 0 && !keys.includes(selectedFeature)) {
      setSelectedFeature(keys[0]);
    }
  }, [canAccess, visibleKeySignature, selectedFeature]);

  // ── 添加人员弹窗 ──
  const [addOpen, setAddOpen] = useState(false);
  const [addKeyword, setAddKeyword] = useState('');
  const [addUsers, setAddUsers] = useState<SysUser[]>([]);
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [adding, setAdding] = useState(false);

  const addSeq = useRef(0);

  const loadAddUsers = useCallback(async (kw: string) => {
    const seq = ++addSeq.current;
    setAddLoading(true);
    setAddError(null);
    try {
      const data = await fetchSysUsers(kw);
      if (seq !== addSeq.current) return;
      setAddUsers(data);
    } catch (err) {
      if (seq !== addSeq.current) return;
      setAddError(err instanceof Error ? err.message : '获取人员列表失败');
      setAddUsers([]);
    } finally {
      if (seq === addSeq.current) setAddLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!addOpen) return;
    const timer = setTimeout(() => {
      loadAddUsers(addKeyword);
    }, 300);
    return () => clearTimeout(timer);
  }, [addOpen, addKeyword, loadAddUsers]);

  const featureMembers = featureUsers.filter((u) =>
    hasFeature(u, effectiveFeatureKey)
  );

  const featureCount = (key: FeatureKey) =>
    featureUsers.filter((u) => hasFeature(u, key)).length;

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openAddDialog = () => {
    setAddKeyword('');
    setSelectedIds([]);
    setAddError(null);
    setAddOpen(true);
  };

  const toggleSelected = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAddSelected = async () => {
    if (selectedIds.length === 0 || adding) return;
    setAdding(true);
    try {
      for (const id of selectedIds) {
        const target =
          addUsers.find((u) => u.id === id) ||
          featureUsers.find((u) => u.id === id);
        if (!target) continue;
        await updateSysUser(id, buildGrantPayload(effectiveFeatureKey, target));
      }
      toast.success(
        `已为 ${selectedIds.length} 人开启「${currentFeature.label}」权限`
      );
      setAddOpen(false);
      setSelectedIds([]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '添加失败，请稍后重试');
    } finally {
      setAdding(false);
      await loadFeatureUsers();
      // 模块管理员无需刷新花名册（Tab 1 已对其隐藏）
      if (showPeopleTab) await loadUsers(keyword);
    }
  };

  const handleRevoke = async (member: SysUser) => {
    if (revokingId !== null) return;
    setRevokingId(member.id);
    try {
      await updateSysUser(member.id, buildRevokePayload(effectiveFeatureKey));
      toast.success(`已移除 ${member.name} 的「${currentFeature.label}」权限`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移除失败，请稍后重试');
    } finally {
      setRevokingId(null);
      await loadFeatureUsers();
      if (showPeopleTab) await loadUsers(keyword);
    }
  };

  // ── Tab 1：编辑权限弹窗 ──
  const canEditContractPerms =
    isSuperAdmin || currentUser?.can_admin_contract === true;
  const canEditKbPerms = isSuperAdmin || currentUser?.can_admin_kb === true;

  const openEdit = (user: SysUser) => {
    setEditing(user);
    setForm({
      role: user.role,
      status: user.status,
      can_view_contract: !!user.can_view_contract,
      can_edit_contract: !!user.can_edit_contract,
      can_view_kb: !!user.can_view_kb,
      can_edit_kb: !!user.can_edit_kb,
      can_access_print: !!user.can_access_print,
      can_access_invoice: !!user.can_access_invoice,
      can_admin_contract: !!user.can_admin_contract,
      can_admin_kb: !!user.can_admin_kb,
      can_admin_basic_data: !!user.can_admin_basic_data,
    });
  };

  const closeEdit = () => {
    if (saving) return;
    setEditing(null);
    setForm(null);
  };

  const setFormFlag = (
    field: Exclude<keyof EditForm, 'role' | 'status'>,
    value: boolean
  ) => {
    setForm((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleSave = async () => {
    if (!editing || !form || saving) return;
    setSaving(true);
    try {
      // 模块管理员：只提交自己模块的字段，绝不提交 role/status
      const payload = buildTab1Payload(form, isSuperAdmin, currentUser);
      await updateSysUser(editing.id, payload);
      toast.success('权限已更新');
      setEditing(null);
      setForm(null);
      if (showPeopleTab) await loadUsers(keyword);
      if (featureUsers.length > 0) loadFeatureUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  // ── 无权限 ──
  if (!canAccess) {
    return (
      <div className="p-6">
        <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-10 text-center">
          <ShieldAlert className="size-12 mx-auto mb-4 text-slate-300" />
          <h2 className="text-lg font-bold text-slate-800 mb-2">无权访问此页面</h2>
          <p className="text-slate-500 text-sm">
            仅超级管理员或模块管理员可进入人员与权限管理。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* ── 标题 ── */}
        <div>
          <h1 className="text-xl font-bold text-slate-800">
            {showPeopleTab ? '人员权限管理' : '功能权限管理'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {showPeopleTab
              ? '按模块管理员工权限；模块管理员仅能操作自己模块内的权限。'
              : '仅展示你有权管理的功能模块，不提供全员花名册。'}
          </p>
        </div>

        <Tabs
          value={tab}
          onValueChange={(value) => {
            // 模块管理员绝不能进入「按人员查看」
            if (!showPeopleTab && value === 'byUser') return;
            setTab(value as TabKey);
          }}
        >
          {/* v18.5.1: 非超级管理员完全隐藏 Tab 外壳，只展示功能权限面板 */}
          {showPeopleTab && (
            <TabsList className="bg-slate-200/70">
              <TabsTrigger value="byUser">按人员查看</TabsTrigger>
              <TabsTrigger value="byFeature">按功能查看</TabsTrigger>
            </TabsList>
          )}

          {/* ══════════════════════════════════════════════ */}
          {/* Tab 1：按人员查看（仅超级管理员可见） */}
          {/* ══════════════════════════════════════════════ */}
          {showPeopleTab && (
            <TabsContent value="byUser" className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
                <Input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadUsers(keyword);
                  }}
                  placeholder="搜索姓名或部门…"
                  className="pl-9 bg-white"
                />
              </div>
              <Button
                variant="outline"
                onClick={() => loadUsers(keyword)}
                disabled={loading}
                className="bg-white"
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <RefreshCw className="size-4" />
                )}
                刷新
              </Button>
              <span className="text-sm text-slate-400 ml-auto">
                共 {users.length} 人
              </span>
            </div>

            {loadError && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-sm text-red-600">
                <span>{loadError}</span>
                <button
                  onClick={() => loadUsers(keyword)}
                  className="shrink-0 underline underline-offset-2 hover:text-red-700"
                >
                  重试
                </button>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/80">
                    <TableHead className="whitespace-nowrap px-3">姓名</TableHead>
                    <TableHead className="whitespace-nowrap px-3">部门</TableHead>
                    <TableHead className="whitespace-nowrap px-3">职务</TableHead>
                    <TableHead className="whitespace-nowrap px-3">角色</TableHead>
                    <TableHead className="whitespace-nowrap px-3">状态</TableHead>
                    <TableHead className="whitespace-nowrap px-3">合同查看</TableHead>
                    <TableHead className="whitespace-nowrap px-3">合同编辑</TableHead>
                    <TableHead className="whitespace-nowrap px-3 text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading && users.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="h-32 text-center text-slate-400">
                        <Loader2 className="size-5 animate-spin mx-auto mb-2" />
                        正在加载人员列表…
                      </TableCell>
                    </TableRow>
                  )}

                  {!loading && users.length === 0 && !loadError && (
                    <TableRow>
                      <TableCell colSpan={8} className="h-32 text-center text-slate-400">
                        没有找到匹配的人员
                      </TableCell>
                    </TableRow>
                  )}

                  {users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell
                        className="px-3 py-3 font-medium text-slate-800 max-w-[140px] truncate"
                        title={user.name || undefined}
                      >
                        {user.name || '—'}
                      </TableCell>
                      <TableCell
                        className="px-3 py-3 text-slate-600 max-w-[200px] truncate"
                        title={user.department || undefined}
                      >
                        {user.department || '—'}
                      </TableCell>
                      <TableCell
                        className="px-3 py-3 text-slate-600 max-w-[160px] truncate"
                        title={user.position || undefined}
                      >
                        {user.position || '—'}
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className={ROLE_BADGE_CLASS[user.role] || ROLE_BADGE_CLASS.guest}
                        >
                          {roleLabel(user.role)}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-nowrap">
                        <Badge
                          variant="outline"
                          className={
                            user.status === 'active'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-200 bg-slate-100 text-slate-500'
                          }
                        >
                          {statusLabel(user.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-nowrap">
                        <PermissionFlag enabled={!!user.can_view_contract} />
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-nowrap">
                        <PermissionFlag enabled={!!user.can_edit_contract} />
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-nowrap text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(user)}
                          className="h-8"
                        >
                          编辑权限
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            </TabsContent>
          )}

          {/* ══════════════════════════════════════════════ */}
          {/* Tab 2：按功能查看（模块树） */}
          {/* ══════════════════════════════════════════════ */}
          <TabsContent value="byFeature" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-[260px,1fr]">
              {/* ── 左侧：模块树 ── */}
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-2 h-fit">
                <p className="px-3 py-2 text-xs font-semibold text-slate-400 uppercase tracking-wide">
                  权限模块
                </p>
                <div className="space-y-1">
                  {visibleGroups.map((group) => {
                    const GroupIcon = group.icon;

                    // 单项模块（打印分摊/发票）：直接作为一级开关
                    if (group.leaf) {
                      const feature = group.features[0];
                      if (!feature) return null;
                      const isActive = effectiveFeatureKey === feature.key;
                      return (
                        <button
                          key={group.key}
                          onClick={() => {
                            setSelectedFeature(feature.key);
                            setSelectedIds([]);
                          }}
                          className={`
                            w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors
                            ${isActive
                              ? 'bg-slate-100 text-slate-900'
                              : 'text-slate-700 hover:bg-slate-50'
                            }
                          `}
                        >
                          <GroupIcon className="size-4 text-slate-500" />
                          <span className="flex-1 text-left">{group.label}</span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600">
                            {featureCount(feature.key)}
                          </span>
                        </button>
                      );
                    }

                    const expanded = expandedGroups[group.key] !== false;
                    return (
                      <div key={group.key}>
                        <button
                          onClick={() => toggleGroup(group.key)}
                          className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                          {expanded ? (
                            <ChevronDown className="size-4 text-slate-400" />
                          ) : (
                            <ChevronRight className="size-4 text-slate-400" />
                          )}
                          <GroupIcon className="size-4 text-slate-500" />
                          <span className="flex-1 text-left">{group.label}</span>
                        </button>

                        {expanded && (
                          <div className="ml-4 mt-0.5 space-y-0.5 border-l border-slate-100 pl-2">
                            {group.features.map((feature) => {
                              const isActive = effectiveFeatureKey === feature.key;
                              const FeatureIcon = feature.icon;
                              return (
                                <button
                                  key={feature.key}
                                  onClick={() => {
                                    setSelectedFeature(feature.key);
                                    setSelectedIds([]);
                                  }}
                                  className={`
                                    w-full text-left rounded-lg px-2.5 py-2 transition-colors
                                    ${isActive
                                      ? 'bg-slate-100 text-slate-900'
                                      : 'text-slate-600 hover:bg-slate-50'
                                    }
                                  `}
                                >
                                  <div className="flex items-center gap-2">
                                    <FeatureIcon
                                      size={15}
                                      className={isActive ? 'text-slate-800' : 'text-slate-400'}
                                    />
                                    <span className="flex-1 text-sm">
                                      {feature.label}
                                    </span>
                                    <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600">
                                      {featureCount(feature.key)}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ── 右侧：拥有该权限的人员 ── */}
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold text-slate-800">
                      {currentFeature.label}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      共 {featureMembers.length} 人拥有该权限 · {currentFeature.description}
                    </p>
                  </div>
                  <Button size="sm" onClick={openAddDialog}>
                    <UserPlus className="size-4" />
                    添加人员
                  </Button>
                </div>

                {featureError && (
                  <div className="flex items-center justify-between gap-3 m-4 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-sm text-red-600">
                    <span>{featureError}</span>
                    <button
                      onClick={loadFeatureUsers}
                      className="shrink-0 underline underline-offset-2 hover:text-red-700"
                    >
                      重试
                    </button>
                  </div>
                )}

                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50/80">
                      <TableHead className="whitespace-nowrap px-4">姓名</TableHead>
                      <TableHead className="whitespace-nowrap px-4">部门</TableHead>
                      <TableHead className="whitespace-nowrap px-4 text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {featureLoading && featureMembers.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={3} className="h-32 text-center text-slate-400">
                          <Loader2 className="size-5 animate-spin mx-auto mb-2" />
                          正在加载人员列表…
                        </TableCell>
                      </TableRow>
                    )}

                    {!featureLoading && featureMembers.length === 0 && !featureError && (
                      <TableRow>
                        <TableCell colSpan={3} className="h-32 text-center text-slate-400">
                          当前没有人员拥有「{currentFeature.label}」权限
                        </TableCell>
                      </TableRow>
                    )}

                    {featureMembers.map((member) => {
                      const isSelf = member.id === currentUser?.id;
                      // 防止模块管理员/超级管理员把自己负责的管理权限移除而导致自我锁死
                      const selfLocked =
                        isSelf &&
                        (effectiveFeatureKey === 'user_admin' ||
                          effectiveFeatureKey.startsWith('can_admin_'));
                      return (
                        <TableRow key={member.id}>
                          <TableCell className="px-4 py-3 font-medium text-slate-800 max-w-[200px] truncate">
                            <span className="inline-flex items-center gap-2">
                              {member.name || '—'}
                              {isSelf && (
                                <Badge
                                  variant="outline"
                                  className="border-slate-200 bg-slate-50 text-slate-500"
                                >
                                  当前账号
                                </Badge>
                              )}
                            </span>
                          </TableCell>
                          <TableCell className="px-4 py-3 text-slate-600 max-w-[240px] truncate">
                            {member.department || '—'}
                          </TableCell>
                          <TableCell className="px-4 py-3 whitespace-nowrap text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleRevoke(member)}
                              disabled={revokingId === member.id || selfLocked}
                              title={
                                selfLocked
                                  ? '不能移除自己的管理权限'
                                  : `移除 ${member.name} 的该权限`
                              }
                              className="h-8 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                            >
                              {revokingId === member.id && (
                                <Loader2 className="size-3.5 animate-spin" />
                              )}
                              移除
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* ══════════════════════════════════════════════ */}
      {/* Tab 1：编辑权限弹窗 */}
      {/* ══════════════════════════════════════════════ */}
      <Dialog open={!!editing} onOpenChange={(open) => { if (!open) closeEdit(); }}>
        <DialogContent className="max-w-md grid-cols-1">
          <DialogHeader>
            <DialogTitle>编辑权限</DialogTitle>
            <DialogDescription>
              {editing
                ? `正在修改 ${editing.name}${editing.department ? `（${editing.department}）` : ''} 的权限`
                : '修改员工权限'}
            </DialogDescription>
          </DialogHeader>

          {form && (
            <div className="space-y-5 py-1">
              {/* 角色 / 状态：仅超级管理员可改，模块管理员完全不可见 */}
              {isSuperAdmin && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="user-role">角色</Label>
                    <Select
                      value={form.role}
                      onValueChange={(value) =>
                        setForm((prev) =>
                          prev ? { ...prev, role: value as SysUser['role'] } : prev
                        )
                      }
                    >
                      <SelectTrigger id="user-role" className="w-full">
                        <SelectValue placeholder="选择角色" />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="user-status">状态</Label>
                    <Select
                      value={form.status}
                      onValueChange={(value) =>
                        setForm((prev) =>
                          prev ? { ...prev, status: value as SysUser['status'] } : prev
                        )
                      }
                    >
                      <SelectTrigger id="user-status" className="w-full">
                        <SelectValue placeholder="选择状态" />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}

              {/* 合同查看 / 编辑：合同模块管理员或超级管理员可改 */}
              {canEditContractPerms && (
                <div className="space-y-3">
                  <SwitchRow
                    id="can-view-contract"
                    label="合同查看"
                    hint="允许查看合同台账与大屏数据"
                    checked={form.can_view_contract}
                    onCheckedChange={(v) => setFormFlag('can_view_contract', v)}
                  />
                  <SwitchRow
                    id="can-edit-contract"
                    label="合同编辑"
                    hint="允许新增、修改与删除合同数据"
                    checked={form.can_edit_contract}
                    onCheckedChange={(v) => setFormFlag('can_edit_contract', v)}
                  />
                </div>
              )}

              {/* 知识库查看 / 编辑：知识库管理员或超级管理员可改 */}
              {canEditKbPerms && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                    知识库权限
                  </p>
                  <SwitchRow
                    id="can-view-kb"
                    label="知识库查看"
                    hint="允许查看企业知识库内容"
                    checked={form.can_view_kb}
                    onCheckedChange={(v) => setFormFlag('can_view_kb', v)}
                  />
                  <SwitchRow
                    id="can-edit-kb"
                    label="知识库编辑"
                    hint="允许新增、修改与删除知识库内容"
                    checked={form.can_edit_kb}
                    onCheckedChange={(v) => setFormFlag('can_edit_kb', v)}
                  />
                </div>
              )}

              {/* 打印 / 发票使用权限：没有模块管理员概念，仅超级管理员可赋权 */}
              {isSuperAdmin && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                    业务使用权限
                  </p>
                  <SwitchRow
                    id="can-access-print"
                    label="打印分摊管理"
                    hint="允许使用打印分摊功能"
                    checked={form.can_access_print}
                    onCheckedChange={(v) => setFormFlag('can_access_print', v)}
                  />
                  <SwitchRow
                    id="can-access-invoice"
                    label="发票管理"
                    hint="允许使用发票管理功能"
                    checked={form.can_access_invoice}
                    onCheckedChange={(v) => setFormFlag('can_access_invoice', v)}
                  />
                </div>
              )}

              {/* 模块管理员标记：仅超级管理员可授予/撤销 */}
              {isSuperAdmin && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                    模块管理员
                  </p>
                  <SwitchRow
                    id="can-admin-contract"
                    label="合同管理员"
                    hint="可管理他人的合同查看/编辑授权"
                    checked={form.can_admin_contract}
                    onCheckedChange={(v) => setFormFlag('can_admin_contract', v)}
                  />
                  <SwitchRow
                    id="can-admin-kb"
                    label="知识库管理员"
                    hint="可管理他人的知识库查看/编辑授权"
                    checked={form.can_admin_kb}
                    onCheckedChange={(v) => setFormFlag('can_admin_kb', v)}
                  />
                </div>
              )}

              {/* v18.8 基础数据管理：仅超级管理员可授予 HR / 行政 */}
              {isSuperAdmin && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                    基础数据管理
                  </p>
                  <SwitchRow
                    id="can-admin-basic-data"
                    label="修改在职人数"
                    hint="允许进入系统设置 → 基础数据配置，修改在职人数"
                    checked={form.can_admin_basic_data}
                    onCheckedChange={(v) => setFormFlag('can_admin_basic_data', v)}
                  />
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closeEdit} disabled={saving}>
              取消
            </Button>
            <Button onClick={handleSave} disabled={saving || !form}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {saving ? '保存中…' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════ */}
      {/* Tab 2：添加人员弹窗（已拥有者置灰禁用） */}
      {/* ══════════════════════════════════════════════ */}
      <Dialog open={addOpen} onOpenChange={(open) => { if (!open && !adding) setAddOpen(false); }}>
        <DialogContent className="max-w-lg grid-cols-1">
          <DialogHeader>
            <DialogTitle>添加人员 — {currentFeature.label}</DialogTitle>
            <DialogDescription>
              搜索并勾选需要开通「{currentFeature.label}」权限的人员；已拥有该权限的人员不可重复选择。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
              <Input
                value={addKeyword}
                onChange={(e) => setAddKeyword(e.target.value)}
                placeholder="搜索姓名或部门…"
                className="pl-9"
                disabled={adding}
              />
            </div>

            {addError && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-xs text-red-600">
                <span>{addError}</span>
                <button
                  onClick={() => loadAddUsers(addKeyword)}
                  className="shrink-0 underline underline-offset-2"
                >
                  重试
                </button>
              </div>
            )}

            <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              {addLoading && addUsers.length === 0 && (
                <div className="h-32 flex flex-col items-center justify-center text-sm text-slate-400">
                  <Loader2 className="size-5 animate-spin mb-2" />
                  正在加载人员列表…
                </div>
              )}

              {!addLoading && addUsers.length === 0 && !addError && (
                <div className="h-32 flex items-center justify-center text-sm text-slate-400">
                  没有找到匹配的人员
                </div>
              )}

              {addUsers.map((user) => {
                // user_admin：sys_admin 与 super_admin 均视为“已拥有”（避免把超管降级）
                const owned = isGrantLocked(user, effectiveFeatureKey);
                const checked = !owned && selectedIds.includes(user.id);
                return (
                  <label
                    key={user.id}
                    className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${
                      owned
                        ? 'opacity-60 cursor-not-allowed bg-slate-50/50'
                        : 'cursor-pointer hover:bg-slate-50'
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      disabled={owned || adding}
                      onCheckedChange={() => {
                        if (!owned) toggleSelected(user.id);
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-800 truncate">
                        {user.name || '—'}
                      </p>
                      <p className="text-xs text-slate-400 truncate">
                        {user.department || '—'}
                      </p>
                    </div>
                    {owned ? (
                      <Badge
                        variant="outline"
                        className="border-slate-200 bg-slate-100 text-slate-400"
                      >
                        已拥有
                      </Badge>
                    ) : (
                      (user.role === 'super_admin' || user.role === 'sys_admin') && (
                        <Badge
                          variant="outline"
                          className={ROLE_BADGE_CLASS[user.role]}
                        >
                          {roleLabel(user.role)}
                        </Badge>
                      )
                    )}
                  </label>
                );
              })}
            </div>

            <p className="text-xs text-slate-400">
              已选择 {selectedIds.length} 人
            </p>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setAddOpen(false)}
              disabled={adding}
            >
              取消
            </Button>
            <Button
              onClick={handleAddSelected}
              disabled={adding || selectedIds.length === 0}
            >
              {adding && <Loader2 className="size-4 animate-spin" />}
              {adding ? '添加中…' : `添加所选${selectedIds.length ? `（${selectedIds.length}）` : ''}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 权限开关行 */
function SwitchRow({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
      <div className="space-y-0.5">
        <Label htmlFor={id} className="cursor-pointer">
          {label}
        </Label>
        <p className="text-xs text-slate-400">{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

/** 合同权限展示（只读） */
function PermissionFlag({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <span className="inline-flex items-center gap-1.5 text-emerald-600">
      <span className="size-1.5 rounded-full bg-emerald-500" />
      已开启
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-slate-400">
      <span className="size-1.5 rounded-full bg-slate-300" />
      未开启
    </span>
  );
}
