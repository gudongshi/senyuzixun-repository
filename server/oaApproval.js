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

function parsePositiveId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isMissingEngineError(error) {
  const code = String(error?.code || '');
  const message = `${error?.message || ''} ${error?.details || ''}`;
  return (
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    /approval_(flows|requests|steps|cc)|Could not find the table|Could not find the function|schema cache/i.test(message)
  );
}

function sendEngineNotInitialized(res) {
  return res.status(503).json({
    success: false,
    code: 'ENGINE_NOT_INITIALIZED',
    error: '审批引擎尚未初始化，请先在 Supabase SQL Editor 执行 docs/sql/approval-engine-v20.16.0.sql',
  });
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
    if (!VALID_BUSINESS_TYPES.has(direct)) return null;
    return { businessType: direct, typeLabel: BUSINESS_TO_TYPE[direct] };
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

  let typeLabel = BUSINESS_TO_TYPE[businessType] || String(existing.type || '').trim();
  if (body.type !== undefined && String(body.type).trim() !== '') {
    const incomingType = String(body.type).trim();
    const mapped = TYPE_TO_BUSINESS[incomingType];
    if (!mapped) return { error: '无效的审批类型' };
    if (mapped !== businessType) {
      return { error: '审批类型与业务类型不匹配，提交/重提不可修改审批类型' };
    }
    typeLabel = incomingType;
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

function createOaApprovalRouter({ supabaseAdmin, authMiddleware, broadcastApprovalEvent }) {
  const router = express.Router();

  function requireAdminClient(req, res, next) {
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }
    return next();
  }

  /* ------------------------------------------------------------------ */
  /* 1. 审批流模板                                                       */
  /* ------------------------------------------------------------------ */
  router.get('/oa/approval-flows', authMiddleware, requireAdminClient, async (req, res) => {
    try {
      const businessType = String(req.query.business_type || '').trim();
      if (businessType && !VALID_BUSINESS_TYPES.has(businessType)) {
        return res.status(400).json({ success: false, error: '无效的 business_type' });
      }

      let query = supabaseAdmin
        .from('approval_flows')
        .select('id, name, business_type, steps, conditions, is_active, created_at')
        .eq('is_active', true)
        .order('id', { ascending: true });

      if (businessType) query = query.eq('business_type', businessType);

      const { data, error } = await query;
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
  /* 2. 发起审批                                                         */
  /* ------------------------------------------------------------------ */
  router.post('/oa/approval-requests', authMiddleware, requireAdminClient, async (req, res) => {
    try {
      const actor = getActor(req);
      if (!actor.id) {
        return res.status(401).json({ success: false, error: '无法识别当前用户身份' });
      }

      const resolved = resolveBusinessTypeFromBody(req.body || {});
      if (!resolved) {
        return res.status(400).json({
          success: false,
          error: '无效的审批类型，仅支持 报销/合同/用印/请假/其他',
        });
      }
      const { businessType, typeLabel } = resolved;
      const title = String(req.body?.title || '').trim();
      if (!title) {
        return res.status(400).json({ success: false, error: '审批标题不能为空' });
      }

      const flowRes = await supabaseAdmin
        .from('approval_flows')
        .select('id, business_type, steps')
        .eq('business_type', businessType)
        .eq('is_active', true)
        .order('id', { ascending: true })
        .limit(1)
        .maybeSingle();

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

      const built = await buildPayload(supabaseAdmin, req.body || {}, actor, null, businessType);
      if (built.error) {
        return res.status(400).json({ success: false, error: built.error });
      }
      // 保证 payload.type 为中文类型标签
      built.payload.type = typeLabel;

      const businessId = req.body?.business_id !== undefined && req.body?.business_id !== null
        ? String(req.body.business_id).trim()
        : null;

      const { data, error } = await supabaseAdmin.rpc('create_approval_request', {
        p_flow_id: flowRes.data.id,
        p_business_type: businessType,
        p_business_id: businessId,
        p_applicant_id: actor.id,
        p_applicant_name: actor.name,
        p_payload: built.payload,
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
  router.get('/oa/approval-requests', authMiddleware, requireAdminClient, async (req, res) => {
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
  router.get('/oa/approval-requests/:id', authMiddleware, requireAdminClient, async (req, res) => {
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
  router.put('/oa/approval-requests/:id/approve', authMiddleware, requireAdminClient, async (req, res) => {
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

  router.put('/oa/approval-requests/:id/reject', authMiddleware, requireAdminClient, async (req, res) => {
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

  router.put('/oa/approval-requests/:id/return', authMiddleware, requireAdminClient, async (req, res) => {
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
  router.put('/oa/approval-requests/:id/resubmit', authMiddleware, requireAdminClient, async (req, res) => {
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

      const built = await buildPayload(
        supabaseAdmin,
        req.body || {},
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

      const { data, error } = await supabaseAdmin.rpc('resubmit_request', {
        p_request_id: requestId,
        p_user_id: actor.id,
        p_payload: built.payload,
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
  router.post('/oa/approval-requests/:id/cancel', authMiddleware, requireAdminClient, async (req, res) => {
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
  router.post('/oa/approval-requests/:id/cc/:ccId/read', authMiddleware, requireAdminClient, async (req, res) => {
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
