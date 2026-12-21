/**
 * 通用审批流引擎 Phase 1 路由（v20.16.0）
 *
 * 挂载方式（server/index.js）：
 *   const { createOaApprovalRouter } = require('./oaApproval');
 *   app.use('/api', createOaApprovalRouter({
 *     supabaseAdmin,
 *     authMiddleware,
 *     broadcastApprovalEvent,
 *   }));
 *
 * 提供：
 *   GET  /api/oa/approval-flows?business_type=
 *   POST /api/oa/approval-requests
 *   GET  /api/oa/approval-requests?tab=mine|pending|cc&page=&limit=
 *   GET  /api/oa/approval-requests/:id
 *   PUT  /api/oa/approval-requests/:id/approve
 *   PUT  /api/oa/approval-requests/:id/reject
 *   PUT  /api/oa/approval-requests/:id/return
 *   PUT  /api/oa/approval-requests/:id/resubmit
 *   POST /api/oa/approval-requests/:id/cancel
 *   POST /api/oa/approval-requests/:id/cc/:ccId/read
 *
 * 所有写操作均通过 PostgreSQL RPC（SELECT ... FOR UPDATE + 条件 UPDATE）保证原子性。
 * 身份统一使用 sys_users.id（JWT 中的 id 字段，字符串化）作为审批链 ID。
 */

const express = require('express');
const { requireNonGuest } = require('./permissions');

const TYPE_TO_BUSINESS = {
  报销: 'reimbursement',
  合同: 'contract',
  用印: 'seal',
  请假: 'leave',
  其他: 'other',
};

const BUSINESS_TO_TYPE = {
  reimbursement: '报销',
  contract: '合同',
  seal: '用印',
  leave: '请假',
  other: '其他',
};

const VALID_BUSINESS_TYPES = new Set(Object.keys(BUSINESS_TO_TYPE));

// v20.18.0：审批流展示分类白名单（与 business_type 解耦）
const FLOW_CATEGORIES = ['行政管理', '人力资源', '项目管理', '采购管理', '财务管理', '其他'];
const FLOW_CATEGORY_SET = new Set(FLOW_CATEGORIES);

function parsePositiveId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

// v20.24.0：严格解析 YYYY-MM-DD（格式 + 真实日历日期），非法返回 null
function parseDateOnly(value) {
  const str = String(value ?? '').trim();
  if (!TABLE_DATE_REGEX.test(str)) return null;
  const [year, month, day] = str.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null;
  }
  return str;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// v20.18.0：字段类型扩展（6 种新类型）；v20.19.0：新增明细表格 table
const LEGACY_FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'attachment'];
const NEW_FIELD_TYPES = ['radio', 'checkbox', 'dateRange', 'user', 'department', 'description', 'table'];
const FORM_FIELD_TYPES = new Set([...LEGACY_FIELD_TYPES, ...NEW_FIELD_TYPES]);
const TABLE_COLUMN_TYPES = new Set(['text', 'number', 'date', 'select']);
const FORM_FIELD_COLSPANS = new Set([1, 2, 3, 6]);
const FLOW_BUSINESS_TYPE_REGEX = /^(reimbursement|contract|seal|leave|other|custom_[A-Za-z0-9]+)$/;
const FORM_FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,39}$/;
const TABLE_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function normalizeColSpan(value) {
  const num = Number(value);
  return FORM_FIELD_COLSPANS.has(num) ? num : 6;
}

function isMissingCategoryColumn(error) {
  const code = String(error?.code || '');
  const message = `${error?.message || ''} ${error?.details || ''}`;
  return code === '42703' && /category/i.test(message);
}

function isMissingRolesError(error) {
  const code = String(error?.code || '');
  const message = `${error?.message || ''} ${error?.details || ''}`;
  return (
    (code === '42P01' || code === 'PGRST205' || code === 'PGRST204') &&
    /approval_role/i.test(message)
  ) || (
    /approval_role/i.test(message) && /Could not find the table|does not exist/i.test(message)
  );
}

function sendRolesNotInitialized(res) {
  return res.status(503).json({
    success: false,
    code: 'ROLES_NOT_INITIALIZED',
    error: '审批角色表尚未初始化，请先在 Supabase SQL Editor 执行 docs/sql/approval-roles-v20.20.0.sql',
  });
}

function isMissingEngineError(error) {
  const code = String(error?.code || '');
  const message = `${error?.message || ''} ${error?.details || ''}`;
  return (
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    /approval_(flows|requests|steps|cc)|form_schema|Could not find the table|Could not find the function|schema cache|column .* does not exist/i.test(message)
  );
}

function sendEngineNotInitialized(res) {
  return res.status(503).json({
    success: false,
    code: 'ENGINE_NOT_INITIALIZED',
    error: '审批引擎尚未初始化或未完成 v20.18.0 迁移，请先在 Supabase SQL Editor 执行 docs/sql/approval-engine-v20.16.0.sql、docs/sql/approval-flow-designer-v20.17.0.sql 与 docs/sql/approval-flow-category-v20.18.0.sql',
  });
}

function isMissingFlowDesignerColumn(error) {
  const code = String(error?.code || '');
  const message = `${error?.message || ''} ${error?.details || ''}`;
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    /form_schema|description|updated_at|column .* does not exist/i.test(message)
  );
}

function isMissingValue(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

// v20.18.0：按字段类型判断必填是否缺失
function isFieldValueMissing(field, value) {
  if (field.type === 'description') return false;
  if (field.type === 'table') return false; // 明细表格在 normalizeTableValue 中做行级校验
  if (field.type === 'dateRange') {
    if (!isPlainObject(value)) return true;
    return String(value.start || '').trim() === '' || String(value.end || '').trim() === '';
  }
  if (field.type === 'checkbox') {
    return !Array.isArray(value) || value.length === 0;
  }
  return isMissingValue(value);
}

// v20.19.0：明细表格 form_data 行校验与规范化
function normalizeTableValue(field, rawValue) {
  const rows = rawValue === undefined || rawValue === null ? [] : rawValue;
  if (!Array.isArray(rows)) {
    return { error: `字段「${field.title}」必须为对象数组` };
  }
  const columns = Array.isArray(field.columns) ? field.columns : [];
  if (field.required && rows.length === 0) {
    return { error: `字段「${field.title}」为必填，至少填写 1 行明细` };
  }

  const normalizedRows = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    if (!isPlainObject(row)) {
      return { error: `「${field.title}」第 ${rowIndex + 1} 行格式错误` };
    }
    const normalizedRow = {};
    for (const col of columns) {
      if (!isPlainObject(col)) continue;
      const colKey = String(col.key || '');
      if (!colKey) continue;
      const raw = row[colKey];
      const isEmpty = raw === undefined || raw === null || String(raw).trim() === '';
      const colLabel = col.title || colKey;

      if (isEmpty) {
        if (col.required) {
          return { error: `「${field.title}」第 ${rowIndex + 1} 行 · ${colLabel} 不能为空` };
        }
        continue; // 空的可选列省略
      }

      if (col.type === 'number') {
        const num = Number(raw);
        if (!Number.isFinite(num)) {
          return { error: `「${field.title}」第 ${rowIndex + 1} 行 · ${colLabel} 必须为数字` };
        }
        normalizedRow[colKey] = num;
      } else if (col.type === 'date') {
        const str = String(raw).trim();
        if (!TABLE_DATE_REGEX.test(str) || Number.isNaN(Date.parse(str))) {
          return { error: `「${field.title}」第 ${rowIndex + 1} 行 · ${colLabel} 日期格式须为 YYYY-MM-DD` };
        }
        normalizedRow[colKey] = str;
      } else if (col.type === 'select') {
        const str = String(raw).trim();
        const options = Array.isArray(col.options) ? col.options.map(String) : [];
        if (!options.includes(str)) {
          return { error: `「${field.title}」第 ${rowIndex + 1} 行 · ${colLabel} 的值「${str}」不在可选范围内` };
        }
        normalizedRow[colKey] = str;
      } else {
        normalizedRow[colKey] = String(raw).trim();
      }
    }
    normalizedRows.push(normalizedRow);
  }

  return { value: normalizedRows };
}

function normalizeAttachmentIdList(value) {
  const raw = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return [...new Set(
    raw
      .map((item) => (item && typeof item === 'object' ? item.id : item))
      .map(Number)
      .filter((num) => Number.isInteger(num) && num > 0),
  )];
}

function getActor(req) {
  const ids = [req.user?.id, req.user?.userId, req.user?.user_id]
    .map((value) => (value === undefined || value === null ? '' : String(value).trim()))
    .filter(Boolean);
  const uniqueIds = [...new Set(ids)];
  return {
    id: uniqueIds[0] || '',
    name: String(req.user?.name || '').trim(),
    legacyIds: uniqueIds,
    role: req.user?.role || 'user',
    isAdmin: req.user?.role === 'super_admin',
  };
}

function resolveBusinessTypeFromBody(body) {
  const direct = String(body?.business_type || '').trim();
  if (direct) {
    if (!FLOW_BUSINESS_TYPE_REGEX.test(direct)) return null;
    return { businessType: direct, typeLabel: BUSINESS_TO_TYPE[direct] || direct };
  }
  const cnType = String(body?.type || '').trim();
  const mapped = TYPE_TO_BUSINESS[cnType];
  if (!mapped) return null;
  return { businessType: mapped, typeLabel: cnType };
}

async function fetchUserMap(client, ids) {
  const numericIds = [...new Set(
    (ids || [])
      .map((id) => (id === undefined || id === null ? '' : String(id).trim()))
      .filter(Boolean)
      .map((id) => Number(id))
      .filter((num) => Number.isInteger(num) && num > 0),
  )];
  if (numericIds.length === 0) return new Map();

  const { data, error } = await client
    .from('sys_users')
    .select('id, name')
    .in('id', numericIds);

  if (error) {
    console.warn('⚠️ [OA-Approval] 查询审批人姓名失败:', error.message);
    return new Map();
  }

  return new Map((data || []).map((user) => [String(user.id), user.name || '']));
}

function serializeStep(step, userMap) {
  const approverId = step.approver_id === undefined || step.approver_id === null
    ? ''
    : String(step.approver_id);
  return {
    ...step,
    approver_id: approverId,
    approver_name: userMap.get(approverId) || step.approver_name || '',
  };
}

function serializeCc(cc, userMap) {
  const ccUserId = cc.cc_user_id === undefined || cc.cc_user_id === null
    ? ''
    : String(cc.cc_user_id);
  return {
    ...cc,
    cc_user_id: ccUserId,
    cc_user_name: userMap.get(ccUserId) || '',
  };
}

function serializeRequest(row, userMap) {
  const payload = isPlainObject(row.payload) ? row.payload : {};
  const currentApproverId =
    row.current_approver_id === undefined || row.current_approver_id === null
      ? null
      : String(row.current_approver_id);
  const currentApproverName = currentApproverId
    ? userMap.get(currentApproverId) || ''
    : '';
  const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
  const attachmentIds = Array.isArray(payload.attachmentIds)
    ? payload.attachmentIds.map(Number).filter(Number.isInteger)
    : attachments.map((att) => Number(att?.id)).filter(Number.isInteger);

  return {
    ...row,
    source: 'engine',
    title: String(payload.title || ''),
    type: String(payload.type || BUSINESS_TO_TYPE[row.business_type] || row.business_type || ''),
    content: String(payload.content || ''),
    attachments,
    attachmentIds,
    currentApproverId,
    currentApproverName,
    currentApprover: currentApproverId
      ? { id: currentApproverId, name: currentApproverName }
      : null,
  };
}

function mapLegacyItem(row) {
  const attachments = Array.isArray(row.oa_attachments) ? row.oa_attachments : [];
  const businessType = TYPE_TO_BUSINESS[row.type] || 'other';
  const currentApproverId = row.current_approver_id
    ? String(row.current_approver_id)
    : null;

  return {
    id: row.id,
    source: 'legacy',
    flow_id: null,
    business_type: businessType,
    business_id: null,
    applicant_id: row.applicant_id,
    applicant_name: row.applicant_name || '',
    current_step_index: 0,
    current_approver_id: currentApproverId,
    currentApprover: currentApproverId
      ? { id: currentApproverId, name: '' }
      : null,
    currentApproverName: '',
    status: row.status || 'pending',
    payload: {
      title: row.title,
      type: row.type,
      content: row.content || '',
      attachmentIds: attachments.map((att) => Number(att.id)).filter(Number.isInteger),
      attachments,
    },
    reject_reason: null,
    created_at: row.created_at,
    updated_at: row.created_at,
    title: row.title || '',
    type: row.type || BUSINESS_TO_TYPE[businessType],
    content: row.content || '',
    attachments,
    oa_attachments: attachments,
    totalSteps: 1,
  };
}

