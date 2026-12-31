export interface SupervisionRoleDef {
  code: string;
  name: string;
  readOnly?: boolean;
}

/** 与 server/supervision.js ROLE_DEFINITIONS 保持一致；运行时以 /api/supervision/meta 为准 */
export const FALLBACK_ROLES: SupervisionRoleDef[] = [
  { code: 'project_lead', name: '项目总负责人' },
  { code: 'project_manager', name: '项目经理' },
  { code: 'chief_supervisor', name: '总监理工程师' },
  { code: 'supervisor_rep', name: '总监理工程师代表' },
  { code: 'professional_supervisor', name: '专业监理工程师' },
  { code: 'safety_supervisor', name: '安全监理' },
  { code: 'site_supervisor', name: '现场监理/监理员' },
  { code: 'document_controller', name: '资料员' },
  { code: 'company_management', name: '公司管理层（只读）', readOnly: true },
];

export const FALLBACK_STATUSES = ['草稿', '已生效', '已归档', '作废'];

export function getRoleName(roles: SupervisionRoleDef[], code: string): string {
  return roles.find((r) => r.code === code)?.name || code;
}

export function getRoleBadgeClass(code: string): string {
  switch (code) {
    case 'project_lead':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'project_manager':
    case 'chief_supervisor':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'document_controller':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'company_management':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    default:
      return 'bg-cyan-50 text-cyan-700 border-cyan-200';
  }
}

export function getStatusBadgeClass(status: string): string {
  switch (status) {
    case '已生效':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case '已归档':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case '作废':
      return 'bg-red-50 text-red-600 border-red-200';
    default:
      return 'bg-amber-50 text-amber-700 border-amber-200';
  }
}

export function formatFileSize(bytes?: number | null): string {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface CategoryOption {
  id: number;
  name: string;
  code: string;
  parent_id: number | null;
  is_active?: boolean;
  label: string;
  depth: number;
}

export function buildCategoryOptions(categories: any[]): CategoryOption[] {
  const rows = Array.isArray(categories) ? categories : [];
  const byParent = new Map<number | null, any[]>();
  for (const c of rows) {
    const key = c.parent_id === null || c.parent_id === undefined ? null : Number(c.parent_id);
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(c);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || Number(a.id) - Number(b.id));
  }
  const result: CategoryOption[] = [];
  const visited = new Set<number>();
  const walk = (parentId: number | null, depth: number) => {
    for (const c of byParent.get(parentId) || []) {
      const id = Number(c.id);
      if (visited.has(id)) continue;
      visited.add(id);
      result.push({
        id,
        name: c.name || '',
        code: c.code || '',
        parent_id: c.parent_id === null || c.parent_id === undefined ? null : Number(c.parent_id),
        is_active: c.is_active !== false,
        label: `${'　'.repeat(depth)}${c.name || ''}`,
        depth,
      });
      walk(id, depth + 1);
    }
  };
  walk(null, 0);
  // 兜底：孤立节点（父节点不可见/已删除）
  for (const c of rows) {
    const id = Number(c.id);
    if (!visited.has(id)) {
      result.push({
        id,
        name: c.name || '',
        code: c.code || '',
        parent_id: c.parent_id ?? null,
        is_active: c.is_active !== false,
        label: c.name || '',
        depth: 0,
      });
    }
  }
  return result;
}

export function suggestDocNumber(categoryCode: string | undefined, existingTotal: number): string {
  const prefix = String(categoryCode || 'DOC').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'DOC';
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const seq = String(Math.max(0, existingTotal) + 1).padStart(3, '0');
  return `${prefix}-${datePart}-${seq}`;
}

/** v21.0.1：浏览器可直接内联预览的格式（PDF/图片/文本） */
const PREVIEWABLE_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'txt', 'csv']);

export const NON_PREVIEWABLE_HINT = '该格式不支持在线预览，请下载后查看';

export function getFileExtension(fileName?: string | null): string {
  const name = String(fileName || '').trim();
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function isPreviewableFile(fileName?: string | null): boolean {
  return PREVIEWABLE_EXTENSIONS.has(getFileExtension(fileName));
}
