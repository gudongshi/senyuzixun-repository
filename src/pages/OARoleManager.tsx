import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Plus, Edit, Trash2, X, Search, Loader2, Users, UserCheck, ChevronLeft,
} from 'lucide-react';
import { useAuthUser } from '../components/AuthGate';
import { useAppNavigation } from '../contexts/AppNavigationContext';
import { matchesPersonKeyword } from '../utils/pinyin';

// ============================================================
// 类型
// ============================================================
interface RoleRow {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  member_count?: number;
  created_at?: string;
}

interface RoleMember {
  id: number;
  user_id: string;
  name: string;
  department?: string;
  position?: string;
  status?: string;
}

interface UserOption {
  id: number;
  name: string;
  department?: string;
  position?: string;
}

interface RoleModalState {
  mode: 'create' | 'edit';
  roleId?: number;
  name: string;
  description: string;
}

const inputClass = 'w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/20 transition-colors';

export default function OARoleManager() {
  const user = useAuthUser();
  const { navigateTo } = useAppNavigation();
  const isAdmin = user?.role === 'super_admin';

  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<number | null>(null);

  // 新建 / 编辑弹窗
  const [modal, setModal] = useState<RoleModalState | null>(null);
  const [saving, setSaving] = useState(false);

  // 成员抽屉
  const [drawerRole, setDrawerRole] = useState<RoleRow | null>(null);
  const [drawerMembers, setDrawerMembers] = useState<RoleMember[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [userKeyword, setUserKeyword] = useState('');
  const [allUsers, setAllUsers] = useState<UserOption[]>([]);
  const [fallbackUsers, setFallbackUsers] = useState<UserOption[] | null>(null);
  const [loadingAllUsers, setLoadingAllUsers] = useState(false);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [addingUserId, setAddingUserId] = useState<string | null>(null);

  const loadRoles = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/oa/approval-roles');
      const json = await resp.json();
      if (resp.ok && json.success) {
        setRoles(json.data || []);
      } else {
        toast.error(json.error || '加载审批角色失败');
        setRoles([]);
      }
    } catch (err: any) {
      toast.error('网络错误: ' + (err.message || '无法连接服务器'));
      setRoles([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const openCreate = () => {
    if (!isAdmin) {
      toast.error('仅超级管理员可管理审批角色');
      return;
    }
    setModal({ mode: 'create', name: '', description: '' });
  };

  const openEdit = (role: RoleRow) => {
    if (!isAdmin) {
      toast.error('仅超级管理员可管理审批角色');
      return;
    }
    setModal({ mode: 'edit', roleId: role.id, name: role.name, description: role.description || '' });
  };

  const saveRole = async () => {
    if (!modal) return;
    const name = modal.name.trim();
    const description = modal.description.trim();
    if (!name) {
      toast.error('请填写角色名称');
      return;
    }
    if (name.length > 50) {
      toast.error('角色名称不能超过 50 个字符');
      return;
    }
    setSaving(true);
    try {
      const original = modal.mode === 'edit' ? roles.find((role) => role.id === modal.roleId) : null;
      const url = modal.mode === 'edit' ? `/api/oa/approval-roles/${modal.roleId}` : '/api/oa/approval-roles';
      const body = modal.mode === 'edit'
        ? { name, description, is_active: original ? original.is_active : true }
        : { name, description };
      const resp = await fetch(url, {
        method: modal.mode === 'edit' ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(modal.mode === 'edit' ? '角色已更新' : '角色已创建');
        setModal(null);
        await loadRoles();
      } else {
        toast.error(json.error || '保存角色失败');
      }
    } catch (err: any) {
      toast.error('保存异常: ' + (err.message || '未知错误'));
    } finally {
      setSaving(false);
    }
  };

  const toggleRole = async (role: RoleRow) => {
    if (!isAdmin || processingId) return;
    setProcessingId(role.id);
    try {
      const resp = await fetch(`/api/oa/approval-roles/${role.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: role.name,
          description: role.description || '',
          is_active: !role.is_active,
        }),
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(role.is_active ? '角色已停用' : '角色已启用');
        await loadRoles();
      } else {
        toast.error(json.error || '切换状态失败');
      }
    } catch (err: any) {
      toast.error('操作异常: ' + (err.message || '未知错误'));
    } finally {
      setProcessingId(null);
    }
  };

  const deleteRole = async (role: RoleRow) => {
    if (!isAdmin || processingId) return;
    if (!window.confirm(`确定删除角色「${role.name}」吗？`)) return;
    setProcessingId(role.id);
    try {
      const resp = await fetch(`/api/oa/approval-roles/${role.id}`, { method: 'DELETE' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success('角色已删除');
        await loadRoles();
      } else {
        toast.error(json.error || '删除角色失败');
      }
    } catch (err: any) {
      toast.error('删除异常: ' + (err.message || '未知错误'));
    } finally {
      setProcessingId(null);
    }
  };

  const loadDrawerMembers = async (roleId: number) => {
    setDrawerLoading(true);
    try {
      const resp = await fetch(`/api/oa/approval-roles/${roleId}`);
      const json = await resp.json();
      if (resp.ok && json.success) {
        setDrawerMembers(json.data?.members || []);
      } else {
        toast.error(json.error || '加载角色成员失败');
      }
    } catch (err: any) {
      toast.error('加载成员异常: ' + (err.message || '未知错误'));
    } finally {
      setDrawerLoading(false);
    }
  };

  // v20.20.1：成员抽屉打开时一次性拉取全量 active 用户，本地拼音过滤
  const loadAllUsers = async () => {
    setLoadingAllUsers(true);
    try {
      const resp = await fetch('/api/oa/users?limit=200');
      const json = await resp.json();
      if (resp.ok && json.success) {
        setAllUsers(json.data || []);
      } else {
        setAllUsers([]);
      }
    } catch {
      setAllUsers([]);
    } finally {
      setLoadingAllUsers(false);
    }
  };

  // 本地无结果时的服务端兜底搜索
  const fallbackSearchUsers = async (keyword: string) => {
    setSearchingUsers(true);
    try {
      const resp = await fetch(`/api/oa/users?keyword=${encodeURIComponent(keyword)}`);
      const json = await resp.json();
      if (resp.ok && json.success) {
        setFallbackUsers(json.data || []);
      } else {
        setFallbackUsers([]);
      }
    } catch {
      setFallbackUsers([]);
    } finally {
      setSearchingUsers(false);
    }
  };

  const handleUserKeywordChange = (value: string) => {
    setUserKeyword(value);
    setFallbackUsers(null);
    const kw = value.trim();
    if (!kw) return;
    const localMatches = allUsers.filter((candidate) => matchesPersonKeyword(candidate, kw));
    if (localMatches.length === 0) {
      void fallbackSearchUsers(kw);
    }
  };

  const openMembersDrawer = async (role: RoleRow) => {
    setDrawerRole(role);
    setDrawerMembers([]);
    setUserKeyword('');
    setAllUsers([]);
    setFallbackUsers(null);
    await Promise.all([loadDrawerMembers(role.id), loadAllUsers()]);
  };

  const addMember = async (candidate: UserOption) => {
    if (!drawerRole || addingUserId) return;
    const uid = String(candidate.id);
    setAddingUserId(uid);
    try {
      const resp = await fetch(`/api/oa/approval-roles/${drawerRole.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid }),
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(`已添加成员：${candidate.name}`);
        await Promise.all([loadDrawerMembers(drawerRole.id), loadRoles()]);
      } else {
        toast.error(json.error || '添加成员失败');
      }
    } catch (err: any) {
      toast.error('添加异常: ' + (err.message || '未知错误'));
    } finally {
      setAddingUserId(null);
    }
  };

  const removeMember = async (member: RoleMember) => {
    if (!drawerRole) return;
    try {
      const resp = await fetch(`/api/oa/approval-roles/${drawerRole.id}/members/${encodeURIComponent(member.user_id)}`, {
        method: 'DELETE',
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success('成员已移除');
        await Promise.all([loadDrawerMembers(drawerRole.id), loadRoles()]);
      } else {
        toast.error(json.error || '移除成员失败');
      }
    } catch (err: any) {
      toast.error('移除异常: ' + (err.message || '未知错误'));
    }
  };

  const memberIdSet = new Set(drawerMembers.map((member) => String(member.user_id)));

  const trimmedUserKeyword = userKeyword.trim();
  const localFilteredUsers = trimmedUserKeyword
    ? allUsers.filter((candidate) => matchesPersonKeyword(candidate, trimmedUserKeyword))
    : allUsers;
  // 本地无命中时展示服务端兜底结果
  const displayedUsers = trimmedUserKeyword && localFilteredUsers.length === 0
    ? (fallbackUsers || [])
    : localFilteredUsers;
  const userListLoading = loadingAllUsers || searchingUsers;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <div className="px-4 md:px-6 py-4 md:py-5 border-b border-slate-200 bg-white">
        <div className="flex items-center gap-3">
          <div className="size-9 rounded-xl bg-indigo-50 flex items-center justify-center">
            <Users size={20} className="text-indigo-600" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">👥 审批角色管理</h1>
            <p className="text-xs text-slate-500 mt-0.5">管理审批流可引用的角色与成员（用于动态审批人解析）</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo('oaFlowDesigner')}
              className="px-3 py-2 rounded-lg text-xs text-slate-600 border border-slate-200 bg-white hover:bg-slate-50"
            >
              返回审批流设计
            </button>
            {isAdmin && (
              <button
                type="button"
                data-testid="oa-role-new"
                onClick={openCreate}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 transition-all flex items-center gap-2 shadow-sm shadow-emerald-200"
              >
                <Plus size={16} />
                新建角色
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="px-4 md:px-6 py-5 max-w-[1100px]">
        {!isAdmin && (
          <div className="mb-4 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            当前为只读视图：仅超级管理员可新建、编辑、删除角色及管理成员。
          </div>
        )}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={30} className="animate-spin text-slate-300" />
            </div>
          ) : roles.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-400 gap-3">
              <Users size={44} className="text-slate-200" />
              <p className="text-sm">暂无审批角色</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {roles.map((role) => (
                <div key={role.id} data-testid={`oa-role-row-${role.id}`} className="p-4 md:p-5 flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-slate-800">{role.name}</h3>
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-indigo-50 text-indigo-700 border border-indigo-100">
                        成员 {role.member_count ?? 0}
                      </span>
                      {role.is_active !== false ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-50 text-green-700 border border-green-200">启用</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">停用</span>
                      )}
                    </div>
                    {role.description && (
                      <p className="text-xs text-slate-500 mt-1.5">{role.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    <button
                      type="button"
                      data-testid={`oa-role-members-${role.id}`}
                      onClick={() => void openMembersDrawer(role)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-medium border border-indigo-200 hover:bg-indigo-100 inline-flex items-center gap-1"
                    >
                      <UserCheck size={13} /> 管理成员
                    </button>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          data-testid={`oa-role-edit-${role.id}`}
                          onClick={() => openEdit(role)}
                          className="px-3 py-1.5 rounded-lg bg-white text-slate-600 text-xs font-medium border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Edit size={13} /> 编辑
                        </button>
                        <button
                          type="button"
                          data-testid={`oa-role-toggle-${role.id}`}
                          onClick={() => void toggleRole(role)}
                          disabled={processingId === role.id}
                          className="px-3 py-1.5 rounded-lg bg-white text-slate-600 text-xs font-medium border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {role.is_active !== false ? '停用' : '启用'}
                        </button>
                        <button
                          type="button"
                          data-testid={`oa-role-delete-${role.id}`}
                          onClick={() => void deleteRole(role)}
                          disabled={processingId === role.id}
                          className="px-3 py-1.5 rounded-lg bg-red-50 text-red-500 text-xs font-medium border border-red-200 hover:bg-red-100 inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <Trash2 size={13} /> 删除
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 新建 / 编辑角色弹窗 */}
      {modal && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-slate-800">
                {modal.mode === 'create' ? '新建审批角色' : '编辑审批角色'}
              </h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  角色名称 <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  data-testid="oa-role-name"
                  className={inputClass}
                  maxLength={50}
                  placeholder="例如：财务部长"
                  value={modal.name}
                  onChange={(e) => setModal((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
                  autoFocus
                />
                <p className="text-[11px] text-slate-400 mt-1">{modal.name.length}/50</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">角色描述</label>
                <textarea
                  data-testid="oa-role-description"
                  className={`${inputClass} h-20 resize-none`}
                  placeholder="可选，说明该角色的职责"
                  value={modal.description}
                  onChange={(e) => setModal((prev) => (prev ? { ...prev, description: e.target.value } : prev))}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="oa-role-save"
                onClick={() => void saveRole()}
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {saving && <Loader2 size={14} className="animate-spin" />}
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 成员管理抽屉 */}
      {drawerRole && (
        <div data-testid="oa-role-members-drawer" className="fixed inset-0 z-[80] flex justify-end">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerRole(null)} />
          <div className="relative h-full w-full max-w-lg bg-white shadow-2xl overflow-y-auto">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-5 py-4 flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-400">管理成员</p>
                <h3 className="text-base font-bold text-slate-800 truncate">{drawerRole.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerRole(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
                aria-label="关闭成员抽屉"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <section>
                <h4 className="text-xs font-semibold text-slate-600 mb-2">
                  当前成员（{drawerMembers.length}）
                </h4>
                {drawerLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 size={22} className="animate-spin text-slate-300" />
                  </div>
                ) : drawerMembers.length === 0 ? (
                  <p className="text-xs text-slate-400">暂无成员</p>
                ) : (
                  <div className="space-y-2">
                    {drawerMembers.map((member) => (
                      <div
                        key={member.id}
                        data-testid={`oa-role-member-row-${member.user_id}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm text-slate-800 truncate">{member.name || member.user_id}</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {[member.department, member.position].filter(Boolean).join(' · ') || `ID: ${member.user_id}`}
                          </p>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            data-testid={`oa-role-remove-member-${member.user_id}`}
                            onClick={() => void removeMember(member)}
                            className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 shrink-0"
                            title="移除成员"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {isAdmin && (
                <section>
                  <h4 className="text-xs font-semibold text-slate-600 mb-2">添加成员</h4>
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      data-testid="oa-role-member-search"
                      className={`${inputClass} pl-8`}
                      placeholder="搜索姓名 / 拼音全拼 / 首字母（如 zs）"
                      value={userKeyword}
                      onChange={(e) => handleUserKeywordChange(e.target.value)}
                    />
                  </div>
                  <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {userListLoading ? (
                      <div className="py-4 text-center text-xs text-slate-400">
                        <Loader2 size={14} className="inline animate-spin mr-1" />搜索中…
                      </div>
                    ) : displayedUsers.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-400">未找到匹配用户</div>
                    ) : (
                      displayedUsers.map((candidate) => {
                        const already = memberIdSet.has(String(candidate.id));
                        const adding = addingUserId === String(candidate.id);
                        return (
                          <div key={candidate.id} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs text-slate-700 truncate">
                                {candidate.name}
                                <span className="text-slate-400">（ID: {candidate.id}）</span>
                              </p>
                              <p className="text-[11px] text-slate-400 truncate">
                                {[candidate.department, candidate.position].filter(Boolean).join(' · ')}
                              </p>
                            </div>
                            <button
                              type="button"
                              data-testid={`oa-role-add-member-${candidate.id}`}
                              disabled={already || adding}
                              onClick={() => void addMember(candidate)}
                              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                already
                                  ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 disabled:opacity-50'
                              }`}
                            >
                              {already ? '已添加' : adding ? '添加中…' : '添加'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