async function loadAttachments(client, ids, actor) {
  const numericIds = [...new Set(
    (Array.isArray(ids) ? ids : [])
      .map(Number)
      .filter((num) => Number.isInteger(num) && num > 0),
  )];
  if (numericIds.length === 0) {
    return { attachments: [], attachmentIds: [] };
  }

  const { data, error } = await client
    .from('oa_attachments')
    .select('id, file_name, oss_key, file_size, uploader_id, created_at')
    .in('id', numericIds);

  if (error) return { error: new Error(error.message) };

  const rows = data || [];
  for (const row of rows) {
    const uploader = String(row.uploader_id || '');
    const owned = !uploader || actor.legacyIds.includes(uploader) || uploader === actor.id;
    if (!owned) {
      return { error: new Error('包含无权使用的附件') };
    }
  }

  const map = new Map(rows.map((row) => [Number(row.id), row]));
  const ordered = numericIds
    .map((id) => map.get(id))
    .filter(Boolean)
    .map((row) => ({
      id: row.id,
      file_name: row.file_name,
      oss_key: row.oss_key,
      file_size: row.file_size,
      created_at: row.created_at,
    }));

  return {
    attachments: ordered,
    attachmentIds: ordered.map((att) => Number(att.id)),
  };
}

async function buildPayload(client, body, actor, existingPayload, businessType) {
  const existing = isPlainObject(existingPayload) ? existingPayload : {};
  const reservedKeys = new Set(['title', 'type', 'content', 'attachmentIds', 'attachments']);

  const existingExtra = Object.fromEntries(
    Object.entries(existing).filter(([key]) => !reservedKeys.has(key)),
  );
  const incomingExtra = isPlainObject(body.payload)
    ? Object.fromEntries(
        Object.entries(body.payload).filter(([key]) => !reservedKeys.has(key)),
      )
    : {};

  const title = body.title !== undefined
    ? String(body.title).trim()
    : String(existing.title || '').trim();
  const content = body.content !== undefined
    ? String(body.content).trim()
    : String(existing.content || '').trim();

  let typeLabel = BUSINESS_TO_TYPE[businessType] || String(existing.type || '').trim() || businessType;
  if (body.type !== undefined && String(body.type).trim() !== '') {
    const incomingType = String(body.type).trim();
    const mapped = TYPE_TO_BUSINESS[incomingType];
    if (mapped) {
      if (mapped !== businessType) {
        return { error: '审批类型与业务类型不匹配，提交/重提不可修改审批类型' };
      }
      typeLabel = incomingType;
    } else if (incomingType === businessType || incomingType === BUSINESS_TO_TYPE[businessType]) {
      typeLabel = incomingType;
    } else if (businessType.startsWith('custom_')) {
      typeLabel = incomingType;
    } else {
      return { error: '无效的审批类型' };
    }
  }

  let attachments = Array.isArray(existing.attachments) ? existing.attachments : [];
  let attachmentIds = Array.isArray(existing.attachmentIds)
    ? existing.attachmentIds.map(Number).filter(Number.isInteger)
    : attachments.map((att) => Number(att?.id)).filter(Number.isInteger);

  if (body.attachmentIds !== undefined) {
    const loaded = await loadAttachments(client, body.attachmentIds, actor);
    if (loaded.error) return { error: loaded.error.message };
    attachments = loaded.attachments;
    attachmentIds = loaded.attachmentIds;
  }

  return {
    payload: {
      ...existingExtra,
      ...incomingExtra,
      title,
      type: typeLabel,
      content,
      attachmentIds,
      attachments,
    },
  };
}

function normalizeFormSchema(rawSchema) {
  if (!Array.isArray(rawSchema)) return [];
  return rawSchema
    .filter((field) => isPlainObject(field) && typeof field.key === 'string' && field.key)
    .map((field) => ({
      key: field.key,
      type: field.type,
      title: field.title || field.key,
      required: field.type === 'description' ? false : Boolean(field.required),
      colSpan: normalizeColSpan(field.colSpan),
      ...(field.placeholder !== undefined ? { placeholder: field.placeholder } : {}),
      ...(Array.isArray(field.options) ? { options: field.options } : {}),
      ...(Array.isArray(field.columns) ? {
        columns: field.columns
          .filter((col) => isPlainObject(col))
          .map((col) => ({
            key: col.key,
            type: col.type,
            title: col.title || col.key,
            required: Boolean(col.required),
            ...(Array.isArray(col.options) ? { options: col.options } : {}),
          })),
      } : {}),
      ...(field.default !== undefined ? { default: field.default } : {}),
    }));
}

// ============================================================
// v20.22.0：步骤级条件分支安全求值（白名单 switch，严禁 eval / new Function）
// ============================================================
const CONDITION_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'exists'];
const CONDITION_OP_SET = new Set(CONDITION_OPS);
const CONDITION_ALLOWED_OPS_BY_FIELD_TYPE = {
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'exists'],
  date: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'exists'],
  select: ['eq', 'neq', 'in', 'exists'],
  text: ['eq', 'neq', 'exists'],
};

function evaluateCondition(condition, formData) {
  // 校验条件结构，非法返回 false（保守：不满足则跳过步骤）
  if (!condition || typeof condition !== 'object') return false;
  const field = String(condition.field || '').trim();
  const op = String(condition.op || '').trim();
  if (!field || !CONDITION_OP_SET.has(op)) return false;

  const rawValue = formData && typeof formData === 'object' ? formData[field] : undefined;

  // exists：判断字段是否有值
  if (op === 'exists') {
    const wantExists = condition.value === undefined ? true : Boolean(condition.value);
    const hasValue = rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== '';
    return wantExists ? hasValue : !hasValue;
  }

  // 其他 op：缺失值一律视为不满足
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') return false;

  // in：数组包含判断（字符串化比较，兼容 select 选项）
  if (op === 'in') {
    if (!Array.isArray(condition.value)) return false;
    return condition.value.some((v) => String(v) === String(rawValue));
  }

  // 数值 / 日期比较：优先转 Number，NaN 时对 YYYY-MM-DD 日期字符串按字典序比较，其余保守返回 false
  const numericOps = ['gt', 'gte', 'lt', 'lte'];
  if (numericOps.includes(op)) {
    const left = Number(rawValue);
    const right = Number(condition.value);
    if (!Number.isNaN(left) && !Number.isNaN(right)) {
      if (op === 'gt') return left > right;
      if (op === 'gte') return left >= right;
      if (op === 'lt') return left < right;
      if (op === 'lte') return left <= right;
      return false;
    }
    const leftStr = String(rawValue).trim();
    const rightStr = String(condition.value ?? '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(leftStr) && /^\d{4}-\d{2}-\d{2}$/.test(rightStr)) {
      if (op === 'gt') return leftStr > rightStr;
      if (op === 'gte') return leftStr >= rightStr;
      if (op === 'lt') return leftStr < rightStr;
      if (op === 'lte') return leftStr <= rightStr;
      return false;
    }
    return false;
  }

  // eq / neq：字符串化比较（兼容 select、text）
  const leftStr = String(rawValue).trim();
  const rightStr = String(condition.value ?? '').trim();
  if (op === 'eq') return leftStr === rightStr;
  if (op === 'neq') return leftStr !== rightStr;
  return false;
}

function evaluateConditions(conditions, formData) {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  return conditions.every((cond) => evaluateCondition(cond, formData));
}

/**
 * v20.22.0：保存模板时校验步骤 conditions 并规范化
 * 返回规范化后的条件数组，错误追加到 errors
 */
function validateStepConditions(rawConditions, formSchema, prefix, errors) {
  if (rawConditions === undefined || rawConditions === null) return [];
  if (!Array.isArray(rawConditions)) {
    errors.push(`${prefix}的 conditions 必须为数组`);
    return [];
  }
  const schemaMap = new Map(formSchema.map((field) => [field.key, field]));
  const normalized = [];

  rawConditions.forEach((cond, index) => {
    const condPrefix = `${prefix}的第 ${index + 1} 个条件`;
    if (!isPlainObject(cond)) {
      errors.push(`${condPrefix}格式错误`);
      return;
    }
    const fieldKey = String(cond.field ?? '').trim();
    const op = String(cond.op ?? '').trim();
    if (!fieldKey) {
      errors.push(`${condPrefix}缺少字段 field`);
      return;
    }
    const fieldDef = schemaMap.get(fieldKey);
    if (!fieldDef) {
      errors.push(`${condPrefix}引用的字段「${fieldKey}」不存在于 form_schema`);
      return;
    }
    const fieldType = String(fieldDef.type || '').trim();
    const allowedOps = CONDITION_ALLOWED_OPS_BY_FIELD_TYPE[fieldType];
    if (!allowedOps) {
      errors.push(`${condPrefix}的字段「${fieldDef.title || fieldKey}」类型 ${fieldType || '未知'} 不支持条件分支`);
      return;
    }
    if (!op) {
      errors.push(`${condPrefix}缺少运算符 op`);
      return;
    }
    if (!CONDITION_OP_SET.has(op)) {
      errors.push(`${condPrefix}的运算符「${op}」不在白名单内（${CONDITION_OPS.join(' / ')}）`);
      return;
    }
    if (!allowedOps.includes(op)) {
      errors.push(`${condPrefix}：${fieldType} 类型字段「${fieldDef.title || fieldKey}」不支持运算符「${op}」`);
      return;
    }

    let normalizedValue;
    if (op === 'in') {
      if (!Array.isArray(cond.value)) {
        errors.push(`${condPrefix}（in）的 value 必须为数组`);
        return;
      }
      // v20.24.0：number / date 类型数组值逐项类型校验
      if (fieldType === 'number' && cond.value.some((item) => !Number.isFinite(Number(item)))) {
        errors.push(`${condPrefix}：number 类型字段的比较值必须为有效数字`);
        return;
      }
      if (fieldType === 'date' && cond.value.some((item) => !parseDateOnly(item))) {
        errors.push(`${condPrefix}：date 类型字段的比较值必须为 YYYY-MM-DD`);
        return;
      }
      normalizedValue = cond.value.map((item) => String(item));
    } else if (op === 'exists') {
      if (cond.value !== undefined && typeof cond.value !== 'boolean') {
        errors.push(`${condPrefix}（exists）的 value 必须为布尔值`);
        return;
      }
      normalizedValue = cond.value === undefined ? true : cond.value;
    } else {
      if (Array.isArray(cond.value)) {
        errors.push(`${condPrefix}（${op}）的 value 不能为数组`);
        return;
      }
      if (cond.value === undefined || cond.value === null || String(cond.value).trim() === '') {
        errors.push(`${condPrefix}（${op}）缺少 value`);
        return;
      }
      // v20.24.0：number / date 类型比较值校验，防止“保存成功但条件永远不满足”
      if (fieldType === 'number' && !Number.isFinite(Number(cond.value))) {
        errors.push(`${condPrefix}：number 类型字段的比较值必须为有效数字`);
        return;
      }
      if (fieldType === 'date' && !parseDateOnly(cond.value)) {
        errors.push(`${condPrefix}：date 类型字段的比较值必须为 YYYY-MM-DD`);
        return;
      }
      normalizedValue = cond.value;
    }

    normalized.push({ field: fieldKey, op, value: normalizedValue });
  });

  return normalized;
}

/**
 * v20.21.0：动态表单 payload 构建（发起与退回重提共用）
 * 返回 { payload } 或 { error, missingFields? }
 */
async function buildDynamicFormPayload(client, body, actor, flow, existingPayload, typeLabel) {
  const rawSchema = Array.isArray(flow?.form_schema) ? flow.form_schema : [];
  const formSchema = normalizeFormSchema(rawSchema);
  const formDataRaw = isPlainObject(body.form_data) ? body.form_data : {};
  const existing = isPlainObject(existingPayload) ? existingPayload : {};

  const missingFields = formSchema.filter((field) => (
    field.required && isFieldValueMissing(field, formDataRaw[field.key])
  ));
  if (missingFields.length > 0) {
    return {
      error: `缺少必填字段：${missingFields.map((field) => field.title || field.key).join('、')}`,
      missingFields: missingFields.map((field) => ({
        key: field.key,
        title: field.title || field.key,
      })),
    };
  }

  const formData = {};
  const attachmentIdSet = new Set(normalizeAttachmentIdList(body.attachmentIds));
  for (const field of formSchema) {
    if (field.type === 'description') continue; // 说明文字不存入 form_data
    const value = formDataRaw[field.key];
    if (field.type === 'attachment') {
      const ids = normalizeAttachmentIdList(value);
      ids.forEach((id) => attachmentIdSet.add(id));
      formData[field.key] = ids;
    } else if (field.type === 'checkbox') {
      if (value !== undefined) {
        formData[field.key] = (Array.isArray(value) ? value : [value])
          .map((item) => String(item))
          .filter(Boolean);
      }
    } else if (field.type === 'dateRange') {
      if (isPlainObject(value)) {
        formData[field.key] = {
          start: String(value.start || ''),
          end: String(value.end || ''),
        };
      }
    } else if (field.type === 'table') {
      const normalizedTable = normalizeTableValue(field, value);
      if (normalizedTable.error) {
        return { error: normalizedTable.error };
      }
      formData[field.key] = normalizedTable.value;
    } else if (value !== undefined) {
      formData[field.key] = value;
    }
  }

  // user 类型 form_data 只存 id，额外快照姓名便于详情展示
  const userIds = [...new Set(
    formSchema
      .filter((field) => field.type === 'user' && formData[field.key] !== undefined && formData[field.key] !== '')
      .map((field) => String(formData[field.key]).trim())
      .filter(Boolean),
  )];
  const numericUserIds = userIds.map(Number).filter((num) => Number.isInteger(num) && num > 0);
  const userLabels = {};
  if (numericUserIds.length > 0) {
    const { data: labelUsers, error: labelError } = await client
      .from('sys_users')
      .select('id, name')
      .in('id', numericUserIds);
    if (!labelError) {
      for (const user of labelUsers || []) {
        userLabels[String(user.id)] = user.name || '';
      }
    }
  }

  const loaded = await loadAttachments(client, [...attachmentIdSet], actor);
  if (loaded.error) {
    return { error: loaded.error.message };
  }

  const firstTextField = formSchema.find((field) => field.type === 'text');
  const firstTextValue = firstTextField && formDataRaw[firstTextField.key] !== undefined &&
    formDataRaw[firstTextField.key] !== null
    ? String(formDataRaw[firstTextField.key]).trim()
    : '';
  const title = firstTextValue || String(body.title || '').trim()
    || String(existing.title || '').trim() || String(flow.name || '').trim();
  if (!title) {
    return { error: '审批标题不能为空' };
  }

  const reservedKeys = new Set([
    'title', 'type', 'content', 'attachmentIds', 'attachments',
    'form_data', 'form_schema', 'flow_name', 'user_labels', 'resolved_steps',
  ]);
  const existingExtra = Object.fromEntries(
    Object.entries(existing).filter(([key]) => !reservedKeys.has(key)),
  );
  const incomingExtra = isPlainObject(body.payload)
    ? Object.fromEntries(Object.entries(body.payload).filter(([key]) => !reservedKeys.has(key)))
    : {};

  const resolvedTypeLabel = typeLabel
    || String(existing.type || '').trim()
    || BUSINESS_TO_TYPE[flow.business_type]
    || String(flow.business_type || '');

  return {
    payload: {
      ...existingExtra,
      ...incomingExtra,
      title,
      type: resolvedTypeLabel,
      content: body.content !== undefined
        ? String(body.content || '').trim()
        : String(existing.content || '').trim(),
      form_data: formData,
      form_schema: formSchema,
      flow_name: flow.name || '',
      user_labels: userLabels,
      attachmentIds: loaded.attachmentIds,
      attachments: loaded.attachments,
    },
  };
}

