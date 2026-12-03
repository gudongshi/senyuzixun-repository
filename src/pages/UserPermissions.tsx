import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Eye,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';

import { useAuthUser } from '../components/AuthGate';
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
// 人员与权限管理（v18.2）
//
// 两个视角：
//   Tab 1 按人员查看 — 搜索员工 → 编辑其角色/状态/合同权限
//   Tab 2 按功能查看 — 选择功能 → 查看/添加/移除拥有该权限的人员
//
// 入口：系统设置 → 人员权限管理
// 权限：仅 super_admin / sys_admin 可查看和进入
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

// ── 功能视角：前端写死的核心功能项 ──
type FeatureKey = 'can_view_contract' | 'can_edit_contract' | 'user_admin';

interface FeatureDef {
  key: FeatureKey;
  label: string;
  description: string;
  icon: typeof Eye;
}

const FEATURES: FeatureDef[] = [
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
    key: 'user_admin',
    label: '人员权限管理',
    description: '可进入系统设置管理员工权限',
    icon: ShieldCheck,
  },
];

type UpdatePayload = Partial<
  Pick<SysUser, 'role' | 'status' | 'can_view_contract' | 'can_edit_contract'>
>;

/** 判断某人是否拥有某功能权限 */
function hasFeature(user: SysUser, key: FeatureKey): boolean {
  if (key === 'user_admin') {
    return user.role === 'super_admin' || user.role === 'sys_admin';
  }
  if (key === 'can_view_contract') return !!user.can_view_contract;
  return !!user.can_edit_contract;
}

/** 构建「开通权限」请求体 */
function buildGrantPayload(key: FeatureKey, user: SysUser): UpdatePayload {
  if (key === 'user_admin') {
    // 已是超级管理员则保持，否则授予系统管理员（最小权限）
    return { role: user.role === 'super_admin' ? 'super_admin' : 'sys_admin' };
  }
  if (key === 'can_view_contract') return { can_view_contract: true };
  return { can_edit_contract: true };
}

/** 构建「移除权限」请求体 */
function buildRevokePayload(key: FeatureKey): UpdatePayload {
  if (key === 'user_admin') return { role: 'user' };
  if (key === 'can_view_contract') return { can_view_contract: false };
  return { can_edit_contract: false };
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
}

type TabKey = 'byUser' | 'byFeature';

