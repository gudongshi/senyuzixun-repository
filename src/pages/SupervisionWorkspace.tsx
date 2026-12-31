import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  HardHat, Search, RefreshCw, Users, FileText, Plus, FolderKanban, ArrowRight, Library,
} from 'lucide-react';
import { useAppNavigation } from '../contexts/AppNavigationContext';
import { apiRequest } from '../components/supervision/supervisionApi';
import {
  formatDateTime,
  getRoleName,
  getStatusBadgeClass,
  FALLBACK_ROLES,
} from '../components/supervision/supervisionConfig';
import ProjectWorkspace from '../components/supervision/ProjectWorkspace';
import TemplateLibrary from '../components/supervision/TemplateLibrary';

type ViewMode = 'list' | 'workspace' | 'templates';

export default function SupervisionWorkspace() {
  const { navigateTo } = useAppNavigation();
  const [view, setView] = useState<ViewMode>('list');
  const [projects, setProjects] = useState<any[]>([]);
  const [meta, setMeta] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/supervision/projects');
      setProjects(res.data || []);
      setMeta((prev: any) => ({ ...prev, ...(res.meta || {}) }));
    } catch (err: any) {
      setError(err.message || '加载监理项目失败');
      setProjects([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
    apiRequest('/api/supervision/meta')
      .then((res) => setMeta((prev: any) => ({ ...prev, ...(res.data || {}) })))
      .catch(() => {});
  }, [loadProjects]);

  const filteredProjects = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return projects;
    return projects.filter((p) => {
      const haystack = [p.name, p.contractNumber, p.projectLeader, p.serviceCategory, p.businessType]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(kw);
    });
  }, [projects, keyword]);

  const roleDefs = meta?.roles?.length ? meta.roles : FALLBACK_ROLES;

  const enterWorkspace = (projectId: number) => {
    setSelectedProjectId(projectId);
    setView('workspace');
  };

  const backToList = () => {
    setView('list');
    setSelectedProjectId(null);
    void loadProjects();
  };

  return (
    <div
      className="w-full max-w-full overflow-x-hidden px-3 sm:px-4 md:px-6 pt-16 lg:pt-6 pb-40"
      data-testid="supervision-page"
    >
      {view === 'templates' ? (
        <TemplateLibrary onBack={() => setView('list')} />
      ) : view === 'workspace' && selectedProjectId ? (
        <ProjectWorkspace projectId={selectedProjectId} onBack={backToList} />
      ) : (
        <div className="space-y-4 w-full max-w-full" data-testid="supervision-project-list">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <div className="size-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <HardHat size={19} />
                </div>
                <div className="min-w-0">
                  <h1 className="text-lg sm:text-xl font-bold text-slate-900">监理业务</h1>
                  <p className="text-xs text-slate-500">
                    监理项目立项沿用「员工工作台 → 新建项目」，项目团队与资料中心统一在此管理。
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                data-testid="supervision-new-project-button"
                onClick={() => navigateTo('home')}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
              >
                <Plus size={15} /> 去新建项目
              </button>
              <button
                type="button"
                data-testid="supervision-templates-button"
                onClick={() => setView('templates')}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50"
              >
                <Library size={15} /> 模板库
              </button>
              <button
                type="button"
                onClick={() => void loadProjects()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw size={15} /> 刷新
              </button>
            </div>
          </div>

          {meta.membersTableReady === false && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 leading-relaxed break-words" data-testid="supervision-migration-banner">
              <span className="font-semibold">待执行迁移 SQL：</span>
              项目列表与概览可用；团队与资料中心需要先在 Supabase SQL Editor 执行
              <code className="font-mono mx-1">server/sql/supervision-v21.0.0.sql</code>。
            </div>
          )}

          {/* 搜索 */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 w-full max-w-full">
            <div className="relative w-full max-w-full">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                data-testid="supervision-search-input"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索项目名称 / 合同编号 / 项目负责人"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-300"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600 flex items-center justify-between gap-2">
              <span className="break-words">{error}</span>
              <button type="button" onClick={() => void loadProjects()} className="text-xs font-medium text-red-700 shrink-0">重试</button>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
              加载监理项目中…
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2" data-testid="supervision-empty">
              <div className="mx-auto size-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                <FolderKanban size={22} />
              </div>
              <div className="text-sm font-medium text-slate-700">
                {projects.length === 0 ? '暂无可见的监理项目' : '未找到匹配的监理项目'}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                {projects.length === 0
                  ? '请在「员工工作台 → 新建项目」创建项目，服务类别或业务类型包含“监理”即会出现在此；普通用户仅可见自己参与（项目团队）或项目负责人匹配自己的项目。'
                  : '请调整搜索关键字'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 w-full max-w-full">
              {filteredProjects.map((p) => (
                <div
                  key={p.id}
                  data-testid={`supervision-project-card-${p.id}`}
                  className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 min-w-0 hover:border-blue-300 hover:shadow-sm transition"
                >
                  <div className="flex items-start gap-2 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-semibold text-slate-900 break-words">{p.name || '未命名项目'}</h3>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full border ${getStatusBadgeClass(p.status === '进行中' ? '已生效' : p.status)}`}>
                          {p.status || '未知状态'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>合同编号：{p.contractNumber || '-'}</span>
                        <span>负责人：{p.projectLeader || '-'}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>服务类别：{p.serviceCategory || '-'}</span>
                        <span>业务类型：{p.businessType || '-'}</span>
                        <span>创建：{formatDateTime(p.createdAt)}</span>
                      </div>
                      {p.myRoles?.length > 0 && (
                        <div className="text-[11px] text-blue-600 mt-1">
                          我的角色：{p.myRoles.map((code: string) => getRoleName(roleDefs, code)).join(' / ')}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Users size={13} /> {p.memberUserCount ?? 0} 人 / {p.memberCount || 0} 个角色记录
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid={`supervision-enter-${p.id}`}
                      onClick={() => enterWorkspace(Number(p.id))}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-700"
                    >
                      进入工作区 <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <FileText size={13} /> 访问口径：系统管理员/高管可见全部监理项目；普通用户仅见项目团队成员或现有「项目负责人」匹配自己的项目。
          </div>
        </div>
      )}
    </div>
  );
}