function respondRpc(res, rpcData, rpcError, context = '审批操作') {
  if (rpcError) {
    if (isMissingEngineError(rpcError)) return sendEngineNotInitialized(res);
    if (/并发冲突|状态已变化/.test(rpcError.message || '')) {
      return res.status(409).json({
        success: false,
        code: 'CONFLICT',
        error: rpcError.message,
      });
    }
    console.error(`❌ [OA-Approval] ${context} RPC 异常:`, rpcError);
    return res.status(500).json({
      success: false,
      error: rpcError.message || `${context}失败`,
    });
  }

  if (!isPlainObject(rpcData)) {
    return res.status(500).json({ success: false, error: '审批引擎返回异常' });
  }

  if (rpcData.success) {
    return res.json(rpcData);
  }

  const statusMap = {
    VALIDATION_ERROR: 400,
    NOT_FOUND: 404,
    FORBIDDEN: 403,
    CONFLICT: 409,
  };
  return res.status(statusMap[rpcData.code] || 400).json(rpcData);
}

async function validateFlowDefinition(body, client) {
  const errors = [];
  const name = String(body?.name ?? '').trim();
  if (!name) errors.push('模板名称不能为空');
  else if (name.length > 100) errors.push('模板名称不能超过 100 个字符');

  const description = String(body?.description ?? '').trim();
  const category = String(body?.category ?? '').trim();
  if (!category) errors.push('所属分类不能为空');
  else if (!FLOW_CATEGORY_SET.has(category)) {
    errors.push(`所属分类只能为白名单之一：${FLOW_CATEGORIES.join(' / ')}`);
  }
  let businessType = String(body?.business_type ?? '').trim();
  // v20.19.0：前端隐藏业务类型后，POST 缺省自动填 'other'
  if (!businessType) businessType = 'other';
  if (!FLOW_BUSINESS_TYPE_REGEX.test(businessType)) {
    errors.push('业务类型只能为 reimbursement / contract / seal / leave / other / custom_<英数>');
  }
  const isActive = body?.is_active === undefined ? true : Boolean(body.is_active);

  const rawSchema = body?.form_schema === undefined ? [] : body.form_schema;
  const formSchema = [];
  if (!Array.isArray(rawSchema)) {
    errors.push('form_schema 必须为数组');
  } else {
    const seenKeys = new Set();
    rawSchema.forEach((item, index) => {
      const prefix = `表单字段第 ${index + 1} 项`;
      if (!isPlainObject(item)) {
        errors.push(`${prefix}格式错误`);
        return;
      }
      const key = String(item.key ?? '').trim();
      const type = String(item.type ?? '').trim();
      const title = String(item.title ?? '').trim();

      if (!key) errors.push(`${prefix}缺少 key`);
      else if (!FORM_FIELD_KEY_REGEX.test(key)) {
        errors.push(`${prefix}的 key 须以小写字母开头，仅含小写字母/数字/下划线，最长 40 位`);
      } else if (seenKeys.has(key)) {
        errors.push(`${prefix}的 key「${key}」重复`);
      } else {
        seenKeys.add(key);
      }
      if (!title) errors.push(`${prefix}缺少 title`);
      // v20.18.0：新类型白名单校验；兼容旧数据中不在白名单内的 type，不做破坏性拒绝
      if (!type) {
        errors.push(`${prefix}缺少 type`);
      } else if (!FORM_FIELD_TYPES.has(type)) {
        // 旧数据兼容：保留原 type，不阻断读取/编辑保存
      }

      // v20.18.0：colSpan 可选，默认 6（整行），只能是 1/2/3/6
      let colSpan = 6;
      if (item.colSpan !== undefined && item.colSpan !== null && item.colSpan !== '') {
        const rawColSpan = Number(item.colSpan);
        if (!FORM_FIELD_COLSPANS.has(rawColSpan)) {
          errors.push(`${prefix}的 colSpan 只能为 1 / 2 / 3 / 6`);
        } else {
          colSpan = rawColSpan;
        }
      }

      const optionsRequiredTypes = new Set(['select', 'radio', 'checkbox']);
      let options;
      if (optionsRequiredTypes.has(type)) {
        const rawOptions = Array.isArray(item.options) ? item.options : [];
        options = rawOptions.map((opt) => String(opt ?? '').trim()).filter(Boolean);
        if (options.length === 0) {
          errors.push(`${prefix}为 ${type} 类型，必须配置非空 options`);
        }
      }

      // v20.19.0：明细表格 table 的列配置校验
      let columns;
      if (type === 'table') {
        const rawColumns = Array.isArray(item.columns) ? item.columns : [];
        if (rawColumns.length === 0) {
          errors.push(`${prefix}为 table 类型，columns 必须为非空数组`);
        } else {
          columns = [];
          const seenColumnKeys = new Set();
          rawColumns.forEach((col, colIndex) => {
            const colPrefix = `${prefix}的第 ${colIndex + 1} 列`;
            if (!isPlainObject(col)) {
              errors.push(`${colPrefix}格式错误`);
              return;
            }
            const colKey = String(col.key ?? '').trim();
            const colType = String(col.type ?? '').trim();
            const colTitle = String(col.title ?? '').trim();
            if (!colKey) errors.push(`${colPrefix}缺少 key`);
            else if (!FORM_FIELD_KEY_REGEX.test(colKey)) {
              errors.push(`${colPrefix}的 key 须以小写字母开头，仅含小写字母/数字/下划线，最长 40 位`);
            } else if (seenColumnKeys.has(colKey)) {
              errors.push(`${colPrefix}的 key「${colKey}」重复`);
            } else {
              seenColumnKeys.add(colKey);
            }
            if (!TABLE_COLUMN_TYPES.has(colType)) {
              errors.push(`${colPrefix}的 type 仅支持 text / number / date / select`);
            }
            if (!colTitle) errors.push(`${colPrefix}缺少 title`);

            let colOptions;
            if (colType === 'select') {
              const rawColOptions = Array.isArray(col.options) ? col.options : [];
              colOptions = rawColOptions.map((opt) => String(opt ?? '').trim()).filter(Boolean);
              if (colOptions.length === 0) {
                errors.push(`${colPrefix}为 select 类型，必须配置非空 options`);
              }
            }

            const normalizedCol = {
              key: colKey,
              type: colType,
              title: colTitle,
              required: Boolean(col.required),
            };
            if (colType === 'select' && colOptions) normalizedCol.options = colOptions;
            columns.push(normalizedCol);
          });
        }
      }

      const normalized = {
        key,
        type,
        title,
        required: type === 'description' ? false : Boolean(item.required),
        colSpan,
      };
      if (item.placeholder !== undefined && String(item.placeholder).trim() !== '') {
        normalized.placeholder = String(item.placeholder);
      }
      if (optionsRequiredTypes.has(type) && options) normalized.options = options;
      if (type === 'table' && columns) normalized.columns = columns;
      if (item.default !== undefined) normalized.default = item.default;
      formSchema.push(normalized);
    });
  }

  const rawSteps = body?.steps === undefined ? [] : body.steps;
  const steps = [];
  const approverIds = [];
  const roleRefs = [];
  let approvalStepCount = 0;
  // v20.23.0：所有步骤与分支的 key 全局唯一（含分支内部步骤）
  const seenStepKeys = new Set();

  function registerKey(rawKey, prefix, { requireKey = false } = {}) {
    const key = String(rawKey ?? '').trim();
    if (!key) {
      if (requireKey) errors.push(`${prefix}缺少 key`);
      return '';
    }
    if (seenStepKeys.has(key)) {
      errors.push(`${prefix}的 key「${key}」重复`);
      return key;
    }
    seenStepKeys.add(key);
    return key;
  }

  // v20.22.0：approval / cc 叶子步骤校验（v20.23.0 抽取为函数供分支内部复用）
  function validateLeafStep(item, prefix, fallbackKey) {
    if (!isPlainObject(item)) {
      errors.push(`${prefix}格式错误`);
      return null;
    }
    const kind = String(item.kind || 'approval').trim();
    if (kind === 'branch') {
      // v20.23.0：一期限制，分支内部不允许嵌套分支
      errors.push(`${prefix}：分支内部不允许嵌套分支节点`);
      return null;
    }
    if (!['approval', 'cc'].includes(kind)) {
      errors.push(`${prefix}的 kind 仅支持 approval / cc`);
      return null;
    }

    const approverObj = isPlainObject(item.approver) ? item.approver : null;
    const approverType = String(approverObj?.type || 'user').trim();
    if (!['user', 'role', 'self_select'].includes(approverType)) {
      errors.push(`${prefix}的审批人类型仅支持 user / role / self_select`);
      return null;
    }
    if (kind === 'cc' && approverType !== 'user') {
      errors.push(`${prefix}抄送步骤仅支持指定用户`);
      return null;
    }

    let normalizedApprover;
    if (approverType === 'role') {
      const roleId = parsePositiveId(approverObj?.roleId ?? approverObj?.role_id);
      if (!roleId) {
        errors.push(`${prefix}的角色引用缺少有效 roleId`);
      }
      const selectionModeRaw = approverObj?.selectionMode;
      const selectionMode = selectionModeRaw === undefined || selectionModeRaw === null || selectionModeRaw === ''
        ? 'auto'
        : String(selectionModeRaw).trim();
      if (!['auto', 'manual'].includes(selectionMode)) {
        errors.push(`${prefix}的 selectionMode 仅支持 auto / manual`);
      }
      normalizedApprover = {
        type: 'role',
        roleId: roleId || 0,
        roleName: String(approverObj?.roleName ?? approverObj?.role_name ?? '').trim(),
        selectionMode: selectionMode === 'manual' ? 'manual' : 'auto',
      };
      if (roleId) roleRefs.push({ prefix, roleId, approver: normalizedApprover });
    } else if (approverType === 'self_select') {
      normalizedApprover = {
        type: 'self_select',
        label: String(approverObj?.label ?? '').trim() || '请选择审批人',
      };
    } else {
      const approverRaw = approverObj
        ? approverObj.id
        : (item.approver_id ?? item.approver);
      const approverId = approverRaw === undefined || approverRaw === null
        ? ''
        : String(approverRaw).trim();
      if (!approverId) errors.push(`${prefix}缺少审批人`);
      else approverIds.push(approverId);
      normalizedApprover = {
        type: 'user',
        id: approverId,
        ...(approverObj && approverObj.name && String(approverObj.name).trim()
          ? { name: String(approverObj.name).trim() }
          : {}),
      };
    }

    const stepName = String(item.name ?? '').trim()
      || (kind === 'approval' ? '审批步骤' : '抄送步骤');
    const stepKey = registerKey(item.key, prefix) || fallbackKey;
    if (stepKey && !seenStepKeys.has(stepKey)) seenStepKeys.add(stepKey);
    if (kind === 'approval') approvalStepCount++;

    // v20.22.0：步骤级条件分支校验（AND 条件数组）
    const stepConditions = validateStepConditions(item.conditions, formSchema, prefix, errors);

    return {
      key: stepKey,
      kind,
      name: stepName,
      approver: normalizedApprover,
      ...(stepConditions.length > 0 ? { conditions: stepConditions } : {}),
    };
  }

  // v20.23.0：分支节点校验
  function validateBranchStep(item, prefix, fallbackKey) {
    const nodeKey = registerKey(item.key, prefix) || fallbackKey;
    if (nodeKey && !seenStepKeys.has(nodeKey)) seenStepKeys.add(nodeKey);

    const name = String(item.name ?? '').trim();
    if (!name) {
      errors.push(`${prefix}缺少分支节点名称`);
    }

    const rawBranches = item.branches === undefined ? [] : item.branches;
    if (!Array.isArray(rawBranches) || rawBranches.length < 1) {
      errors.push(`${prefix}的 branches 至少需要 1 个分支`);
      return { key: nodeKey, kind: 'branch', name, branches: [] };
    }

    let defaultBranchCount = 0;
    const normalizedBranches = [];

    rawBranches.forEach((branch, branchIndex) => {
      const branchPrefix = `${prefix}的分支第 ${branchIndex + 1} 项`;
      if (!isPlainObject(branch)) {
        errors.push(`${branchPrefix}格式错误`);
        return;
      }

      const branchKey = registerKey(branch.key, branchPrefix, { requireKey: true });
      const branchName = String(branch.name ?? '').trim();
      if (!branchName) {
        errors.push(`${branchPrefix}缺少分支名称`);
      }

      const isDefault = Boolean(branch.isDefault);
      if (isDefault) defaultBranchCount++;

      let branchConditions = [];
      const rawConditions = branch.conditions;
      if (isDefault) {
        // 默认分支忽略 conditions，要求为空
        if (Array.isArray(rawConditions) && rawConditions.length > 0) {
          errors.push(`${branchPrefix}为默认分支，conditions 必须为空`);
        } else if (rawConditions !== undefined && rawConditions !== null && !Array.isArray(rawConditions)) {
          errors.push(`${branchPrefix}的 conditions 必须为数组`);
        }
      } else if (!Array.isArray(rawConditions) || rawConditions.length === 0) {
        errors.push(`${branchPrefix}的 conditions 至少需要配置 1 条`);
      } else {
        branchConditions = validateStepConditions(rawConditions, formSchema, branchPrefix, errors);
      }

      const rawBranchSteps = Array.isArray(branch.steps) ? branch.steps : [];
      if (rawBranchSteps.length < 1) {
        errors.push(`${branchPrefix}的 steps 至少需要 1 个步骤`);
      }
      const branchSteps = [];
      let branchApprovalCount = 0;
      rawBranchSteps.forEach((subStep, subIndex) => {
        const subPrefix = `${branchPrefix}第 ${subIndex + 1} 步`;
        const fallbackSubKey = `${nodeKey || `branch_${branchIndex + 1}`}_${branchKey || `b_${branchIndex + 1}`}_step_${subIndex + 1}`;
        const normalized = validateLeafStep(subStep, subPrefix, fallbackSubKey);
        if (normalized) {
          branchSteps.push(normalized);
          if (normalized.kind === 'approval') branchApprovalCount++;
        }
      });
      if (rawBranchSteps.length > 0 && branchApprovalCount === 0) {
        errors.push(`${branchPrefix}至少需要 1 个审批步骤`);
      }

      normalizedBranches.push({
        key: branchKey,
        name: branchName,
        conditions: branchConditions,
        isDefault,
        steps: branchSteps,
      });
    });

    if (defaultBranchCount > 1) {
      errors.push(`${prefix}：分支节点最多只能有一个默认分支`);
    }

    return {
      key: nodeKey,
      kind: 'branch',
      name,
      branches: normalizedBranches,
    };
  }

  if (!Array.isArray(rawSteps)) {
    errors.push('steps 必须为数组');
  } else {
    rawSteps.forEach((item, index) => {
      const prefix = `流程步骤第 ${index + 1} 项`;
      if (!isPlainObject(item)) {
        errors.push(`${prefix}格式错误`);
        return;
      }
      const kind = String(item.kind || 'approval').trim();
      if (kind === 'branch') {
        steps.push(validateBranchStep(item, prefix, `branch_${index + 1}`));
        return;
      }
      if (!['approval', 'cc'].includes(kind)) {
        errors.push(`${prefix}的 kind 仅支持 approval / cc / branch`);
        return;
      }
      const normalized = validateLeafStep(item, prefix, `step_${index + 1}`);
      if (normalized) steps.push(normalized);
    });
    if (approvalStepCount < 1) {
      errors.push('审批流程至少需要 1 个 approval 审批步骤');
    }
  }

  const rawConditions = body?.conditions === undefined ? [] : body.conditions;
  let conditions = [];
  if (!Array.isArray(rawConditions)) {
    errors.push('conditions 必须为数组');
  } else {
    for (let i = 0; i < rawConditions.length; i++) {
      if (!isPlainObject(rawConditions[i])) {
        errors.push(`conditions 第 ${i + 1} 项必须为对象`);
        break;
      }
    }
    conditions = rawConditions;
  }

  if (errors.length === 0) {
    const uniqueApproverIds = [...new Set(approverIds.filter(Boolean))];
    const numericIds = uniqueApproverIds.map(Number).filter((num) => Number.isInteger(num) && num > 0);
    const nonNumeric = uniqueApproverIds.filter((id) => !numericIds.includes(Number(id)));
    if (nonNumeric.length > 0) {
      errors.push(`审批人 ID 无效：${nonNumeric.join('、')}`);
    }
    if (numericIds.length > 0) {
      const { data: users, error } = await client
        .from('sys_users')
        .select('id, name, status')
        .in('id', numericIds);
      if (error) throw error;
      const userMap = new Map((users || []).map((user) => [String(user.id), user]));
      for (const id of uniqueApproverIds) {
        const user = userMap.get(id);
        if (!user || user.status !== 'active') {
          errors.push(`审批人不存在或已停用：${id}`);
        }
      }
    }

    // v20.20.0：校验 role 类型引用的角色存在且启用，并回填权威 roleName
    if (roleRefs.length > 0) {
      const uniqueRoleIds = [...new Set(roleRefs.map((ref) => ref.roleId))];
      const { data: roles, error: roleError } = await client
        .from('approval_roles')
        .select('id, name, is_active')
        .in('id', uniqueRoleIds);
      if (roleError) {
        if (isMissingRolesError(roleError)) {
          errors.push('审批角色表尚未初始化，请先执行 docs/sql/approval-roles-v20.20.0.sql');
        } else {
          throw roleError;
        }
      } else {
        const roleMap = new Map((roles || []).map((role) => [Number(role.id), role]));
        for (const ref of roleRefs) {
          const role = roleMap.get(ref.roleId);
          if (!role) {
            errors.push(`${ref.prefix}引用的角色不存在`);
          } else if (role.is_active === false) {
            errors.push(`${ref.prefix}引用的角色「${role.name}」已停用`);
          } else {
            ref.approver.roleName = role.name;
          }
        }
      }
    }
  }

  if (errors.length > 0) return { errors };
  return {
    data: {
      name,
      description,
      category,
      business_type: businessType,
      is_active: isActive,
      form_schema: formSchema,
      steps,
      conditions,
    },
  };
}

