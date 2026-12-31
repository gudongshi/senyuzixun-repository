import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Upload, Download, Eye, Trash2, RefreshCw, FileText, Plus, Edit3, X, Power,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, isMigrationRequiredError, jsonRequest } from './supervisionApi';
import { buildCategoryOptions, formatDateTime, formatFileSize, isPreviewableFile, NON_PREVIEWABLE_HINT } from './supervisionConfig';

interface Props {
  onBack: () => void;
}

const inputClass =
  'w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-300';

export default function TemplateLibrary({ onBack }: Props) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [migrationRequired, setMigrationRequired] = useState(false);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    name: '',
    form_code: '',
    version: 'v1.0',
    category_id: '',
    is_active: true,
    remark: '',
  });
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editing, setEditing] = useState<any | null>(null);
  const [editForm, setEditForm] = useState<any>({});
  const [savingEdit, setSavingEdit] = useState(false);

  const [catOpen, setCatOpen] = useState(false);
  const [catForm, setCatForm] = useState<any>({ id: null, name: '', code: '', parent_id: '', sort_order: 0, is_active: true });
  const [savingCat, setSavingCat] = useState(false);

  const categoryOptions = useMemo(() => buildCategoryOptions(categories), [categories]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [tplRes, catRes] = await Promise.all([
        apiRequest('/api/supervision/templates'),
        apiRequest('/api/supervision/categories').catch(() => ({ data: [] })),
      ]);
      setTemplates(tplRes.data || []);
      setCanManage(tplRes.permissions?.canManageTemplates === true);
      setCategories(catRes.data || []);
      setMigrationRequired(false);
    } catch (err: any) {
      if (isMigrationRequiredError(err)) {
        setMigrationRequired(true);
        setTemplates([]);
      } else {
        setError(err.message || '加载模板库失败');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openUpload = () => {
    setUploadForm({
      name: '',
      form_code: '',
      version: 'v1.0',
      category_id: categoryOptions[0]?.id ? String(categoryOptions[0].id) : '',
      is_active: true,
      remark: '',
    });
    setUploadFile(null);
    setUploadOpen(true);
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadForm.name.trim()) return toast.error('请填写模板名称');
    if (!uploadFile) return toast.error('请选择模板文件');
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('name', uploadForm.name.trim());
      if (uploadForm.form_code.trim()) fd.append('form_code', uploadForm.form_code.trim());
      fd.append('version', uploadForm.version.trim() || 'v1.0');
      if (uploadForm.category_id) fd.append('category_id', uploadForm.category_id);
      fd.append('is_active', uploadForm.is_active ? 'true' : 'false');
      if (uploadForm.remark.trim()) fd.append('remark', uploadForm.remark.trim());
      fd.append('file', uploadFile);
      await apiRequest('/api/supervision/templates', { method: 'POST', body: fd });
      toast.success('模板上传成功');
      setUploadOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || '上传模板失败');
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (tpl: any) => {
    setEditing(tpl);
    setEditForm({
      name: tpl.name || '',
      form_code: tpl.form_code || '',
      version: tpl.version || 'v1.0',
      category_id: tpl.category_id ? String(tpl.category_id) : '',
      is_active: tpl.is_active !== false,
      remark: tpl.remark || '',
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editForm.name.trim()) return toast.error('请填写模板名称');
    setSavingEdit(true);
    try {
      await apiRequest(`/api/supervision/templates/${editing.id}`, jsonRequest('PUT', {
        name: editForm.name.trim(),
        form_code: editForm.form_code.trim() || null,
        version: editForm.version.trim() || 'v1.0',
        category_id: editForm.category_id || null,
        is_active: editForm.is_active,
        remark: editForm.remark.trim() || null,
      }));
      toast.success('模板信息已更新');
      setEditing(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || '修改模板失败');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (tpl: any) => {
    try {
      await apiRequest(`/api/supervision/templates/${tpl.id}`, jsonRequest('PUT', { is_active: !tpl.is_active }));
      toast.success(tpl.is_active ? '模板已停用' : '模板已启用');
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || '切换状态失败');
    }
  };

  const handleDelete = async (tpl: any) => {
    if (!window.confirm(`确认删除模板「${tpl.name}」？删除后记录不可恢复（OSS 原文件保留）。`)) return;
    try {
      await apiRequest(`/api/supervision/templates/${tpl.id}`, { method: 'DELETE' });
      toast.success('模板已删除');
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || '删除模板失败');
    }
  };

  const openInNewTab = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // v21.0.3：模板预览改走同源预览代理（服务端内联返回，浏览器自动携带登录 Cookie）
  const openPreview = (tpl: any) => {
    if (!isPreviewableFile(tpl.file_name)) {
      // 不能直接预览的格式绝不静默下载，明确提示改用下载
      toast.info(NON_PREVIEWABLE_HINT);
      return;
    }
    openInNewTab(`/api/supervision/templates/${tpl.id}/preview`);
  };

  // 下载仍走 signed-url?mode=download（附件下载）
  const openSigned = async (tpl: any, mode: 'download' = 'download') => {
    try {
      const res = await apiRequest(`/api/supervision/templates/${tpl.id}/signed-url?mode=${mode}`);
      openInNewTab(res.signedUrl);
    } catch (err: any) {
      toast.error(err.message || '生成模板链接失败');
    }
  };

  const resetCatForm = () => setCatForm({ id: null, name: '', code: '', parent_id: '', sort_order: 0, is_active: true });

  const openEditCat = (cat: any) => {
    setCatForm({
      id: cat.id,
      name: cat.name || '',
      code: cat.code || '',
      parent_id: cat.parent_id ? String(cat.parent_id) : '',
      sort_order: Number(cat.sort_order) || 0,
      is_active: cat.is_active !== false,
    });
  };

  const handleSaveCat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catForm.name.trim()) return toast.error('请填写分类名称');
    setSavingCat(true);
    try {
      const payload: any = {
        name: catForm.name.trim(),
        parent_id: catForm.parent_id || null,
        sort_order: Number(catForm.sort_order) || 0,
        is_active: catForm.is_active !== false,
      };
      if (!catForm.id) payload.code = catForm.code.trim() || undefined;
      if (catForm.id) {
        await apiRequest(`/api/supervision/categories/${catForm.id}`, jsonRequest('PUT', payload));
        toast.success('分类已更新');
      } else {
        await apiRequest('/api/supervision/categories', jsonRequest('POST', payload));
        toast.success('分类已新增');
      }
      resetCatForm();
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || '保存分类失败');
    } finally {
      setSavingCat(false);
    }
  };

  return (
    <div className="w-full max-w-full space-y-4" data-testid="supervision-template-library">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-600 hover:bg-slate-50"
        >
          <ArrowLeft size={15} /> 返回监理业务
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">资料模板库</h2>
          <p className="text-xs text-slate-500">公司/天津正式表式后续接入；当前由管理员上传维护模板文件。</p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw size={15} /> 刷新
        </button>
        {canManage && !migrationRequired && (
          <>
            <button
              type="button"
              data-testid="category-manage-button"
              onClick={() => { resetCatForm(); setCatOpen(true); }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 hover:bg-slate-50"
            >
              <Edit3 size={15} /> 分类管理
            </button>
            <button
              type="button"
              data-testid="template-upload-button"
              onClick={openUpload}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              <Upload size={15} /> 上传模板
            </button>
          </>
        )}
      </div>

      {migrationRequired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 sm:p-4 text-sm text-amber-800" data-testid="template-migration-notice">
          <div className="font-semibold mb-1">模板库待迁移后启用</div>
          <p className="text-xs leading-relaxed break-words">
            尚未检测到 <code className="font-mono">supervision_doc_templates</code> 表。请指挥官在 Supabase SQL Editor 执行
            <code className="font-mono mx-1">server/sql/supervision-v21.0.0.sql</code> 后使用模板上传与维护。
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600 flex items-center justify-between gap-2">
          <span className="break-words">{error}</span>
          <button type="button" onClick={() => void loadAll()} className="text-xs font-medium text-red-700 shrink-0">重试</button>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3 sm:px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <FileText size={16} className="text-blue-600" /> 模板列表
          <span className="text-xs font-normal text-slate-400">{templates.length} 条</span>
        </div>
        {loading ? (
          <div className="p-6 text-center text-sm text-slate-400">加载模板中…</div>
        ) : templates.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-400" data-testid="template-empty">
            {migrationRequired ? '待执行迁移 SQL 后使用模板库' : '暂无模板'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {templates.map((tpl) => (
              <div key={tpl.id} data-testid={`template-row-${tpl.id}`} className="p-3 sm:p-4 space-y-2">
                <div className="flex items-start gap-2 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-800 break-words">{tpl.name}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">{tpl.version}</span>
                      {tpl.form_code && <span className="text-[11px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-mono break-all">{tpl.form_code}</span>}
                      <span className={`text-[11px] px-2 py-0.5 rounded-full border ${tpl.is_active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                        {tpl.is_active ? '启用' : '停用'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>分类：{tpl.category_name || '-'}</span>
                      <span>文件：{tpl.file_name}（{formatFileSize(tpl.file_size)}）</span>
                      <span>上传：{tpl.uploaded_by_name || '-'} · {formatDateTime(tpl.created_at)}</span>
                    </div>
                    {tpl.remark && <div className="text-[11px] text-slate-500 mt-1 break-words">备注：{tpl.remark}</div>}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {isPreviewableFile(tpl.file_name) ? (
                    <button
                      type="button"
                      data-testid={`template-preview-${tpl.id}`}
                      onClick={() => openPreview(tpl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      <Eye size={13} /> 预览
                    </button>
                  ) : (
                    <span
                      data-testid={`template-preview-unsupported-${tpl.id}`}
                      className="inline-flex items-center px-2 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-700"
                    >
                      {NON_PREVIEWABLE_HINT}
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid={`template-download-${tpl.id}`}
                    onClick={() => void openSigned(tpl, 'download')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    <Download size={13} /> {isPreviewableFile(tpl.file_name) ? '下载' : '下载查看'}
                  </button>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(tpl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                      >
                        <Edit3 size={13} /> 编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(tpl)}
                        className={
                          tpl.is_active
                            ? 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs text-amber-800 hover:bg-amber-50 hover:border-amber-400'
                            : 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-600 bg-blue-600 text-xs font-medium text-white hover:bg-blue-700 hover:border-blue-700'
                        }
                      >
                        <Power size={13} /> {tpl.is_active ? '停用' : '启用'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(tpl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs text-red-600 hover:bg-red-50"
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

      {uploadOpen && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 backdrop-blur-sm p-3 overflow-y-auto" onClick={() => { if (!submitting) setUploadOpen(false); }}>
          <div className="w-full max-w-lg my-6 rounded-2xl bg-white shadow-xl border border-slate-200 max-w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-800">上传资料模板</h3>
              <button type="button" onClick={() => setUploadOpen(false)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <form onSubmit={handleUpload} className="p-4 space-y-3" data-testid="template-upload-form">
              <div>
                <label className="block text-xs text-slate-500 mb-1">模板名称 *</label>
                <input data-testid="template-name" value={uploadForm.name} onChange={(e) => setUploadForm((f) => ({ ...f, name: e.target.value }))} className={inputClass} placeholder="如：监理通知单模板" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs text-slate-500 mb-1">表单代号</label>
                  <input value={uploadForm.form_code} onChange={(e) => setUploadForm((f) => ({ ...f, form_code: e.target.value }))} className={inputClass} placeholder="如：JL-TZ-01" />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs text-slate-500 mb-1">版本</label>
                  <input value={uploadForm.version} onChange={(e) => setUploadForm((f) => ({ ...f, version: e.target.value }))} className={inputClass} placeholder="v1.0" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs text-slate-500 mb-1">适用分类</label>
                  <select value={uploadForm.category_id} onChange={(e) => setUploadForm((f) => ({ ...f, category_id: e.target.value }))} className={inputClass}>
                    <option value="">不指定</option>
                    {categoryOptions.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </div>
                <div className="min-w-0 flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-600">
                    <input type="checkbox" checked={uploadForm.is_active} onChange={(e) => setUploadForm((f) => ({ ...f, is_active: e.target.checked }))} /> 启用
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">备注</label>
                <textarea rows={2} value={uploadForm.remark} onChange={(e) => setUploadForm((f) => ({ ...f, remark: e.target.value }))} className={inputClass} />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">模板文件 *</label>
                <input data-testid="template-file" type="file" onChange={(e) => setUploadFile(e.target.files?.[0] || null)} className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 file:text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={submitting} onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-600">取消</button>
                <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50">{submitting ? '上传中…' : '确认上传'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {catOpen && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 backdrop-blur-sm p-3 overflow-y-auto" onClick={() => setCatOpen(false)}>
          <div className="w-full max-w-2xl my-6 rounded-2xl bg-white shadow-xl border border-slate-200 max-w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-800">资料分类管理（管理员）</h3>
              <button type="button" onClick={() => setCatOpen(false)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <div className="p-4 space-y-4 max-h-[78vh] overflow-y-auto overflow-x-hidden">
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {categoryOptions.map((c) => (
                  <div key={c.id} className="px-3 py-2 flex items-center gap-2">
                    <div className="min-w-0 flex-1 text-sm text-slate-700 break-words">
                      {c.label}
                      <span className="ml-2 text-[10px] text-slate-400 font-mono">{c.code}</span>
                      {!c.is_active && <span className="ml-2 text-[10px] text-red-500">已停用</span>}
                    </div>
                    <button type="button" onClick={() => openEditCat(c)} className="shrink-0 text-xs text-blue-600 hover:underline">编辑</button>
                  </div>
                ))}
              </div>
              <form onSubmit={handleSaveCat} className="space-y-3 border-t border-slate-100 pt-3" data-testid="category-form">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-700">{catForm.id ? '编辑分类' : '新增分类'}</div>
                  {catForm.id && <button type="button" onClick={resetCatForm} className="text-xs text-slate-500 hover:underline">切换为新增</button>}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <label className="block text-xs text-slate-500 mb-1">分类名称 *</label>
                    <input value={catForm.name} onChange={(e) => setCatForm((f: any) => ({ ...f, name: e.target.value }))} className={inputClass} />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs text-slate-500 mb-1">分类编码</label>
                    <input value={catForm.code} disabled={!!catForm.id} onChange={(e) => setCatForm((f: any) => ({ ...f, code: e.target.value }))} className={`${inputClass} disabled:bg-slate-50`} placeholder="留空自动生成" />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs text-slate-500 mb-1">父分类</label>
                    <select value={catForm.parent_id} onChange={(e) => setCatForm((f: any) => ({ ...f, parent_id: e.target.value }))} className={inputClass}>
                      <option value="">顶级分类</option>
                      {categoryOptions.filter((c) => Number(c.id) !== Number(catForm.id)).map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs text-slate-500 mb-1">排序值</label>
                    <input type="number" value={catForm.sort_order} onChange={(e) => setCatForm((f: any) => ({ ...f, sort_order: e.target.value }))} className={inputClass} />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-sm text-slate-600">
                  <input type="checkbox" checked={catForm.is_active !== false} onChange={(e) => setCatForm((f: any) => ({ ...f, is_active: e.target.checked }))} /> 启用
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={resetCatForm} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600">重置</button>
                  <button type="submit" disabled={savingCat} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium disabled:opacity-50">{savingCat ? '保存中…' : (catForm.id ? '保存分类' : '新增分类')}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 backdrop-blur-sm p-3 overflow-y-auto" onClick={() => { if (!savingEdit) setEditing(null); }}>
          <div className="w-full max-w-lg my-6 rounded-2xl bg-white shadow-xl border border-slate-200 max-w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-800">编辑模板信息</h3>
              <button type="button" onClick={() => setEditing(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </div>
            <form onSubmit={handleEdit} className="p-4 space-y-3" data-testid="template-edit-form">
              <div>
                <label className="block text-xs text-slate-500 mb-1">模板名称 *</label>
                <input value={editForm.name || ''} onChange={(e) => setEditForm((f: any) => ({ ...f, name: e.target.value }))} className={inputClass} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs text-slate-500 mb-1">表单代号</label>
                  <input value={editForm.form_code || ''} onChange={(e) => setEditForm((f: any) => ({ ...f, form_code: e.target.value }))} className={inputClass} />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs text-slate-500 mb-1">版本</label>
                  <input value={editForm.version || ''} onChange={(e) => setEditForm((f: any) => ({ ...f, version: e.target.value }))} className={inputClass} />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">适用分类</label>
                <select value={editForm.category_id || ''} onChange={(e) => setEditForm((f: any) => ({ ...f, category_id: e.target.value }))} className={inputClass}>
                  <option value="">不指定</option>
                  {categoryOptions.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">备注</label>
                <textarea rows={2} value={editForm.remark || ''} onChange={(e) => setEditForm((f: any) => ({ ...f, remark: e.target.value }))} className={inputClass} />
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" checked={editForm.is_active !== false} onChange={(e) => setEditForm((f: any) => ({ ...f, is_active: e.target.checked }))} /> 启用
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-600">取消</button>
                <button type="submit" disabled={savingEdit} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50">{savingEdit ? '保存中…' : '保存'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
