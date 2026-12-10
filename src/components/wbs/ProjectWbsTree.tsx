import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildTree,
  countTreeNodes,
  type WbsNode,
  type WbsTreeNode,
} from '../../utils/wbsTree';
import { exportProjectReport } from '../../utils/exportProjectReport';
import WbsGanttChart from './WbsGanttChart';

interface ProjectWbsTreeProps {
  projectId: number;
  /** true = 只读模式（项目详情使用）；false = 可编辑模式（操作列 WBS 入口使用） */
  readOnly?: boolean;
  onHasWbsChange?: (hasWbs: boolean) => void;
  onProgressChanged?: () => void;
}

interface AddTarget {
  parentId: number | null;
  parentName: string;
}

function formatWeight(value: number): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num)
    ? String(num)
    : num.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function statusClass(status: string): string {
  switch (status) {
    case '进行中':
      return 'border-blue-200 bg-blue-50 text-blue-700';
    case '已完成':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case '已暂停':
      return 'border-amber-200 bg-amber-50 text-amber-700';
    case '已取消':
      return 'border-red-200 bg-red-50 text-red-600';
    default:
      return 'border-slate-200 bg-slate-50 text-slate-500';
  }
}

async function readJson(resp: Response): Promise<any> {
  return resp.json().catch(() => ({}));
}

function EditableProgress({
  node,
  onSave,
}: {
  node: WbsNode;
  onSave: (id: number, progress: number) => Promise<void>;
}) {
  const [value, setValue] = useState(String(node.actual_progress ?? 0));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(String(node.actual_progress ?? 0));
  }, [node.actual_progress]);

  const commit = async () => {
    if (saving) return;

    const oldValue = Number(node.actual_progress ?? 0);
    const text = String(value).trim();
    if (text === '') {
      setValue(String(oldValue));
      return;
    }

    const next = Number(text);
    if (!Number.isFinite(next) || next < 0 || next > 100) {
      toast.error('进度必须在 0 ~ 100 之间');
      setValue(String(oldValue));
      return;
    }

    if (next === oldValue) return;

    setSaving(true);
    try {
      await onSave(node.id, next);
    } catch (err: any) {
      toast.error(err?.message || '进度保存失败');
      setValue(String(oldValue));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex w-20 items-center justify-center gap-1">
      <input
        type="number"
        min={0}
        max={100}
        step={0.1}
        value={value}
        disabled={saving}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        title="仅叶子节点可编辑实际进度"
        className="w-14 rounded border border-slate-300 bg-white px-1 py-0.5 text-center text-[10px] text-blue-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-100 disabled:opacity-50"
      />
      <span className="text-[9px] text-slate-400">%</span>
      {saving && <Loader2 size={10} className="animate-spin text-blue-600" />}
    </div>
  );
}

/**
 * 项目 WBS 树形拆解组件（亮色主题）
 *
 * - GET /api/projects/:projectId/wbs 拉取扁平数组
 * - 前端 buildTree 组装树
 * - 叶子节点可内联编辑进度
 * - 父节点进度只读，由数据库触发器汇总
 */