// v20.20.0：发起审批前动态解析审批人（user / role auto|manual / self_select）
// v20.22.0：支持步骤级 conditions 条件过滤（不满足条件的步骤不进入 resolved_steps）
// v20.23.0：支持分支节点 kind='branch' 递归展开；approverSelections 优先用 step.key，兼容旧前端回退索引
async function resolveFlowStepsForSubmission(client, rawSteps, approverSelections, formData) {
  const steps = Array.isArray(rawSteps) ? rawSteps : [];
  if (steps.length === 0) return { error: '审批流模板未配置步骤' };
  const selections = isPlainObject(approverSelections) ? approverSelections : {};
  const resolvedSteps = [];
  const roleCache = new Map();
  const userIdsToResolve = new Set();

  // v20.23.0：approverSelections 优先按 step.key 取，未命中回退旧前端索引 key
  function pickApproverSelection(step, fallbackIndex) {
    const stepKey = String(step?.key ?? '').trim();
    if (stepKey && selections[stepKey] !== undefined && selections[stepKey] !== null) {
      return String(selections[stepKey]).trim();
    }
    const legacy = selections[String(fallbackIndex)];
    if (legacy !== undefined && legacy !== null) {
      return String(legacy).trim();
    }
    return '';
  }

  async function processSteps(stepList, labelPrefix) {
    for (let i = 0; i < stepList.length; i++) {
      const step = isPlainObject(stepList[i]) ? stepList[i] : {};
      const kind = String(step.kind || 'approval').trim();

      // v20.23.0：分支节点——取第一个满足条件的非默认分支，否则取默认分支；都无则跳过整个节点
      if (kind === 'branch') {
        const branches = (Array.isArray(step.branches) ? step.branches : []).filter(isPlainObject);
        let matchedBranch = null;
        for (const branch of branches) {
          if (branch.isDefault) continue;
          if (evaluateConditions(branch.conditions, formData)) {
            matchedBranch = branch;
            break;
          }
        }
        if (!matchedBranch) {
          matchedBranch = branches.find((branch) => branch.isDefault) || null;
        }
        if (matchedBranch) {
          const branchName = String(matchedBranch.name || '').trim() || '未命名';
          const nested = await processSteps(
            Array.isArray(matchedBranch.steps) ? matchedBranch.steps : [],
            `${labelPrefix}分支「${branchName}」`,
          );
          if (nested) return nested;
        }
        continue;
      }

      const stepName = String(step.name || '').trim() || (kind === 'cc' ? '抄送步骤' : '审批步骤');
      const stepLabel = `${labelPrefix}第 ${i + 1} 步`;
      const approver = isPlainObject(step.approver) ? step.approver : {};
      const type = String(approver.type || 'user').trim();

      // v20.22.0：先做条件求值，不满足则跳过该步骤（审批与抄送步骤均适用）
      if (!evaluateConditions(step.conditions, formData)) {
        continue;
      }

      if (kind !== 'approval') {
        resolvedSteps.push({ ...step, kind, name: stepName });
        continue;
      }

      let resolvedUserId = '';

      if (type === 'role') {
        const roleId = parsePositiveId(approver.roleId ?? approver.role_id);
        if (!roleId) return { error: `${stepLabel}「${stepName}」的角色配置无效` };

        let role = roleCache.get(roleId);
        if (role === undefined) {
          const { data, error } = await client
            .from('approval_roles')
            .select('id, name, is_active')
            .eq('id', roleId)
            .maybeSingle();
          if (error) {
            if (isMissingRolesError(error)) return { notInitialized: true };
            throw error;
          }
          role = data || null;
          roleCache.set(roleId, role);
        }
        if (!role || role.is_active === false) {
          const roleName = approver.roleName || approver.role_name || (role && role.name) || roleId;
          return { error: `角色 ${roleName} 已停用或不存在，请联系管理员` };
        }

        const selectionMode = approver.selectionMode === 'manual' ? 'manual' : 'auto';
        const { data: memberRows, error: memberError } = await client
          .from('approval_role_members')
          .select('user_id')
          .eq('role_id', roleId);
        if (memberError) {
          if (isMissingRolesError(memberError)) return { notInitialized: true };
          throw memberError;
        }

        const memberIds = [...new Set(
          (memberRows || []).map((row) => String(row.user_id || '').trim()).filter(Boolean),
        )];
        const numericIds = memberIds.map(Number).filter((num) => Number.isInteger(num) && num > 0);
        let activeMembers = [];
        if (numericIds.length > 0) {
          const { data: users, error: userError } = await client
            .from('sys_users')
            .select('id, name')
            .in('id', numericIds)
            .eq('status', 'active');
          if (userError) throw userError;
          activeMembers = (users || []).map((u) => ({ id: String(u.id), name: u.name || '' }));
        }

        if (selectionMode === 'auto') {
          if (activeMembers.length === 0) return { error: `角色 ${role.name} 无可用成员` };
          if (activeMembers.length > 1) {
            return { error: `角色 ${role.name} 有多个成员，请改为发起人选择` };
          }
          resolvedUserId = activeMembers[0].id;
        } else {
          const selected = pickApproverSelection(step, i);
          if (!selected) return { error: `${stepLabel}需要选择审批人：${role.name}` };
          if (!activeMembers.some((member) => member.id === selected)) {
            return { error: `${stepLabel}所选审批人不属于角色 ${role.name}` };
          }
          resolvedUserId = selected;
        }
      } else if (type === 'self_select') {
        const selected = pickApproverSelection(step, i);
        if (!selected) return { error: `${stepLabel}需要选择审批人：${stepName}` };
        const numericId = Number(selected);
        let user = null;
        if (Number.isInteger(numericId) && numericId > 0) {
          const { data, error } = await client
            .from('sys_users')
            .select('id, name, status')
            .eq('id', numericId)
            .maybeSingle();
          if (error) throw error;
          if (data && data.status === 'active') user = data;
        }
        if (!user) return { error: `${stepLabel}所选审批人不存在或已停用` };
        resolvedUserId = String(user.id);
      } else {
        const rawId = approver.id ?? step.approver_id
          ?? (typeof step.approver === 'string' ? step.approver : '');
        resolvedUserId = rawId === undefined || rawId === null ? '' : String(rawId).trim();
        if (!resolvedUserId) return { error: `${stepLabel}「${stepName}」缺少审批人` };
      }

      resolvedSteps.push({
        ...step,
        kind,
        name: stepName,
        approver: { type: 'user', id: resolvedUserId },
        approver_name: step.approver_name || approver.name || '',
      });
      userIdsToResolve.add(resolvedUserId);
    }
    return null;
  }

  const processError = await processSteps(steps, '');
  if (processError) return processError;

  // v20.22.0：条件过滤后至少保留 1 个审批步骤，否则返回明确错误
  const resolvedApprovalCount = resolvedSteps.filter(
    (step) => String(step.kind || 'approval').trim() === 'approval',
  ).length;
  if (resolvedApprovalCount === 0) {
    return { error: '所有审批步骤条件不满足，无法发起' };
  }

  // 补齐 approver_name 快照（RPC 仍会再次校验 active 用户）
  const numericUserIds = [...userIdsToResolve]
    .map(Number)
    .filter((num) => Number.isInteger(num) && num > 0);
  if (numericUserIds.length > 0) {
    const { data: users, error } = await client
      .from('sys_users')
      .select('id, name, status')
      .in('id', numericUserIds);
    if (!error) {
      const userMap = new Map((users || []).map((u) => [String(u.id), u]));
      for (const resolved of resolvedSteps) {
        if (resolved.kind !== 'approval') continue;
        const uid = String(resolved.approver?.id || '');
        const user = userMap.get(uid);
        if (!user || user.status !== 'active') continue;
        resolved.approver.name = user.name || resolved.approver.name || '';
        resolved.approver_name = user.name || resolved.approver_name || '';
      }
    }
  }

  return { steps: resolvedSteps };
}

