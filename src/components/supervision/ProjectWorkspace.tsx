import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, Users, FileText, Building2, FolderKanban } from 'lucide-react';
import { apiRequest } from './supervisionApi';
import {
  getRoleBadgeClass,
  getRoleName,
  getStatusBadgeClass,
  type SupervisionRoleDef,
  FALLBACK_ROLES,
} from './supervisionConfig';
import ProjectTeamPanel from './ProjectTeamPanel';
import DocumentCenter from './DocumentCenter';

interface Props {
  projectId: number;
  onBack: () => void;
}

type TabKey = 'overview' | 'team' | 'docs';

export default function ProjectWorkspace({ projectId, onBack }: Props) {
  const [project, setProject] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [tab, setTab] = useState<TabKey>('overview');

  const loadProject = useCallback(async () => {
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const res = await apiRequest(`/api/supervision/projects/${projectId}`);
      setProject(res.data);
    } catch (err: any) {
      if (err?.status === 403) {
        setForbidden(true);
      } else {
        setError(err.message || '加载项目工作区失败');
      }
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  if (loading) {
    return (
      <div className="w-full max-w-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400" data-testid="supervision-workspace-loading">
        加载项目工作区中…
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="w-full max-w-full rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 text-center space-y-3" data-testid="supervision-no-permission">
        <div className="text-4xl">🔒</div>
        <div className="text-base font-semibold text-slate-800">无权限访问该项目</div>
        <p className="text-sm text-slate-500">仅项目团队成员、现有项目负责人、系统管理员/高管可查看监理项目。</p>
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm">
          <ArrowLeft size={15} /> 返回监理业务
        </button>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="w-full max-w-full rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-600 flex items-center justify-between gap-2">
        <span className="break-words">{error || '项目不存在'}</span>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={() => void loadProject()} className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
            <RefreshCw size={13} /> 重试
          </button>
          <button type="button" onClick={onBack} className="text-xs font-medium text-slate-600">返回</button>
        </div>
      </div>
    );
  }

  const permissions = project.permissions || {};
  const roles: SupervisionRoleDef[] = project.meta?.roles?.length ? project.meta.roles : FALLBACK_ROLES;

  return (
    <div className="w-full max-w-full space-y-4" data-testid="supervision-workspace">
      {/* 顶部项目头 */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex items-start gap-2 sm:gap-3 flex-wrap">
          <button
            type="button"
            data-testid="workspace-back-button"
            onClick={onBack}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm text-slate-600 hover:bg-slate-50 shrink-0"
          >
            <ArrowLeft size={15} /> 返回
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-xl font-bold text-slate-900 break-words">{project.name || '未命名项目'}</h2>
              <span className={`text-[11px] px-2 py-0.5 rounded-full border ${getStatusBadgeClass(project.status === '进行中' ? '已生效' : project.status)}`}>
                {project.status || '未知状态'}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
              <span>合同编号：{project.contractNumber || '-'}</span>
              <span>项目负责人：{project.projectLeader || '-'}</span>
              <span>
                团队成员：{project.memberUserCount ?? 0} 人 / {project.memberCount || 0} 个角色记录
              </span>
            </div>
            {(project.myRoles?.length > 0) && (
              <div className="flex items-center gap-1.5 flex-wrap mt-2">
                <span className="text-[11px] text-slate-400">我的角色：</span>
                {project.myRoles.map((code: string) => (
                  <span key={code} className={`text-[11px] px-2 py-0.5 rounded-full border ${getRoleBadgeClass(code)}`}>
                    {getRoleName(roles, code)}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void loadProject()}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 text-xs text-slate-500 hover:bg-slate-50 shrink-0"
          >
            <RefreshCw size={13} /> 刷新
          </button>
        </div>

        {/* Tabs */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-1.5 sm:gap-2 flex-wrap">
          <button
            type="button"
            data-testid="supervision-tab-overview"
            onClick={() => setTab('overview')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium ${tab === 'overview' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'text-slate-600 hover:bg-slate-50 border border-transparent'}`}
          >
            <Building2 size={15} /> 项目概览
          </button>
          <button
            type="button"
            data-testid="supervision-tab-team"
            onClick={() => setTab('team')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium ${tab === 'team' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'text-slate-600 hover:bg-slate-50 border border-transparent'}`}
          >
            <Users size={15} /> 项目团队
          </button>
          <button
            type="button"
            data-testid="supervision-tab-docs"
            onClick={() => setTab('docs')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium ${tab === 'docs' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'text-slate-600 hover:bg-slate-50 border border-transparent'}`}
          >
            <FileText size={15} /> 项目资料
          </button>
        </div>
      </div>

      {/* 内容 */}
      {tab === 'overview' && (
        <div className="space-y-4 w-full max-w-full" data-testid="supervision-overview">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 mb-3">
              <FolderKanban size={16} className="text-blue-600" /> 项目概况
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {[
                ['项目名称', project.name],
                ['项目状态', project.status],
                ['项目负责人', project.projectLeader],
                ['合同编号', project.contractNumber],
                ['服务类别', project.serviceCategory],
                ['业务类型', project.businessType],
                ['所属部门', project.department],
                ['合作单位', project.partnerUnit],
                ['合同金额', project.contractAmount !== null && project.contractAmount !== undefined ? `${project.contractAmount}` : '-'],
                ['签订日期', project.signedDate],
                ['计划开始时间', project.plannedStartDate],
                ['计划结束日期', project.plannedEndDate],
                ['当前进度', project.currentProgress !== null && project.currentProgress !== undefined ? `${project.currentProgress}%` : '-'],
                ['项目地址', project.projectAddress],
                ['创建时间', project.createdAt ? String(project.createdAt).slice(0, 10) : '-'],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl bg-slate-50 p-2.5 min-w-0">
                  <div className="text-[11px] text-slate-400">{label}</div>
                  <div className="text-sm text-slate-800 break-words mt-0.5">
                    {value !== undefined && value !== null && String(value).trim() !== '' ? String(value) : '-'}
                  </div>
                </div>
              ))}
            </div>
            {project.remark && (
              <div className="mt-2.5 rounded-xl bg-slate-50 p-2.5">
                <div className="text-[11px] text-slate-400">备注</div>
                <div className="text-sm text-slate-700 break-words mt-0.5 whitespace-pre-wrap">{project.remark}</div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4" data-testid="supervision-permission-summary">
            <div className="text-sm font-semibold text-slate-800 mb-2">当前账号权限（后端校验为准）</div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {[
                ['查看/下载', permissions.canDownload],
                ['上传资料', permissions.canUpload],
                ['管理团队', permissions.canManageTeam],
                ['模板管理', permissions.canManageTemplates],
              ].map(([label, ok]) => (
                <span key={String(label)} className={`px-2 py-1 rounded-lg border ${ok ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-400 border-slate-200'}`}>
                  {label}：{ok ? '允许' : '不允许'}
                </span>
              ))}
            </div>
            <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">
              只读角色（公司管理层）仅可查看/下载；资料修改/删除/新增版本需上传者本人、资料员、项目总负责人、项目经理、总监理工程师或管理员；团队管理需项目总负责人、项目经理、总监理工程师或管理员。
            </p>
          </div>
        </div>
      )}

      {tab === 'team' && (
        <ProjectTeamPanel
          projectId={projectId}
          projectLeader={project.projectLeader}
          permissions={permissions}
          roles={roles}
        />
      )}

      {tab === 'docs' && (
        <DocumentCenter projectId={projectId} permissions={permissions} />
      )}
    </div>
  );
}
