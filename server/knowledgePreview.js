/**
 * v21.0.4：知识库（企业 kb / 个人 my-files）访问校验 + 同源预览代理
 *
 * 提供可复用的权限/密级校验函数与路由处理器，供 server/index.js 挂载；
 * 同时便于以 mock Supabase / mock OSS 做路由级自测（不触碰真实数据）。
 *
 * 安全要点：
 * - 个人库仅文件本人（uploader_id === 当前 userId）可预览/下载；生产环境不做 'dev' 兜底。
 * - 企业库沿用 /api/kb/ask 的 isExecutive 判定（super_admin 或 can_view_contract===true），
 *   非高管不可见/不可预览/不可下载 security_level === '机密' 的文档。
 * - 预览流仅允许白名单扩展名，按扩展名决定 Content-Type（不信任上传 mimetype）；
 *   SVG/HTML/XML/Office 等一律 415。
 * - OSS 走服务端流式读取（不透传 OSS 响应头、不 302 到 OSS 默认域名）；
 *   Supabase Storage 走 service_role 服务端 download 后由本服务返回。
 */

const path = require('path');
const axiosDefault = require('axios');

const MAX_PREVIEW_BYTES = 20 * 1024 * 1024;
const OSS_PREFIXES = ['kb_documents/', 'personal_kb/', 'oa_attachments/'];

// 按扩展名白名单（企业库：pdf/图片；个人库：pdf/图片/txt）
const PREVIEW_MIME_COMMON = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};
const PREVIEW_MIME_KB = { ...PREVIEW_MIME_COMMON };
const PREVIEW_MIME_MY_FILES = {
  ...PREVIEW_MIME_COMMON,
  '.txt': 'text/plain; charset=utf-8',
};

function getPreviewMimeType(fileName, scope) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  const map = scope === 'my-files' ? PREVIEW_MIME_MY_FILES : PREVIEW_MIME_KB;
  return map[ext] || null;
}

// 与 /api/kb/ask 完全一致的 isExecutive 判定（不新造角色/部门规则）
function isExecutiveUser(user) {
  return Boolean(user) && (user.role === 'super_admin' || user.can_view_contract === true);
}

// 与 permissions.js requirePermission('can_view_kb') 等价的显式校验
function hasKbViewPermission(user) {
  if (!user) return false;
  if (user.role === 'super_admin' || user.role === 'sys_admin') return true;
  return user.can_view_kb === true;
}

function canAccessKbDocument(user, doc) {
  if (!doc) return false;
  if (doc.security_level === '机密') return isExecutiveUser(user);
  return true;
}

function filterKbDocumentsForUser(user, docs) {
  const rows = Array.isArray(docs) ? docs : [];
  if (isExecutiveUser(user)) return rows;
  return rows.filter((d) => d && d.security_level !== '机密');
}

// 个人库当前用户 ID：优先 req.user.userId；仅非生产环境保留既有 'dev' 兜底（生产不放宽）
function resolveMyFilesUserId(req) {
  let userId = req?.user?.userId || '';
  if (!userId && process.env.NODE_ENV !== 'production') {
    userId = 'dev';
  }
  return userId;
}

function isMyFileOwner(userId, file) {
  if (!file) return false;
  if (!userId) return false;
  return String(file.uploader_id) === String(userId);
}

function isOssPath(rawPath) {
  const normalized = String(rawPath || '').replace(/^\/+/, '');
  return OSS_PREFIXES.some((p) => normalized.startsWith(p));
}

function extractSupabasePath(rawPath, fileUrl, bucket) {
  let supabasePath = rawPath || '';
  if (!supabasePath && fileUrl) {
    try {
      const urlObj = new URL(fileUrl);
      const m = urlObj.pathname.match(new RegExp(`/${bucket}/(.+)$`));
      if (m) supabasePath = decodeURIComponent(m[1]);
    } catch (_) {
      // ignore
    }
  }
  return String(supabasePath || '')
    .replace(/^\/+/, '')
    .replace(new RegExp(`^${bucket}/`), '');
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

// 仅将“无记录”识别为 404；列不存在/权限/连接等数据库错误必须按 500 记录并返回通用错误
function isNoRowsError(error) {
  if (!error) return false;
  if (String(error.code || '') === 'PGRST116') return true;
  const message = String(error.message || '').toLowerCase();
  return message.includes('no rows') || message.includes('0 rows') || message.includes('returned no rows');
}

function parseRangeHeader(rangeHeader, totalLength) {
  if (!rangeHeader || !/^bytes=\d*-\d*$/.test(rangeHeader)) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, totalLength - suffix);
    end = totalLength - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? totalLength - 1 : Math.min(Number(m[2]), totalLength - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalLength) {
    return null;
  }
  return { start, end, length: end - start + 1 };
}