async function enrichFlowSteps(client, steps) {
  if (!Array.isArray(steps)) return [];
  const approverIds = [...new Set(steps.map((step) => {
    const approver = isPlainObject(step?.approver) ? step.approver : {};
    if (approver.type && approver.type !== 'user') return '';
    const raw = isPlainObject(step?.approver) ? approver.id : (step?.approver_id ?? step?.approver);
    return raw === undefined || raw === null ? '' : String(raw).trim();
  }).filter(Boolean))];
  const numericIds = approverIds.map(Number).filter((num) => Number.isInteger(num) && num > 0);
  let userMap = new Map();
  if (numericIds.length > 0) {
    const { data, error } = await client
      .from('sys_users')
      .select('id, name')
      .in('id', numericIds);
    if (!error) {
      userMap = new Map((data || []).map((user) => [String(user.id), user.name || '']));
    }
  }
  return steps.map((step) => {
    const approver = isPlainObject(step?.approver) ? step.approver : {};
    const type = String(approver.type || 'user').trim();
    if (type === 'role') {
      const roleName = approver.roleName || approver.role_name || '';
      return {
        ...step,
        approver: {
          type: 'role',
          roleId: parsePositiveId(approver.roleId ?? approver.role_id),
          roleName,
          selectionMode: approver.selectionMode === 'manual' ? 'manual' : 'auto',
        },
        approver_name: roleName || step?.approver_name || '',
      };
    }
    if (type === 'self_select') {
      return {
        ...step,
        approver: {
          type: 'self_select',
          label: approver.label || '请选择审批人',
        },
        approver_name: step?.approver_name || approver.label || '发起人自选',
      };
    }
    const raw = isPlainObject(step?.approver) ? approver.id : (step?.approver_id ?? step?.approver);
    const approverId = raw === undefined || raw === null ? '' : String(raw).trim();
    return {
      ...step,
      approver: {
        type: 'user',
        id: approverId,
        ...(approver.name ? { name: approver.name } : {}),
      },
      approver_name: userMap.get(approverId) || step?.approver_name || approver.name || '',
    };
  });
}

function summarizeFlowRow(row) {
  const steps = Array.isArray(row.steps) ? row.steps : [];
  const schema = Array.isArray(row.form_schema) ? row.form_schema : [];
  const normalizedSteps = steps.map((step, index) => {
    const approver = isPlainObject(step?.approver) ? step.approver : {};
    const type = String(approver.type || 'user').trim();
    if (type === 'role') {
      return {
        index,
        kind: step?.kind || 'approval',
        name: step?.name || '',
        approver_id: '',
        approver_type: 'role',
        role_id: parsePositiveId(approver.roleId ?? approver.role_id),
        role_name: approver.roleName || approver.role_name || '',
        selection_mode: approver.selectionMode === 'manual' ? 'manual' : 'auto',
      };
    }
    if (type === 'self_select') {
      return {
        index,
        kind: step?.kind || 'approval',
        name: step?.name || '',
        approver_id: '',
        approver_type: 'self_select',
      };
    }
    const raw = isPlainObject(step?.approver) ? approver.id : (step?.approver_id ?? step?.approver);
    return {
      index,
      kind: step?.kind || 'approval',
      name: step?.name || '',
      approver_id: raw === undefined || raw === null ? '' : String(raw),
      approver_type: 'user',
    };
  });
  return {
    ...row,
    category: row.category || '其他',
    form_schema: schema.map((field) => (
      isPlainObject(field)
        ? { ...field, colSpan: normalizeColSpan(field.colSpan) }
        : field
    )),
    steps_count: steps.length,
    approval_steps_count: normalizedSteps.filter((step) => step.kind === 'approval').length,
    cc_steps_count: normalizedSteps.filter((step) => step.kind === 'cc').length,
    form_schema_count: schema.length,
    steps_summary: normalizedSteps,
  };
}

