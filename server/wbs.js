/**
 * WBS（工作分解结构）路由
 *
 * 挂载方式（server/index.js）：
 *   const { createWbsRouter } = require('./wbs');
 *   app.use('/api', createWbsRouter({ supabase, supabaseAdmin, authMiddleware }));
 *
 * 说明：
 * - 返回扁平数组，前端根据 parent_id 自行拼装树。
 * - 进度汇总由数据库触发器负责，API 不重复实现汇总逻辑。
 * - 父节点进度禁止通过 API 直接修改，只能修改叶子节点。
 */

const express = require('express');
const { requireNonGuest } = require('./permissions');

const WBS_TABLE = 'project_wbs_nodes';
const WBS_VIEW = 'project_wbs_nodes_view';

const ALLOWED_STATUSES = new Set([
  '未开始',
  '进行中',
  '已完成',
  '已暂停',
  '已取消',
]);

const ALLOWED_ORGANIZATIONS = new Set(['森宇', '风控中心']);

function parsePositiveId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function isMissingRelationError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|Could not find the table|schema cache/i.test(message)
  );
}

function isValidationDbError(error) {
  const code = String(error?.code || '');
  return code === '23514' || code === '23503';
}

function sendWbsError(res, error, fallbackStatus = 500) {
  console.error('❌ [WBS]', error);

  if (isMissingRelationError(error)) {
    return res.status(503).json({
      success: false,
      error: 'WBS 表或视图尚未初始化，请先在 Supabase 执行 project_wbs_nodes 建表脚本',
      code: 'WBS_NOT_INITIALIZED',
    });
  }

  if (isValidationDbError(error)) {
    return res.status(400).json({
      success: false,
      error: error.message,
      code: error.code,
    });
  }

  if (error?.code === '23505') {
    return res.status(409).json({
      success: false,
      error: 'WBS 编码在同一项目内已存在',
      code: 'WBS_DUPLICATE_CODE',
    });
  }

  return res.status(fallbackStatus).json({
    success: false,
    error: error?.message || 'Internal Server Error',
  });
}

function normalizeNullableId(value) {
  if (
    value === undefined ||
    value === null ||
    value === '' ||
    String(value).toLowerCase() === 'null'
  ) {
    return { ok: true, value: null };
  }

  const id = parsePositiveId(value);
  if (!id) {
    return { ok: false, error: 'parent_id 必须为正整数或 null' };
  }
  return { ok: true, value: id };
}

function normalizeNumber(value, fieldName, options = {}) {
  const {
    min = Number.NEGATIVE_INFINITY,
    max = Number.POSITIVE_INFINITY,
    integer = false,
    defaultValue,
  } = options;

  if (value === undefined || value === null || value === '') {
    if (defaultValue !== undefined) return { ok: true, value: defaultValue };
    return { ok: true, value: undefined };
  }

  const num = Number(value);
  if (!Number.isFinite(num)) {
    return { ok: false, error: `${fieldName} 必须为数字` };
  }
  if (integer && !Number.isInteger(num)) {
    return { ok: false, error: `${fieldName} 必须为整数` };
  }
  if (num < min || num > max) {
    return {
      ok: false,
      error: `${fieldName} 必须在 ${min} ~ ${max} 之间`,
    };
  }
  return { ok: true, value: num };
}

function normalizeDate(value, fieldName) {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null || value === '') return { ok: true, value: null };

  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return { ok: false, error: `${fieldName} 必须为 YYYY-MM-DD 格式` };
  }
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    return { ok: false, error: `${fieldName} 不是合法日期` };
  }
  return { ok: true, value: text };
}