function previewHeaders(contentType, fileName) {
  return {
    'Content-Type': contentType,
    'Content-Disposition': buildContentDisposition('inline', fileName),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
}

async function blobToBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (data && typeof data.arrayBuffer === 'function') return Buffer.from(await data.arrayBuffer());
  if (typeof data === 'string') return Buffer.from(data);
  throw new Error('不支持的文件内容类型');
}

function sendStorageError(res, code, message) {
  if (res.headersSent) return;
  res.status(502).json({
    success: false,
    code: code || 'STORAGE_ERROR',
    error: message || '读取文件失败，请稍后重试或下载查看',
  });
}

async function servePreview(req, res, { client, ossClient, bucket, rawPath, fileUrl, fileName, fallbackSize, scope }) {
  const contentType = getPreviewMimeType(fileName, scope);
  if (!contentType) {
    return res.status(415).json({
      success: false,
      code: 'PREVIEW_FORMAT_UNSUPPORTED',
      error: '该格式不支持在线预览，请下载后查看',
    });
  }

  const rawRange = typeof req.headers?.range === 'string' ? req.headers.range.trim() : '';
  const rangeHeader = /^bytes=\d*-\d*$/.test(rawRange) ? rawRange : null;
  const raw = String(rawPath || fileUrl || '');
  const normalizedRaw = raw.replace(/^\/+/, '');

  // ---------- OSS 模式：服务端流式读取 ----------
  if (isOssPath(normalizedRaw)) {
    if (!ossClient) {
      return sendStorageError(res, 'OSS_ERROR', '文件存储不可用，请稍后重试或下载查看');
    }
    let result;
    try {
      if (typeof ossClient.getStream === 'function') {
        const options = {};
        if (rangeHeader) options.headers = { Range: rangeHeader };
        result = await ossClient.getStream(normalizedRaw, options);
      } else {
        const got = await ossClient.get(normalizedRaw, rangeHeader ? { headers: { Range: rangeHeader } } : undefined);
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
      console.error('❌ [PreviewStream] OSS 读取失败:', err?.code || '', err?.message || err);
      return sendStorageError(res, 'OSS_ERROR');
    }

    const stream = result?.stream;
    const ossRes = result?.res || {};
    const ossHeaders = ossRes.headers || {};
    const status = Number(ossRes.status) === 206 ? 206 : 200;
    const lengthRaw = ossHeaders['content-length'] ?? ossHeaders['Content-Length'];
    let contentLength = lengthRaw === undefined || lengthRaw === null || lengthRaw === ''
      ? NaN
      : Number(lengthRaw);
    if (Number.isFinite(contentLength) && contentLength > MAX_PREVIEW_BYTES) {
      if (stream && typeof stream.destroy === 'function') stream.destroy();
      return res.status(413).json({ success: false, error: '文件大小超出在线预览限制' });
    }
    if (!stream || typeof stream.pipe !== 'function') {
      return sendStorageError(res, 'OSS_ERROR');
    }
    if (!Number.isFinite(contentLength) && fallbackSize !== undefined && fallbackSize !== null && Number.isFinite(Number(fallbackSize))) {
      contentLength = Number(fallbackSize);
    }

    const headers = previewHeaders(contentType, fileName);
    res.status(status);
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    if (Number.isFinite(contentLength) && contentLength >= 0) {
      res.setHeader('Content-Length', String(contentLength));
    }
    const contentRange = ossHeaders['content-range'] || ossHeaders['Content-Range'];
    if (status === 206 && contentRange) res.setHeader('Content-Range', String(contentRange));

    let failed = false;
    const failStream = (err) => {
      if (failed) return;
      failed = true;
      console.error('❌ [PreviewStream] OSS 流传输失败:', err?.message || err);
      if (!res.headersSent) {
        for (const k of Object.keys(headers)) res.removeHeader(k);
        res.removeHeader('Content-Length');
        res.removeHeader('Content-Range');
        res.status(502).json({ success: false, code: 'OSS_ERROR', error: '读取文件失败，请稍后重试或下载查看' });
      } else {
        res.destroy(err instanceof Error ? err : undefined);
      }
    };
    stream.on('error', failStream);
    res.on('close', () => {
      if (stream && !stream.destroyed && typeof stream.destroy === 'function') stream.destroy();
    });
    stream.pipe(res);
    return;
  }

  // ---------- Supabase Storage 模式（service_role 服务端读取，不暴露签名 URL） ----------
  const cleanPath = extractSupabasePath(rawPath, fileUrl, bucket);
  if (!cleanPath || cleanPath === 'undefined' || cleanPath === 'null') {
    return sendStorageError(res, 'STORAGE_ERROR', '文件路径无效，无法预览');
  }
  if (!client?.storage) {
    return sendStorageError(res, 'STORAGE_ERROR', '文件存储不可用，请稍后重试或下载查看');
  }
  let buf;
  try {
    const { data, error } = await client.storage.from(bucket).download(cleanPath);
    if (error || !data) throw error || new Error('存储对象为空');
    buf = await blobToBuffer(data);
  } catch (err) {
    console.error('❌ [PreviewStream] Supabase 读取失败:', err?.message || err);
    return sendStorageError(res, 'STORAGE_ERROR');
  }
  if (buf.length > MAX_PREVIEW_BYTES) {
    return res.status(413).json({ success: false, error: '文件大小超出在线预览限制' });
  }

  let status = 200;
  let body = buf;
  let contentRange = null;
  if (rangeHeader) {
    const parsed = parseRangeHeader(rangeHeader, buf.length);
    if (!parsed) {
      res.status(416);
      res.setHeader('Content-Range', `bytes */${buf.length}`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.end();
    }
    status = 206;
    body = buf.subarray(parsed.start, parsed.end + 1);
    contentRange = `bytes ${parsed.start}-${parsed.end}/${buf.length}`;
  }

  const headers = previewHeaders(contentType, fileName);
  res.status(status);
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.setHeader('Content-Length', String(body.length));
  if (contentRange) res.setHeader('Content-Range', contentRange);
  res.end(body);
}

function createKnowledgeHandlers({ supabase, supabaseAdmin, ossClient, axios }) {
  const http = axios || axiosDefault;
  const getClient = () => supabaseAdmin || supabase;

  // GET /api/kb/documents — 列表（非高管过滤机密文档）
  async function listKbDocuments(req, res) {
    try {
      const client = getClient();
      const { data, error } = await client
        .from('kb_documents')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('❌ [kb] 查询文档列表失败:', error);
        return res.status(500).json({ success: false, error: '查询文档列表失败，请稍后重试' });
      }

      const visible = filterKbDocumentsForUser(req.user, data || []);
      console.log(`📚 [kb] 查询文档列表: ${data?.length || 0} 条，当前用户可见 ${visible.length} 条`);
      res.json({ success: true, data: visible });
    } catch (err) {
      console.error('❌ [kb] 查询文档列表异常:', err.message);
      res.status(500).json({ success: false, error: '查询文档列表失败' });
    }
  }

  // GET /api/kb/documents/:id/preview — 签名下载（?download=1）；密级校验在签名前
  async function kbSignedPreview(req, res) {
    try {
      const { id } = req.params;
      const client = getClient();
      if (!supabaseAdmin) {
        return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
      }

      // v21.0.5：kb_documents 实际无 file_size 列，禁止查询该列
      const { data: doc, error: findErr } = await client
        .from('kb_documents')
        .select('id, file_name, file_url, storage_path, security_level')
        .eq('id', id)
        .single();

      if (findErr) {
        if (isNoRowsError(findErr)) {
          return res.status(404).json({ success: false, error: '文档不存在' });
        }
        console.error('❌ [kb] 查询文档失败:', findErr);
        return res.status(500).json({ success: false, error: '查询文档失败，请稍后重试' });
      }
      if (!doc) {
        return res.status(404).json({ success: false, error: '文档不存在' });
      }
      if (!canAccessKbDocument(req.user, doc)) {
        return res.status(403).json({ success: false, error: '无权访问该文档' });
      }

      const rawPath = (doc.storage_path || doc.file_url || '').toString();
      const isOssFile = isOssPath(rawPath);

      if (isOssFile && ossClient) {
        const ossKey = rawPath.replace(/^\/+/, '');
        const signOpts = { expires: 3600 };
        if (req.query.download && doc.file_name) {
          signOpts.response = { 'content-disposition': `attachment; filename="${encodeURIComponent(doc.file_name)}"` };
        }
        const signedUrl = ossClient.signatureUrl(ossKey, signOpts);
        return res.json({ success: true, signedUrl, file_name: doc.file_name || '' });
      }

      const cleanPath = extractSupabasePath(doc.storage_path, doc.file_url, 'kb_files');
      if (!cleanPath || cleanPath === 'undefined' || cleanPath === 'null') {
        return res.status(500).json({ success: false, error: '文件路径为空，无法生成签名链接' });
      }
      const signOpts = {};
      if (req.query.download && doc.file_name) {
        signOpts.download = doc.file_name;
      }
      const { data: signedData, error: signedErr } = await client.storage
        .from('kb_files')
        .createSignedUrl(cleanPath, 3600, signOpts);
      if (signedErr) {
        return res.status(500).json({
          success: false,
          error: 'Supabase 签名失败: ' + (signedErr.message || JSON.stringify(signedErr)),
        });
      }
      if (!signedData?.signedUrl) {
        return res.status(500).json({ success: false, error: '签名链接为空' });
      }
      return res.json({ success: true, signedUrl: signedData.signedUrl, file_name: doc.file_name || '' });
    } catch (err) {
      console.error('❌ [kb] 预览异常:', err.message);
      return res.status(500).json({ success: false, error: '获取预览链接失败' });
    }
  }

  // GET /api/kb/documents/:id/preview-stream — 企业库同源内联预览
  async function kbPreviewStream(req, res) {
    try {
      const { id } = req.params;
      const client = getClient();
      if (!supabaseAdmin) {
        return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
      }
      // v21.0.5：kb_documents 实际无 file_size 列，禁止查询该列
      const { data: doc, error: findErr } = await client
        .from('kb_documents')
        .select('id, file_name, file_url, storage_path, security_level')
        .eq('id', id)
        .single();
      if (findErr) {
        if (isNoRowsError(findErr)) {
          return res.status(404).json({ success: false, error: '文档不存在' });
        }
        console.error('❌ [kb] 查询文档失败:', findErr);
        return res.status(500).json({ success: false, error: '查询文档失败，请稍后重试' });
      }
      if (!doc) {
        return res.status(404).json({ success: false, error: '文档不存在' });
      }
      if (!canAccessKbDocument(req.user, doc)) {
        return res.status(403).json({ success: false, error: '无权访问该文档' });
      }
      await servePreview(req, res, {
        client,
        ossClient,
        bucket: 'kb_files',
        rawPath: doc.storage_path,
        fileUrl: doc.file_url,
        fileName: doc.file_name,
        scope: 'kb',
      });
    } catch (err) {
      console.error('❌ [kb] 预览流异常:', err.message);
      sendStorageError(res, 'STORAGE_ERROR');
    }
  }

  // GET /api/my-files/:id/preview — 签名下载（?download=1）；归属校验在签名前
  async function myFilesSignedPreview(req, res) {
    try {
      const { id } = req.params;
      const client = getClient();
      if (!supabaseAdmin) {
        return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
      }
      const userId = resolveMyFilesUserId(req);

      const { data: file, error: findErr } = await client
        .from('personal_files')
        .select('id, file_name, file_url, storage_path, uploader_id, file_size')
        .eq('id', id)
        .single();

      if (findErr) {
        if (isNoRowsError(findErr)) {
          return res.status(404).json({ success: false, error: '文件不存在' });
        }
        console.error('❌ [my-files] 查询文件失败:', findErr);
        return res.status(500).json({ success: false, error: '查询文件失败，请稍后重试' });
      }
      if (!file) {
        return res.status(404).json({ success: false, error: '文件不存在' });
      }
      if (!isMyFileOwner(userId, file)) {
        return res.status(403).json({ success: false, error: '无权访问他人文件' });
      }

      const rawPath = (file.storage_path || file.file_url || '').toString();
      const isOssFile = isOssPath(rawPath);

      if (isOssFile && ossClient) {
        const ossKey = rawPath.replace(/^\/+/, '');
        const signOpts = { expires: 3600 };
        if (req.query.download && file.file_name) {
          signOpts.response = { 'content-disposition': `attachment; filename="${encodeURIComponent(file.file_name)}"` };
        }
        const signedUrl = ossClient.signatureUrl(ossKey, signOpts);
        return res.json({ success: true, signedUrl, file_name: file.file_name || '' });
      }

      const cleanPath = extractSupabasePath(file.storage_path, file.file_url, 'my_files');
      if (!cleanPath || cleanPath === 'undefined' || cleanPath === 'null') {
        return res.status(500).json({ success: false, error: '文件路径为空，无法生成签名链接' });
      }
      const signOpts = {};
      if (req.query.download && file.file_name) {
        signOpts.download = file.file_name;
      }
      const { data: signedData, error: signedErr } = await client.storage
        .from('my_files')
        .createSignedUrl(cleanPath, 3600, signOpts);
      if (signedErr) {
        return res.status(500).json({
          success: false,
          error: 'Supabase 签名失败: ' + (signedErr.message || JSON.stringify(signedErr)),
        });
      }
      if (!signedData?.signedUrl) {
        return res.status(500).json({ success: false, error: '签名链接为空' });
      }
      return res.json({ success: true, signedUrl: signedData.signedUrl, file_name: file.file_name || '' });
    } catch (err) {
      console.error('❌ [my-files] 预览异常:', err.message);
      return res.status(500).json({ success: false, error: '获取预览链接失败' });
    }
  }

  // GET /api/my-files/:id/preview-stream — 个人库同源内联预览（仅文件主人）
  async function myFilesPreviewStream(req, res) {
    try {
      const { id } = req.params;
      const client = getClient();
      if (!supabaseAdmin) {
        return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
      }
      const userId = resolveMyFilesUserId(req);
      const { data: file, error: findErr } = await client
        .from('personal_files')
        .select('id, file_name, file_url, storage_path, uploader_id, file_size')
        .eq('id', id)
        .single();
      if (findErr) {
        if (isNoRowsError(findErr)) {
          return res.status(404).json({ success: false, error: '文件不存在' });
        }
        console.error('❌ [my-files] 查询文件失败:', findErr);
        return res.status(500).json({ success: false, error: '查询文件失败，请稍后重试' });
      }
      if (!file) {
        return res.status(404).json({ success: false, error: '文件不存在' });
      }
      if (!isMyFileOwner(userId, file)) {
        return res.status(403).json({ success: false, error: '无权访问他人文件' });
      }
      await servePreview(req, res, {
        client,
        ossClient,
        bucket: 'my_files',
        rawPath: file.storage_path,
        fileUrl: file.file_url,
        fileName: file.file_name,
        fallbackSize: file.file_size,
        scope: 'my-files',
      });
    } catch (err) {
      console.error('❌ [my-files] 预览流异常:', err.message);
      sendStorageError(res, 'STORAGE_ERROR');
    }
  }

  // GET /api/office-preview/:source/:id — Office 转换预览（仅补权限/归属/密级校验）
  async function officePreview(req, res) {
    try {
      const { source, id } = req.params;
      const client = getClient();
      if (!supabaseAdmin) {
        return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
      }

      const isKB = source === 'kb';
      if (!isKB && source !== 'my-files') {
        return res.status(400).json({ success: false, error: '无效的来源类型，仅支持 kb 或 my-files' });
      }

      // 企业库：等价 requirePermission('can_view_kb')
      if (isKB && !hasKbViewPermission(req.user)) {
        return res.status(403).json({ success: false, error: '无权限访问此资源' });
      }

      const table = isKB ? 'kb_documents' : 'personal_files';
      const bucket = isKB ? 'kb_files' : 'my_files';

      const { data: doc, error: findErr } = await client
        .from(table)
        .select(isKB ? 'id, file_name, file_url, storage_path, security_level' : 'id, file_name, file_url, storage_path, uploader_id')
        .eq('id', id)
        .single();

      if (findErr) {
        if (isNoRowsError(findErr)) {
          return res.status(404).json({ success: false, error: '文档不存在' });
        }
        console.error('❌ [office-preview] 查询文档失败:', findErr);
        return res.status(500).json({ success: false, error: '查询文档失败，请稍后重试' });
      }
      if (!doc) {
        return res.status(404).json({ success: false, error: '文档不存在' });
      }

      if (isKB) {
        if (!canAccessKbDocument(req.user, doc)) {
          return res.status(403).json({ success: false, error: '无权访问该文档' });
        }
      } else {
        const userId = resolveMyFilesUserId(req);
        if (!isMyFileOwner(userId, doc)) {
          return res.status(403).json({ success: false, error: '无权访问他人文件' });
        }
      }

      const fileName = doc.file_name || '';
      const ext = fileName.split('.').pop()?.toLowerCase() || '';
      if (!['docx', 'xlsx', 'xls'].includes(ext)) {
        return res.status(400).json({ success: false, error: `该文件格式(${ext || '未知'})不支持在线预览，仅支持 docx/xlsx/xls` });
      }

      let rawPath = doc.storage_path || '';
      if (!rawPath) {
        try {
          const urlObj = new URL(doc.file_url);
          const m = urlObj.pathname.match(new RegExp(`/${bucket}/(.+)$`));
          if (m) rawPath = decodeURIComponent(m[1]);
        } catch (_) {}
      }
      const cleanPath = String(rawPath).replace(/^\/+/, '').replace(new RegExp(`^${bucket}/`), '');
      if (!cleanPath || cleanPath === 'undefined' || cleanPath === 'null') {
        return res.status(500).json({ success: false, error: '文件路径为空，无法访问' });
      }

      const { data: signedData, error: signedErr } = await client.storage
        .from(bucket)
        .createSignedUrl(cleanPath, 3600);

      if (signedErr || !signedData?.signedUrl) {
        return res.status(500).json({ success: false, error: '生成签名链接失败' });
      }

      console.log(`📥 [office-preview] 下载文件: ${fileName} (${ext})`);
      const fileResp = await http.get(signedData.signedUrl, { responseType: 'arraybuffer' });
      const fileBuffer = Buffer.from(fileResp.data);

      let html = '';
      if (ext === 'docx') {
        const mammoth = require('mammoth');
        const result = await mammoth.convertToHtml({ buffer: fileBuffer });
        html = result.value || '';
        if (result.messages && result.messages.length > 0) {
          console.warn('⚠️ [office-preview] mammoth 转换提示:', JSON.stringify(result.messages));
        }
      } else if (ext === 'xlsx' || ext === 'xls') {
        const XLSX = require('xlsx');
        const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
        const sheetNames = workbook.SheetNames || [];
        if (sheetNames.length === 0) {
          return res.status(500).json({ success: false, error: 'Excel 文件中没有任何工作表' });
        }
        const parts = [];
        for (const sheetName of sheetNames) {
          const sheet = workbook.Sheets[sheetName];
          const tableHtml = XLSX.utils.sheet_to_html(sheet, { id: `xlsx-sheet-${sheetName.replace(/\s+/g, '-')}` });
          parts.push(`<h3 class="xlsx-sheet-title">${sheetName}</h3>`, tableHtml);
        }
        html = parts.join('\n');
      }

      console.log(`✅ [office-preview] 转换完成: ${fileName}, HTML 长度: ${html.length}`);
      res.json({ success: true, html, file_name: fileName });
    } catch (err) {
      console.error('❌ [office-preview] 异常:', err.message);
      res.status(500).json({ success: false, error: '解析 Office 文档失败: ' + err.message });
    }
  }

  return {
    listKbDocuments,
    kbSignedPreview,
    kbPreviewStream,
    myFilesSignedPreview,
    myFilesPreviewStream,
    officePreview,
  };
}

module.exports = {
  MAX_PREVIEW_BYTES,
  OSS_PREFIXES,
  PREVIEW_MIME_KB,
  PREVIEW_MIME_MY_FILES,
  getPreviewMimeType,
  isExecutiveUser,
  hasKbViewPermission,
  canAccessKbDocument,
  filterKbDocumentsForUser,
  resolveMyFilesUserId,
  isMyFileOwner,
  isNoRowsError,
  isOssPath,
  extractSupabasePath,
  buildContentDisposition,
  servePreview,
  createKnowledgeHandlers,
};