function createOaApprovalRouter({ supabaseAdmin, authMiddleware, broadcastApprovalEvent }) {
  const router = express.Router();

  function requireAdminClient(req, res, next) {
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }
    return next();
  }

  function requireSuperAdmin(req, res, next) {
    if (req.user?.role !== 'super_admin') {
      return res.status(403).json({ success: false, error: '仅超级管理员可管理审批流模板' });
    }
    return next();
  }

  /* ------------------------------------------------------------------ */
  /* 0. 审批角色管理（v20.20.0）                                         */
  /* ------------------------------------------------------------------ */
  router.get('/oa/approval-roles', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const { data: roles, error } = await supabaseAdmin
        .from('approval_roles')
        .select('id, name, description, is_active, created_at')
        .order('id', { ascending: true });
      if (error) {
        if (isMissingRolesError(error)) return sendRolesNotInitialized(res);
        throw error;
      }

      const roleIds = (roles || []).map((role) => role.id);
      const countMap = new Map();
      if (roleIds.length > 0) {
        const { data: members, error: memberError } = await supabaseAdmin
          .from('approval_role_members')
          .select('role_id')
          .in('role_id', roleIds);
        if (memberError) {
          if (isMissingRolesError(memberError)) return sendRolesNotInitialized(res);
          throw memberError;
        }
        for (const member of members || []) {
          const key = Number(member.role_id);
          countMap.set(key, (countMap.get(key) || 0) + 1);
        }
      }

      return res.json({
        success: true,
        data: (roles || []).map((role) => ({
          ...role,
          member_count: countMap.get(Number(role.id)) || 0,
        })),
      });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询审批角色失败:', err.message);
      return res.status(500).json({ success: false, error: '查询审批角色失败' });
    }
  });

  // v20.20.1：仅要求登录（普通员工发起审批时需要拉取角色成员）
  router.get('/oa/approval-roles/:id/members', authMiddleware, requireNonGuest, async (req, res) => {
    try {
      const roleId = parsePositiveId(req.params.id);
      if (!roleId) return res.status(400).json({ success: false, error: '无效的角色 ID' });

      const { data: role, error: roleError } = await supabaseAdmin
        .from('approval_roles')
        .select('id, name, is_active')
        .eq('id', roleId)
        .maybeSingle();
      if (roleError) {
        if (isMissingRolesError(roleError)) return sendRolesNotInitialized(res);
        throw roleError;
      }
      if (!role) return res.status(404).json({ success: false, error: '角色不存在' });

      const { data: members, error: memberError } = await supabaseAdmin
        .from('approval_role_members')
        .select('id, role_id, user_id, created_at')
        .eq('role_id', roleId)
        .order('id', { ascending: true });
      if (memberError) {
        if (isMissingRolesError(memberError)) return sendRolesNotInitialized(res);
        throw memberError;
      }

      const numericIds = [...new Set(
        (members || [])
          .map((m) => Number(m.user_id))
          .filter((num) => Number.isInteger(num) && num > 0),
      )];
      const userMap = new Map();
      if (numericIds.length > 0) {
        const { data: users, error: userError } = await supabaseAdmin
          .from('sys_users')
          .select('id, name, department, position, status')
          .in('id', numericIds);
        if (userError) throw userError;
        for (const user of users || []) userMap.set(String(user.id), user);
      }

      const forSelect = req.query.forSelect === 'true' || req.query.forSelect === '1';
      const rows = (members || []).map((member) => {
        const user = userMap.get(String(member.user_id));
        return {
          member_id: member.id,
          id: user ? user.id : String(member.user_id),
          user_id: String(member.user_id),
          name: user?.name || '',
          department: user?.department || '',
          position: user?.position || '',
          status: user?.status || 'unknown',
        };
      }).filter((row) => !forSelect || row.status === 'active');

      return res.json({ success: true, data: rows });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询角色成员失败:', err.message);
      return res.status(500).json({ success: false, error: '查询角色成员失败' });
    }
  });

  router.get('/oa/approval-roles/:id', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const roleId = parsePositiveId(req.params.id);
      if (!roleId) return res.status(400).json({ success: false, error: '无效的角色 ID' });

      const { data: role, error } = await supabaseAdmin
        .from('approval_roles')
        .select('id, name, description, is_active, created_at')
        .eq('id', roleId)
        .maybeSingle();
      if (error) {
        if (isMissingRolesError(error)) return sendRolesNotInitialized(res);
        throw error;
      }
      if (!role) return res.status(404).json({ success: false, error: '角色不存在' });

      const { data: members, error: memberError } = await supabaseAdmin
        .from('approval_role_members')
        .select('id, role_id, user_id, created_at')
        .eq('role_id', roleId)
        .order('id', { ascending: true });
      if (memberError) {
        if (isMissingRolesError(memberError)) return sendRolesNotInitialized(res);
        throw memberError;
      }

      const numericIds = [...new Set(
        (members || [])
          .map((m) => Number(m.user_id))
          .filter((num) => Number.isInteger(num) && num > 0),
      )];
      const userMap = new Map();
      if (numericIds.length > 0) {
        const { data: users, error: userError } = await supabaseAdmin
          .from('sys_users')
          .select('id, name, department, position, status')
          .in('id', numericIds);
        if (userError) throw userError;
        for (const user of users || []) userMap.set(String(user.id), user);
      }

      const memberRows = (members || []).map((member) => {
        const user = userMap.get(String(member.user_id));
        return {
          id: member.id,
          user_id: String(member.user_id),
          name: user?.name || '',
          department: user?.department || '',
          position: user?.position || '',
          status: user?.status || 'unknown',
          created_at: member.created_at,
        };
      });

      return res.json({
        success: true,
        data: { ...role, member_count: memberRows.length, members: memberRows },
      });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询角色详情失败:', err.message);
      return res.status(500).json({ success: false, error: '查询角色详情失败' });
    }
  });

  router.post('/oa/approval-roles', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const description = String(req.body?.description ?? '').trim();
      if (!name) return res.status(400).json({ success: false, error: '角色名称不能为空' });
      if (name.length > 50) return res.status(400).json({ success: false, error: '角色名称不能超过 50 个字符' });

      const { data, error } = await supabaseAdmin
        .from('approval_roles')
        .insert({ name, description })
        .select('*')
        .single();
      if (error) {
        if (error.code === '23505') return res.status(409).json({ success: false, error: '同名角色已存在' });
        if (isMissingRolesError(error)) return sendRolesNotInitialized(res);
        throw error;
      }
      return res.json({ success: true, data: { ...data, member_count: 0 } });
    } catch (err) {
      console.error('❌ [OA-Approval] 创建角色失败:', err.message);
      return res.status(500).json({ success: false, error: '创建角色失败' });
    }
  });

  router.put('/oa/approval-roles/:id', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const roleId = parsePositiveId(req.params.id);
      if (!roleId) return res.status(400).json({ success: false, error: '无效的角色 ID' });

      const { data: existing, error: findError } = await supabaseAdmin
        .from('approval_roles')
        .select('*')
        .eq('id', roleId)
        .maybeSingle();
      if (findError) {
        if (isMissingRolesError(findError)) return sendRolesNotInitialized(res);
        throw findError;
      }
      if (!existing) return res.status(404).json({ success: false, error: '角色不存在' });

      const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
      const description = req.body?.description !== undefined
        ? String(req.body.description).trim()
        : existing.description;
      const isActive = req.body?.is_active === undefined
        ? existing.is_active
        : Boolean(req.body.is_active);
      if (!name) return res.status(400).json({ success: false, error: '角色名称不能为空' });
      if (name.length > 50) return res.status(400).json({ success: false, error: '角色名称不能超过 50 个字符' });

      const { data, error } = await supabaseAdmin
        .from('approval_roles')
        .update({ name, description, is_active: isActive })
        .eq('id', roleId)
        .select('*')
        .single();
      if (error) {
        if (error.code === '23505') return res.status(409).json({ success: false, error: '同名角色已存在' });
        if (isMissingRolesError(error)) return sendRolesNotInitialized(res);
        throw error;
      }
      return res.json({ success: true, data });
    } catch (err) {
      console.error('❌ [OA-Approval] 更新角色失败:', err.message);
      return res.status(500).json({ success: false, error: '更新角色失败' });
    }
  });

  router.delete('/oa/approval-roles/:id', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const roleId = parsePositiveId(req.params.id);
      if (!roleId) return res.status(400).json({ success: false, error: '无效的角色 ID' });

      const { data: existing, error: findError } = await supabaseAdmin
        .from('approval_roles')
        .select('id, name')
        .eq('id', roleId)
        .maybeSingle();
      if (findError) {
        if (isMissingRolesError(findError)) return sendRolesNotInitialized(res);
        throw findError;
      }
      if (!existing) return res.status(404).json({ success: false, error: '角色不存在' });

      // 删除保护：检查是否有审批流模板步骤引用该角色
      const { data: flows, error: flowError } = await supabaseAdmin
        .from('approval_flows')
        .select('id, name, steps');
      if (flowError) throw flowError;
      const referencedFlows = (flows || []).filter((flow) => (
        Array.isArray(flow.steps) && flow.steps.some((step) => {
          if (!isPlainObject(step) || !isPlainObject(step.approver)) return false;
          if (String(step.approver.type || '') !== 'role') return false;
          return parsePositiveId(step.approver.roleId ?? step.approver.role_id) === roleId;
        })
      ));
      if (referencedFlows.length > 0) {
        return res.status(409).json({
          success: false,
          error: `该角色正被 ${referencedFlows.length} 个审批流模板引用，无法删除`,
          referencedFlows: referencedFlows.map((flow) => ({ id: flow.id, name: flow.name })),
        });
      }

      const { error: deleteError } = await supabaseAdmin
        .from('approval_roles')
        .delete()
        .eq('id', roleId);
      if (deleteError) {
        if (isMissingRolesError(deleteError)) return sendRolesNotInitialized(res);
        throw deleteError;
      }
      return res.json({ success: true, data: { id: roleId }, message: '角色已删除' });
    } catch (err) {
      console.error('❌ [OA-Approval] 删除角色失败:', err.message);
      return res.status(500).json({ success: false, error: '删除角色失败' });
    }
  });

  router.post('/oa/approval-roles/:id/members', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const roleId = parsePositiveId(req.params.id);
      if (!roleId) return res.status(400).json({ success: false, error: '无效的角色 ID' });
      const userId = String(req.body?.userId ?? req.body?.user_id ?? '').trim();
      if (!userId) return res.status(400).json({ success: false, error: '缺少 userId' });

      const { data: role, error: roleError } = await supabaseAdmin
        .from('approval_roles')
        .select('id')
        .eq('id', roleId)
        .maybeSingle();
      if (roleError) {
        if (isMissingRolesError(roleError)) return sendRolesNotInitialized(res);
        throw roleError;
      }
      if (!role) return res.status(404).json({ success: false, error: '角色不存在' });

      const numericId = Number(userId);
      if (!Number.isInteger(numericId) || numericId <= 0) {
        return res.status(400).json({ success: false, error: '无效的用户 ID' });
      }
      const { data: sysUser, error: userError } = await supabaseAdmin
        .from('sys_users')
        .select('id, status')
        .eq('id', numericId)
        .maybeSingle();
      if (userError) throw userError;
      if (!sysUser || sysUser.status !== 'active') {
        return res.status(400).json({ success: false, error: '用户不存在或已停用' });
      }

      const { data, error } = await supabaseAdmin
        .from('approval_role_members')
        .insert({ role_id: roleId, user_id: String(numericId) })
        .select('*')
        .single();
      if (error) {
        if (error.code === '23505') return res.status(409).json({ success: false, error: '该成员已在角色中' });
        if (isMissingRolesError(error)) return sendRolesNotInitialized(res);
        throw error;
      }
      return res.json({ success: true, data });
    } catch (err) {
      console.error('❌ [OA-Approval] 添加角色成员失败:', err.message);
      return res.status(500).json({ success: false, error: '添加角色成员失败' });
    }
  });

  router.delete('/oa/approval-roles/:id/members/:userId', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const roleId = parsePositiveId(req.params.id);
      if (!roleId) return res.status(400).json({ success: false, error: '无效的角色 ID' });
      const userId = String(req.params.userId || '').trim();
      if (!userId) return res.status(400).json({ success: false, error: '缺少 userId' });

      const { error } = await supabaseAdmin
        .from('approval_role_members')
        .delete()
        .eq('role_id', roleId)
        .eq('user_id', userId);
      if (error) {
        if (isMissingRolesError(error)) return sendRolesNotInitialized(res);
        throw error;
      }
      return res.json({ success: true, data: { role_id: roleId, user_id: userId }, message: '成员已移除' });
    } catch (err) {
      console.error('❌ [OA-Approval] 移除角色成员失败:', err.message);
      return res.status(500).json({ success: false, error: '移除角色成员失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 1. 审批流模板（发起审批时选择）                                     */
  /* ------------------------------------------------------------------ */
  router.get('/oa/approval-flows', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const businessType = String(req.query.business_type || '').trim();
      if (businessType && !FLOW_BUSINESS_TYPE_REGEX.test(businessType)) {
        return res.status(400).json({ success: false, error: '无效的 business_type' });
      }
      const category = String(req.query.category || '').trim();
      if (category && !FLOW_CATEGORY_SET.has(category)) {
        return res.status(400).json({ success: false, error: `无效的 category（白名单：${FLOW_CATEGORIES.join(' / ')}）` });
      }

      const BASE_COLS = 'id, name, business_type, steps, conditions, is_active, created_at';
      const DESIGNER_COLS = `${BASE_COLS}, description, form_schema, updated_at`;

      const runQuery = (cols, { hasCategory, hasDesignerFields }) => {
        let query = supabaseAdmin
          .from('approval_flows')
          .select(cols)
          .eq('is_active', true)
          .order('id', { ascending: true });
        if (businessType) query = query.eq('business_type', businessType);
        if (category && hasCategory) query = query.eq('category', category);
        if (!hasDesignerFields) query = query.order('created_at', { ascending: true });
        return query;
      };

      let { data, error } = await runQuery(`${DESIGNER_COLS}, category`, { hasCategory: true, hasDesignerFields: true });
      if (error && isMissingCategoryColumn(error)) {
        const fallback = await runQuery(DESIGNER_COLS, { hasCategory: false, hasDesignerFields: true });
        data = (fallback.data || []).map((row) => ({ ...row, category: '其他' }));
        error = fallback.error;
      }
      if (error && isMissingFlowDesignerColumn(error)) {
        const fallback = await runQuery(BASE_COLS, { hasCategory: false, hasDesignerFields: false });
        data = (fallback.data || []).map((row) => ({
          ...row,
          category: '其他',
          description: '',
          form_schema: [],
          updated_at: row.created_at,
        }));
        error = fallback.error;
      }

      if (error) {
        if (isMissingEngineError(error)) return sendEngineNotInitialized(res);
        throw error;
      }

      return res.json({ success: true, data: data || [] });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询审批模板失败:', err.message);
      return res.status(500).json({ success: false, error: '查询审批模板失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 1.1 审批流模板管理（Phase A：仅 super_admin 可写）                   */
  /* ------------------------------------------------------------------ */
  router.get('/oa/approval-flow-defs', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
      const from = (page - 1) * limit;
      const to = from + limit - 1;

      // v20.18.0：可选按 category 过滤
      const category = String(req.query.category || '').trim();
      if (category && !FLOW_CATEGORY_SET.has(category)) {
        return res.status(400).json({ success: false, error: `无效的 category（白名单：${FLOW_CATEGORIES.join(' / ')}）` });
      }

      let query = supabaseAdmin
        .from('approval_flows')
        .select('*', { count: 'exact' })
        .order('updated_at', { ascending: false });
      if (category) query = query.eq('category', category);
      const { data, error, count } = await query.range(from, to);

      if (error) {
        if (isMissingEngineError(error) || isMissingFlowDesignerColumn(error)) {
          return sendEngineNotInitialized(res);
        }
        throw error;
      }

      return res.json({
        success: true,
        data: (data || []).map((row) => summarizeFlowRow(row)),
        pagination: {
          page,
          limit,
          total: count || 0,
          totalPages: Math.max(1, Math.ceil((count || 0) / limit)),
        },
      });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询模板定义列表失败:', err.message);
      return res.status(500).json({ success: false, error: '查询模板列表失败' });
    }
  });

  router.get('/oa/approval-flow-defs/:id', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const flowId = parsePositiveId(req.params.id);
      if (!flowId) return res.status(400).json({ success: false, error: '无效的模板 ID' });

      const { data, error } = await supabaseAdmin
        .from('approval_flows')
        .select('*')
        .eq('id', flowId)
        .maybeSingle();

      if (error) {
        if (isMissingEngineError(error) || isMissingFlowDesignerColumn(error)) {
          return sendEngineNotInitialized(res);
        }
        throw error;
      }
      if (!data) return res.status(404).json({ success: false, error: '审批流模板不存在' });

      const steps = await enrichFlowSteps(supabaseAdmin, Array.isArray(data.steps) ? data.steps : []);
      const normalizedSchema = (Array.isArray(data.form_schema) ? data.form_schema : []).map((field) => (
        isPlainObject(field)
          ? { ...field, colSpan: normalizeColSpan(field.colSpan) }
          : field
      ));
      return res.json({
        success: true,
        data: {
          ...summarizeFlowRow(data),
          steps,
          form_schema: normalizedSchema,
          conditions: Array.isArray(data.conditions) ? data.conditions : [],
        },
      });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询模板定义详情失败:', err.message);
      return res.status(500).json({ success: false, error: '查询模板详情失败' });
    }
  });

  router.post('/oa/approval-flow-defs', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const validation = await validateFlowDefinition(req.body || {}, supabaseAdmin);
      if (validation.errors) {
        return res.status(400).json({
          success: false,
          error: validation.errors[0],
          errors: validation.errors,
        });
      }

      const now = new Date().toISOString();
      const { data, error } = await supabaseAdmin
        .from('approval_flows')
        .insert({ ...validation.data, updated_at: now })
        .select('*')
        .single();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({ success: false, error: '同一业务类型下已存在同名审批流' });
        }
        if (isMissingEngineError(error) || isMissingFlowDesignerColumn(error)) {
          return sendEngineNotInitialized(res);
        }
        throw error;
      }

      return res.json({ success: true, data: summarizeFlowRow(data) });
    } catch (err) {
      console.error('❌ [OA-Approval] 创建模板失败:', err.message);
      return res.status(500).json({ success: false, error: '创建审批流模板失败' });
    }
  });

  router.put('/oa/approval-flow-defs/:id', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const flowId = parsePositiveId(req.params.id);
      if (!flowId) return res.status(400).json({ success: false, error: '无效的模板 ID' });

      const validation = await validateFlowDefinition(req.body || {}, supabaseAdmin);
      if (validation.errors) {
        return res.status(400).json({
          success: false,
          error: validation.errors[0],
          errors: validation.errors,
        });
      }

      const { data, error } = await supabaseAdmin
        .from('approval_flows')
        .update({ ...validation.data, updated_at: new Date().toISOString() })
        .eq('id', flowId)
        .select('*')
        .maybeSingle();

      if (error) {
        if (error.code === '23505') {
          return res.status(409).json({ success: false, error: '同一业务类型下已存在同名审批流' });
        }
        if (isMissingEngineError(error) || isMissingFlowDesignerColumn(error)) {
          return sendEngineNotInitialized(res);
        }
        throw error;
      }
      if (!data) return res.status(404).json({ success: false, error: '审批流模板不存在' });

      return res.json({ success: true, data: summarizeFlowRow(data) });
    } catch (err) {
      console.error('❌ [OA-Approval] 更新模板失败:', err.message);
      return res.status(500).json({ success: false, error: '更新审批流模板失败' });
    }
  });

  router.delete('/oa/approval-flow-defs/:id', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const flowId = parsePositiveId(req.params.id);
      if (!flowId) return res.status(400).json({ success: false, error: '无效的模板 ID' });

      const { data: existing, error: findError } = await supabaseAdmin
        .from('approval_flows')
        .select('id, name, is_active')
        .eq('id', flowId)
        .maybeSingle();
      if (findError) {
        if (isMissingEngineError(findError) || isMissingFlowDesignerColumn(findError)) {
          return sendEngineNotInitialized(res);
        }
        throw findError;
      }
      if (!existing) return res.status(404).json({ success: false, error: '审批流模板不存在' });

      const { count: pendingCount, error: pendingError } = await supabaseAdmin
        .from('approval_requests')
        .select('id', { count: 'exact', head: true })
        .eq('flow_id', flowId)
        .eq('status', 'pending');

      if (pendingError) {
        if (isMissingEngineError(pendingError)) return sendEngineNotInitialized(res);
        throw pendingError;
      }
      if ((pendingCount || 0) > 0) {
        return res.status(409).json({
          success: false,
          error: '该审批流存在进行中的审批（pending），无法删除',
        });
      }

      // v20.17.1：显式 ?hard=true 时物理删除（approval_requests.flow_id 为 ON DELETE SET NULL，
      // 历史审批实例保留）。供 E2E cleanup 清理测试模板使用；默认仍为软删除（停用）。
      const hardDelete = req.query.hard === 'true' || req.query.hard === '1';
      if (hardDelete) {
        const { error: deleteError } = await supabaseAdmin
          .from('approval_flows')
          .delete()
          .eq('id', flowId);
        if (deleteError) {
          if (isMissingEngineError(deleteError) || isMissingFlowDesignerColumn(deleteError)) {
            return sendEngineNotInitialized(res);
          }
          throw deleteError;
        }
        return res.json({ success: true, data: { id: flowId, deleted: true }, message: '审批流模板已删除' });
      }

      const { error: updateError } = await supabaseAdmin
        .from('approval_flows')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', flowId);
      if (updateError) {
        if (isMissingEngineError(updateError) || isMissingFlowDesignerColumn(updateError)) {
          return sendEngineNotInitialized(res);
        }
        throw updateError;
      }

      return res.json({ success: true, data: { id: flowId, is_active: false }, message: '审批流模板已停用（软删除）' });
    } catch (err) {
      console.error('❌ [OA-Approval] 删除模板失败:', err.message);
      return res.status(500).json({ success: false, error: '删除审批流模板失败' });
    }
  });

  router.post('/oa/approval-flow-defs/:id/toggle', authMiddleware, requireAdminClient, requireSuperAdmin, async (req, res) => {
    try {
      const flowId = parsePositiveId(req.params.id);
      if (!flowId) return res.status(400).json({ success: false, error: '无效的模板 ID' });

      const { data: existing, error: findError } = await supabaseAdmin
        .from('approval_flows')
        .select('id, is_active')
        .eq('id', flowId)
        .maybeSingle();
      if (findError) {
        if (isMissingEngineError(findError) || isMissingFlowDesignerColumn(findError)) {
          return sendEngineNotInitialized(res);
        }
        throw findError;
      }
      if (!existing) return res.status(404).json({ success: false, error: '审批流模板不存在' });

      const nextActive = !existing.is_active;
      const { data, error } = await supabaseAdmin
        .from('approval_flows')
        .update({ is_active: nextActive, updated_at: new Date().toISOString() })
        .eq('id', flowId)
        .select('*')
        .single();
      if (error) {
        if (isMissingEngineError(error) || isMissingFlowDesignerColumn(error)) {
          return sendEngineNotInitialized(res);
        }
        throw error;
      }

      return res.json({
        success: true,
        data: summarizeFlowRow(data),
        message: nextActive ? '已启用' : '已停用',
      });
    } catch (err) {
      console.error('❌ [OA-Approval] 切换模板状态失败:', err.message);
      return res.status(500).json({ success: false, error: '切换模板状态失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 1.2 审批人搜索（仅 active 用户，limit 20）                           */
  /* ------------------------------------------------------------------ */
  router.get('/oa/approvers', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const keyword = String(req.query.keyword || '').trim();
      let query = supabaseAdmin
        .from('sys_users')
        .select('id, name, department, position')
        .eq('status', 'active')
        .order('id', { ascending: true })
        .limit(20);

      if (keyword) {
        const safeKeyword = keyword.replace(/[,()%_]/g, ' ').trim();
        if (safeKeyword) {
          query = query.ilike('name', `%${safeKeyword}%`);
        }
      }

      const { data, error } = await query;
      if (error) throw error;
      return res.json({ success: true, data: data || [] });
    } catch (err) {
      console.error('❌ [OA-Approval] 搜索审批人失败:', err.message);
      return res.status(500).json({ success: false, error: '搜索审批人失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 1.3 表单字段辅助接口（v20.18.0：user / department 类型选择器）      */
  /* ------------------------------------------------------------------ */
  // v20.20.1：仅要求登录（普通员工发起 self_select / user 字段审批时需要拉取用户列表）
  router.get('/oa/users', authMiddleware, requireNonGuest, async (req, res) => {
    try {
      const keyword = String(req.query.keyword || '').trim();
      const limitRaw = parseInt(req.query.limit, 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : 20;
      let query = supabaseAdmin
        .from('sys_users')
        .select('id, name, department, position')
        .eq('status', 'active')
        .order('id', { ascending: true })
        .limit(limit);

      if (keyword) {
        const safeKeyword = keyword.replace(/[,()%_]/g, ' ').trim();
        if (safeKeyword) {
          query = query.ilike('name', `%${safeKeyword}%`);
        }
      }

      const { data, error } = await query;
      if (error) throw error;
      return res.json({ success: true, data: data || [] });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询 active 用户失败:', err.message);
      return res.status(500).json({ success: false, error: '查询用户失败' });
    }
  });

  router.get('/oa/departments', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const { data, error } = await supabaseAdmin
        .from('sys_users')
        .select('department')
        .eq('status', 'active')
        .limit(1000);
      if (error) throw error;

      const departments = [...new Set(
        (data || [])
          .map((row) => String(row.department || '').trim())
          .filter(Boolean),
      )].sort((a, b) => a.localeCompare(b, 'zh-CN'));

      return res.json({ success: true, data: departments });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询部门列表失败:', err.message);
      return res.status(500).json({ success: false, error: '查询部门列表失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 2. 发起审批                                                         */
  /* ------------------------------------------------------------------ */
  router.post('/oa/approval-requests', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const actor = getActor(req);
      if (!actor.id) {
        return res.status(401).json({ success: false, error: '无法识别当前用户身份' });
      }

      const body = req.body || {};
      const requestedFlowId = body.flow_id !== undefined && body.flow_id !== null && body.flow_id !== ''
        ? parsePositiveId(body.flow_id)
        : null;
      if (body.flow_id !== undefined && body.flow_id !== null && body.flow_id !== '' && !requestedFlowId) {
        return res.status(400).json({ success: false, error: '无效的 flow_id' });
      }

      let businessType = '';
      let typeLabel = '';
      let flow = null;

      if (requestedFlowId) {
        const flowRes = await supabaseAdmin
          .from('approval_flows')
          .select('id, name, business_type, steps, form_schema')
          .eq('id', requestedFlowId)
          .eq('is_active', true)
          .maybeSingle();

        if (flowRes.error) {
          if (isMissingEngineError(flowRes.error) || isMissingFlowDesignerColumn(flowRes.error)) {
            return sendEngineNotInitialized(res);
          }
          throw flowRes.error;
        }
        if (!flowRes.data) {
          return res.status(400).json({ success: false, error: '审批流模板不存在或已停用' });
        }
        flow = flowRes.data;
        businessType = flow.business_type;
        if (body.business_type && String(body.business_type).trim() !== businessType) {
          return res.status(400).json({ success: false, error: '审批流模板与业务类型不匹配' });
        }
        typeLabel = BUSINESS_TO_TYPE[businessType] || businessType;
      } else {
        const resolved = resolveBusinessTypeFromBody(body);
        if (!resolved) {
          return res.status(400).json({
            success: false,
            error: '无效的审批类型，仅支持 报销/合同/用印/请假/其他 或 custom_<英数>',
          });
        }
        businessType = resolved.businessType;
        typeLabel = resolved.typeLabel;

        let flowRes = await supabaseAdmin
          .from('approval_flows')
          .select('id, name, business_type, steps, form_schema')
          .eq('business_type', businessType)
          .eq('is_active', true)
          .order('id', { ascending: true })
          .limit(1)
          .maybeSingle();

        if (flowRes.error && isMissingFlowDesignerColumn(flowRes.error)) {
          flowRes = await supabaseAdmin
            .from('approval_flows')
            .select('id, name, business_type, steps')
            .eq('business_type', businessType)
            .eq('is_active', true)
            .order('id', { ascending: true })
            .limit(1)
            .maybeSingle();
          if (!flowRes.error && flowRes.data) flowRes.data.form_schema = [];
        }

        if (flowRes.error) {
          if (isMissingEngineError(flowRes.error)) return sendEngineNotInitialized(res);
          throw flowRes.error;
        }
        if (!flowRes.data) {
          return res.status(400).json({
            success: false,
            error: `未配置「${typeLabel}」的启用审批流模板`,
          });
        }
        flow = flowRes.data;
      }

      const rawSchema = Array.isArray(flow.form_schema) ? flow.form_schema : [];
      let payload;

      if (rawSchema.length > 0) {
        // ── 新版动态表单 ──
        const builtDynamic = await buildDynamicFormPayload(
          supabaseAdmin,
          body,
          actor,
          flow,
          null,
          typeLabel,
        );
        if (builtDynamic.error) {
          return res.status(400).json({
            success: false,
            error: builtDynamic.error,
            ...(builtDynamic.missingFields ? { missingFields: builtDynamic.missingFields } : {}),
          });
        }
        payload = builtDynamic.payload;
      } else {
        // ── 旧版默认表单（form_schema 为空） ──
        const title = String(body.title || '').trim();
        if (!title) {
          return res.status(400).json({ success: false, error: '审批标题不能为空' });
        }
        const built = await buildPayload(supabaseAdmin, body, actor, null, businessType);
        if (built.error) {
          return res.status(400).json({ success: false, error: built.error });
        }
        built.payload.type = BUSINESS_TO_TYPE[businessType] ? typeLabel : (built.payload.type || typeLabel);
        payload = built.payload;
      }

      const businessId = body.business_id !== undefined && body.business_id !== null
        ? String(body.business_id).trim()
        : null;

      // v20.20.0：调用 RPC 前先解析 role / self_select 审批人
      // v20.22.0：传入 form_data 用于步骤条件分支求值
      const approverResolution = await resolveFlowStepsForSubmission(
        supabaseAdmin,
        flow.steps,
        body.approverSelections,
        isPlainObject(payload.form_data) ? payload.form_data : {},
      );
      if (approverResolution.notInitialized) return sendRolesNotInitialized(res);
      if (approverResolution.error) {
        return res.status(400).json({ success: false, error: approverResolution.error });
      }
      payload.resolved_steps = approverResolution.steps;

      const { data, error } = await supabaseAdmin.rpc('create_approval_request', {
        p_flow_id: flow.id,
        p_business_type: businessType,
        p_business_id: businessId,
        p_applicant_id: actor.id,
        p_applicant_name: actor.name,
        p_payload: payload,
      });

      return respondRpc(res, data, error, '创建审批');
    } catch (err) {
      console.error('❌ [OA-Approval] 发起审批异常:', err.message);
      return res.status(500).json({ success: false, error: '创建审批失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 3. 列表（含 legacy 旧表数据合并）                                   */
  /* ------------------------------------------------------------------ */
  router.get('/oa/approval-requests', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const actor = getActor(req);
      const tab = String(req.query.tab || 'mine').trim();
      if (!['mine', 'pending', 'cc'].includes(tab)) {
        return res.status(400).json({ success: false, error: 'tab 必须为 mine / pending / cc' });
      }
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
      const from = (page - 1) * limit;
      const to = from + limit - 1;

      const legacyItems = await fetchLegacyItems(supabaseAdmin, tab, actor);

      if (tab === 'cc') {
        const ccFrom = from;
        const ccTo = to;
        const { data: ccRows, error: ccError, count: ccCount } = await supabaseAdmin
          .from('approval_cc')
          .select('*', { count: 'exact' })
          .eq('cc_user_id', actor.id)
          .order('id', { ascending: false })
          .range(ccFrom, ccTo);

        if (ccError) {
          if (isMissingEngineError(ccError)) return sendEngineNotInitialized(res);
          throw ccError;
        }

        const ids = [...new Set((ccRows || []).map((row) => row.request_id))];
        let requests = [];
        if (ids.length > 0) {
          const { data: reqData, error: reqError } = await supabaseAdmin
            .from('approval_requests')
            .select('*')
            .in('id', ids);
          if (reqError) throw reqError;
          requests = reqData || [];
        }

        const stepInfo = await fetchStepSummaries(supabaseAdmin, ids);
        const userIds = [
          ...requests.map((row) => row.current_approver_id),
          ...requests.map((row) => row.applicant_id),
          ...(ccRows || []).map((row) => row.cc_user_id),
        ];
        const userMap = await fetchUserMap(supabaseAdmin, userIds);

        const requestMap = new Map(requests.map((row) => [Number(row.id), row]));
        const items = (ccRows || [])
          .map((cc) => {
            const row = requestMap.get(Number(cc.request_id));
            if (!row) return null;
            const summary = stepInfo.get(Number(row.id)) || { totalSteps: 0 };
            return {
              ...serializeRequest(row, userMap),
              ccId: cc.id,
              ccReadAt: cc.read_at || null,
              totalSteps: summary.totalSteps,
            };
          })
          .filter(Boolean)
          .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));

        const total = ccCount || 0;
        return res.json({
          success: true,
          data: items,
          pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        });
      }

      let query = supabaseAdmin
        .from('approval_requests')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false });

      if (tab === 'mine') {
        query = query.eq('applicant_id', actor.id);
      } else {
        query = query.eq('current_approver_id', actor.id).eq('status', 'pending');
      }

      const desiredFrom = page === 1 ? 0 : from;
      const desiredTo = page === 1 ? Math.max(to, limit + legacyItems.length - 1) : to;

      const { data: rows, error, count } = await query.range(desiredFrom, desiredTo);
      if (error) {
        if (isMissingEngineError(error)) return sendEngineNotInitialized(res);
        throw error;
      }

      const requestRows = rows || [];
      const requestIds = requestRows.map((row) => row.id);
      const stepInfo = await fetchStepSummaries(supabaseAdmin, requestIds);
      const userMap = await fetchUserMap(
        supabaseAdmin,
        requestRows.map((row) => row.current_approver_id),
      );

      let engineItems = requestRows.map((row) => {
        const summary = stepInfo.get(Number(row.id)) || { totalSteps: 0 };
        return {
          ...serializeRequest(row, userMap),
          totalSteps: summary.totalSteps,
        };
      });

      if (page === 1) {
        engineItems = [...engineItems, ...legacyItems].sort(
          (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0),
        );
      }

      const pageItems = page === 1 ? engineItems.slice(0, limit) : engineItems.slice(0, limit);
      const total = (count || 0) + legacyItems.length;

      return res.json({
        success: true,
        data: pageItems,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询审批列表异常:', err.message);
      return res.status(500).json({ success: false, error: '查询审批列表失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 4. 审批详情                                                         */
  /* ------------------------------------------------------------------ */
  router.get('/oa/approval-requests/:id', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const requestId = parsePositiveId(req.params.id);
      if (!requestId) return res.status(400).json({ success: false, error: '无效的审批 ID' });

      const actor = getActor(req);
      const { data: row, error } = await supabaseAdmin
        .from('approval_requests')
        .select('*')
        .eq('id', requestId)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          return res.status(404).json({ success: false, error: '审批不存在' });
        }
        if (isMissingEngineError(error)) return sendEngineNotInitialized(res);
        throw error;
      }

      const [{ data: steps, error: stepError }, { data: cc, error: ccError }] = await Promise.all([
        supabaseAdmin
          .from('approval_steps')
          .select('*')
          .eq('request_id', requestId)
          .order('step_index', { ascending: true }),
        supabaseAdmin
          .from('approval_cc')
          .select('*')
          .eq('request_id', requestId)
          .order('id', { ascending: true }),
      ]);

      if (stepError) throw stepError;
      if (ccError) throw ccError;

      const stepList = steps || [];
      const ccList = cc || [];

      const canView =
        actor.isAdmin ||
        String(row.applicant_id) === actor.id ||
        actor.legacyIds.includes(String(row.applicant_id)) ||
        stepList.some((step) => String(step.approver_id) === actor.id) ||
        ccList.some((item) => String(item.cc_user_id) === actor.id);

      if (!canView) {
        return res.status(403).json({ success: false, error: '无权查看该审批' });
      }

      const userMap = await fetchUserMap(supabaseAdmin, [
        row.current_approver_id,
        ...stepList.map((step) => step.approver_id),
        ...ccList.map((item) => item.cc_user_id),
      ]);

      return res.json({
        success: true,
        data: {
          request: serializeRequest(row, userMap),
          steps: stepList.map((step) => serializeStep(step, userMap)),
          cc: ccList.map((item) => serializeCc(item, userMap)),
        },
      });
    } catch (err) {
      console.error('❌ [OA-Approval] 查询审批详情异常:', err.message);
      return res.status(500).json({ success: false, error: '查询审批详情失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 5. 通过 / 驳回 / 退回修改                                           */
  /* ------------------------------------------------------------------ */
  router.put('/oa/approval-requests/:id/approve', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const requestId = parsePositiveId(req.params.id);
      if (!requestId) return res.status(400).json({ success: false, error: '无效的审批 ID' });
      const actor = getActor(req);
      const comment = req.body?.comment !== undefined && req.body?.comment !== null
        ? String(req.body.comment).trim()
        : null;

      const { data, error } = await supabaseAdmin.rpc('approve_request', {
        p_request_id: requestId,
        p_user_id: actor.id,
        p_comment: comment,
      });

      if (data?.success && data?.data?.completed && Array.isArray(data.data.ccUserIds) && data.data.ccUserIds.length > 0) {
        const request = data.data.request || {};
        const title = request?.payload?.title || '';
        if (typeof broadcastApprovalEvent === 'function') {
          try {
            broadcastApprovalEvent({
              type: 'approval_cc',
              requestId,
              businessType: request.business_type || '',
              title,
              ccUserIds: data.data.ccUserIds,
              actor: actor.name || actor.id,
              message: `${actor.name || '审批人'} 已通过审批「${title}」，并抄送相关同事`,
            });
          } catch (broadcastErr) {
            console.warn('⚠️ [OA-Approval] WebSocket 抄送广播失败:', broadcastErr.message);
          }
        }
      }

      return respondRpc(res, data, error, '通过审批');
    } catch (err) {
      console.error('❌ [OA-Approval] 通过审批异常:', err.message);
      return res.status(500).json({ success: false, error: '审批操作失败' });
    }
  });

  router.put('/oa/approval-requests/:id/reject', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const requestId = parsePositiveId(req.params.id);
      if (!requestId) return res.status(400).json({ success: false, error: '无效的审批 ID' });
      const actor = getActor(req);
      const reason = String(req.body?.reason ?? req.body?.comment ?? '').trim();
      if (!reason) return res.status(400).json({ success: false, error: '驳回必须填写原因' });

      const { data, error } = await supabaseAdmin.rpc('reject_request', {
        p_request_id: requestId,
        p_user_id: actor.id,
        p_reason: reason,
      });
      return respondRpc(res, data, error, '驳回审批');
    } catch (err) {
      console.error('❌ [OA-Approval] 驳回审批异常:', err.message);
      return res.status(500).json({ success: false, error: '审批操作失败' });
    }
  });

  router.put('/oa/approval-requests/:id/return', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const requestId = parsePositiveId(req.params.id);
      if (!requestId) return res.status(400).json({ success: false, error: '无效的审批 ID' });
      const actor = getActor(req);
      const reason = String(req.body?.reason ?? req.body?.comment ?? '').trim();
      if (!reason) return res.status(400).json({ success: false, error: '退回修改必须填写原因' });

      const { data, error } = await supabaseAdmin.rpc('return_request', {
        p_request_id: requestId,
        p_user_id: actor.id,
        p_reason: reason,
      });
      return respondRpc(res, data, error, '退回修改');
    } catch (err) {
      console.error('❌ [OA-Approval] 退回修改异常:', err.message);
      return res.status(500).json({ success: false, error: '审批操作失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 6. 发起人重新提交（仅 returned 状态）                               */
  /* ------------------------------------------------------------------ */
  router.put('/oa/approval-requests/:id/resubmit', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const requestId = parsePositiveId(req.params.id);
      if (!requestId) return res.status(400).json({ success: false, error: '无效的审批 ID' });
      const actor = getActor(req);

      const { data: existing, error: findError } = await supabaseAdmin
        .from('approval_requests')
        .select('*')
        .eq('id', requestId)
        .single();

      if (findError) {
        if (findError.code === 'PGRST116') {
          return res.status(404).json({ success: false, error: '审批不存在' });
        }
        if (isMissingEngineError(findError)) return sendEngineNotInitialized(res);
        throw findError;
      }

      if (String(existing.applicant_id) !== actor.id) {
        return res.status(403).json({ success: false, error: '仅发起人可以重新提交' });
      }
      if (existing.status !== 'returned') {
        return res.status(409).json({ success: false, error: '仅「已退回」的审批可以修改后重新提交' });
      }

      const body = req.body || {};
      const flowId = existing.flow_id !== null && existing.flow_id !== undefined
        ? parsePositiveId(existing.flow_id)
        : null;
      if (!flowId) {
        return res.status(400).json({ success: false, error: '审批流模板不存在，无法重新提交' });
      }

      let flowRes = await supabaseAdmin
        .from('approval_flows')
        .select('id, name, business_type, steps, form_schema')
        .eq('id', flowId)
        .maybeSingle();
      if (flowRes.error && isMissingFlowDesignerColumn(flowRes.error)) {
        flowRes = await supabaseAdmin
          .from('approval_flows')
          .select('id, name, business_type, steps')
          .eq('id', flowId)
          .maybeSingle();
        if (!flowRes.error && flowRes.data) flowRes.data.form_schema = [];
      }
      if (flowRes.error) {
        if (isMissingEngineError(flowRes.error)) return sendEngineNotInitialized(res);
        throw flowRes.error;
      }
      if (!flowRes.data) {
        return res.status(400).json({ success: false, error: '审批流模板不存在或已删除，无法重新提交' });
      }
      const flow = flowRes.data;
      const rawSchema = Array.isArray(flow.form_schema) ? flow.form_schema : [];
      const typeLabel = BUSINESS_TO_TYPE[existing.business_type]
        || String(existing.payload?.type || existing.business_type || '');

      let payload;
      if (rawSchema.length > 0) {
        // v20.21.0：退回重提同样走动态表单校验与规范化
        const builtDynamic = await buildDynamicFormPayload(
          supabaseAdmin,
          body,
          actor,
          flow,
          existing.payload,
          typeLabel,
        );
        if (builtDynamic.error) {
          return res.status(400).json({
            success: false,
            error: builtDynamic.error,
            ...(builtDynamic.missingFields ? { missingFields: builtDynamic.missingFields } : {}),
          });
        }
        payload = builtDynamic.payload;
      } else {
        // ── 旧版默认表单 ──
        const built = await buildPayload(
          supabaseAdmin,
          body,
          actor,
          existing.payload,
          existing.business_type,
        );
        if (built.error) {
          return res.status(400).json({ success: false, error: built.error });
        }
        if (!built.payload.title) {
          return res.status(400).json({ success: false, error: '审批标题不能为空' });
        }
        payload = built.payload;
      }

      // v20.21.0：退回重提重新解析审批人（role / self_select），刷新 resolved_steps
      // v20.22.0：重提时按最新 form_data 重新评估步骤条件
      const approverResolution = await resolveFlowStepsForSubmission(
        supabaseAdmin,
        flow.steps,
        body.approverSelections,
        isPlainObject(payload.form_data) ? payload.form_data : {},
      );
      if (approverResolution.notInitialized) return sendRolesNotInitialized(res);
      if (approverResolution.error) {
        return res.status(400).json({ success: false, error: approverResolution.error });
      }
      payload.resolved_steps = approverResolution.steps;

      const { data, error } = await supabaseAdmin.rpc('resubmit_request', {
        p_request_id: requestId,
        p_user_id: actor.id,
        p_payload: payload,
      });
      return respondRpc(res, data, error, '重新提交审批');
    } catch (err) {
      console.error('❌ [OA-Approval] 重新提交审批异常:', err.message);
      return res.status(500).json({ success: false, error: '提交审批失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 7. 发起人撤回（仅 pending）                                         */
  /* ------------------------------------------------------------------ */
  router.post('/oa/approval-requests/:id/cancel', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const requestId = parsePositiveId(req.params.id);
      if (!requestId) return res.status(400).json({ success: false, error: '无效的审批 ID' });
      const actor = getActor(req);

      const { data, error } = await supabaseAdmin.rpc('cancel_request', {
        p_request_id: requestId,
        p_user_id: actor.id,
      });
      return respondRpc(res, data, error, '撤回审批');
    } catch (err) {
      console.error('❌ [OA-Approval] 撤回审批异常:', err.message);
      return res.status(500).json({ success: false, error: '撤回审批失败' });
    }
  });

  /* ------------------------------------------------------------------ */
  /* 8. 抄送已读                                                         */
  /* ------------------------------------------------------------------ */
  router.post('/oa/approval-requests/:id/cc/:ccId/read', authMiddleware, requireNonGuest, requireAdminClient, async (req, res) => {
    try {
      const requestId = parsePositiveId(req.params.id);
      const ccId = parsePositiveId(req.params.ccId);
      if (!requestId || !ccId) {
        return res.status(400).json({ success: false, error: '无效的抄送记录 ID' });
      }
      const actor = getActor(req);

      const { data, error } = await supabaseAdmin
        .from('approval_cc')
        .update({ read_at: new Date().toISOString() })
        .eq('id', ccId)
        .eq('request_id', requestId)
        .eq('cc_user_id', actor.id)
        .select('id, request_id, cc_user_id, read_at')
        .maybeSingle();

      if (error) {
        if (isMissingEngineError(error)) return sendEngineNotInitialized(res);
        throw error;
      }
      if (!data) {
        return res.status(404).json({ success: false, error: '抄送记录不存在或无权操作' });
      }

      return res.json({ success: true, data });
    } catch (err) {
      console.error('❌ [OA-Approval] 标记抄送已读异常:', err.message);
      return res.status(500).json({ success: false, error: '标记已读失败' });
    }
  });

  return router;
}

async function fetchStepSummaries(client, requestIds) {
  const ids = [...new Set((requestIds || []).map(Number).filter((num) => Number.isInteger(num) && num > 0))];
  const result = new Map();
  if (ids.length === 0) return result;

  const { data, error } = await client
    .from('approval_steps')
    .select('request_id, step_index, status')
    .in('request_id', ids);

  if (error) {
    if (!isMissingEngineError(error)) {
      console.warn('⚠️ [OA-Approval] 查询步骤摘要失败:', error.message);
    }
    return result;
  }

  const grouped = new Map();
  for (const step of data || []) {
    const key = Number(step.request_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(step);
  }
  for (const [key, steps] of grouped.entries()) {
    result.set(key, { totalSteps: steps.length });
  }
  return result;
}

async function fetchLegacyItems(client, tab, actor) {
  if (tab === 'cc' || actor.legacyIds.length === 0) return [];

  let query = client
    .from('oa_approvals')
    .select('*, oa_attachments(id, file_name, oss_key, file_size)')
    .order('created_at', { ascending: false });

  if (tab === 'mine') {
    query = query.in('applicant_id', actor.legacyIds);
  } else {
    query = query.eq('status', 'pending').in('current_approver_id', actor.legacyIds);
  }

  const { data, error } = await query;
  if (error) {
    console.warn('⚠️ [OA-Approval] 查询旧版审批失败:', error.message);
    return [];
  }
  return (data || []).map((row) => mapLegacyItem(row));
}

module.exports = { createOaApprovalRouter };
