import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Plus, Trash2, RefreshCw, Users, Shield } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, isMigrationRequiredError, jsonRequest } from './supervisionApi';
import {
  FALLBACK_ROLES,
  getRoleBadgeClass,
  getRoleName,
  formatDateTime,
  type SupervisionRoleDef,
} from './supervisionConfig';

interface Props {
  projectId: number;
  projectLeader?: string;
  permissions: any;
  roles?: SupervisionRoleDef[];
}

interface MemberRow {
  id: number;
  sys_user_id: number;
  role_code: string;
  role_name: string;
  is_readonly_role?: boolean;
  created_by_name?: string;
  created_at?: string;
  user?: {
    id: number;
    name: string;
    department: string;
    position: string;
    status: string;
  };
}

export default function ProjectTeamPanel({ projectId, projectLeader, permissions, roles }: Props) {
  const roleList = roles && roles.length > 0 ? roles : FALLBACK_ROLES;
  const canManageTeam = permissions?.canManageTeam === true;

  const [members, setMembers] = useState<MemberRow[]>([]);
  const [implicitLeader, setImplicitLeader] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [addRole, setAddRole] = useState('site_supervisor');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [addingUserId, setAddingUserId] = useState<number | null>(null);

  // v21.0.1：按用户聚合本项目已有角色（同一用户可拥有多个角色记录）
  const rolesByUserId = useMemo(() => {
    const map = new Map<number, { code: string; name: string }[]>();
    for (const m of members) {
      const uid = Number(m.sys_user_id);
      if (!map.has(uid)) map.set(uid, []);
      const list = map.get(uid)!;
      if (!list.some((r) => r.code === m.role_code)) {
        list.push({ code: m.role_code, name: m.role_name || getRoleName(roleList, m.role_code) });
      }
    }
    return map;
  }, [members, roleList]);

  const uniqueMemberUserCount = useMemo(
    () => new Set(members.map((m) => Number(m.sys_user_id))).size,
    [members],
  );

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/api/supervision/projects/${projectId}/members`);
      setMembers(res.data?.members || []);
      setImplicitLeader(res.data?.implicit_leader || null);
      setMigrationRequired(res.data?.migration_required === true);
    } catch (err: any) {
      if (isMigrationRequiredError(err)) {
        setMigrationRequired(true);
        setMembers([]);
      } else {
        setError(err.message || '加载团队失败');
      }
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    if (!canManageTeam || migrationRequired || loading) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      apiRequest(`/api/supervision/projects/${projectId}/users/search?keyword=${encodeURIComponent(keyword.trim())}`)
        .then((res) => {
          if (!cancelled) setSearchResults(res.data || []);
        })
        .catch((err: any) => {
          if (!cancelled) {
            if (isMigrationRequiredError(err)) setMigrationRequired(true);
            else if (err?.status !== 403) toast.error(err.message || '搜索员工失败');
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [keyword, canManageTeam, migrationRequired, projectId, loading]);

  const handleAdd = async (userId: number) => {
    const existingRoles = rolesByUserId.get(Number(userId)) || [];
    if (existingRoles.some((r) => r.code === addRole)) return;
    setAddingUserId(userId);
    try {
      await apiRequest(
        `/api/supervision/projects/${projectId}/members`,
        jsonRequest('POST', { sys_user_id: userId, role_code: addRole }),
      );
      toast.success(existingRoles.length > 0 ? '已追加角色' : '成员已添加');
      await loadMembers();
    } catch (err: any) {
      toast.error(err.message || '添加成员失败');
    } finally {
      setAddingUserId(null);
    }
  };

  const handleRoleChange = async (memberId: number, roleCode: string) => {
    setBusyId(memberId);
    try {
      await apiRequest(
        `/api/supervision/projects/${projectId}/members/${memberId}`,
        jsonRequest('PUT', { role_code: roleCode }),
      );
      toast.success('角色已调整');
      await loadMembers();
    } catch (err: any) {
      toast.error(err.message || '调整角色失败');
      await loadMembers();
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (member: MemberRow) => {
    const name = member.user?.name || `用户#${member.sys_user_id}`;
    if (
      !window.confirm(
        `确认移除该角色记录？将移除「${name}（${member.role_name}）」这一条角色记录，不影响该用户在本项目的其他角色。`,
      )
    ) {
      return;
    }
    setBusyId(member.id);
    try {
      await apiRequest(
        `/api/supervision/projects/${projectId}/members/${member.id}`,
        { method: 'DELETE' },
      );
      toast.success('角色记录已移除');
      await loadMembers();
    } catch (err: any) {
      toast.error(err.message || '移除角色记录失败');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4 w-full max-w-full" data-testid="supervision-team-panel">
      {/* 兼容入口：现有项目负责人 */}
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 sm:p-4" data-testid="team-implicit-leader">
        <div className="flex items-start gap-3">
          <div className="size-9 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Shield size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-800 break-words">
              现有项目负责人（默认项目总负责人）
            </div>
            <div className="text-sm text-slate-700 mt-1 break-words">
              {projectLeader || implicitLeader?.name || '未填写'}
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {implicitLeader?.note || '现有「项目负责人」字段为兼容入口：匹配到的用户可查看项目并拥有项目总负责人权限；无需重复加入团队表。'}
            </p>
          </div>
        </div>
      </div>

      {migrationRequired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 sm:p-4 text-sm text-amber-800" data-testid="team-migration-notice">
          <div className="font-semibold mb-1">团队功能待迁移后启用</div>
          <p className="text-xs leading-relaxed break-words">
            尚未检测到 <code className="font-mono">project_members</code> 等新表。请指挥官在 Supabase SQL Editor 执行
            <code className="font-mono mx-1">server/sql/supervision-v21.0.0.sql</code>
            后再添加/调整成员。当前仅展示现有「项目负责人」兼容入口。
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600 flex items-center justify-between gap-2">
          <span className="break-words">{error}</span>
          <button type="button" onClick={() => void loadMembers()} className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-red-700">
            <RefreshCw size={13} /> 重试
          </button>
        </div>
      )}

      {/* 添加成员（仅团队管理员） */}
      {canManageTeam && !migrationRequired && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 mb-3">
            <Plus size={16} className="text-blue-600" /> 添加团队成员
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="relative min-w-0">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                data-testid="team-search-input"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索 sys_users 姓名/部门"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-300"
              />
            </div>
            <div className="min-w-0">
              <select
                data-testid="team-add-role"
                value={addRole}
                onChange={(e) => setAddRole(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-300"
              >
                {roleList.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 leading-relaxed">
            同一成员可拥有多个角色，每个角色独立一条记录；选择已有角色会禁用添加，选择新角色将「追加角色」。
          </div>
          <div className="mt-3 max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-100">
            {searching && <div className="p-3 text-xs text-slate-400">搜索中…</div>}
            {!searching && searchResults.length === 0 && (
              <div className="p-3 text-xs text-slate-400">未找到用户，请输入姓名或部门关键字</div>
            )}
            {!searching && searchResults.map((u) => {
              const existingRoles = rolesByUserId.get(Number(u.id)) || [];
              const hasSelectedRole = existingRoles.some((r) => r.code === addRole);
              const isInactive = u.status === 'inactive';
              const isAdding = addingUserId === u.id;
              const buttonLabel = isAdding
                ? '添加中…'
                : hasSelectedRole
                  ? '已有此角色'
                  : existingRoles.length > 0
                    ? '追加角色'
                    : '添加';
              return (
                <div key={u.id} className="p-2.5 flex items-center gap-2 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-slate-800 truncate">{u.name || `用户#${u.id}`}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {[u.department, u.position].filter(Boolean).join(' · ') || '—'}
                      {isInactive ? ' · 已停用' : ''}
                    </div>
                    {existingRoles.length > 0 && (
                      <div
                        data-testid={`team-user-existing-roles-${u.id}`}
                        className="mt-1 flex items-center gap-1 flex-wrap"
                      >
                        <span className="text-[10px] text-slate-400">本项目已有角色：</span>
                        {existingRoles.map((r) => (
                          <span
                            key={r.code}
                            className={`text-[10px] px-1.5 py-0.5 rounded-full border ${getRoleBadgeClass(r.code)}`}
                          >
                            {r.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`team-add-user-${u.id}`}
                    disabled={isAdding || isInactive || hasSelectedRole}
                    onClick={() => void handleAdd(u.id)}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {buttonLabel}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!canManageTeam && !migrationRequired && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-500" data-testid="team-readonly-notice">
          当前角色仅可查看团队成员；添加/调整/移除成员需项目总负责人、项目经理、总监理工程师或管理员权限。
        </div>
      )}

      {/* 成员列表 */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3 sm:px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Users size={16} className="text-blue-600" />
            团队成员
            <span data-testid="team-member-count" className="text-xs font-normal text-slate-400">
              {uniqueMemberUserCount} 人 / {members.length} 个角色记录
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadMembers()}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"
          >
            <RefreshCw size={13} /> 刷新
          </button>
        </div>

        {loading ? (
          <div className="p-6 text-center text-sm text-slate-400">加载团队成员中…</div>
        ) : members.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-400">
            {migrationRequired ? '待执行迁移 SQL 后添加团队成员' : '暂无团队成员'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {members.map((m) => (
              <div key={m.id} data-testid={`team-member-${m.id}`} className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-slate-800 truncate">
                      {m.user?.name || `用户#${m.sys_user_id}`}
                    </span>
                    {!canManageTeam && (
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border ${getRoleBadgeClass(m.role_code)}`}>
                        {m.role_name}
                      </span>
                    )}
                    {m.is_readonly_role && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">只读</span>
                    )}
                    {m.user?.status === 'inactive' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-50 text-red-500">已停用</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 break-words">
                    {[m.user?.department, m.user?.position].filter(Boolean).join(' · ') || '—'}
                    {m.created_by_name ? ` · 添加人 ${m.created_by_name}` : ''}
                    {m.created_at ? ` · ${formatDateTime(m.created_at)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {canManageTeam && (
                    <>
                      <select
                        data-testid={`team-role-select-${m.id}`}
                        value={m.role_code}
                        disabled={busyId === m.id}
                        onChange={(e) => void handleRoleChange(m.id, e.target.value)}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
                      >
                        {roleList.map((r) => (
                          <option key={r.code} value={r.code}>{r.name}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        data-testid={`team-remove-${m.id}`}
                        disabled={busyId === m.id}
                        onClick={() => void handleRemove(m)}
                        aria-label={`移除该角色记录：${m.user?.name || `用户#${m.sys_user_id}`}（${m.role_name}）`}
                        title="移除该角色记录"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Trash2 size={13} /> 移除该角色记录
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
  );
}
