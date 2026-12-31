import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Upload, Download, Eye, Trash2, FileText, Search, RefreshCw, X, History, Plus, Edit3,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, isMigrationRequiredError, jsonRequest } from './supervisionApi';
import {
  FALLBACK_STATUSES,
  NON_PREVIEWABLE_HINT,
  buildCategoryOptions,
  formatDateTime,
  formatFileSize,
  getStatusBadgeClass,
  isPreviewableFile,
  suggestDocNumber,
} from './supervisionConfig';

interface Props {
  projectId: number;
  permissions: any;
}

const inputClass =
  'w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-300';

function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 backdrop-blur-sm p-3 overflow-y-auto"
      onClick={onClose}
    >
      <div
        data-testid="supervision-modal"
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} my-4 sm:my-8 rounded-2xl bg-white shadow-xl border border-slate-200 max-w-full`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-800 truncate">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-4 max-h-[78vh] overflow-y-auto overflow-x-hidden space-y-4">{children}</div>
      </div>
    </div>
  );
}

export default function DocumentCenter({ projectId, permissions }: Props) {
  const canUpload = permissions?.canUpload === true;
  const [categories, setCategories] = useState<any[]>([]);
  const [categoryError, setCategoryError] = useState('');
  const [docs, setDocs] = useState<any[]>([]);
  const [pagination, setPagination] = useState<any>({ page: 1, total: 0, totalPages: 1, limit: 20 });
  const [loading, setLoading] = useState(true);
  const [docsError, setDocsError] = useState('');
  const [migrationRequired, setMigrationRequired] = useState(false);

  const [categoryFilter, setCategoryFilter] = useState('');
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [page, setPage] = useState(1);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    title: '',
    category_id: '',
    doc_number: '',
    doc_date: '',
    status: '草稿',
    remark: '',
  });
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [detailId, setDetailId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [showEdit, setShowEdit] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [showVersionForm, setShowVersionForm] = useState(false);
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionNote, setVersionNote] = useState('');
  const [savingVersion, setSavingVersion] = useState(false);

  const categoryOptions = useMemo(() => buildCategoryOptions(categories), [categories]);
  const categoryMap = useMemo(
    () => new Map(categoryOptions.map((c) => [c.id, c])),
    [categoryOptions],
  );

  const loadCategories = useCallback(async () => {
    setCategoryError('');
    try {
      const res = await apiRequest('/api/supervision/categories');
      setCategories(res.data || []);
    } catch (err: any) {
      if (isMigrationRequiredError(err)) {
        setMigrationRequired(true);
      } else {
        setCategoryError(err.message || '加载分类失败');
      }
    }
  }, []);

  const loadDocuments = useCallback(async (targetPage = page) => {
    setLoading(true);
    setDocsError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(targetPage));
      params.set('limit', '20');
      if (categoryFilter) params.set('category_id', categoryFilter);
      if (appliedKeyword) params.set('keyword', appliedKeyword);
      const res = await apiRequest(`/api/supervision/projects/${projectId}/documents?${params.toString()}`);
      setDocs(res.data || []);
      setPagination(res.pagination || { page: targetPage, total: 0, totalPages: 1, limit: 20 });
      setMigrationRequired(false);
    } catch (err: any) {
      if (isMigrationRequiredError(err)) {
        setMigrationRequired(true);
        setDocs([]);
      } else {
        setDocsError(err.message || '加载资料失败');
      }
    } finally {
      setLoading(false);
    }
  }, [projectId, categoryFilter, appliedKeyword, page]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(1);
      setAppliedKeyword(keyword.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [keyword]);

  useEffect(() => {
    void loadDocuments(page);
  }, [loadDocuments, page]);

  const openUpload = () => {
    setUploadForm({
      title: '',
      category_id: categoryOptions[0]?.id ? String(categoryOptions[0].id) : '',
      doc_number: '',
      doc_date: new Date().toISOString().slice(0, 10),
      status: '草稿',
      remark: '',
    });
    setUploadFile(null);
    setUploadError('');
    setUploadOpen(true);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadForm.title.trim()) return toast.error('请填写资料标题');
    if (!uploadForm.category_id) return toast.error('请选择资料分类');
    if (!uploadFile) return toast.error('请选择要上传的文件');
    setSubmitting(true);
    setUploadError('');
    try {
      const fd = new FormData();
      fd.append('title', uploadForm.title.trim());
      fd.append('category_id', uploadForm.category_id);
      if (uploadForm.doc_number.trim()) fd.append('doc_number', uploadForm.doc_number.trim());
      if (uploadForm.doc_date) fd.append('doc_date', uploadForm.doc_date);
      fd.append('status', uploadForm.status);
      if (uploadForm.remark.trim()) fd.append('remark', uploadForm.remark.trim());
      fd.append('file', uploadFile);
      await apiRequest(`/api/supervision/projects/${projectId}/documents`, { method: 'POST', body: fd });
      toast.success('资料上传成功');
      setUploadOpen(false);
      setUploadError('');
      await loadDocuments(1);
      setPage(1);
    } catch (err: any) {
      // 失败时保留用户已填内容，仅提示错误（含 409 同名同编号提示）
      const message = err.message || '上传资料失败';
      setUploadError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const openDetail = async (docId: number) => {
    setDetailId(docId);
    setDetail(null);
    setDetailError('');
    setShowEdit(false);
    setEditError('');
    setShowVersionForm(false);
    setVersionFile(null);
    setVersionNote('');
    setDetailLoading(true);
    try {
      const res = await apiRequest(`/api/supervision/projects/${projectId}/documents/${docId}`);
      setDetail(res.data);
      setEditForm({
        title: res.data?.title || '',
        category_id: res.data?.category_id ? String(res.data.category_id) : '',
        doc_number: res.data?.doc_number || '',
        doc_date: res.data?.doc_date || '',
        status: res.data?.status || '草稿',
        remark: res.data?.remark || '',
      });
    } catch (err: any) {
      setDetailError(err.message || '加载资料详情失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshDetail = async (docId = detailId) => {
    if (!docId) return;
    try {
      const res = await apiRequest(`/api/supervision/projects/${projectId}/documents/${docId}`);
      setDetail(res.data);
    } catch (err: any) {
      setDetailError(err.message || '刷新资料详情失败');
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

  // v21.0.3：预览改走同源预览代理（服务端内联返回，浏览器自动携带登录 Cookie，不再调用 signed-url）
  const handlePreview = (docId: number, versionId: number, fileName?: string) => {
    if (!isPreviewableFile(fileName)) {
      // 不能直接预览的格式绝不静默下载，明确提示改用下载
      toast.info(NON_PREVIEWABLE_HINT);
      return;
    }
    openInNewTab(`/api/supervision/projects/${projectId}/documents/${docId}/versions/${versionId}/preview`);
  };

  // 下载仍走 signed-url?mode=download（附件下载）
  const handleDownload = async (docId: number, versionId: number) => {
    try {
      const res = await apiRequest(
        `/api/supervision/projects/${projectId}/documents/${docId}/versions/${versionId}/signed-url?mode=download`,
      );
      openInNewTab(res.signedUrl);
    } catch (err: any) {
      toast.error(err.message || '生成文件链接失败');
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailId) return;
    if (!editForm.title.trim()) return toast.error('请填写资料标题');
    setSavingEdit(true);
    setEditError('');
    try {
      await apiRequest(
        `/api/supervision/projects/${projectId}/documents/${detailId}`,
        jsonRequest('PUT', {
          title: editForm.title.trim(),
          category_id: editForm.category_id,
          doc_number: editForm.doc_number.trim() || null,
          doc_date: editForm.doc_date || null,
          status: editForm.status,
          remark: editForm.remark.trim() || null,
        }),
      );
      toast.success('资料信息已更新');
      setShowEdit(false);
      await refreshDetail();
      await loadDocuments(page);
    } catch (err: any) {
      // 失败时保留编辑表单内容，并展示服务端 409 等错误
      const message = err.message || '修改资料失败';
      setEditError(message);
      toast.error(message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteDoc = async () => {
    if (!detailId) return;
    if (!window.confirm('确认删除该资料？删除后列表不再显示（旧版本与 OSS 文件保留，且写入审计日志）。')) return;
    try {
      await apiRequest(`/api/supervision/projects/${projectId}/documents/${detailId}`, { method: 'DELETE' });
      toast.success('资料已删除');
      setDetailId(null);
      setDetail(null);
      await loadDocuments(page);
    } catch (err: any) {
      toast.error(err.message || '删除资料失败');
    }
  };

  const handleVersionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailId) return;
    if (!versionFile) return toast.error('请选择新版本文件');
    setSavingVersion(true);
    try {
      const fd = new FormData();
      fd.append('file', versionFile);
      if (versionNote.trim()) fd.append('change_note', versionNote.trim());
      await apiRequest(`/api/supervision/projects/${projectId}/documents/${detailId}/versions`, {
        method: 'POST',
        body: fd,
      });
      toast.success('新版本已上传，旧版本保留');
      setShowVersionForm(false);
      setVersionFile(null);
      setVersionNote('');
      await refreshDetail();
      await loadDocuments(page);
    } catch (err: any) {
      toast.error(err.message || '新增版本失败');
    } finally {
      setSavingVersion(false);
    }
  };

  return (
    <div className="space-y-4 w-full max-w-full" data-testid="supervision-documents-panel">
      {migrationRequired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 sm:p-4 text-sm text-amber-800" data-testid="docs-migration-notice">
          <div className="font-semibold mb-1">资料中心待迁移后启用</div>
          <p className="text-xs leading-relaxed break-words">
            尚未检测到 <code className="font-mono">supervision_documents</code> /
            <code className="font-mono"> supervision_doc_categories</code> 等新表。请指挥官在 Supabase SQL Editor 执行
            <code className="font-mono mx-1">server/sql/supervision-v21.0.0.sql</code>
            后使用分类、上传、版本与下载功能。
          </p>
          <button
            type="button"
            onClick={() => { void loadCategories(); void loadDocuments(1); }}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-amber-900"
          >
            <RefreshCw size={13} /> 重试检测
          </button>
        </div>
      )}

      {categoryError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 break-words">{categoryError}</div>
      )}

      {/* 工具栏 */}
      <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="relative min-w-0 flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              data-testid="docs-search-input"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索资料标题/编号"
              className={`${inputClass} pl-9`}
            />
          </div>
          <select
            data-testid="docs-category-filter"
            value={categoryFilter}
            onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
            className="max-w-[45%] sm:max-w-[220px] px-2 sm:px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 min-w-0"
          >
            <option value="">全部分类</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadDocuments(page)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw size={15} /> 刷新
          </button>
          {canUpload && !migrationRequired && (
            <button
              type="button"
              data-testid="docs-upload-button"
              onClick={openUpload}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              <Upload size={15} /> 上传新资料
            </button>
          )}
          {!canUpload && !migrationRequired && (
            <span className="text-xs text-slate-400" data-testid="docs-readonly-badge">当前权限仅可查看/下载</span>
          )}
        </div>
      </div>

      {docsError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-600 flex items-center justify-between gap-2">
          <span className="break-words">{docsError}</span>
          <button type="button" onClick={() => void loadDocuments(page)} className="text-xs font-medium text-red-700 shrink-0">重试</button>
        </div>
      )}

      {/* 资料列表 */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3 sm:px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <FileText size={16} className="text-blue-600" /> 项目资料
            <span className="text-xs font-normal text-slate-400">共 {pagination.total || 0} 条</span>
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-center text-sm text-slate-400">加载资料列表中…</div>
        ) : docs.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-400" data-testid="docs-empty">
            {migrationRequired ? '待执行迁移 SQL 后使用资料中心' : '暂无资料'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {docs.map((doc) => {
              const lv = doc.latest_version;
              return (
                <div key={doc.id} data-testid={`doc-row-${doc.id}`} className="p-3 sm:p-4 space-y-2">
                  <div className="flex items-start gap-2 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-slate-800 break-words">{doc.title}</span>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full border ${getStatusBadgeClass(doc.status)}`}>
                          {doc.status}
                        </span>
                        {doc.doc_number && (
                          <span className="text-[11px] text-slate-500 font-mono break-all">{doc.doc_number}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>分类：{doc.category_name || categoryMap.get(Number(doc.category_id))?.name || '未分类'}</span>
                        <span>日期：{doc.doc_date || '-'}</span>
                        <span>版本：{doc.version_count || 0} 个{lv ? `（最新 v${lv.version_no}）` : ''}</span>
                        <span>上传：{doc.created_by_name || '-'}</span>
                      </div>
                      {lv && (
                        <div className="text-[11px] text-slate-500 mt-1 break-all">
                          最新文件：{lv.file_name}（{formatFileSize(lv.file_size)}）
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      data-testid={`doc-view-${doc.id}`}
                      onClick={() => void openDetail(doc.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs hover:bg-slate-200"
                    >
                      <Eye size={13} /> 查看详情
                    </button>
                    {lv && (
                      <>
                        {isPreviewableFile(lv.file_name) ? (
                          <button
                            type="button"
                            data-testid={`doc-preview-${doc.id}`}
                            onClick={() => handlePreview(doc.id, lv.id, lv.file_name)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs hover:bg-slate-50"
                          >
                            <Eye size={13} /> 预览
                          </button>
                        ) : (
                          <span
                            data-testid={`doc-preview-unsupported-${doc.id}`}
                            className="inline-flex items-center px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-700"
                          >
                            {NON_PREVIEWABLE_HINT}
                          </span>
                        )}
                        <button
                          type="button"
                          data-testid={`doc-download-${doc.id}`}
                          onClick={() => void handleDownload(doc.id, lv.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs hover:bg-slate-50"
                        >
                          <Download size={13} /> {isPreviewableFile(lv.file_name) ? '下载' : '下载查看'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="px-3 sm:px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>第 {pagination.page} / {pagination.totalPages} 页</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 disabled:opacity-40"
              >
                上一页
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-2.5 py-1 rounded border border-slate-200 disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 上传新资料弹窗 */}
      {uploadOpen && (
        <Modal title="上传新资料" onClose={() => { if (!submitting) setUploadOpen(false); }}>
          <form onSubmit={handleUploadSubmit} className="space-y-3" data-testid="doc-upload-form">
            <div
              data-testid="doc-upload-new-hint"
              className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800 leading-relaxed break-words"
            >
              给已有资料补新版本：请打开该资料详情 → 点击『新增版本』；此处上传会新建一条资料。
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">资料标题 *</label>
              <input
                data-testid="upload-title"
                value={uploadForm.title}
                onChange={(e) => setUploadForm((f) => ({ ...f, title: e.target.value }))}
                className={inputClass}
                placeholder="如：第一次工地会议纪要"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs text-slate-500 mb-1">资料分类 *</label>
                <select
                  data-testid="upload-category"
                  value={uploadForm.category_id}
                  onChange={(e) => setUploadForm((f) => ({ ...f, category_id: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">请选择</option>
                  {categoryOptions.filter((c) => c.is_active).map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="block text-xs text-slate-500 mb-1">资料编号</label>
                <div className="flex gap-2">
                  <input
                    data-testid="upload-doc-number"
                    value={uploadForm.doc_number}
                    onChange={(e) => setUploadForm((f) => ({ ...f, doc_number: e.target.value }))}
                    className={inputClass}
                    placeholder="手工输入或点击建议"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const cat = categories.find((c) => String(c.id) === String(uploadForm.category_id));
                      setUploadForm((f) => ({
                        ...f,
                        doc_number: suggestDocNumber(cat?.code, pagination.total || docs.length),
                      }));
                    }}
                    className="shrink-0 px-2.5 py-2 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    自动建议
                  </button>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs text-slate-500 mb-1">资料日期</label>
                <input
                  type="date"
                  value={uploadForm.doc_date}
                  onChange={(e) => setUploadForm((f) => ({ ...f, doc_date: e.target.value }))}
                  className={inputClass}
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs text-slate-500 mb-1">状态</label>
                <select
                  value={uploadForm.status}
                  onChange={(e) => setUploadForm((f) => ({ ...f, status: e.target.value }))}
                  className={inputClass}
                >
                  {FALLBACK_STATUSES.filter((s) => s !== '作废').map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">备注</label>
              <textarea
                rows={2}
                value={uploadForm.remark}
                onChange={(e) => setUploadForm((f) => ({ ...f, remark: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">文件 *（文档≤20MB，图片≤10MB）</label>
              <input
                data-testid="upload-file"
                type="file"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 file:text-sm"
              />
            </div>
            {uploadError && (
              <div
                data-testid="doc-upload-error"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 break-words"
              >
                {uploadError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setUploadOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                data-testid="upload-submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? '上传中…' : '确认上传'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* 资料详情 / 版本历史弹窗 */}
      {detailId !== null && (
        <Modal
          title={detail?.title || '资料详情'}
          wide
          onClose={() => { setDetailId(null); setDetail(null); setDetailError(''); }}
        >
          {detailLoading && <div className="p-6 text-center text-sm text-slate-400">加载资料详情中…</div>}
          {detailError && <div className="p-3 rounded-lg bg-red-50 text-sm text-red-600 break-words">{detailError}</div>}
          {detail && (
            <div className="space-y-4" data-testid="doc-detail">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-slate-50 p-2.5 min-w-0"><span className="text-slate-400 text-xs">分类：</span><span className="text-slate-700 break-words">{detail.category_name || '-'}</span></div>
                <div className="rounded-lg bg-slate-50 p-2.5 min-w-0"><span className="text-slate-400 text-xs">资料编号：</span><span className="text-slate-700 font-mono break-all">{detail.doc_number || '-'}</span></div>
                <div className="rounded-lg bg-slate-50 p-2.5 min-w-0"><span className="text-slate-400 text-xs">日期：</span><span className="text-slate-700">{detail.doc_date || '-'}</span></div>
                <div className="rounded-lg bg-slate-50 p-2.5 min-w-0"><span className="text-slate-400 text-xs">状态：</span><span className={`text-[11px] px-2 py-0.5 rounded-full border ${getStatusBadgeClass(detail.status)}`}>{detail.status}</span></div>
                <div className="rounded-lg bg-slate-50 p-2.5 min-w-0 sm:col-span-2"><span className="text-slate-400 text-xs">备注：</span><span className="text-slate-700 break-words">{detail.remark || '-'}</span></div>
                <div className="rounded-lg bg-slate-50 p-2.5 min-w-0 sm:col-span-2 text-xs text-slate-500">
                  创建：{detail.created_by_name || '-'} · {formatDateTime(detail.created_at)}
                  {detail.updated_by_name ? ` ｜ 最近修改：${detail.updated_by_name} · ${formatDateTime(detail.updated_at)}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {detail.permissions?.canModify && (
                  <button
                    type="button"
                    data-testid="doc-edit-button"
                    onClick={() => { setShowEdit((v) => !v); setEditError(''); }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <Edit3 size={13} /> 编辑资料
                  </button>
                )}
                {detail.permissions?.canAddVersion && (
                  <button
                    type="button"
                    data-testid="doc-new-version-button"
                    onClick={() => setShowVersionForm((v) => !v)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
                  >
                    <Plus size={13} /> 新增版本
                  </button>
                )}
                {detail.permissions?.canDelete && (
                  <button
                    type="button"
                    data-testid="doc-delete-button"
                    onClick={() => void handleDeleteDoc()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-xs text-red-600 hover:bg-red-50"
                  >
                    <Trash2 size={13} /> 删除资料
                  </button>
                )}
              </div>

              {showEdit && (
                <form onSubmit={handleEditSubmit} className="rounded-xl border border-slate-200 p-3 space-y-3" data-testid="doc-edit-form">
                  <div className="text-sm font-semibold text-slate-700">编辑资料信息</div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">资料标题 *</label>
                    <input
                      data-testid="edit-title"
                      value={editForm.title || ''}
                      onChange={(e) => setEditForm((f: any) => ({ ...f, title: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs text-slate-500 mb-1">分类</label>
                      <select
                        data-testid="edit-category"
                        value={editForm.category_id || ''}
                        onChange={(e) => setEditForm((f: any) => ({ ...f, category_id: e.target.value }))}
                        className={inputClass}
                      >
                        <option value="">未分类</option>
                        {categoryOptions.map((c) => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-slate-500 mb-1">资料编号</label>
                      <input
                        value={editForm.doc_number || ''}
                        onChange={(e) => setEditForm((f: any) => ({ ...f, doc_number: e.target.value }))}
                        className={inputClass}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-slate-500 mb-1">日期</label>
                      <input
                        type="date"
                        value={editForm.doc_date || ''}
                        onChange={(e) => setEditForm((f: any) => ({ ...f, doc_date: e.target.value }))}
                        className={inputClass}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-slate-500 mb-1">状态</label>
                      <select
                        data-testid="edit-status"
                        value={editForm.status || '草稿'}
                        onChange={(e) => setEditForm((f: any) => ({ ...f, status: e.target.value }))}
                        className={inputClass}
                      >
                        {FALLBACK_STATUSES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">备注</label>
                    <textarea
                      rows={2}
                      value={editForm.remark || ''}
                      onChange={(e) => setEditForm((f: any) => ({ ...f, remark: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  {editError && (
                    <div
                      data-testid="doc-edit-error"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 break-words"
                    >
                      {editError}
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => { setShowEdit(false); setEditError(''); }} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600">取消</button>
                    <button
                      type="submit"
                      data-testid="edit-submit"
                      disabled={savingEdit}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium disabled:opacity-50"
                    >
                      {savingEdit ? '保存中…' : '保存修改'}
                    </button>
                  </div>
                </form>
              )}

              {showVersionForm && (
                <form onSubmit={handleVersionSubmit} className="rounded-xl border border-blue-100 bg-blue-50/40 p-3 space-y-3" data-testid="doc-version-form">
                  <div className="text-sm font-semibold text-slate-700">新增版本（旧版本保留，不覆盖）</div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">新版本文件 *</label>
                    <input
                      data-testid="version-file"
                      type="file"
                      onChange={(e) => setVersionFile(e.target.files?.[0] || null)}
                      className="block w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white file:text-blue-700 file:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">变更说明</label>
                    <input
                      data-testid="version-note"
                      value={versionNote}
                      onChange={(e) => setVersionNote(e.target.value)}
                      className={inputClass}
                      placeholder="如：根据审查意见修订"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowVersionForm(false)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600">取消</button>
                    <button
                      type="submit"
                      data-testid="version-submit"
                      disabled={savingVersion}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium disabled:opacity-50"
                    >
                      {savingVersion ? '上传中…' : '上传新版本'}
                    </button>
                  </div>
                </form>
              )}

              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-2">
                  <History size={15} className="text-blue-600" /> 版本历史（{detail.versions?.length || 0}）
                </div>
                <div className="space-y-2" data-testid="doc-versions">
                  {(detail.versions || []).map((v: any) => (
                    <div key={v.id} data-testid={`doc-version-${v.id}`} className="rounded-lg border border-slate-200 p-2.5 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">v{v.version_no}</span>
                        <span className="text-sm text-slate-700 break-all">{v.file_name}</span>
                        <span className="text-[11px] text-slate-400">{formatFileSize(v.file_size)}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 break-words">
                        {v.uploaded_by_name || '-'} · {formatDateTime(v.created_at)}
                        {v.change_note ? ` · ${v.change_note}` : ''}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {isPreviewableFile(v.file_name) ? (
                          <button
                            type="button"
                            onClick={() => handlePreview(detail.id, v.id, v.file_name)}
                            data-testid={`version-preview-${v.id}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50"
                          >
                            <Eye size={12} /> 预览
                          </button>
                        ) : (
                          <span
                            data-testid={`version-preview-unsupported-${v.id}`}
                            className="inline-flex items-center px-2 py-1 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-700"
                          >
                            {NON_PREVIEWABLE_HINT}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDownload(detail.id, v.id)}
                          data-testid={`version-download-${v.id}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50"
                        >
                          <Download size={12} /> {isPreviewableFile(v.file_name) ? '下载' : '下载查看'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
