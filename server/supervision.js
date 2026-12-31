/**
 * 森宇监理业务系统一期 A（v21.0.0）后端路由
 *
 * 挂载方式（server/index.js）：
 *   app.use('/api/supervision', createSupervisionRouter({ supabase, supabaseAdmin, authMiddleware, ossClient }));
 *
 * 范围：项目立项入口（已有 projects 表）+ 项目团队/权限 + 项目资料中心。
 * 表结构见 server/sql/supervision-v21.0.0.sql（需指挥官在 Supabase SQL Editor 执行）。
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const { randomUUID } = require('crypto');
const { requireNonGuest } = require('./permissions');

// ============================================================
// 集中角色配置（后续扩充只需维护此处；前端通过 /meta 获取展示名称）
// ============================================================
const ROLE_DEFINITIONS = [
  { code: 'project_lead',           name: '项目总负责人',       readOnly: false },
  { code: 'project_manager',        name: '项目经理',           readOnly: false },
  { code: 'chief_supervisor',       name: '总监理工程师',       readOnly: false },
  { code: 'supervisor_rep',         name: '总监理工程师代表',   readOnly: false },
  { code: 'professional_supervisor', name: '专业监理工程师',    readOnly: false },
  { code: 'safety_supervisor',      name: '安全监理',           readOnly: false },
  { code: 'site_supervisor',        name: '现场监理/监理员',    readOnly: false },
  { code: 'document_controller',    name: '资料员',             readOnly: false },
  { code: 'company_management',     name: '公司管理层（只读）', readOnly: true  },
];
const ROLE_MAP = Object.fromEntries(ROLE_DEFINITIONS.map((r) => [r.code, r]));

const TEAM_MANAGER_ROLES = new Set(['project_lead', 'project_manager', 'chief_supervisor']);
const DOC_MANAGER_ROLES = new Set([
  'project_lead',
  'project_manager',
  'chief_supervisor',
  'document_controller',
]);

const DOC_STATUSES = ['草稿', '已生效', '已归档', '作废'];

const TABLE_MEMBERS = 'project_members';
const TABLE_CATEGORIES = 'supervision_doc_categories';
const TABLE_TEMPLATES = 'supervision_doc_templates';
const TABLE_DOCUMENTS = 'supervision_documents';
const TABLE_VERSIONS = 'supervision_document_versions';

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

// v21.0.1：签名 URL 的 Content-Type 推断（优先使用记录中的 file_type/mimetype，缺失或泛化时按扩展名推断）
const MIME_BY_EXTENSION = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.7z': 'application/x-7z-compressed',
  '.dwg': 'application/acad',
};
const GENERIC_MIME_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

// v21.0.3：同源预览代理白名单（按扩展名判定，不直接信任上传时记录的 mimetype）
const PREVIEW_MIME_BY_EXTENSION = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

function getPreviewMimeType(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return PREVIEW_MIME_BY_EXTENSION[ext] || null;
}

function inferContentType(fileType, fileName) {
  const recorded = String(fileType || '').split(';')[0].trim().toLowerCase();
  if (recorded && !GENERIC_MIME_TYPES.has(recorded)) {
    // 保留原始参数（如 charset）
    const raw = String(fileType || '').trim();
    if (raw.toLowerCase().startsWith(recorded)) return raw;
    return recorded;
  }
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return MIME_BY_EXTENSION[ext] || 'application/octet-stream';
}

function encodeRFC5987Value(value) {
  return encodeURIComponent(String(value || '')).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function buildContentDisposition(disposition, fileName) {
  const name = String(fileName || 'file');
  const ext = path.extname(name);
  const asciiExt = /^\.[a-z0-9]{1,10}$/i.test(ext) ? ext.toLowerCase() : '';
  // filename 仅作 ASCII 兼容回退，真实（含中文）文件名通过 RFC 5987 filename* 以 UTF-8 传递
  return `${disposition}; filename="file${asciiExt}"; filename*=UTF-8''${encodeRFC5987Value(name)}`;
}

function normalizeTitleForCompare(value) {
  return String(value ?? '').trim().toLowerCase();
}

function normalizeDocNumberForCompare(value) {
  return String(value ?? '').trim();
}

const DUPLICATE_DOCUMENT_MESSAGE =
  '该分类下已有同名同编号资料：如为新版本请在原资料详情点击「新增版本」；如确需新建请修改标题或填写不同资料编号';

async function findDuplicateDocument(getDb, { projectId, categoryId, title, docNumber, excludeDocId }) {
  let query = getDb()
    .from(TABLE_DOCUMENTS)
    .select('id, title, doc_number, category_id')
    .eq('project_id', projectId)
    .eq('is_deleted', false);
  if (categoryId === null || categoryId === undefined) {
    query = query.is('category_id', null);
  } else {
    query = query.eq('category_id', categoryId);
  }
  const { data, error } = await query;
  if (error) throw error;
  const targetTitle = normalizeTitleForCompare(title);
  const targetNumber = normalizeDocNumberForCompare(docNumber);
  return (
    (data || []).find((row) => {
      if (excludeDocId && Number(row.id) === Number(excludeDocId)) return false;
      return (
        normalizeTitleForCompare(row.title) === targetTitle &&
        normalizeDocNumberForCompare(row.doc_number) === targetNumber
      );
    }) || null
  );
}
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.heif'];
const ALLOWED_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv',
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.heif',
  '.zip', '.rar', '.7z', '.dwg',
];

const MIGRATION_ERROR_MESSAGE =
  '监理业务数据表尚未初始化，请指挥官在 Supabase SQL Editor 执行 server/sql/supervision-v21.0.0.sql';

// ============================================================
// 基础工具
// ============================================================
function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function isMissingRelationError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  // PostgreSQL undefined_table / Supabase PostgREST schema cache missing table
  if (code === '42P01' || code === 'PGRST205') return true;
  const message = String(error.message || '');
  // Only explicit table/relation missing messages; never generic "... does not exist ..."
  // (e.g. OSS "The OSS Access Key Id you provided does not exist in our records.").
  return (
    /relation\s+"?[\w.]+"?\s+does not exist/i.test(message) ||
    /table\s+"?[\w.]+"?\s+does not exist/i.test(message) ||
    /Could not find the table\s+'?[\w.]+'?\s+in the schema cache/i.test(message)
  );
}

function isOssError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const name = String(error.name || '');
  const message = String(error.message || '');
  if (['InvalidAccessKeyId', 'AccessDenied', 'NoSuchBucket', 'NoSuchKey', 'SignatureDoesNotMatch', 'AccessKeyDisabled', 'RequestTimeTooSkewed'].includes(code)) {
    return true;
  }
  if (error.requestId && /Error$/.test(name)) return true;
  return /OSS Access Key Id|aliyuncs\.com/i.test(message);
}

function sendError(res, error, fallbackStatus = 500) {
  console.error('❌ [Supervision]', error?.code ? `[${error.code}]` : '', error?.message || error);
  if (isMissingRelationError(error)) {
    return res.status(503).json({
      success: false,
      code: 'SUPERVISION_MIGRATION_REQUIRED',
      error: MIGRATION_ERROR_MESSAGE,
    });
  }
  if (isOssError(error)) {
    return res.status(502).json({
      success: false,
      code: 'OSS_ERROR',
      errorCode: error?.code || null,
      error: error?.message || 'OSS 服务调用失败',
    });
  }
  if (error?.code === '23505') {
    return res.status(409).json({
      success: false,
      code: 'SUPERVISION_DUPLICATE',
      error: '记录已存在（唯一性冲突）',
    });
  }
  if (error?.code === '23503') {
    return res.status(400).json({
      success: false,
      code: error.code,
      error: '关联数据不存在',
    });
  }
  if (error?.code === '22P02') {
    return res.status(400).json({ success: false, error: '参数格式不正确' });
  }
  return res.status(fallbackStatus).json({
    success: false,
    error: error?.message || 'Internal Server Error',
  });
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch((err) => {
      if (res.headersSent) return next(err);
      return sendError(res, err);
    });
  };
}

function getClient(getDb) {
  return getDb();
}

function stripEnterpriseSuffix(name) {
  return String(name || '').replace(/[（(]企业[)）]\s*$/, '').trim();
}

function getUserContext(req) {
  const u = req.user || {};
  const identityValues = [u.id, u.user_id, u.userId, u.openId]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).trim());
  const stableKey =
    (u.id !== undefined && u.id !== null && String(u.id).trim() !== '')
      ? String(u.id).trim()
      : (u.user_id || u.userId || u.openId || '');
  const auditKey = u.user_id || u.userId || u.openId || stableKey || '';
  const role = String(u.role || '');
  const isAdmin = role === 'super_admin' || role === 'sys_admin';
  const isExecutive = isAdmin || u.roles?.dashboard === true;
  return {
    raw: u,
    numericId: parsePositiveInt(u.id),
    stableKey,
    auditKey,
    name: u.name || '',
    role,
    isAdmin,
    isExecutive,
    identitySet: new Set(identityValues),
  };
}

function leaderMatchesProject(project, userCtx) {
  const leader = String(project?.['项目负责人'] || '').trim();
  if (!leader) return false;
  const names = [userCtx.name, stripEnterpriseSuffix(userCtx.name)]
    .filter(Boolean)
    .map((n) => String(n).trim())
    .filter(Boolean);
  return names.some((n) => leader.includes(n));
}

function isSupervisionProject(project) {
  const category = String(project?.['服务类别'] || '');
  const businessType = String(project?.['业务类型'] || '');
  return category.includes('监理') || businessType.includes('监理');
}

function isImageFile(file, fileName) {
  const mime = String(file?.mimetype || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const ext = path.extname(String(fileName || file?.originalname || '')).toLowerCase();
  return IMAGE_EXTENSIONS.includes(ext);
}

function normalizeFileName(originalName, explicitName) {
  if (explicitName && String(explicitName).trim()) return String(explicitName).trim();
  const raw = String(originalName || 'file');
  try {
    const fixed = Buffer.from(raw, 'latin1').toString('utf8');
    if (fixed && !fixed.includes('\uFFFD') && /[^\x00-\x7F]/.test(fixed)) {
      return fixed;
    }
  } catch (_) {
    // ignore
  }
  return raw;
}

function sanitizeKeyword(value) {
  return String(value || '').replace(/[,()%_\\*]/g, '').trim().slice(0, 60);
}

function isValidDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime());
}

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value === 'boolean') return value;
  return ['true', '1', 'yes', 'on'].includes(String(value).toLowerCase());
}

// ============================================================
// 数据访问辅助
// ============================================================
async function loadProject(getDb, projectId) {
  const { data, error } = await getDb()
    .from('projects')
    .select('*')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

async function loadMembersForProjects(getDb, projectIds) {
  if (!projectIds || projectIds.length === 0) {
    return { available: true, rows: [] };
  }
  const { data, error } = await getDb()
    .from(TABLE_MEMBERS)
    .select('*')
    .in('project_id', projectIds)
    .order('id', { ascending: true });
  if (error) {
    if (isMissingRelationError(error)) {
      return { available: false, rows: [], error };
    }
    throw error;
  }
  return { available: true, rows: data || [] };
}

async function loadProjectMembers(getDb, projectId) {
  const { data, error } = await getDb()
    .from(TABLE_MEMBERS)
    .select('*')
    .eq('project_id', projectId)
    .order('id', { ascending: true });
  if (error) {
    if (isMissingRelationError(error)) {
      return { available: false, rows: [], error };
    }
    throw error;
  }
  return { available: true, rows: data || [] };
}

function buildAccess(project, userCtx, memberRows) {
  const rows = memberRows || [];
  // 仅按当前登录用户的 sys_user_id 过滤出“我的成员行”；非成员 myRows 为空、explicitRoles 为空
  const isMyRow = (row) => {
    if (!row) return false;
    if (userCtx.numericId !== null) {
      return Number(row.sys_user_id) === Number(userCtx.numericId);
    }
    return userCtx.identitySet.has(String(row.sys_user_id));
  };
  const myRows = rows.filter(isMyRow);
  const isMember = myRows.length > 0;
  const explicitRoles = [...new Set(myRows.map((r) => r.role_code).filter(Boolean))];
  const isProjectLeader = leaderMatchesProject(project, userCtx);
  const hasNonReadOnlyRole = explicitRoles.some((code) => {
    const def = ROLE_MAP[code];
    return def ? !def.readOnly : false;
  });

  const canView = userCtx.isAdmin || userCtx.isExecutive || isProjectLeader || isMember;
  const canManageTeam =
    userCtx.isAdmin ||
    isProjectLeader ||
    explicitRoles.some((code) => TEAM_MANAGER_ROLES.has(code));
  const canCreateDocument =
    userCtx.isAdmin ||
    isProjectLeader ||
    (isMember && hasNonReadOnlyRole);
  const canManageTemplates = userCtx.isAdmin;

  const permissions = {
    isAdmin: userCtx.isAdmin,
    isExecutive: userCtx.isExecutive,
    isProjectLeader,
    isMember,
    memberRoles: explicitRoles,
    canView,
    canDownload: canView,
    canUpload: canCreateDocument,
    canCreateDocument,
    canManageTeam,
    canManageTemplates,
  };

  return {
    permissions,
    memberRoles: explicitRoles,
    isProjectLeader,
    isMember,
  };
}

function canModifyDocument(doc, access, userCtx) {
  if (!doc || !access) return false;
  const p = access.permissions;
  // 管理员 / 项目负责人（含现有项目负责人字段匹配）始终放行
  if (p.isAdmin || p.isProjectLeader) return true;
  // 非管理员/项目负责人：必须至少拥有一个非只读成员角色（canUpload 已含 isMember && hasNonReadOnlyRole）
  // 只读角色（如 company_management）即使曾上传过资料也不再按“上传者本人”放行
  if (!p.canUpload) return false;
  if ((access.memberRoles || []).some((code) => DOC_MANAGER_ROLES.has(code))) return true;
  if (doc.created_by && userCtx.identitySet.has(String(doc.created_by))) return true;
  return false;
}

function mapProjectSummary(project) {
  return {
    id: project.id,
    name: project['项目名称'] || '',
    contractNumber: project['合同编号'] || '',
    serviceCategory: project['服务类别'] || '',
    businessType: project['业务类型'] || '',
    status: project['项目状态'] || '',
    projectLeader: project['项目负责人'] || '',
    department: project['所属部门'] || '',
    partnerUnit: project['合作单位'] || '',
    contractAmount: project['合同金额'] ?? null,
    signedDate: project['签订日期'] || null,
    plannedStartDate: project['计划开始时间'] || null,
    plannedEndDate: project['计划结束日期'] || null,
    currentProgress: project['当前进度'] ?? null,
    projectAddress: project['项目地址'] || '',
    remark: project['备注'] || '',
    createdAt: project.created_at || null,
  };
}

async function writeAudit(getDb, req, { action, targetType, targetId, detail }) {
  const userCtx = getUserContext(req);
  const entry = {
    user_id: userCtx.auditKey || null,
    union_id: req.user?.union_id || req.user?.unionId || null,
    name: userCtx.name || '',
    action,
    target_type: targetType,
    target_id: targetId === undefined || targetId === null ? null : String(targetId),
    detail: detail || {},
    ip_address: req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '',
    created_at: new Date().toISOString(),
  };
  try {
    const { error } = await getDb().from('sys_audit_logs').insert(entry);
    if (error) {
      console.warn('⚠️ [Supervision] 审计日志写入失败（非致命）:', error.message);
    }
  } catch (e) {
    console.warn('⚠️ [Supervision] 审计日志写入异常（非致命）:', e.message);
  }
}

function collectCategoryIds(allCategories, rootId) {
  const ids = new Set([Number(rootId)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of allCategories || []) {
      if (c.parent_id !== null && c.parent_id !== undefined && ids.has(Number(c.parent_id)) && !ids.has(Number(c.id))) {
        ids.add(Number(c.id));
        changed = true;
      }
    }
  }
  return [...ids];
}

// ============================================================
// 路由
// ============================================================
function createSupervisionRouter({ supabase, supabaseAdmin, authMiddleware, ossClient }) {
  const router = express.Router();
  const getDb = () => supabaseAdmin || supabase;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_DOCUMENT_BYTES },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        return cb(new Error(`不支持的文件类型（${ext || '未知'}），仅支持常见文档/图片/压缩包`));
      }
      return cb(null, true);
    },
  });

  function uploadSingle(req, res, next) {
    upload.single('file')(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ success: false, error: '文件大小不能超过 20MB' });
      }
      return res.status(400).json({ success: false, error: err.message || '文件上传失败' });
    });
  }

  function validateUploadedFile(req, res) {
    if (!req.file) {
      res.status(400).json({ success: false, error: '请选择要上传的文件' });
      return false;
    }
    const displayName = normalizeFileName(req.file.originalname, req.body?.file_name);
    if (isImageFile(req.file, displayName) && req.file.size > MAX_IMAGE_BYTES) {
      res.status(413).json({ success: false, error: '图片大小不能超过 10MB' });
      return false;
    }
    if (!ossClient) {
      res.status(500).json({ success: false, error: '未配置 OSS，文件存储不可用' });
      return false;
    }
    return true;
  }

  async function putOssFile(key, file) {
    await ossClient.put(key, file.buffer, {
      headers: { 'Content-Type': file.mimetype || 'application/octet-stream' },
    });
  }

  async function safeDeleteOss(key) {
    if (!ossClient || !key) return;
    try {
      await ossClient.delete(key);
    } catch (e) {
      console.warn('⚠️ [Supervision] 回滚删除 OSS 文件失败（非致命）:', e.message);
    }
  }

  function signFileUrl(ossKey, fileName, mode) {
    const disposition = mode === 'download' ? 'attachment' : 'inline';
    // v21.0.2：阿里云 OSS GET 签名不支持 response-content-type（0017-00000902: Can not override response header on content-type），禁止再加。
    // 文件 Content-Type 由上传时 putOssFile 写入的对象元数据提供，不要通过 GET 签名覆盖。
    // preview 走 inline（浏览器内联打开），download 走 attachment（保留正确文件名）；仅设置 content-disposition 与 expires。
    const signOpts = {
      expires: 3600,
      response: {
        'content-disposition': buildContentDisposition(disposition, fileName),
      },
    };
    return ossClient.signatureUrl(ossKey, signOpts);
  }

  // v21.0.3：同源预览代理——由本服务端读取 OSS 对象并直接内联返回，绕过 OSS 默认域名强制下载策略。
  async function sendOssPreview(req, res, { ossKey, fileName, fallbackSize }) {
    const contentType = getPreviewMimeType(fileName);
    if (!contentType) {
      res.status(415).json({
        success: false,
        code: 'PREVIEW_FORMAT_UNSUPPORTED',
        error: '该格式不支持在线预览，请下载后查看',
      });
      return;
    }
    if (!ossClient) {
      res.status(500).json({ success: false, error: '未配置 OSS' });
      return;
    }

    const rawRange = typeof req.headers?.range === 'string' ? req.headers.range.trim() : '';
    const rangeHeader = /^bytes=\d*-\d*$/.test(rawRange) ? rawRange : null;

    let result;
    try {
      if (typeof ossClient.getStream === 'function') {
        // 优先流式读取（不在内存中缓存整个文件）；透传 Range 以支持 PDF 浏览器分片读取
        const options = {};
        if (rangeHeader) options.headers = { Range: rangeHeader };
        result = await ossClient.getStream(ossKey, options);
      } else {
        // 兼容降级：客户端无 getStream 时一次性读取 Buffer（受现有 20MB 单文件上限约束，内存峰值约等于文件大小）
        const got = await ossClient.get(ossKey, rangeHeader ? { headers: { Range: rangeHeader } } : undefined);
        const buf = got?.content;
        if (!Buffer.isBuffer(buf)) throw new Error('OSS 返回内容不是 Buffer');
        const { Readable } = require('stream');
        result = {
          stream: Readable.from(buf),
          res: {
            status: Number(got?.res?.status) || 200,
            headers: got?.res?.headers || { 'content-length': String(buf.length) },
          },
        };
      }
    } catch (err) {
      console.error('❌ [Supervision] 预览读取 OSS 失败:', err?.code || '', err?.message || err);
      res.status(502).json({
        success: false,
        code: 'OSS_ERROR',
        errorCode: err?.code || null,
        error: '读取文件失败，请稍后重试或下载查看',
      });
      return;
    }

    const stream = result?.stream;
    const ossRes = result?.res || {};
    const ossHeaders = ossRes.headers || {};
    const status = Number(ossRes.status) === 206 ? 206 : 200;
    const contentLengthRaw = ossHeaders['content-length'] ?? ossHeaders['Content-Length'];
    const contentLength = contentLengthRaw === undefined || contentLengthRaw === null || contentLengthRaw === ''
      ? NaN
      : Number(contentLengthRaw);
    if (Number.isFinite(contentLength) && contentLength > MAX_DOCUMENT_BYTES) {
      if (stream && typeof stream.destroy === 'function') stream.destroy();
      res.status(413).json({ success: false, error: '文件大小不能超过 20MB' });
      return;
    }
    if (!stream || typeof stream.pipe !== 'function') {
      res.status(502).json({
        success: false,
        code: 'OSS_ERROR',
        error: '读取文件失败，请稍后重试或下载查看',
      });
      return;
    }

    let contentLengthValue = null;
    if (Number.isFinite(contentLength) && contentLength >= 0) {
      contentLengthValue = contentLength;
    } else if (
      fallbackSize !== undefined &&
      fallbackSize !== null &&
      Number.isFinite(Number(fallbackSize)) &&
      Number(fallbackSize) >= 0
    ) {
      contentLengthValue = Number(fallbackSize);
    }

    res.status(status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', buildContentDisposition('inline', fileName));
    if (contentLengthValue !== null) {
      res.setHeader('Content-Length', String(contentLengthValue));
    }
    const contentRange = ossHeaders['content-range'] || ossHeaders['Content-Range'];
    if (status === 206 && contentRange) {
      res.setHeader('Content-Range', String(contentRange));
    }
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    let failed = false;
    const failStream = (err) => {
      if (failed) return;
      failed = true;
      console.error('❌ [Supervision] 预览流传输失败:', err?.message || err);
      if (!res.headersSent) {
        res.removeHeader('Content-Type');
        res.removeHeader('Content-Disposition');
        res.removeHeader('Content-Length');
        res.removeHeader('Content-Range');
        res.removeHeader('Accept-Ranges');
        res.removeHeader('Cache-Control');
        res.removeHeader('X-Content-Type-Options');
        res.status(502).json({
          success: false,
          code: 'OSS_ERROR',
          error: '读取文件失败，请稍后重试或下载查看',
        });
      } else {
        res.destroy(err instanceof Error ? err : undefined);
      }
    };
    stream.on('error', failStream);
    res.on('close', () => {
      if (stream && !stream.destroyed && typeof stream.destroy === 'function') stream.destroy();
    });
    stream.pipe(res);
  }

  router.use(authMiddleware, requireNonGuest);

  // ============================================================
  // Meta：角色配置/状态/上传限制
  // ============================================================
  router.get('/meta', (req, res) => {
    res.json({
      success: true,
      data: {
        roles: ROLE_DEFINITIONS,
        statuses: DOC_STATUSES,
        maxUploadBytes: MAX_DOCUMENT_BYTES,
        maxImageBytes: MAX_IMAGE_BYTES,
        allowedExtensions: ALLOWED_EXTENSIONS,
      },
    });
  });

  // ============================================================
  // 监理项目列表（沿用 projects 表，仅筛选服务类别/业务类型含“监理”）
  // ============================================================
  router.get('/projects', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    const { data: projects, error } = await getDb()
      .from('projects')
      .select('*')
      .neq('项目状态', '已删除')
      .order('created_at', { ascending: false });
    if (error) throw error;

    const supervisionProjects = (projects || []).filter(isSupervisionProject);
    const ids = supervisionProjects.map((p) => p.id);
    const membersResult = await loadMembersForProjects(getDb, ids);
    const byProject = new Map();
    for (const row of membersResult.rows) {
      const key = Number(row.project_id);
      if (!byProject.has(key)) byProject.set(key, []);
      byProject.get(key).push(row);
    }

    const items = [];
    for (const project of supervisionProjects) {
      const rows = byProject.get(Number(project.id)) || [];
      const access = buildAccess(project, userCtx, rows);
      if (!access.permissions.canView) continue;
      items.push({
        ...mapProjectSummary(project),
        memberCount: rows.length,
        memberUserCount: new Set(rows.map((r) => Number(r.sys_user_id))).size,
        myRoles: access.memberRoles,
        permissions: access.permissions,
      });
    }

    res.json({
      success: true,
      data: items,
      meta: {
        total: items.length,
        supervisionProjectTotal: supervisionProjects.length,
        membersTableReady: membersResult.available,
      },
    });
  }));

  // ============================================================
  // 项目概览 + 当前用户权限
  // ============================================================
  router.get('/projects/:id', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ success: false, error: '无效的项目 ID' });

    const project = await loadProject(getDb, projectId);
    if (!project || !isSupervisionProject(project)) {
      return res.status(404).json({ success: false, error: '监理项目不存在' });
    }

    const userCtx = getUserContext(req);
    const membersResult = await loadProjectMembers(getDb, projectId);
    const access = buildAccess(project, userCtx, membersResult.rows);
    if (!access.permissions.canView) {
      return res.status(403).json({ success: false, error: '无权访问该项目' });
    }

    res.json({
      success: true,
      data: {
        ...mapProjectSummary(project),
        memberCount: membersResult.rows.length,
        memberUserCount: new Set(membersResult.rows.map((r) => Number(r.sys_user_id))).size,
        myRoles: access.memberRoles,
        permissions: access.permissions,
        membersTableReady: membersResult.available,
        meta: {
          roles: ROLE_DEFINITIONS,
          statuses: DOC_STATUSES,
          maxUploadBytes: MAX_DOCUMENT_BYTES,
          allowedExtensions: ALLOWED_EXTENSIONS,
        },
      },
    });
  }));

  // ============================================================
  // 项目团队
  // ============================================================
  router.get('/projects/:id/members', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ success: false, error: '无效的项目 ID' });

    const project = await loadProject(getDb, projectId);
    if (!project || !isSupervisionProject(project)) {
      return res.status(404).json({ success: false, error: '监理项目不存在' });
    }

    const userCtx = getUserContext(req);
    const membersResult = await loadProjectMembers(getDb, projectId);
    const access = buildAccess(project, userCtx, membersResult.rows);
    if (!access.permissions.canView) {
      return res.status(403).json({ success: false, error: '无权访问该项目' });
    }

    const implicitLeader = {
      name: project['项目负责人'] || '',
      role_code: 'project_lead',
      role_name: ROLE_MAP.project_lead.name,
      implicit: true,
      note: '现有「项目负责人」字段，作为默认项目总负责人兼容入口',
    };

    if (!membersResult.available) {
      return res.json({
        success: true,
        data: {
          members: [],
          implicit_leader: implicitLeader,
          permissions: access.permissions,
          migration_required: true,
          error: MIGRATION_ERROR_MESSAGE,
        },
      });
    }

    const userIds = [...new Set(membersResult.rows.map((r) => Number(r.sys_user_id)).filter((n) => Number.isInteger(n) && n > 0))];
    let userMap = new Map();
    if (userIds.length > 0) {
      const { data: users, error: userErr } = await getDb()
        .from('sys_users')
        .select('id, name, department, position, status')
        .in('id', userIds);
      if (userErr) {
        console.warn('⚠️ [Supervision] 查询成员用户信息失败:', userErr.message);
      } else {
        userMap = new Map((users || []).map((u) => [Number(u.id), u]));
      }
    }

    const members = membersResult.rows.map((row) => {
      const user = userMap.get(Number(row.sys_user_id)) || null;
      return {
        id: row.id,
        project_id: row.project_id,
        sys_user_id: row.sys_user_id,
        role_code: row.role_code,
        role_name: ROLE_MAP[row.role_code]?.name || row.role_code,
        is_readonly_role: ROLE_MAP[row.role_code]?.readOnly === true,
        created_by: row.created_by,
        created_by_name: row.created_by_name,
        created_at: row.created_at,
        user: user
          ? {
              id: user.id,
              name: user.name || '',
              department: user.department || '',
              position: user.position || '',
              status: user.status || '',
            }
          : {
              id: Number(row.sys_user_id),
              name: `用户#${row.sys_user_id}`,
              department: '',
              position: '',
              status: '',
            },
      };
    });

    res.json({
      success: true,
      data: {
        members,
        implicit_leader: implicitLeader,
        permissions: access.permissions,
        migration_required: false,
      },
    });
  }));

  router.get('/projects/:id/users/search', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ success: false, error: '无效的项目 ID' });

    const project = await loadProject(getDb, projectId);
    if (!project || !isSupervisionProject(project)) {
      return res.status(404).json({ success: false, error: '监理项目不存在' });
    }

    const userCtx = getUserContext(req);
    const membersResult = await loadProjectMembers(getDb, projectId);
    const access = buildAccess(project, userCtx, membersResult.rows);
    if (!access.permissions.canManageTeam) {
      return res.status(403).json({ success: false, error: '无权管理该项目团队' });
    }

    const keyword = sanitizeKeyword(req.query.keyword);
    let query = getDb()
      .from('sys_users')
      .select('id, name, department, position, status')
      .order('name', { ascending: true })
      .limit(50);
    if (keyword) {
      query = query.or(`name.ilike.%${keyword}%,department.ilike.%${keyword}%`);
    }
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data: data || [] });
  }));

  router.post('/projects/:id/members', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ success: false, error: '无效的项目 ID' });

    const project = await loadProject(getDb, projectId);
    if (!project || !isSupervisionProject(project)) {
      return res.status(404).json({ success: false, error: '监理项目不存在' });
    }

    const userCtx = getUserContext(req);
    const membersResult = await loadProjectMembers(getDb, projectId);
    if (!membersResult.available) {
      errorMigration(res);
      return;
    }
    const access = buildAccess(project, userCtx, membersResult.rows);
    if (!access.permissions.canManageTeam) {
      return res.status(403).json({ success: false, error: '无权管理该项目团队' });
    }

    const sysUserId = parsePositiveInt(req.body?.sys_user_id);
    const roleCode = String(req.body?.role_code || '').trim();
    if (!sysUserId) return res.status(400).json({ success: false, error: '请选择有效用户' });
    if (!ROLE_MAP[roleCode]) return res.status(400).json({ success: false, error: '无效的角色编码' });

    const { data: targetUser, error: userErr } = await getDb()
      .from('sys_users')
      .select('id, name, department, position, status')
      .eq('id', sysUserId)
      .maybeSingle();
    if (userErr) throw userErr;
    if (!targetUser) return res.status(404).json({ success: false, error: '用户不存在' });
    if (targetUser.status === 'inactive') {
      return res.status(400).json({ success: false, error: '该用户账号已停用，不能加入项目团队' });
    }

    const { data: inserted, error: insertErr } = await getDb()
      .from(TABLE_MEMBERS)
      .insert({
        project_id: projectId,
        sys_user_id: sysUserId,
        role_code: roleCode,
        created_by: userCtx.stableKey || userCtx.auditKey,
        created_by_name: userCtx.name || '',
      })
      .select()
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return res.status(409).json({ success: false, error: '该成员已拥有此角色，无需重复添加' });
      }
      throw insertErr;
    }

    await writeAudit(getDb, req, {
      action: '新增项目成员',
      targetType: 'project_members',
      targetId: inserted.id,
      detail: {
        project_id: projectId,
        sys_user_id: sysUserId,
        user_name: targetUser.name || '',
        role_code: roleCode,
        role_name: ROLE_MAP[roleCode].name,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        ...inserted,
        role_name: ROLE_MAP[roleCode].name,
        is_readonly_role: ROLE_MAP[roleCode].readOnly === true,
        user: {
          id: targetUser.id,
          name: targetUser.name || '',
          department: targetUser.department || '',
          position: targetUser.position || '',
          status: targetUser.status || '',
        },
      },
    });
  }));

  router.put('/projects/:id/members/:memberId', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const memberId = parsePositiveInt(req.params.memberId);
    if (!projectId || !memberId) {
      return res.status(400).json({ success: false, error: '无效的项目或成员 ID' });
    }

    const project = await loadProject(getDb, projectId);
    if (!project || !isSupervisionProject(project)) {
      return res.status(404).json({ success: false, error: '监理项目不存在' });
    }

    const userCtx = getUserContext(req);
    const membersResult = await loadProjectMembers(getDb, projectId);
    if (!membersResult.available) {
      errorMigration(res);
      return;
    }
    const access = buildAccess(project, userCtx, membersResult.rows);
    if (!access.permissions.canManageTeam) {
      return res.status(403).json({ success: false, error: '无权管理该项目团队' });
    }

    const { data: member, error: findErr } = await getDb()
      .from(TABLE_MEMBERS)
      .select('*')
      .eq('id', memberId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!member) return res.status(404).json({ success: false, error: '团队成员不存在' });

    const roleCode = String(req.body?.role_code || '').trim();
    if (!ROLE_MAP[roleCode]) return res.status(400).json({ success: false, error: '无效的角色编码' });
    if (roleCode === member.role_code) {
      return res.json({ success: true, data: { ...member, role_name: ROLE_MAP[roleCode].name } });
    }

    const { data: updated, error: updateErr } = await getDb()
      .from(TABLE_MEMBERS)
      .update({ role_code: roleCode })
      .eq('id', memberId)
      .eq('project_id', projectId)
      .select()
      .single();
    if (updateErr) {
      if (updateErr.code === '23505') {
        return res.status(409).json({ success: false, error: '该成员已拥有目标角色，无需重复调整' });
      }
      throw updateErr;
    }

    await writeAudit(getDb, req, {
      action: '修改项目成员角色',
      targetType: 'project_members',
      targetId: memberId,
      detail: {
        project_id: projectId,
        sys_user_id: member.sys_user_id,
        old_role_code: member.role_code,
        old_role_name: ROLE_MAP[member.role_code]?.name || member.role_code,
        new_role_code: roleCode,
        new_role_name: ROLE_MAP[roleCode].name,
      },
    });

    res.json({
      success: true,
      data: {
        ...updated,
        role_name: ROLE_MAP[roleCode].name,
        is_readonly_role: ROLE_MAP[roleCode].readOnly === true,
      },
    });
  }));

  router.delete('/projects/:id/members/:memberId', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const memberId = parsePositiveInt(req.params.memberId);
    if (!projectId || !memberId) {
      return res.status(400).json({ success: false, error: '无效的项目或成员 ID' });
    }

    const project = await loadProject(getDb, projectId);
    if (!project || !isSupervisionProject(project)) {
      return res.status(404).json({ success: false, error: '监理项目不存在' });
    }

    const userCtx = getUserContext(req);
    const membersResult = await loadProjectMembers(getDb, projectId);
    if (!membersResult.available) {
      errorMigration(res);
      return;
    }
    const access = buildAccess(project, userCtx, membersResult.rows);
    if (!access.permissions.canManageTeam) {
      return res.status(403).json({ success: false, error: '无权管理该项目团队' });
    }

    const { data: member, error: findErr } = await getDb()
      .from(TABLE_MEMBERS)
      .select('*')
      .eq('id', memberId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!member) return res.status(404).json({ success: false, error: '团队成员不存在' });

    const { error: delErr } = await getDb()
      .from(TABLE_MEMBERS)
      .delete()
      .eq('id', memberId)
      .eq('project_id', projectId);
    if (delErr) throw delErr;

    await writeAudit(getDb, req, {
      action: '移除项目成员',
      targetType: 'project_members',
      targetId: memberId,
      detail: {
        project_id: projectId,
        sys_user_id: member.sys_user_id,
        role_code: member.role_code,
        role_name: ROLE_MAP[member.role_code]?.name || member.role_code,
      },
    });

    res.json({ success: true, message: '成员已移除' });
  }));

  // ============================================================
  // 资料分类
  // ============================================================
  router.get('/categories', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    let query = getDb()
      .from(TABLE_CATEGORIES)
      .select('*')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (!userCtx.isAdmin) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query;
    if (error) throw error;
    res.json({ success: true, data: data || [] });
  }));

  router.post('/categories', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    if (!userCtx.isAdmin) {
      return res.status(403).json({ success: false, error: '仅管理员可维护资料分类' });
    }
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ success: false, error: '分类名称不能为空' });
    const code = String(req.body?.code || '').trim() || `cat_${Date.now()}_${randomUUID().slice(0, 6)}`;
    const parentId = req.body?.parent_id ? parsePositiveInt(req.body.parent_id) : null;
    if (req.body?.parent_id && !parentId) {
      return res.status(400).json({ success: false, error: '无效的父分类 ID' });
    }
    if (parentId) {
      const { data: parent, error: parentErr } = await getDb()
        .from(TABLE_CATEGORIES)
        .select('id')
        .eq('id', parentId)
        .maybeSingle();
      if (parentErr) throw parentErr;
      if (!parent) return res.status(400).json({ success: false, error: '父分类不存在' });
    }
    const sortOrder = Number.isFinite(Number(req.body?.sort_order)) ? Number(req.body.sort_order) : 0;
    const isActive = parseBoolean(req.body?.is_active, true);

    const { data, error } = await getDb()
      .from(TABLE_CATEGORIES)
      .insert({ parent_id: parentId, code, name, sort_order: sortOrder, is_active: isActive })
      .select()
      .single();
    if (error) throw error;

    await writeAudit(getDb, req, {
      action: '新增资料分类',
      targetType: TABLE_CATEGORIES,
      targetId: data.id,
      detail: { code, name, parent_id: parentId, sort_order: sortOrder, is_active: isActive },
    });
    res.status(201).json({ success: true, data });
  }));

  router.put('/categories/:id', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    if (!userCtx.isAdmin) {
      return res.status(403).json({ success: false, error: '仅管理员可维护资料分类' });
    }
    const categoryId = parsePositiveInt(req.params.id);
    if (!categoryId) return res.status(400).json({ success: false, error: '无效的分类 ID' });

    const existingRes = await getDb()
      .from(TABLE_CATEGORIES)
      .select('*')
      .eq('id', categoryId)
      .maybeSingle();
    if (existingRes.error) throw existingRes.error;
    const existing = existingRes.data;
    if (!existing) return res.status(404).json({ success: false, error: '分类不存在' });

    const update = {};
    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) return res.status(400).json({ success: false, error: '分类名称不能为空' });
      update.name = name;
    }
    if (req.body?.parent_id !== undefined) {
      if (req.body.parent_id === null || req.body.parent_id === '') {
        update.parent_id = null;
      } else {
        const parentId = parsePositiveInt(req.body.parent_id);
        if (!parentId) return res.status(400).json({ success: false, error: '无效的父分类 ID' });
        if (parentId === categoryId) {
          return res.status(400).json({ success: false, error: '父分类不能是自身或自身的后代' });
        }
        // 禁止把父分类设为自身的后代，避免分类树出现环
        const catAllRes = await getDb()
          .from(TABLE_CATEGORIES)
          .select('id, parent_id');
        if (catAllRes.error) throw catAllRes.error;
        const descendantIds = collectCategoryIds(catAllRes.data || [], categoryId);
        if (descendantIds.includes(parentId)) {
          return res.status(400).json({ success: false, error: '父分类不能是自身或自身的后代' });
        }
        const parentRes = await getDb()
          .from(TABLE_CATEGORIES)
          .select('id')
          .eq('id', parentId)
          .maybeSingle();
        if (parentRes.error) throw parentRes.error;
        if (!parentRes.data) return res.status(400).json({ success: false, error: '父分类不存在' });
        update.parent_id = parentId;
      }
    }
    if (req.body?.sort_order !== undefined) {
      update.sort_order = Number.isFinite(Number(req.body.sort_order)) ? Number(req.body.sort_order) : 0;
    }
    if (req.body?.is_active !== undefined) {
      update.is_active = parseBoolean(req.body.is_active, true);
    }
    if (Object.keys(update).length === 0) {
      return res.json({ success: true, data: existing });
    }

    const { data, error } = await getDb()
      .from(TABLE_CATEGORIES)
      .update(update)
      .eq('id', categoryId)
      .select()
      .single();
    if (error) throw error;

    await writeAudit(getDb, req, {
      action: '修改资料分类',
      targetType: TABLE_CATEGORIES,
      targetId: categoryId,
      detail: { changes: update },
    });
    res.json({ success: true, data });
  }));

  // ============================================================
  // 资料模板库
  // ============================================================
  router.get('/templates', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    let query = getDb()
      .from(TABLE_TEMPLATES)
      .select('*')
      .order('created_at', { ascending: false });
    if (!userCtx.isAdmin) {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query;
    if (error) throw error;

    const categoryRes = await getDb()
      .from(TABLE_CATEGORIES)
      .select('id, name')
      .order('sort_order', { ascending: true });
    const catMap = new Map((categoryRes.data || []).map((c) => [Number(c.id), c.name]));

    res.json({
      success: true,
      data: (data || []).map((row) => ({
        ...row,
        category_name: row.category_id ? (catMap.get(Number(row.category_id)) || '') : '',
      })),
      permissions: { canManageTemplates: userCtx.isAdmin },
    });
  }));

  router.post('/templates', uploadSingle, asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    if (!userCtx.isAdmin) {
      return res.status(403).json({ success: false, error: '仅管理员可维护资料模板' });
    }
    if (!validateUploadedFile(req, res)) return;

    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ success: false, error: '模板名称不能为空' });

    let categoryId = null;
    if (req.body?.category_id) {
      categoryId = parsePositiveInt(req.body.category_id);
      if (!categoryId) return res.status(400).json({ success: false, error: '无效的分类 ID' });
      const catRes = await getDb()
        .from(TABLE_CATEGORIES)
        .select('id')
        .eq('id', categoryId)
        .maybeSingle();
      if (catRes.error) throw catRes.error;
      if (!catRes.data) return res.status(400).json({ success: false, error: '分类不存在' });
    }

    const displayName = normalizeFileName(req.file.originalname, req.body?.file_name);
    const ext = path.extname(displayName).toLowerCase() || '.bin';
    const ossKey = `supervision/templates/${Date.now()}-${randomUUID()}${ext}`;
    await putOssFile(ossKey, req.file);

    const record = {
      category_id: categoryId,
      name,
      form_code: req.body?.form_code ? String(req.body.form_code).trim() : null,
      version: String(req.body?.version || '').trim() || 'v1.0',
      file_name: displayName,
      file_type: req.file.mimetype || ext,
      file_size: req.file.size || 0,
      oss_key: ossKey,
      is_active: parseBoolean(req.body?.is_active, true),
      uploaded_by: userCtx.stableKey || userCtx.auditKey,
      uploaded_by_name: userCtx.name || '',
      remark: req.body?.remark ? String(req.body.remark).trim() : null,
    };

    const { data, error } = await getDb()
      .from(TABLE_TEMPLATES)
      .insert(record)
      .select()
      .single();
    if (error) {
      await safeDeleteOss(ossKey);
      throw error;
    }

    await writeAudit(getDb, req, {
      action: '上传资料模板',
      targetType: TABLE_TEMPLATES,
      targetId: data.id,
      detail: {
        name: record.name,
        form_code: record.form_code,
        version: record.version,
        category_id: record.category_id,
        file_name: record.file_name,
        is_active: record.is_active,
      },
    });
    res.status(201).json({ success: true, data });
  }));

  router.put('/templates/:id', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    if (!userCtx.isAdmin) {
      return res.status(403).json({ success: false, error: '仅管理员可维护资料模板' });
    }
    const templateId = parsePositiveInt(req.params.id);
    if (!templateId) return res.status(400).json({ success: false, error: '无效的模板 ID' });

    const existRes = await getDb()
      .from(TABLE_TEMPLATES)
      .select('*')
      .eq('id', templateId)
      .maybeSingle();
    if (existRes.error) throw existRes.error;
    if (!existRes.data) return res.status(404).json({ success: false, error: '模板不存在' });

    const update = {};
    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) return res.status(400).json({ success: false, error: '模板名称不能为空' });
      update.name = name;
    }
    if (req.body?.form_code !== undefined) {
      update.form_code = req.body.form_code ? String(req.body.form_code).trim() : null;
    }
    if (req.body?.version !== undefined) {
      update.version = String(req.body.version || '').trim() || 'v1.0';
    }
    if (req.body?.category_id !== undefined) {
      if (req.body.category_id === null || req.body.category_id === '') {
        update.category_id = null;
      } else {
        const cid = parsePositiveInt(req.body.category_id);
        if (!cid) return res.status(400).json({ success: false, error: '无效的分类 ID' });
        const catRes = await getDb()
          .from(TABLE_CATEGORIES)
          .select('id')
          .eq('id', cid)
          .maybeSingle();
        if (catRes.error) throw catRes.error;
        if (!catRes.data) return res.status(400).json({ success: false, error: '分类不存在' });
        update.category_id = cid;
      }
    }
    if (req.body?.is_active !== undefined) {
      update.is_active = parseBoolean(req.body.is_active, true);
    }
    if (req.body?.remark !== undefined) {
      update.remark = req.body.remark ? String(req.body.remark).trim() : null;
    }
    if (Object.keys(update).length === 0) {
      return res.json({ success: true, data: existRes.data });
    }

    const { data, error } = await getDb()
      .from(TABLE_TEMPLATES)
      .update(update)
      .eq('id', templateId)
      .select()
      .single();
    if (error) throw error;

    await writeAudit(getDb, req, {
      action: '修改资料模板',
      targetType: TABLE_TEMPLATES,
      targetId: templateId,
      detail: { changes: update },
    });
    res.json({ success: true, data });
  }));

  router.delete('/templates/:id', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    if (!userCtx.isAdmin) {
      return res.status(403).json({ success: false, error: '仅管理员可维护资料模板' });
    }
    const templateId = parsePositiveInt(req.params.id);
    if (!templateId) return res.status(400).json({ success: false, error: '无效的模板 ID' });

    const existRes = await getDb()
      .from(TABLE_TEMPLATES)
      .select('*')
      .eq('id', templateId)
      .maybeSingle();
    if (existRes.error) throw existRes.error;
    const existing = existRes.data;
    if (!existing) return res.status(404).json({ success: false, error: '模板不存在' });

    const { error } = await getDb()
      .from(TABLE_TEMPLATES)
      .delete()
      .eq('id', templateId);
    if (error) throw error;

    await writeAudit(getDb, req, {
      action: '删除资料模板',
      targetType: TABLE_TEMPLATES,
      targetId: templateId,
      detail: {
        name: existing.name,
        form_code: existing.form_code,
        version: existing.version,
        file_name: existing.file_name,
        oss_key: existing.oss_key,
      },
    });
    res.json({ success: true, message: '模板记录已删除（OSS 原文件保留）' });
  }));

  router.get('/templates/:id/signed-url', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    const templateId = parsePositiveInt(req.params.id);
    if (!templateId) return res.status(400).json({ success: false, error: '无效的模板 ID' });
    if (!ossClient) return res.status(500).json({ success: false, error: '未配置 OSS' });

    const { data: template, error } = await getDb()
      .from(TABLE_TEMPLATES)
      .select('*')
      .eq('id', templateId)
      .maybeSingle();
    if (error) throw error;
    if (!template || (!userCtx.isAdmin && !template.is_active)) {
      return res.status(404).json({ success: false, error: '模板不存在或已停用' });
    }
    const mode = req.query.mode === 'download' ? 'download' : 'preview';
    const contentType = inferContentType(template.file_type, template.file_name);
    const signedUrl = signFileUrl(template.oss_key, template.file_name, mode);
    res.json({
      success: true,
      signedUrl,
      file_name: template.file_name,
      content_type: contentType,
      file_type: template.file_type || null,
      mode,
      expiresIn: 3600,
    });
  }));

  // v21.0.3：模板同源预览代理（权限/启用规则与 signed-url 完全一致）
  router.get('/templates/:id/preview', asyncHandler(async (req, res) => {
    const userCtx = getUserContext(req);
    const templateId = parsePositiveInt(req.params.id);
    if (!templateId) return res.status(400).json({ success: false, error: '无效的模板 ID' });

    const { data: template, error } = await getDb()
      .from(TABLE_TEMPLATES)
      .select('*')
      .eq('id', templateId)
      .maybeSingle();
    if (error) throw error;
    if (!template || (!userCtx.isAdmin && !template.is_active)) {
      return res.status(404).json({ success: false, error: '模板不存在或已停用' });
    }

    await sendOssPreview(req, res, {
      ossKey: template.oss_key,
      fileName: template.file_name,
      fallbackSize: template.file_size,
    });
  }));

  // ============================================================
  // 项目资料
  // ============================================================
  async function getProjectAccessOr403(req, res, projectId) {
    const project = await loadProject(getDb, projectId);
    if (!project || !isSupervisionProject(project)) {
      res.status(404).json({ success: false, error: '监理项目不存在' });
      return null;
    }
    const userCtx = getUserContext(req);
    const membersResult = await loadProjectMembers(getDb, projectId);
    const access = buildAccess(project, userCtx, membersResult.rows);
    if (!access.permissions.canView) {
      res.status(403).json({ success: false, error: '无权访问该项目' });
      return null;
    }
    return { project, userCtx, membersResult, access };
  }

  router.get('/projects/:id/documents', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ success: false, error: '无效的项目 ID' });
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;

    let query = getDb()
      .from(TABLE_DOCUMENTS)
      .select('*', { count: 'exact' })
      .eq('project_id', projectId)
      .eq('is_deleted', false);

    const categoryId = req.query.category_id ? parsePositiveInt(req.query.category_id) : null;
    if (categoryId) {
      const catAll = await getDb().from(TABLE_CATEGORIES).select('id, parent_id');
      if (catAll.error) throw catAll.error;
      const ids = collectCategoryIds(catAll.data || [], categoryId);
      query = query.in('category_id', ids);
    }

    const keyword = sanitizeKeyword(req.query.keyword);
    if (keyword) {
      query = query.or(`title.ilike.%${keyword}%,doc_number.ilike.%${keyword}%`);
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const from = (page - 1) * limit;
    query = query.order('created_at', { ascending: false }).range(from, from + limit - 1);

    const { data: docs, error, count } = await query;
    if (error) throw error;

    const docIds = (docs || []).map((d) => d.id);
    const versionSummary = new Map();
    if (docIds.length > 0) {
      const { data: versions, error: verErr } = await getDb()
        .from(TABLE_VERSIONS)
        .select('id, document_id, version_no, file_name, file_type, file_size, change_note, uploaded_by_name, created_at')
        .in('document_id', docIds)
        .order('version_no', { ascending: false });
      if (verErr) throw verErr;
      for (const v of versions || []) {
        const key = Number(v.document_id);
        if (!versionSummary.has(key)) {
          versionSummary.set(key, { latest_version: v, version_count: 0 });
        }
        versionSummary.get(key).version_count += 1;
      }
    }

    const catRes = await getDb().from(TABLE_CATEGORIES).select('id, name, parent_id');
    if (catRes.error) throw catRes.error;
    const catMap = new Map((catRes.data || []).map((c) => [Number(c.id), c]));

    const data = (docs || []).map((doc) => {
      const summary = versionSummary.get(Number(doc.id)) || { latest_version: null, version_count: 0 };
      const cat = doc.category_id ? catMap.get(Number(doc.category_id)) : null;
      const docPerm = {
        canModify: canModifyDocument(doc, ctx.access, ctx.userCtx),
        canAddVersion: canModifyDocument(doc, ctx.access, ctx.userCtx),
        canDelete: canModifyDocument(doc, ctx.access, ctx.userCtx),
      };
      return {
        ...doc,
        category_name: cat?.name || '',
        latest_version: summary.latest_version,
        version_count: summary.version_count,
        permissions: docPerm,
      };
    });

    res.json({
      success: true,
      data,
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    });
  }));

  router.get('/projects/:id/documents/:docId', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const docId = parsePositiveInt(req.params.docId);
    if (!projectId || !docId) return res.status(400).json({ success: false, error: '无效的项目或资料 ID' });
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;

    const { data: doc, error } = await getDb()
      .from(TABLE_DOCUMENTS)
      .select('*')
      .eq('id', docId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (error) throw error;
    if (!doc || doc.is_deleted) return res.status(404).json({ success: false, error: '资料不存在' });

    const { data: versions, error: verErr } = await getDb()
      .from(TABLE_VERSIONS)
      .select('*')
      .eq('document_id', docId)
      .order('version_no', { ascending: false });
    if (verErr) throw verErr;

    let categoryName = '';
    if (doc.category_id) {
      const catRes = await getDb()
        .from(TABLE_CATEGORIES)
        .select('name')
        .eq('id', doc.category_id)
        .maybeSingle();
      if (!catRes.error && catRes.data) categoryName = catRes.data.name;
    }

    const canModify = canModifyDocument(doc, ctx.access, ctx.userCtx);
    res.json({
      success: true,
      data: {
        ...doc,
        category_name: categoryName,
        versions: versions || [],
        permissions: {
          canModify,
          canAddVersion: canModify,
          canDelete: canModify,
        },
      },
    });
  }));

  router.post('/projects/:id/documents', uploadSingle, asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    if (!projectId) return res.status(400).json({ success: false, error: '无效的项目 ID' });
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;

    if (!ctx.access.permissions.canCreateDocument) {
      return res.status(403).json({ success: false, error: '无权上传项目资料（只读角色/非项目成员）' });
    }
    if (!validateUploadedFile(req, res)) return;

    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ success: false, error: '资料标题不能为空' });

    const categoryId = parsePositiveInt(req.body?.category_id);
    if (!categoryId) return res.status(400).json({ success: false, error: '请选择资料分类' });
    const catRes = await getDb()
      .from(TABLE_CATEGORIES)
      .select('id')
      .eq('id', categoryId)
      .maybeSingle();
    if (catRes.error) throw catRes.error;
    if (!catRes.data) return res.status(400).json({ success: false, error: '资料分类不存在' });

    const docDate = req.body?.doc_date ? String(req.body.doc_date).trim() : null;
    if (docDate && !isValidDateString(docDate)) {
      return res.status(400).json({ success: false, error: '资料日期格式应为 YYYY-MM-DD' });
    }
    const status = String(req.body?.status || '草稿').trim() || '草稿';
    if (!DOC_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, error: `资料状态只能是：${DOC_STATUSES.join(' / ')}` });
    }

    // v21.0.1：应用层查重必须放在写入 OSS 之前，避免被 409 拦下后留下孤儿 OSS 对象
    const normalizedDocNumber = req.body?.doc_number ? String(req.body.doc_number).trim() : null;
    const duplicate = await findDuplicateDocument(getDb, {
      projectId,
      categoryId,
      title,
      docNumber: normalizedDocNumber,
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        code: 'SUPERVISION_DOCUMENT_DUPLICATE',
        error: DUPLICATE_DOCUMENT_MESSAGE,
      });
    }

    const displayName = normalizeFileName(req.file.originalname, req.body?.file_name);
    const ext = path.extname(displayName).toLowerCase() || '.bin';
    const ossKey = `supervision/projects/${projectId}/documents/${Date.now()}-${randomUUID()}${ext}`;
    await putOssFile(ossKey, req.file);

    const { data: doc, error: docErr } = await getDb()
      .from(TABLE_DOCUMENTS)
      .insert({
        project_id: projectId,
        category_id: categoryId,
        title,
        doc_number: normalizedDocNumber,
        doc_date: docDate,
        status,
        remark: req.body?.remark ? String(req.body.remark).trim() : null,
        is_deleted: false,
        created_by: ctx.userCtx.stableKey || ctx.userCtx.auditKey,
        created_by_name: ctx.userCtx.name || '',
        updated_by: ctx.userCtx.stableKey || ctx.userCtx.auditKey,
        updated_by_name: ctx.userCtx.name || '',
      })
      .select()
      .single();
    if (docErr) {
      await safeDeleteOss(ossKey);
      throw docErr;
    }

    const { data: version, error: verErr } = await getDb()
      .from(TABLE_VERSIONS)
      .insert({
        document_id: doc.id,
        version_no: 1,
        file_name: displayName,
        file_type: req.file.mimetype || ext,
        file_size: req.file.size || 0,
        oss_key: ossKey,
        change_note: req.body?.change_note ? String(req.body.change_note).trim() : '初始版本',
        uploaded_by: ctx.userCtx.stableKey || ctx.userCtx.auditKey,
        uploaded_by_name: ctx.userCtx.name || '',
      })
      .select()
      .single();
    if (verErr) {
      await getDb().from(TABLE_DOCUMENTS).delete().eq('id', doc.id);
      await safeDeleteOss(ossKey);
      throw verErr;
    }

    await writeAudit(getDb, req, {
      action: '上传项目资料',
      targetType: TABLE_DOCUMENTS,
      targetId: doc.id,
      detail: {
        project_id: projectId,
        title: doc.title,
        doc_number: doc.doc_number,
        category_id: categoryId,
        version_no: 1,
        file_name: displayName,
        file_size: req.file.size || 0,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        ...doc,
        versions: [version],
        permissions: { canModify: true, canAddVersion: true, canDelete: true },
      },
    });
  }));

  router.put('/projects/:id/documents/:docId', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const docId = parsePositiveInt(req.params.docId);
    if (!projectId || !docId) return res.status(400).json({ success: false, error: '无效的项目或资料 ID' });
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;

    const { data: doc, error } = await getDb()
      .from(TABLE_DOCUMENTS)
      .select('*')
      .eq('id', docId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (error) throw error;
    if (!doc || doc.is_deleted) return res.status(404).json({ success: false, error: '资料不存在' });
    if (!canModifyDocument(doc, ctx.access, ctx.userCtx)) {
      return res.status(403).json({ success: false, error: '无权修改该资料（仅上传者本人/资料员/项目总负责人/项目经理/总监理工程师/管理员）' });
    }

    const update = {};
    if (req.body?.title !== undefined) {
      const title = String(req.body.title || '').trim();
      if (!title) return res.status(400).json({ success: false, error: '资料标题不能为空' });
      update.title = title;
    }
    if (req.body?.category_id !== undefined) {
      const cid = parsePositiveInt(req.body.category_id);
      if (!cid) return res.status(400).json({ success: false, error: '请选择有效分类' });
      const catRes = await getDb()
        .from(TABLE_CATEGORIES)
        .select('id')
        .eq('id', cid)
        .maybeSingle();
      if (catRes.error) throw catRes.error;
      if (!catRes.data) return res.status(400).json({ success: false, error: '资料分类不存在' });
      update.category_id = cid;
    }
    if (req.body?.doc_number !== undefined) {
      update.doc_number = req.body.doc_number ? String(req.body.doc_number).trim() : null;
    }
    if (req.body?.doc_date !== undefined) {
      const d = req.body.doc_date ? String(req.body.doc_date).trim() : null;
      if (d && !isValidDateString(d)) {
        return res.status(400).json({ success: false, error: '资料日期格式应为 YYYY-MM-DD' });
      }
      update.doc_date = d;
    }
    if (req.body?.status !== undefined) {
      const status = String(req.body.status || '').trim();
      if (!DOC_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: `资料状态只能是：${DOC_STATUSES.join(' / ')}` });
      }
      update.status = status;
    }
    if (req.body?.remark !== undefined) {
      update.remark = req.body.remark ? String(req.body.remark).trim() : null;
    }
    if (Object.keys(update).length === 0) {
      return res.status(400).json({ success: false, error: '没有需要更新的字段' });
    }

    // v21.0.1：PUT 同样做同名同编号查重（排除当前资料自身）；仅当标题/分类/编号发生变化时校验
    const effectiveTitle = update.title !== undefined ? update.title : doc.title;
    const effectiveCategoryId =
      update.category_id !== undefined ? update.category_id : doc.category_id;
    const effectiveDocNumber =
      update.doc_number !== undefined ? update.doc_number : doc.doc_number;
    const sameCategory =
      (effectiveCategoryId === null || effectiveCategoryId === undefined)
        ? (doc.category_id === null || doc.category_id === undefined)
        : Number(effectiveCategoryId) === Number(doc.category_id);
    const identityChanged =
      normalizeTitleForCompare(effectiveTitle) !== normalizeTitleForCompare(doc.title) ||
      normalizeDocNumberForCompare(effectiveDocNumber) !== normalizeDocNumberForCompare(doc.doc_number) ||
      !sameCategory;
    if (identityChanged) {
      const duplicate = await findDuplicateDocument(getDb, {
        projectId,
        categoryId: effectiveCategoryId,
        title: effectiveTitle,
        docNumber: effectiveDocNumber,
        excludeDocId: docId,
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          code: 'SUPERVISION_DOCUMENT_DUPLICATE',
          error: DUPLICATE_DOCUMENT_MESSAGE,
        });
      }
    }

    update.updated_by = ctx.userCtx.stableKey || ctx.userCtx.auditKey;
    update.updated_by_name = ctx.userCtx.name || '';

    const { data: updated, error: updateErr } = await getDb()
      .from(TABLE_DOCUMENTS)
      .update(update)
      .eq('id', docId)
      .select()
      .single();
    if (updateErr) throw updateErr;

    await writeAudit(getDb, req, {
      action: '修改项目资料',
      targetType: TABLE_DOCUMENTS,
      targetId: docId,
      detail: { project_id: projectId, changes: update, before: { title: doc.title, doc_number: doc.doc_number, doc_date: doc.doc_date, status: doc.status, category_id: doc.category_id } },
    });
    res.json({ success: true, data: updated });
  }));

  router.delete('/projects/:id/documents/:docId', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const docId = parsePositiveInt(req.params.docId);
    if (!projectId || !docId) return res.status(400).json({ success: false, error: '无效的项目或资料 ID' });
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;

    const { data: doc, error } = await getDb()
      .from(TABLE_DOCUMENTS)
      .select('*')
      .eq('id', docId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (error) throw error;
    if (!doc || doc.is_deleted) return res.status(404).json({ success: false, error: '资料不存在' });
    if (!canModifyDocument(doc, ctx.access, ctx.userCtx)) {
      return res.status(403).json({ success: false, error: '无权删除该资料' });
    }

    const { error: delErr } = await getDb()
      .from(TABLE_DOCUMENTS)
      .update({
        is_deleted: true,
        status: '作废',
        updated_by: ctx.userCtx.stableKey || ctx.userCtx.auditKey,
        updated_by_name: ctx.userCtx.name || '',
      })
      .eq('id', docId);
    if (delErr) throw delErr;

    await writeAudit(getDb, req, {
      action: '删除项目资料',
      targetType: TABLE_DOCUMENTS,
      targetId: docId,
      detail: { project_id: projectId, title: doc.title, doc_number: doc.doc_number, soft_delete: true },
    });
    res.json({ success: true, message: '资料已删除（软删除，旧版本与 OSS 文件保留）' });
  }));

  router.post('/projects/:id/documents/:docId/versions', uploadSingle, asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const docId = parsePositiveInt(req.params.docId);
    if (!projectId || !docId) return res.status(400).json({ success: false, error: '无效的项目或资料 ID' });
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;

    const { data: doc, error } = await getDb()
      .from(TABLE_DOCUMENTS)
      .select('*')
      .eq('id', docId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (error) throw error;
    if (!doc || doc.is_deleted) return res.status(404).json({ success: false, error: '资料不存在' });
    if (!canModifyDocument(doc, ctx.access, ctx.userCtx)) {
      return res.status(403).json({ success: false, error: '无权为该资料新增版本' });
    }
    if (!validateUploadedFile(req, res)) return;

    const latestRes = await getDb()
      .from(TABLE_VERSIONS)
      .select('version_no')
      .eq('document_id', docId)
      .order('version_no', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestRes.error) throw latestRes.error;
    const nextVersionNo = (Number(latestRes.data?.version_no) || 0) + 1;

    const displayName = normalizeFileName(req.file.originalname, req.body?.file_name);
    const ext = path.extname(displayName).toLowerCase() || '.bin';
    // 新版本使用全新 OSS Key，绝不覆盖旧版本文件
    const ossKey = `supervision/projects/${projectId}/documents/${docId}/v${nextVersionNo}-${Date.now()}-${randomUUID()}${ext}`;
    await putOssFile(ossKey, req.file);

    const { data: version, error: verErr } = await getDb()
      .from(TABLE_VERSIONS)
      .insert({
        document_id: docId,
        version_no: nextVersionNo,
        file_name: displayName,
        file_type: req.file.mimetype || ext,
        file_size: req.file.size || 0,
        oss_key: ossKey,
        change_note: req.body?.change_note ? String(req.body.change_note).trim() : null,
        uploaded_by: ctx.userCtx.stableKey || ctx.userCtx.auditKey,
        uploaded_by_name: ctx.userCtx.name || '',
      })
      .select()
      .single();
    if (verErr) {
      await safeDeleteOss(ossKey);
      throw verErr;
    }

    await getDb()
      .from(TABLE_DOCUMENTS)
      .update({
        updated_by: ctx.userCtx.stableKey || ctx.userCtx.auditKey,
        updated_by_name: ctx.userCtx.name || '',
      })
      .eq('id', docId);

    await writeAudit(getDb, req, {
      action: '新增资料版本',
      targetType: TABLE_VERSIONS,
      targetId: version.id,
      detail: {
        project_id: projectId,
        document_id: docId,
        document_title: doc.title,
        version_no: nextVersionNo,
        file_name: displayName,
        file_size: req.file.size || 0,
        change_note: version.change_note,
      },
    });

    res.status(201).json({ success: true, data: version });
  }));

  router.get('/projects/:id/documents/:docId/versions/:versionId/signed-url', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const docId = parsePositiveInt(req.params.docId);
    const versionId = parsePositiveInt(req.params.versionId);
    if (!projectId || !docId || !versionId) {
      return res.status(400).json({ success: false, error: '无效的参数' });
    }
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;
    if (!ossClient) return res.status(500).json({ success: false, error: '未配置 OSS' });

    const { data: doc, error: docErr } = await getDb()
      .from(TABLE_DOCUMENTS)
      .select('id, project_id, is_deleted')
      .eq('id', docId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (docErr) throw docErr;
    if (!doc || doc.is_deleted) return res.status(404).json({ success: false, error: '资料不存在' });

    const { data: version, error: verErr } = await getDb()
      .from(TABLE_VERSIONS)
      .select('*')
      .eq('id', versionId)
      .eq('document_id', docId)
      .maybeSingle();
    if (verErr) throw verErr;
    if (!version) return res.status(404).json({ success: false, error: '资料版本不存在' });

    const mode = req.query.mode === 'download' ? 'download' : 'preview';
    const contentType = inferContentType(version.file_type, version.file_name);
    const signedUrl = signFileUrl(version.oss_key, version.file_name, mode);
    res.json({
      success: true,
      signedUrl,
      file_name: version.file_name,
      content_type: contentType,
      file_type: version.file_type || null,
      mode,
      version_no: version.version_no,
      expiresIn: 3600,
    });
  }));

  // v21.0.3：资料版本同源预览代理（复用本项目访问校验/资料未软删/版本归属校验，不改变权限矩阵）
  router.get('/projects/:id/documents/:docId/versions/:versionId/preview', asyncHandler(async (req, res) => {
    const projectId = parsePositiveInt(req.params.id);
    const docId = parsePositiveInt(req.params.docId);
    const versionId = parsePositiveInt(req.params.versionId);
    if (!projectId || !docId || !versionId) {
      return res.status(400).json({ success: false, error: '无效的参数' });
    }
    const ctx = await getProjectAccessOr403(req, res, projectId);
    if (!ctx) return;

    const { data: doc, error: docErr } = await getDb()
      .from(TABLE_DOCUMENTS)
      .select('id, project_id, is_deleted')
      .eq('id', docId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (docErr) throw docErr;
    if (!doc || doc.is_deleted) return res.status(404).json({ success: false, error: '资料不存在' });

    const { data: version, error: verErr } = await getDb()
      .from(TABLE_VERSIONS)
      .select('*')
      .eq('id', versionId)
      .eq('document_id', docId)
      .maybeSingle();
    if (verErr) throw verErr;
    if (!version) return res.status(404).json({ success: false, error: '资料版本不存在' });

    await sendOssPreview(req, res, {
      ossKey: version.oss_key,
      fileName: version.file_name,
      fallbackSize: version.file_size,
    });
  }));

  return router;
}

function errorMigration(res) {
  return res.status(503).json({
    success: false,
    code: 'SUPERVISION_MIGRATION_REQUIRED',
    error: MIGRATION_ERROR_MESSAGE,
  });
}

module.exports = { createSupervisionRouter, ROLE_DEFINITIONS, DOC_STATUSES };