function createWbsRouter({ supabase, supabaseAdmin, authMiddleware }) {
  if (!authMiddleware) {
    throw new Error('createWbsRouter 缺少 authMiddleware');
  }

  const db = supabaseAdmin || supabase;
  if (!db) {
    throw new Error('createWbsRouter 缺少 Supabase 客户端');
  }

  const router = express.Router();

  // v20.26.0: 鉴权下沉到 WBS 各路由（避免 router.use 在 /api 根路径拦截其他 API）
  /* ============================================================
   * GET /api/projects/:projectId/wbs
   * 返回扁平数组；视图存在时直接带 is_leaf
   * ============================================================ */
  router.get('/projects/:projectId/wbs', authMiddleware, requireNonGuest, async (req, res) => {
    const projectId = parsePositiveId(req.params.projectId);
    if (!projectId) {
      return res.status(400).json({
        success: false,
        error: 'projectId 必须为正整数',
      });
    }

    try {
      let nodes = null;
      let error = null;

      const viewRes = await db
        .from(WBS_VIEW)
        .select('*')
        .eq('project_id', projectId)
        .order('level', { ascending: true })
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true });

      nodes = viewRes.data;
      error = viewRes.error;

      // 视图不存在时降级到表，并在 Node 侧计算 is_leaf
      if (error && isMissingRelationError(error)) {
        console.warn('⚠️ [WBS] 视图不存在，降级查询 project_wbs_nodes 并计算 is_leaf');
        const tableRes = await db
          .from(WBS_TABLE)
          .select('*')
          .eq('project_id', projectId)
          .order('level', { ascending: true })
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true });

        if (tableRes.error) throw tableRes.error;

        const rows = tableRes.data || [];
        const parentIds = new Set(
          rows.filter((row) => row.parent_id !== null && row.parent_id !== undefined)
            .map((row) => row.parent_id),
        );

        nodes = rows.map((row) => ({
          ...row,
          is_leaf: !parentIds.has(row.id),
        }));
        error = null;
      }

      if (error) throw error;

      res.json({
        success: true,
        data: nodes || [],
      });
    } catch (error) {
      return sendWbsError(res, error);
    }
  });

  /* ============================================================
   * POST /api/projects/:projectId/wbs
   * 创建节点：校验父节点必须属于同一项目
   * ============================================================ */
  router.post('/projects/:projectId/wbs', authMiddleware, requireNonGuest, async (req, res) => {
    const projectId = parsePositiveId(req.params.projectId);
    if (!projectId) {
      return res.status(400).json({
        success: false,
        error: 'projectId 必须为正整数',
      });
    }

    const body = req.body || {};
    const nodeName = String(body.node_name || '').trim();

    if (!nodeName) {
      return res.status(400).json({
        success: false,
        error: 'node_name 不能为空',
      });
    }

    const parentResult = normalizeNullableId(body.parent_id);
    if (!parentResult.ok) {
      return res.status(400).json({ success: false, error: parentResult.error });
    }
    const parentId = parentResult.value;

    const weightResult = normalizeNumber(body.planned_weight, 'planned_weight', {
      min: 0,
      defaultValue: 0,
    });
    if (!weightResult.ok) {
      return res.status(400).json({ success: false, error: weightResult.error });
    }

    const sortResult = normalizeNumber(body.sort_order, 'sort_order', {
      integer: true,
      defaultValue: 0,
    });
    if (!sortResult.ok) {
      return res.status(400).json({ success: false, error: sortResult.error });
    }

    const progressResult = normalizeNumber(body.actual_progress, 'actual_progress', {
      min: 0,
      max: 100,
      defaultValue: 0,
    });
    if (!progressResult.ok) {
      return res.status(400).json({ success: false, error: progressResult.error });
    }

    const organization = body.organization === undefined
      ? '森宇'
      : String(body.organization);
    if (!ALLOWED_ORGANIZATIONS.has(organization)) {
      return res.status(400).json({
        success: false,
        error: 'organization 只能是 森宇 或 风控中心',
      });
    }

    const status = body.status === undefined ? '未开始' : String(body.status);
    if (!ALLOWED_STATUSES.has(status)) {
      return res.status(400).json({
        success: false,
        error: `status 只能是：${[...ALLOWED_STATUSES].join(' / ')}`,
      });
    }

    try {
      // 父节点必须存在且属于同一项目
      if (parentId !== null) {
        const { data: parent, error: parentError } = await db
          .from(WBS_TABLE)
          .select('id, project_id')
          .eq('id', parentId)
          .eq('project_id', projectId)
          .maybeSingle();

        if (parentError) throw parentError;
        if (!parent) {
          return res.status(400).json({
            success: false,
            error: '父节点不存在或不属于当前项目',
            code: 'WBS_PARENT_NOT_FOUND',
          });
        }
      }

      const record = {
        project_id: projectId,
        parent_id: parentId,
        organization,
        node_name: nodeName,
        planned_weight: weightResult.value,
        sort_order: sortResult.value,
        actual_progress: progressResult.value,
        status,
      };

      if (body.node_code !== undefined) {
        record.node_code = body.node_code ? String(body.node_code).trim() : null;
      }
      if (body.planned_start_date !== undefined) {
        const dateResult = normalizeDate(body.planned_start_date, 'planned_start_date');
        if (!dateResult.ok) {
          return res.status(400).json({ success: false, error: dateResult.error });
        }
        record.planned_start_date = dateResult.value;
      }
      if (body.planned_end_date !== undefined) {
        const dateResult = normalizeDate(body.planned_end_date, 'planned_end_date');
        if (!dateResult.ok) {
          return res.status(400).json({ success: false, error: dateResult.error });
        }
        record.planned_end_date = dateResult.value;
      }
      if (body.actual_start_date !== undefined) {
        const dateResult = normalizeDate(body.actual_start_date, 'actual_start_date');
        if (!dateResult.ok) {
          return res.status(400).json({ success: false, error: dateResult.error });
        }
        record.actual_start_date = dateResult.value;
      }
      if (body.actual_end_date !== undefined) {
        const dateResult = normalizeDate(body.actual_end_date, 'actual_end_date');
        if (!dateResult.ok) {
          return res.status(400).json({ success: false, error: dateResult.error });
        }
        record.actual_end_date = dateResult.value;
      }
      if (body.remark !== undefined) {
        record.remark = body.remark ? String(body.remark) : null;
      }

      const { data, error } = await db
        .from(WBS_TABLE)
        .insert(record)
        .select()
        .single();

      if (error) throw error;

      console.log('✅ [WBS] 创建节点:', {
        id: data.id,
        project_id: data.project_id,
        parent_id: data.parent_id,
        node_name: data.node_name,
      });

      res.status(201).json({ success: true, data });
    } catch (error) {
      return sendWbsError(res, error);
    }
  });

  /* ============================================================
   * PUT /api/wbs/:id
   * 更新节点；父节点 actual_progress 禁止直接修改
   * ============================================================ */
  router.put('/wbs/:id', authMiddleware, requireNonGuest, async (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        error: 'id 必须为正整数',
      });
    }

    const body = req.body || {};

    try {
      const { data: existing, error: findError } = await db
        .from(WBS_TABLE)
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (findError) throw findError;
      if (!existing) {
        return res.status(404).json({ success: false, error: 'WBS 节点不存在' });
      }

      // 不允许改 project_id / parent_id，避免破坏树层级与子节点 level
      if (
        body.project_id !== undefined &&
        Number(body.project_id) !== Number(existing.project_id)
      ) {
        return res.status(400).json({
          success: false,
          error: '不允许修改 project_id',
          code: 'WBS_PROJECT_IMMUTABLE',
        });
      }

      if (
        body.parent_id !== undefined &&
        String(body.parent_id ?? '') !== String(existing.parent_id ?? '')
      ) {
        return res.status(400).json({
          success: false,
          error: '暂不支持移动节点，请删除后重新创建',
          code: 'WBS_PARENT_IMMUTABLE',
        });
      }

      const patch = {};

      if (body.node_name !== undefined) {
        const nodeName = String(body.node_name || '').trim();
        if (!nodeName) {
          return res.status(400).json({ success: false, error: 'node_name 不能为空' });
        }
        patch.node_name = nodeName;
      }

      if (body.planned_weight !== undefined) {
        const result = normalizeNumber(body.planned_weight, 'planned_weight', { min: 0 });
        if (!result.ok) {
          return res.status(400).json({ success: false, error: result.error });
        }
        patch.planned_weight = result.value;
      }

      if (body.sort_order !== undefined) {
        const result = normalizeNumber(body.sort_order, 'sort_order', { integer: true });
        if (!result.ok) {
          return res.status(400).json({ success: false, error: result.error });
        }
        patch.sort_order = result.value;
      }

      if (body.status !== undefined) {
        const status = String(body.status);
        if (!ALLOWED_STATUSES.has(status)) {
          return res.status(400).json({
            success: false,
            error: `status 只能是：${[...ALLOWED_STATUSES].join(' / ')}`,
          });
        }
        patch.status = status;
      }

      if (body.organization !== undefined) {
        const organization = String(body.organization);
        if (!ALLOWED_ORGANIZATIONS.has(organization)) {
          return res.status(400).json({
            success: false,
            error: 'organization 只能是 森宇 或 风控中心',
          });
        }
        patch.organization = organization;
      }

      if (body.node_code !== undefined) {
        patch.node_code = body.node_code ? String(body.node_code).trim() : null;
      }

      for (const field of [
        'planned_start_date',
        'planned_end_date',
        'actual_start_date',
        'actual_end_date',
      ]) {
        if (body[field] !== undefined) {
          const result = normalizeDate(body[field], field);
          if (!result.ok) {
            return res.status(400).json({ success: false, error: result.error });
          }
          patch[field] = result.value;
        }
      }

      if (body.remark !== undefined) {
        patch.remark = body.remark ? String(body.remark) : null;
      }

      // 进度更新：仅允许叶子节点
      if (body.actual_progress !== undefined) {
        const result = normalizeNumber(body.actual_progress, 'actual_progress', {
          min: 0,
          max: 100,
        });
        if (!result.ok) {
          return res.status(400).json({ success: false, error: result.error });
        }

        const { count, error: childError } = await db
          .from(WBS_TABLE)
          .select('id', { count: 'exact', head: true })
          .eq('parent_id', id);

        if (childError) throw childError;

        if ((count || 0) > 0) {
          return res.status(400).json({
            success: false,
            error: '父节点进度由子节点自动汇总，禁止直接修改 actual_progress',
            code: 'WBS_PARENT_PROGRESS_LOCKED',
            child_count: count,
          });
        }

        patch.actual_progress = result.value;
      }

      if (Object.keys(patch).length === 0) {
        return res.status(400).json({
          success: false,
          error: '没有需要更新的字段',
        });
      }

      const { data, error } = await db
        .from(WBS_TABLE)
        .update(patch)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      console.log('✅ [WBS] 更新节点:', {
        id: data.id,
        project_id: data.project_id,
        fields: Object.keys(patch),
      });

      res.json({ success: true, data });
    } catch (error) {
      return sendWbsError(res, error);
    }
  });

  /* ============================================================
   * DELETE /api/wbs/:id
   * 有子节点时要求显式确认，避免误删整个子树
   * ============================================================ */
  router.delete('/wbs/:id', authMiddleware, requireNonGuest, async (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        error: 'id 必须为正整数',
      });
    }

    try {
      const { data: existing, error: findError } = await db
        .from(WBS_TABLE)
        .select('id, project_id, parent_id, node_name')
        .eq('id', id)
        .maybeSingle();

      if (findError) throw findError;
      if (!existing) {
        return res.status(404).json({ success: false, error: 'WBS 节点不存在' });
      }

      const { count, error: childError } = await db
        .from(WBS_TABLE)
        .select('id', { count: 'exact', head: true })
        .eq('parent_id', id);

      if (childError) throw childError;

      const childCount = count || 0;
      const confirmed =
        req.query.cascade === 'true' ||
        req.body?.confirm_cascade === true;

      if (childCount > 0 && !confirmed) {
        return res.status(409).json({
          success: false,
          error: `节点「${existing.node_name}」包含 ${childCount} 个子节点，删除将级联删除整个子树。确认请传 ?cascade=true 或 body.confirm_cascade=true`,
          code: 'WBS_HAS_CHILDREN',
          child_count: childCount,
          requires_confirmation: true,
        });
      }

      const { error: deleteError } = await db
        .from(WBS_TABLE)
        .delete()
        .eq('id', id);

      if (deleteError) throw deleteError;

      console.log('✅ [WBS] 删除节点:', {
        id,
        project_id: existing.project_id,
        cascaded: childCount > 0,
        child_count: childCount,
      });

      res.json({
        success: true,
        deleted_id: id,
        cascaded: childCount > 0,
        child_count: childCount,
      });
    } catch (error) {
      return sendWbsError(res, error);
    }
  });

  return router;
}

module.exports = { createWbsRouter };