export default function ProjectWbsTree({
  projectId,
  readOnly = false,
  onHasWbsChange,
  onProgressChanged,
}: ProjectWbsTreeProps) {
  const [nodes, setNodes] = useState<WbsNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [view, setView] = useState<'tree' | 'gantt'>('tree');
  const [addTarget, setAddTarget] = useState<AddTarget | null>(null);
  const [addForm, setAddForm] = useState({
    name: '',
    weight: '1',
    progress: '0',
  });
  const [savingAdd, setSavingAdd] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [exportingPlan, setExportingPlan] = useState(false);
  const loadedOnceRef = useRef(false);
  const onHasWbsChangeRef = useRef(onHasWbsChange);

  useEffect(() => {
    onHasWbsChangeRef.current = onHasWbsChange;
  }, [onHasWbsChange]);

  const loadNodes = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) setLoading(true);
      setError(null);

      try {
        const resp = await fetch(`/api/projects/${projectId}/wbs`);
        const result = await readJson(resp);

        if (!resp.ok || !result.success) {
          throw new Error(result.error || '加载 WBS 失败');
        }

        const list: WbsNode[] = Array.isArray(result.data) ? result.data : [];
        setNodes(list);
        onHasWbsChangeRef.current?.(list.length > 0);

        // 首次加载默认展开所有父节点
        if (!loadedOnceRef.current) {
          const ids = new Set(list.map((node) => node.id));
          const parentIds = new Set<number>();
          list.forEach((node) => {
            if (node.parent_id !== null && ids.has(node.parent_id)) {
              parentIds.add(node.parent_id);
            }
          });
          setExpanded(parentIds);
          loadedOnceRef.current = true;
        }
      } catch (err: any) {
        if (options?.silent) {
          toast.error(err?.message || '刷新 WBS 失败');
        } else {
          setError(err?.message || '加载 WBS 失败');
        }
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    loadedOnceRef.current = false;
    setExpanded(new Set());
    setNodes([]);
    setAddTarget(null);
    void loadNodes();
  }, [loadNodes]);

  const tree = useMemo(() => buildTree(nodes), [nodes]);
  const totalNodes = useMemo(() => countTreeNodes(tree), [tree]);

  const toggleNode = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openAddForm = (parentId: number | null, parentName: string) => {
    setAddTarget({ parentId, parentName });
    setAddForm({ name: '', weight: '1', progress: '0' });
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!addTarget || savingAdd) return;

    const name = addForm.name.trim();
    const weight = Number(addForm.weight);
    const progress = Number(addForm.progress);

    if (!name) {
      toast.error('请输入节点名称');
      return;
    }
    if (!Number.isFinite(weight) || weight < 0) {
      toast.error('计划权重必须 >= 0');
      return;
    }
    if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
      toast.error('初始进度必须在 0 ~ 100 之间');
      return;
    }

    const status =
      progress >= 100 ? '已完成' : progress > 0 ? '进行中' : '未开始';

    setSavingAdd(true);
    try {
      const resp = await fetch(`/api/projects/${projectId}/wbs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parent_id: addTarget.parentId,
          node_name: name,
          planned_weight: weight,
          actual_progress: progress,
          status,
        }),
      });
      const result = await readJson(resp);

      if (!resp.ok || !result.success) {
        throw new Error(result.error || '创建 WBS 节点失败');
      }

      toast.success('WBS 节点已创建');
      if (addTarget.parentId !== null) {
        setExpanded((prev) => new Set(prev).add(addTarget.parentId as number));
      }
      setAddTarget(null);
      setAddForm({ name: '', weight: '1', progress: '0' });
      await loadNodes({ silent: true });
      onProgressChanged?.();
    } catch (err: any) {
      toast.error(err?.message || '创建 WBS 节点失败');
    } finally {
      setSavingAdd(false);
    }
  };

  const saveLeafProgress = async (id: number, progress: number) => {
    const resp = await fetch(`/api/wbs/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actual_progress: progress }),
    });
    const result = await readJson(resp);

    if (!resp.ok || !result.success) {
      throw new Error(result.error || '进度保存失败');
    }

    toast.success('进度已更新，父节点已自动汇总');
    await loadNodes({ silent: true });
    onProgressChanged?.();
  };

  const handleDelete = async (node: WbsTreeNode) => {
    if (deletingId !== null) return;
    if (!window.confirm(`确定删除节点「${node.node_name}」吗？`)) return;

    setDeletingId(node.id);
    try {
      const firstResp = await fetch(`/api/wbs/${node.id}`, {
        method: 'DELETE',
      });
      const firstResult = await readJson(firstResp);

      if (firstResp.status === 409) {
        const childCount = firstResult.child_count ?? '多个';
        const confirmed = window.confirm(
          `该节点包含 ${childCount} 个子节点，删除将级联删除整个子树。\n\n确定继续删除吗？`,
        );
        if (!confirmed) return;

        const cascadeResp = await fetch(
          `/api/wbs/${node.id}?cascade=true`,
          { method: 'DELETE' },
        );
        const cascadeResult = await readJson(cascadeResp);

        if (!cascadeResp.ok || !cascadeResult.success) {
          throw new Error(cascadeResult.error || '级联删除失败');
        }

        toast.success('节点及整个子树已删除');
      } else if (!firstResp.ok || !firstResult.success) {
        throw new Error(firstResult.error || '删除失败');
      } else {
        toast.success('节点已删除');
      }

      await loadNodes({ silent: true });
      onProgressChanged?.();
    } catch (err: any) {
      toast.error(err?.message || '删除失败');
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportPlan = async () => {
    if (exportingPlan) return;

    setExportingPlan(true);
    try {
      await exportProjectReport({ projectId });
      toast.success('执行计划已生成，开始下载');
    } catch (err: any) {
      toast.error(err?.message || '导出执行计划失败，请稍后重试');
    } finally {
      setExportingPlan(false);
    }
  };

  const renderNode = (node: WbsTreeNode, depth: number) => {
    const isLeaf = node.children.length === 0;
    const isExpanded = expanded.has(node.id);

    return (
      <div key={node.id}>
        <div
          className="group flex items-center gap-1.5 rounded-lg py-1.5 pr-1.5 transition-colors hover:bg-slate-50"
          style={{ paddingLeft: 8 + depth * 18 }}
        >
          <span className="flex size-4 shrink-0 items-center justify-center">
            {isLeaf ? (
              <span className="size-1.5 rounded-full bg-blue-400" />
            ) : (
              <button
                type="button"
                onClick={() => toggleNode(node.id)}
                aria-label={isExpanded ? '收起节点' : '展开节点'}
                className="flex size-4 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200 hover:text-blue-600"
              >
                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
            )}
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className="truncate text-[13px] text-slate-800"
                title={node.node_name}
              >
                {node.node_name}
              </span>

              {/* 添加子节点：可编辑模式显示，紧贴节点名称，悬浮时显现 */}
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => openAddForm(node.id, node.node_name)}
                  title="添加子节点"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[9px] font-medium text-blue-600 opacity-0 transition-all hover:bg-blue-100 focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Plus size={10} />
                  子节点
                </button>
              )}
            </span>
            {node.node_code && (
              <span className="block truncate text-[9px] text-slate-400">
                {node.node_code}
              </span>
            )}
          </span>

          <span className="w-14 shrink-0 text-right text-[10px] text-slate-500">
            {formatWeight(node.planned_weight)}
          </span>

          <span className="flex w-20 shrink-0 justify-center">
            {isLeaf ? (
              readOnly ? (
                <span className="text-[10px] font-medium text-slate-700">
                  {Number(node.actual_progress ?? 0).toFixed(0)}%
                </span>
              ) : (
                <EditableProgress node={node} onSave={saveLeafProgress} />
              )
            ) : (
              <span
                className="inline-flex items-center gap-1 text-[10px] text-slate-400"
                title="由子节点汇总"
              >
                {Number(node.actual_progress ?? 0).toFixed(0)}%
              </span>
            )}
          </span>

          <span className="flex w-14 shrink-0 justify-center">
            <span
              className={`inline-flex rounded border px-1 py-0.5 text-[9px] ${statusClass(node.status)}`}
            >
              {node.status || '未开始'}
            </span>
          </span>

          {!readOnly && (
            <span className="flex w-10 shrink-0 items-center justify-end">
              <button
                type="button"
                onClick={() => void handleDelete(node)}
                disabled={deletingId === node.id}
                title="删除节点"
                className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 disabled:opacity-40"
              >
                {deletingId === node.id ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Trash2 size={13} />
                )}
              </button>
            </span>
          )}
        </div>

        {!isLeaf && isExpanded && (
          <div>{node.children.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2">
      {/* 工具栏 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-sm font-semibold text-slate-900">
            WBS 工作分解结构
          </h3>
          <span className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[9px] text-blue-700">
            {totalNodes} 个节点
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div
            className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            role="group"
            aria-label="WBS 视图切换"
          >
            <button
              type="button"
              onClick={() => setView('tree')}
              aria-pressed={view === 'tree'}
              className={`rounded-md px-2 py-1 text-[10px] font-medium transition-colors ${
                view === 'tree'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-500 hover:text-blue-600'
              }`}
            >
              树形视图
            </button>
            <button
              type="button"
              onClick={() => setView('gantt')}
              aria-pressed={view === 'gantt'}
              className={`rounded-md px-2 py-1 text-[10px] font-medium transition-colors ${
                view === 'gantt'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-500 hover:text-blue-600'
              }`}
            >
              甘特图
            </button>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={() => openAddForm(null, '')}
              className="flex items-center gap-1 rounded-lg border border-blue-600 bg-blue-600 px-2.5 py-1.5 text-[10px] font-medium text-white shadow-sm transition-colors hover:bg-blue-700"
            >
              <Plus size={12} />
              添加根节点
            </button>
          )}
          {view === 'gantt' && (
            <button
              type="button"
              onClick={() => void handleExportPlan()}
              disabled={exportingPlan}
              className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-medium text-emerald-700 shadow-sm transition-colors hover:bg-emerald-100 disabled:opacity-50"
              title="导出项目进度执行计划（Word）"
            >
              {exportingPlan ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <span aria-hidden="true">📥</span>
              )}
              {exportingPlan ? '生成中...' : '导出执行计划'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadNodes()}
            disabled={loading}
            className="rounded-lg border border-slate-300 p-1.5 text-slate-500 transition-colors hover:border-blue-400 hover:text-blue-600 disabled:opacity-40"
            title="刷新 WBS"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <p className="text-[10px] text-slate-500">
        {readOnly
          ? '只读模式：父节点进度由子节点自动汇总；如需编辑请从项目列表操作列进入 WBS 拆解。'
          : '叶子节点可直接编辑实际进度；父节点进度由子节点自动汇总，只读。'}
      </p>

      {/* 新增节点表单（只读模式隐藏） */}
      {!readOnly && addTarget && (
        <form
          onSubmit={handleCreate}
          className="space-y-2 rounded-xl border border-blue-200 bg-slate-50 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs text-blue-700">
              {addTarget.parentId !== null
                ? `添加到：${addTarget.parentName}`
                : '添加 WBS 根节点'}
            </span>
            <button
              type="button"
              onClick={() => setAddTarget(null)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              aria-label="关闭新增表单"
            >
              <X size={14} />
            </button>
          </div>

          <input
            autoFocus
            value={addForm.name}
            onChange={(event) =>
              setAddForm((prev) => ({ ...prev, name: event.target.value }))
            }
            placeholder="节点名称，如：需求调研"
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-100"
          />

          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-slate-600">
              计划权重
              <input
                type="number"
                min={0}
                step={0.01}
                value={addForm.weight}
                onChange={(event) =>
                  setAddForm((prev) => ({ ...prev, weight: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-100"
              />
            </label>
            <label className="text-[10px] text-slate-600">
              初始进度(%)
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={addForm.progress}
                onChange={(event) =>
                  setAddForm((prev) => ({ ...prev, progress: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-100"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddTarget(null)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-[10px] text-slate-600 hover:bg-slate-100"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={savingAdd}
              className="rounded-lg border border-blue-600 bg-blue-600 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {savingAdd ? '保存中...' : '保存'}
            </button>
          </div>
        </form>
      )}

      {/* 树主体 */}
      {loading && nodes.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 py-12 text-xs text-slate-500">
          <Loader2 size={16} className="mr-2 animate-spin" />
          正在加载 WBS...
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-6 text-center">
          <AlertTriangle size={20} className="mx-auto mb-2 text-red-500" />
          <p className="text-xs text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => void loadNodes()}
            className="mt-3 rounded-lg border border-red-200 px-2.5 py-1 text-[10px] text-red-600 hover:bg-red-100"
          >
            重新加载
          </button>
        </div>
      ) : tree.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center">
          <AlertTriangle size={22} className="mx-auto mb-2 text-slate-400" />
          <p className="text-xs text-slate-500">
            {readOnly ? '该项目暂未配置 WBS 节点' : '暂无 WBS 节点'}
          </p>
          {!readOnly && (
            <button
              type="button"
              onClick={() => openAddForm(null, '')}
              className="mt-3 inline-flex items-center gap-1 rounded-lg border border-blue-600 bg-blue-600 px-3 py-1.5 text-[10px] font-medium text-white hover:bg-blue-700"
            >
              <Plus size={12} />
              添加第一个根节点
            </button>
          )}
        </div>
      ) : view === 'gantt' ? (
        <div className="max-h-[calc(100vh-320px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1">
          <WbsGanttChart tree={tree} />
        </div>
      ) : (
        <div className="max-h-[calc(100vh-320px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1">
          {/* 列头 */}
          <div className="flex items-center gap-1.5 rounded-t-lg bg-slate-50 px-1.5 py-1 text-[9px] text-slate-500">
            <span className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">节点名称</span>
            <span className="w-14 shrink-0 text-right">计划权重</span>
            <span className="w-20 shrink-0 text-center">实际进度</span>
            <span className="w-14 shrink-0 text-center">状态</span>
            {!readOnly && <span className="w-10 shrink-0 text-right">操作</span>}
          </div>

          {tree.map((node) => renderNode(node, 0))}
        </div>
      )}
    </div>
  );
}