export default function UserPermissions() {
  const currentUser = useAuthUser();

  // 权限门：仅超级管理员 / 系统管理员可进入
  const canAccess =
    currentUser?.role === 'super_admin' || currentUser?.role === 'sys_admin';

  const [tab, setTab] = useState<TabKey>('byUser');

  // ── Tab 1：按人员查看 ──
  const [keyword, setKeyword] = useState('');
  const [users, setUsers] = useState<SysUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editing, setEditing] = useState<SysUser | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);

  // 防止旧请求覆盖新请求的结果（搜索时快速输入）
  const requestSeq = useRef(0);

  const loadUsers = useCallback(async (kw: string) => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchSysUsers(kw);
      if (seq !== requestSeq.current) return; // 已被更新的请求取代
      setUsers(data);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setLoadError(err instanceof Error ? err.message : '获取人员列表失败');
      setUsers([]);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  // 搜索防抖（含首次加载）
  useEffect(() => {
    if (!canAccess) return;
    const timer = setTimeout(() => {
      loadUsers(keyword);
    }, 350);
    return () => clearTimeout(timer);
  }, [keyword, canAccess, loadUsers]);

  // ── Tab 2：按功能查看 ──
  const [selectedFeature, setSelectedFeature] = useState<FeatureKey>('can_view_contract');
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

  // 切到功能视角时加载全量人员（仅首次进入/手动刷新）
  useEffect(() => {
    if (!canAccess || tab !== 'byFeature') return;
    loadFeatureUsers();
  }, [canAccess, tab, loadFeatureUsers]);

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

  // 弹窗打开/搜索时加载可选人员
  useEffect(() => {
    if (!addOpen) return;
    const timer = setTimeout(() => {
      loadAddUsers(addKeyword);
    }, 300);
    return () => clearTimeout(timer);
  }, [addOpen, addKeyword, loadAddUsers]);

  const currentFeature =
    FEATURES.find((f) => f.key === selectedFeature) || FEATURES[0];

  const featureMembers = featureUsers.filter((u) => hasFeature(u, selectedFeature));

  // 待添加候选：不具备当前功能权限的人
  const addCandidates = addUsers.filter((u) => !hasFeature(u, selectedFeature));

  const featureCount = (key: FeatureKey) =>
    featureUsers.filter((u) => hasFeature(u, key)).length;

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
          addUsers.find((u) => u.id === id) || featureUsers.find((u) => u.id === id);
        if (!target) continue;
        await updateSysUser(id, buildGrantPayload(selectedFeature, target));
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
      // 无论成功与否都刷新，确保界面与数据库一致（可能部分成功）
      await Promise.all([loadFeatureUsers(), loadUsers(keyword)]);
    }
  };

  const handleRevoke = async (member: SysUser) => {
    if (revokingId !== null) return;
    setRevokingId(member.id);
    try {
      await updateSysUser(member.id, buildRevokePayload(selectedFeature));
      toast.success(`已移除 ${member.name} 的「${currentFeature.label}」权限`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移除失败，请稍后重试');
    } finally {
      setRevokingId(null);
      await Promise.all([loadFeatureUsers(), loadUsers(keyword)]);
    }
  };

  // ── Tab 1：编辑权限弹窗 ──
  const openEdit = (user: SysUser) => {
    setEditing(user);
    setForm({
      role: user.role,
      status: user.status,
      can_view_contract: !!user.can_view_contract,
      can_edit_contract: !!user.can_edit_contract,
    });
  };

  const closeEdit = () => {
    if (saving) return;
    setEditing(null);
    setForm(null);
  };

  const handleSave = async () => {
    if (!editing || !form || saving) return;
    setSaving(true);
    try {
      await updateSysUser(editing.id, form);
      toast.success('权限已更新');
      setEditing(null);
      setForm(null);
      // 保存成功后刷新表格数据
      await loadUsers(keyword);
      // 若功能视角已加载过数据，也同步刷新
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
            仅超级管理员或系统管理员可进入人员与权限管理。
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
          <h1 className="text-xl font-bold text-slate-800">人员权限管理</h1>
          <p className="text-sm text-slate-500 mt-1">
            管理员工的角色、账号状态与合同模块权限。
          </p>
        </div>

        <Tabs value={tab} onValueChange={(value) => setTab(value as TabKey)}>
          <TabsList className="bg-slate-200/70">
            <TabsTrigger value="byUser">按人员查看</TabsTrigger>
            <TabsTrigger value="byFeature">按功能查看</TabsTrigger>
          </TabsList>

          {/* ══════════════════════════════════════════════ */}
          {/* Tab 1：按人员查看 */}
          {/* ══════════════════════════════════════════════ */}
          <TabsContent value="byUser" className="space-y-4">
            {/* ── 工具栏 ── */}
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

            {/* ── 加载失败提示 ── */}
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

            {/* ── 数据表格 ── */}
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

          {/* ══════════════════════════════════════════════ */}
          {/* Tab 2：按功能查看 */}
          {/* ══════════════════════════════════════════════ */}
          <TabsContent value="byFeature" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-[260px,1fr]">
              {/* ── 左侧：功能菜单 ── */}
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-2 h-fit">
                <p className="px-3 py-2 text-xs font-semibold text-slate-400 uppercase tracking-wide">
                  核心功能
                </p>
                <div className="space-y-1">
                  {FEATURES.map((feature) => {
                    const isActive = selectedFeature === feature.key;
                    const Icon = feature.icon;
                    return (
                      <button
                        key={feature.key}
                        onClick={() => {
                          setSelectedFeature(feature.key);
                          setSelectedIds([]);
                        }}
                        className={`
                          w-full text-left rounded-xl px-3 py-2.5 transition-colors
                          ${isActive
                            ? 'bg-slate-100 border-l-2 border-slate-800'
                            : 'hover:bg-slate-50'
                          }
                        `}
                      >
                        <div className="flex items-center gap-2">
                          <Icon
                            size={17}
                            className={isActive ? 'text-slate-800' : 'text-slate-400'}
                          />
                          <span
                            className={`flex-1 text-sm font-medium ${
                              isActive ? 'text-slate-900' : 'text-slate-600'
                            }`}
                          >
                            {feature.label}
                          </span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600">
                            {featureCount(feature.key)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-1 ml-[25px]">
                          {feature.description}
                        </p>
                      </button>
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
                      const selfAdminLocked =
                        selectedFeature === 'user_admin' && member.id === currentUser?.id;
                      return (
                        <TableRow key={member.id}>
                          <TableCell className="px-4 py-3 font-medium text-slate-800 max-w-[200px] truncate">
                            <span className="inline-flex items-center gap-2">
                              {member.name || '—'}
                              {member.id === currentUser?.id && (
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
                              disabled={revokingId === member.id || selfAdminLocked}
                              title={
                                selfAdminLocked
                                  ? '不能移除自己的管理员权限'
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
              {/* 角色 */}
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

              {/* 状态 */}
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

              {/* 合同权限开关 */}
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
                  <div className="space-y-0.5">
                    <Label htmlFor="can-view-contract" className="cursor-pointer">
                      合同查看
                    </Label>
                    <p className="text-xs text-slate-400">允许查看合同台账与大屏数据</p>
                  </div>
                  <Switch
                    id="can-view-contract"
                    checked={form.can_view_contract}
                    onCheckedChange={(checked) =>
                      setForm((prev) =>
                        prev ? { ...prev, can_view_contract: checked } : prev
                      )
                    }
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
                  <div className="space-y-0.5">
                    <Label htmlFor="can-edit-contract" className="cursor-pointer">
                      合同编辑
                    </Label>
                    <p className="text-xs text-slate-400">允许新增、修改与删除合同数据</p>
                  </div>
                  <Switch
                    id="can-edit-contract"
                    checked={form.can_edit_contract}
                    onCheckedChange={(checked) =>
                      setForm((prev) =>
                        prev ? { ...prev, can_edit_contract: checked } : prev
                      )
                    }
                  />
                </div>
              </div>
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
      {/* Tab 2：添加人员弹窗 */}
      {/* ══════════════════════════════════════════════ */}
      <Dialog open={addOpen} onOpenChange={(open) => { if (!open && !adding) setAddOpen(false); }}>
        <DialogContent className="max-w-lg grid-cols-1">
          <DialogHeader>
            <DialogTitle>添加人员 — {currentFeature.label}</DialogTitle>
            <DialogDescription>
              搜索并勾选需要开通「{currentFeature.label}」权限的人员。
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
              {addLoading && addCandidates.length === 0 && (
                <div className="h-32 flex flex-col items-center justify-center text-sm text-slate-400">
                  <Loader2 className="size-5 animate-spin mb-2" />
                  正在加载人员列表…
                </div>
              )}

              {!addLoading && addCandidates.length === 0 && !addError && (
                <div className="h-32 flex items-center justify-center text-sm text-slate-400">
                  没有可添加的人员
                </div>
              )}

              {addCandidates.map((user) => {
                const checked = selectedIds.includes(user.id);
                return (
                  <label
                    key={user.id}
                    className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors ${
                      checked ? 'bg-slate-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleSelected(user.id)}
                      disabled={adding}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-800 truncate">
                        {user.name || '—'}
                      </p>
                      <p className="text-xs text-slate-400 truncate">
                        {user.department || '—'}
                      </p>
                    </div>
                    {(user.role === 'super_admin' || user.role === 'sys_admin') && (
                      <Badge
                        variant="outline"
                        className={ROLE_BADGE_CLASS[user.role]}
                      >
                        {roleLabel(user.role)}
                      </Badge>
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
