-- ============================================================
-- v20.16.0 通用审批流引擎 Phase 1
-- 表结构：approval_flows / approval_requests / approval_steps / approval_cc
-- RPC：create_approval_request / approve_request / reject_request /
--      return_request / resubmit_request / cancel_request
-- 默认模板：报销 / 合同 / 用印 / 请假 / 其他
-- ============================================================

BEGIN;

-- ============================================================
-- 1. 表结构
-- ============================================================

CREATE TABLE IF NOT EXISTS approval_flows (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  business_type TEXT NOT NULL,
  steps         JSONB NOT NULL DEFAULT '[]'::jsonb,
  conditions    JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT approval_flows_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT approval_flows_business_type_not_blank CHECK (btrim(business_type) <> ''),
  CONSTRAINT approval_flows_steps_is_array CHECK (jsonb_typeof(steps) = 'array'),
  CONSTRAINT approval_flows_conditions_is_array CHECK (jsonb_typeof(conditions) = 'array')
);

COMMENT ON TABLE approval_flows IS '通用审批流模板定义';
COMMENT ON COLUMN approval_flows.business_type IS 'reimbursement / contract / seal / leave / other';
COMMENT ON COLUMN approval_flows.steps IS '步骤定义数组：kind=approval 审批节点，kind=cc 抄送节点（Phase 1 最终通过时触发）';
COMMENT ON COLUMN approval_flows.conditions IS '条件分支规则数组（Phase 1 预留）';

CREATE TABLE IF NOT EXISTS approval_requests (
  id                   BIGSERIAL PRIMARY KEY,
  flow_id              BIGINT REFERENCES approval_flows(id) ON DELETE SET NULL,
  business_type        TEXT NOT NULL,
  business_id          TEXT,
  applicant_id         TEXT NOT NULL,
  applicant_name       TEXT NOT NULL DEFAULT '',
  current_step_index   INTEGER NOT NULL DEFAULT 0,
  current_approver_id  TEXT,
  status               TEXT NOT NULL DEFAULT 'pending',
  payload              JSONB NOT NULL DEFAULT '{}'::jsonb,
  reject_reason        TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT approval_requests_status_check CHECK (
    status IN ('pending', 'approved', 'rejected', 'returned', 'cancelled')
  ),
  CONSTRAINT approval_requests_payload_is_object CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT approval_requests_step_index_non_negative CHECK (current_step_index >= 0),
  CONSTRAINT approval_requests_business_type_not_blank CHECK (btrim(business_type) <> ''),
  CONSTRAINT approval_requests_applicant_not_blank CHECK (btrim(applicant_id) <> '')
);

COMMENT ON TABLE approval_requests IS '通用审批实例';
COMMENT ON COLUMN approval_requests.business_type IS 'reimbursement / contract / seal / leave / other';
COMMENT ON COLUMN approval_requests.current_step_index IS '当前待办步骤 step_index（从 0 开始）';
COMMENT ON COLUMN approval_requests.payload IS '业务表单快照（title/type/content/attachmentIds/attachments 等）';

CREATE TABLE IF NOT EXISTS approval_steps (
  id             BIGSERIAL PRIMARY KEY,
  request_id     BIGINT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  step_index     INTEGER NOT NULL,
  approver_id    TEXT NOT NULL,
  approver_name  TEXT NOT NULL DEFAULT '',
  action         TEXT,
  acted_at       TIMESTAMPTZ,
  comment        TEXT,
  status         TEXT NOT NULL DEFAULT 'pending',
  CONSTRAINT approval_steps_status_check CHECK (
    status IN ('pending', 'approved', 'rejected', 'returned', 'skipped', 'cancelled')
  ),
  CONSTRAINT approval_steps_action_check CHECK (
    action IS NULL OR action IN ('approve', 'reject', 'return')
  ),
  CONSTRAINT approval_steps_step_index_non_negative CHECK (step_index >= 0),
  CONSTRAINT approval_steps_request_step_unique UNIQUE (request_id, step_index),
  CONSTRAINT approval_steps_approver_not_blank CHECK (btrim(approver_id) <> ''),
  CONSTRAINT approval_steps_comment_len CHECK (comment IS NULL OR char_length(comment) <= 2000)
);

COMMENT ON TABLE approval_steps IS '审批实例步骤快照（提交时由模板解析生成）';

CREATE TABLE IF NOT EXISTS approval_cc (
  id          BIGSERIAL PRIMARY KEY,
  request_id  BIGINT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  cc_user_id  TEXT NOT NULL,
  read_at     TIMESTAMPTZ,
  CONSTRAINT approval_cc_request_user_unique UNIQUE (request_id, cc_user_id),
  CONSTRAINT approval_cc_user_not_blank CHECK (btrim(cc_user_id) <> '')
);

COMMENT ON TABLE approval_cc IS '审批抄送记录；read_at 为空表示未读';

-- ============================================================
-- 2. 索引
-- ============================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_approval_flows_business_name
  ON approval_flows (business_type, name);

CREATE INDEX IF NOT EXISTS idx_approval_flows_business_active
  ON approval_flows (business_type, is_active);

CREATE INDEX IF NOT EXISTS idx_approval_requests_todo
  ON approval_requests (current_approver_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_requests_applicant
  ON approval_requests (applicant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_requests_business
  ON approval_requests (business_type, business_id);

CREATE INDEX IF NOT EXISTS idx_approval_requests_flow
  ON approval_requests (flow_id);

CREATE INDEX IF NOT EXISTS idx_approval_requests_status_time
  ON approval_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_steps_approver_status
  ON approval_steps (approver_id, status);

CREATE INDEX IF NOT EXISTS idx_approval_steps_request_status
  ON approval_steps (request_id, status);

CREATE INDEX IF NOT EXISTS idx_approval_cc_user
  ON approval_cc (cc_user_id, read_at);

CREATE INDEX IF NOT EXISTS idx_approval_cc_request
  ON approval_cc (request_id);

-- ============================================================
-- 3. RLS + 权限（后端统一使用 Service Role 访问）
-- ============================================================

ALTER TABLE approval_flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_cc ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE approval_flows, approval_requests, approval_steps, approval_cc TO service_role;
GRANT USAGE, SELECT ON SEQUENCE approval_flows_id_seq, approval_requests_id_seq, approval_steps_id_seq, approval_cc_id_seq TO service_role;

-- ============================================================
-- 4. PostgreSQL RPC 原子函数
-- ============================================================

-- ------------------------------------------------------------
-- 4.1 发起审批：创建 approval_requests + 快照 approval_steps
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_approval_request(
  p_flow_id BIGINT,
  p_business_type TEXT,
  p_business_id TEXT,
  p_applicant_id TEXT,
  p_applicant_name TEXT,
  p_payload JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_flow approval_flows%ROWTYPE;
  v_req approval_requests%ROWTYPE;
  v_step JSONB;
  v_approver_id TEXT;
  v_approver_name TEXT;
  v_idx INTEGER := 0;
  v_steps_json JSONB;
BEGIN
  IF p_business_type IS NULL OR btrim(p_business_type) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '缺少审批业务类型');
  END IF;
  IF p_business_type NOT IN ('reimbursement', 'contract', 'seal', 'leave', 'other') THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '无效的审批业务类型');
  END IF;
  IF p_applicant_id IS NULL OR btrim(p_applicant_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '缺少发起人信息');
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '审批表单数据必须为 JSON 对象');
  END IF;

  SELECT * INTO v_flow
  FROM approval_flows
  WHERE id = p_flow_id AND is_active = TRUE
  FOR SHARE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '未找到启用的审批流模板');
  END IF;
  IF v_flow.business_type <> p_business_type THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '审批流模板与业务类型不匹配');
  END IF;
  IF jsonb_typeof(v_flow.steps) <> 'array' OR jsonb_array_length(v_flow.steps) = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '审批流模板未配置步骤');
  END IF;

  INSERT INTO approval_requests (
    flow_id, business_type, business_id, applicant_id, applicant_name,
    current_step_index, current_approver_id, status, payload, reject_reason
  ) VALUES (
    p_flow_id,
    p_business_type,
    NULLIF(btrim(COALESCE(p_business_id, '')), ''),
    btrim(p_applicant_id),
    COALESCE(p_applicant_name, ''),
    0,
    NULL,
    'pending',
    p_payload,
    NULL
  )
  RETURNING * INTO v_req;

  FOR v_step IN SELECT value FROM jsonb_array_elements(v_flow.steps) LOOP
    IF COALESCE(v_step->>'kind', 'approval') <> 'approval' THEN
      CONTINUE;
    END IF;

    v_approver_id := btrim(COALESCE(
      v_step->>'approver_id',
      v_step->'approver'->>'id',
      CASE WHEN jsonb_typeof(v_step->'approver') = 'string' THEN v_step->>'approver' ELSE NULL END,
      ''
    ));

    IF v_approver_id = '' THEN
      RAISE EXCEPTION '审批流模板第 % 个审批步骤缺少审批人', v_idx + 1;
    END IF;

    SELECT u.name INTO v_approver_name
    FROM sys_users u
    WHERE u.id::text = v_approver_id AND u.status = 'active'
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION '审批流模板第 % 个审批步骤审批人不存在或已停用 (id=%)', v_idx + 1, v_approver_id;
    END IF;

    INSERT INTO approval_steps (
      request_id, step_index, approver_id, approver_name, status
    ) VALUES (
      v_req.id, v_idx, v_approver_id, COALESCE(v_approver_name, ''), 'pending'
    );

    v_idx := v_idx + 1;
  END LOOP;

  IF v_idx = 0 THEN
    RAISE EXCEPTION '审批流模板至少需要一个审批步骤';
  END IF;

  UPDATE approval_requests
  SET current_step_index = 0,
      current_approver_id = (
        SELECT approver_id FROM approval_steps
        WHERE request_id = v_req.id AND step_index = 0
      ),
      updated_at = now()
  WHERE id = v_req.id
    AND status = 'pending'
  RETURNING * INTO v_req;

  SELECT jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'request_id', s.request_id,
      'step_index', s.step_index,
      'approver_id', s.approver_id,
      'approver_name', s.approver_name,
      'action', s.action,
      'acted_at', s.acted_at,
      'comment', s.comment,
      'status', s.status
    ) ORDER BY s.step_index
  ) INTO v_steps_json
  FROM approval_steps s
  WHERE s.request_id = v_req.id;

  RETURN jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'request', to_jsonb(v_req),
      'steps', COALESCE(v_steps_json, '[]'::jsonb),
      'totalSteps', v_idx,
      'completed', false,
      'approvalStatus', 'pending',
      'message', '审批已提交'
    )
  );
END;
$$;

-- ------------------------------------------------------------
-- 4.2 通过审批：串行流转到下一步；最后一步 → approved + 触发抄送
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_request(
  p_request_id BIGINT,
  p_user_id TEXT,
  p_comment TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req approval_requests%ROWTYPE;
  v_step approval_steps%ROWTYPE;
  v_next approval_steps%ROWTYPE;
  v_rows INTEGER;
  v_comment TEXT := NULLIF(btrim(COALESCE(p_comment, '')), '');
  v_steps_json JSONB;
  v_cc_ids JSONB;
BEGIN
  SELECT * INTO v_req
  FROM approval_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'error', '审批不存在');
  END IF;
  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '该审批已处理，请刷新后重试');
  END IF;
  IF COALESCE(v_req.current_approver_id, '') <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '您不是当前审批人');
  END IF;

  SELECT * INTO v_step
  FROM approval_steps
  WHERE request_id = p_request_id
    AND step_index = v_req.current_step_index
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '当前审批步骤状态异常，请刷新后重试');
  END IF;
  IF v_step.approver_id <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '您不是当前步骤审批人');
  END IF;

  UPDATE approval_steps
  SET status = 'approved',
      action = 'approve',
      acted_at = now(),
      comment = v_comment
  WHERE id = v_step.id
    AND request_id = p_request_id
    AND step_index = v_req.current_step_index
    AND approver_id = btrim(COALESCE(p_user_id, ''))
    AND status = 'pending';

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '审批状态已变化，请刷新后重试');
  END IF;

  SELECT * INTO v_next
  FROM approval_steps
  WHERE request_id = p_request_id
    AND step_index > v_req.current_step_index
    AND status = 'pending'
  ORDER BY step_index ASC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE approval_requests
    SET current_step_index = v_next.step_index,
        current_approver_id = v_next.approver_id,
        reject_reason = NULL,
        updated_at = now()
    WHERE id = p_request_id
      AND status = 'pending'
      AND current_step_index = v_req.current_step_index
      AND current_approver_id = btrim(COALESCE(p_user_id, ''));

    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION '审批状态并发冲突，请刷新后重试' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_req FROM approval_requests WHERE id = p_request_id;

    SELECT jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'request_id', s.request_id,
        'step_index', s.step_index,
        'approver_id', s.approver_id,
        'approver_name', s.approver_name,
        'action', s.action,
        'acted_at', s.acted_at,
        'comment', s.comment,
        'status', s.status
      ) ORDER BY s.step_index
    ) INTO v_steps_json
    FROM approval_steps s
    WHERE s.request_id = p_request_id;

    RETURN jsonb_build_object(
      'success', true,
      'data', jsonb_build_object(
        'request', to_jsonb(v_req),
        'steps', COALESCE(v_steps_json, '[]'::jsonb),
        'completed', false,
        'approvalStatus', 'pending',
        'nextStepIndex', v_next.step_index,
        'nextApprover', jsonb_build_object('id', v_next.approver_id, 'name', v_next.approver_name),
        'message', format('第 %s 级审批已通过，已流转至第 %s 级', v_step.step_index + 1, v_next.step_index + 1)
      )
    );
  END IF;

  -- 最后一步：整体通过
  UPDATE approval_requests
  SET status = 'approved',
      current_approver_id = NULL,
      reject_reason = NULL,
      updated_at = now()
  WHERE id = p_request_id
    AND status = 'pending'
    AND current_step_index = v_req.current_step_index
    AND current_approver_id = btrim(COALESCE(p_user_id, ''));

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION '审批状态并发冲突，请刷新后重试' USING ERRCODE = 'P0001';
  END IF;

  -- Phase 1：仅在最终通过时触发抄送（kind='cc' 的模板节点）
  INSERT INTO approval_cc (request_id, cc_user_id)
  SELECT p_request_id, cc.trimmed
  FROM (
    SELECT btrim(COALESCE(
      s->>'cc_user_id',
      s->>'approver_id',
      s->'approver'->>'id',
      CASE WHEN jsonb_typeof(s->'approver') = 'string' THEN s->>'approver' ELSE NULL END,
      ''
    )) AS trimmed
    FROM approval_flows f,
         jsonb_array_elements(f.steps) AS s
    WHERE f.id = v_req.flow_id
      AND COALESCE(s->>'kind', 'approval') = 'cc'
  ) cc
  WHERE cc.trimmed <> ''
  ON CONFLICT (request_id, cc_user_id) DO NOTHING;

  SELECT COALESCE(jsonb_agg(cc_user_id), '[]'::jsonb) INTO v_cc_ids
  FROM approval_cc
  WHERE request_id = p_request_id;

  SELECT * INTO v_req FROM approval_requests WHERE id = p_request_id;

  SELECT jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'request_id', s.request_id,
      'step_index', s.step_index,
      'approver_id', s.approver_id,
      'approver_name', s.approver_name,
      'action', s.action,
      'acted_at', s.acted_at,
      'comment', s.comment,
      'status', s.status
    ) ORDER BY s.step_index
  ) INTO v_steps_json
  FROM approval_steps s
  WHERE s.request_id = p_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'request', to_jsonb(v_req),
      'steps', COALESCE(v_steps_json, '[]'::jsonb),
      'completed', true,
      'approvalStatus', 'approved',
      'ccUserIds', v_cc_ids,
      'message', '审批已全部通过'
    )
  );
END;
$$;

-- ------------------------------------------------------------
-- 4.3 驳回审批：整单 rejected，后续未处理步骤置 cancelled
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_request(
  p_request_id BIGINT,
  p_user_id TEXT,
  p_reason TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req approval_requests%ROWTYPE;
  v_step approval_steps%ROWTYPE;
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_rows INTEGER;
  v_steps_json JSONB;
BEGIN
  IF v_reason IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '驳回必须填写原因');
  END IF;

  SELECT * INTO v_req
  FROM approval_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'error', '审批不存在');
  END IF;
  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '该审批已处理，请刷新后重试');
  END IF;
  IF COALESCE(v_req.current_approver_id, '') <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '您不是当前审批人');
  END IF;

  SELECT * INTO v_step
  FROM approval_steps
  WHERE request_id = p_request_id
    AND step_index = v_req.current_step_index
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '当前审批步骤状态异常，请刷新后重试');
  END IF;
  IF v_step.approver_id <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '您不是当前步骤审批人');
  END IF;

  UPDATE approval_steps
  SET status = 'rejected',
      action = 'reject',
      acted_at = now(),
      comment = v_reason
  WHERE id = v_step.id
    AND request_id = p_request_id
    AND step_index = v_req.current_step_index
    AND approver_id = btrim(COALESCE(p_user_id, ''))
    AND status = 'pending';

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '审批状态已变化，请刷新后重试');
  END IF;

  UPDATE approval_requests
  SET status = 'rejected',
      reject_reason = v_reason,
      current_approver_id = NULL,
      updated_at = now()
  WHERE id = p_request_id
    AND status = 'pending'
    AND current_step_index = v_req.current_step_index
    AND current_approver_id = btrim(COALESCE(p_user_id, ''));

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION '审批状态并发冲突，请刷新后重试' USING ERRCODE = 'P0001';
  END IF;

  UPDATE approval_steps
  SET status = 'cancelled'
  WHERE request_id = p_request_id
    AND step_index > v_req.current_step_index
    AND status = 'pending';

  SELECT * INTO v_req FROM approval_requests WHERE id = p_request_id;

  SELECT jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'request_id', s.request_id,
      'step_index', s.step_index,
      'approver_id', s.approver_id,
      'approver_name', s.approver_name,
      'action', s.action,
      'acted_at', s.acted_at,
      'comment', s.comment,
      'status', s.status
    ) ORDER BY s.step_index
  ) INTO v_steps_json
  FROM approval_steps s
  WHERE s.request_id = p_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'request', to_jsonb(v_req),
      'steps', COALESCE(v_steps_json, '[]'::jsonb),
      'completed', true,
      'approvalStatus', 'rejected',
      'message', '已驳回'
    )
  );
END;
$$;

-- ------------------------------------------------------------
-- 4.4 退回修改：整单 returned，仅发起人可修改后重提
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.return_request(
  p_request_id BIGINT,
  p_user_id TEXT,
  p_reason TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req approval_requests%ROWTYPE;
  v_step approval_steps%ROWTYPE;
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_rows INTEGER;
  v_steps_json JSONB;
BEGIN
  IF v_reason IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '退回修改必须填写原因');
  END IF;

  SELECT * INTO v_req
  FROM approval_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'error', '审批不存在');
  END IF;
  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '该审批已处理，请刷新后重试');
  END IF;
  IF COALESCE(v_req.current_approver_id, '') <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '您不是当前审批人');
  END IF;

  SELECT * INTO v_step
  FROM approval_steps
  WHERE request_id = p_request_id
    AND step_index = v_req.current_step_index
    AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '当前审批步骤状态异常，请刷新后重试');
  END IF;
  IF v_step.approver_id <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '您不是当前步骤审批人');
  END IF;

  UPDATE approval_steps
  SET status = 'returned',
      action = 'return',
      acted_at = now(),
      comment = v_reason
  WHERE id = v_step.id
    AND request_id = p_request_id
    AND step_index = v_req.current_step_index
    AND approver_id = btrim(COALESCE(p_user_id, ''))
    AND status = 'pending';

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '审批状态已变化，请刷新后重试');
  END IF;

  UPDATE approval_requests
  SET status = 'returned',
      reject_reason = v_reason,
      current_approver_id = NULL,
      updated_at = now()
  WHERE id = p_request_id
    AND status = 'pending'
    AND current_step_index = v_req.current_step_index
    AND current_approver_id = btrim(COALESCE(p_user_id, ''));

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION '审批状态并发冲突，请刷新后重试' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM approval_requests WHERE id = p_request_id;

  SELECT jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'request_id', s.request_id,
      'step_index', s.step_index,
      'approver_id', s.approver_id,
      'approver_name', s.approver_name,
      'action', s.action,
      'acted_at', s.acted_at,
      'comment', s.comment,
      'status', s.status
    ) ORDER BY s.step_index
  ) INTO v_steps_json
  FROM approval_steps s
  WHERE s.request_id = p_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'request', to_jsonb(v_req),
      'steps', COALESCE(v_steps_json, '[]'::jsonb),
      'completed', false,
      'approvalStatus', 'returned',
      'message', '已退回修改，等待发起人重新提交'
    )
  );
END;
$$;

-- ------------------------------------------------------------
-- 4.5 重新提交：仅发起人、仅 returned 状态；审批链整体重置为 pending
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resubmit_request(
  p_request_id BIGINT,
  p_user_id TEXT,
  p_payload JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req approval_requests%ROWTYPE;
  v_first approval_steps%ROWTYPE;
  v_rows INTEGER;
  v_steps_json JSONB;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '审批表单数据必须为 JSON 对象');
  END IF;

  SELECT * INTO v_req
  FROM approval_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'error', '审批不存在');
  END IF;
  IF v_req.applicant_id <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '仅发起人可以重新提交');
  END IF;
  IF v_req.status <> 'returned' THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '仅「已退回」的审批可以修改后重新提交');
  END IF;

  UPDATE approval_steps
  SET status = 'pending',
      action = NULL,
      acted_at = NULL,
      comment = NULL
  WHERE request_id = p_request_id;

  SELECT * INTO v_first
  FROM approval_steps
  WHERE request_id = p_request_id
    AND status = 'pending'
  ORDER BY step_index ASC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '审批流程缺少审批步骤，无法重新提交');
  END IF;

  UPDATE approval_requests
  SET payload = p_payload,
      status = 'pending',
      current_step_index = v_first.step_index,
      current_approver_id = v_first.approver_id,
      reject_reason = NULL,
      updated_at = now()
  WHERE id = p_request_id
    AND status = 'returned'
    AND applicant_id = btrim(COALESCE(p_user_id, ''));

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION '审批状态并发冲突，请刷新后重试' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM approval_requests WHERE id = p_request_id;

  SELECT jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'request_id', s.request_id,
      'step_index', s.step_index,
      'approver_id', s.approver_id,
      'approver_name', s.approver_name,
      'action', s.action,
      'acted_at', s.acted_at,
      'comment', s.comment,
      'status', s.status
    ) ORDER BY s.step_index
  ) INTO v_steps_json
  FROM approval_steps s
  WHERE s.request_id = p_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'request', to_jsonb(v_req),
      'steps', COALESCE(v_steps_json, '[]'::jsonb),
      'completed', false,
      'approvalStatus', 'pending',
      'nextStepIndex', v_first.step_index,
      'nextApprover', jsonb_build_object('id', v_first.approver_id, 'name', v_first.approver_name),
      'message', format('已重新提交，等待第 %s 级审批人%s处理', v_first.step_index + 1, CASE WHEN v_first.approver_name <> '' THEN '（' || v_first.approver_name || '）' ELSE '' END)
    )
  );
END;
$$;

-- ------------------------------------------------------------
-- 4.6 撤回：仅发起人、仅 pending 状态；未处理步骤置 cancelled
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_request(
  p_request_id BIGINT,
  p_user_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req approval_requests%ROWTYPE;
  v_rows INTEGER;
  v_steps_json JSONB;
BEGIN
  SELECT * INTO v_req
  FROM approval_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'error', '审批不存在');
  END IF;
  IF v_req.applicant_id <> btrim(COALESCE(p_user_id, '')) THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'error', '仅发起人可以撤回');
  END IF;
  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '仅待审批状态的申请可以撤回');
  END IF;

  UPDATE approval_requests
  SET status = 'cancelled',
      current_approver_id = NULL,
      updated_at = now()
  WHERE id = p_request_id
    AND status = 'pending'
    AND applicant_id = btrim(COALESCE(p_user_id, ''));

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONFLICT', 'error', '审批状态已变化，请刷新后重试');
  END IF;

  UPDATE approval_steps
  SET status = 'cancelled'
  WHERE request_id = p_request_id
    AND status = 'pending';

  SELECT * INTO v_req FROM approval_requests WHERE id = p_request_id;

  SELECT jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'request_id', s.request_id,
      'step_index', s.step_index,
      'approver_id', s.approver_id,
      'approver_name', s.approver_name,
      'action', s.action,
      'acted_at', s.acted_at,
      'comment', s.comment,
      'status', s.status
    ) ORDER BY s.step_index
  ) INTO v_steps_json
  FROM approval_steps s
  WHERE s.request_id = p_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'request', to_jsonb(v_req),
      'steps', COALESCE(v_steps_json, '[]'::jsonb),
      'completed', true,
      'approvalStatus', 'cancelled',
      'message', '审批已撤回'
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_approval_request(BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.approve_request(BIGINT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.reject_request(BIGINT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.return_request(BIGINT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.resubmit_request(BIGINT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_request(BIGINT, TEXT) TO service_role;

-- ============================================================
-- 5. 5 个默认审批流模板（2 级审批 + 最终通过时抄送 1 人）
--    approver id 均为 sys_users.id：
--    4 = 张新（部门负责人）
--    18 = 赵莘（管理员）
--    19 = 赵莘（企业）（抄送人）
-- ============================================================

INSERT INTO approval_flows (name, business_type, steps, conditions, is_active)
VALUES (
  'OA-报销审批流',
  'reimbursement',
  $json$[
    {"key":"dept_lead","kind":"approval","name":"部门负责人","approver":{"type":"user","id":"4"}},
    {"key":"admin","kind":"approval","name":"管理员","approver":{"type":"user","id":"18"}},
    {"key":"cc_final","kind":"cc","name":"抄送人","approver":{"type":"user","id":"19"}}
  ]$json$::jsonb,
  '[]'::jsonb,
  TRUE
)
ON CONFLICT (business_type, name) DO NOTHING;

INSERT INTO approval_flows (name, business_type, steps, conditions, is_active)
VALUES (
  'OA-合同审批流',
  'contract',
  $json$[
    {"key":"dept_lead","kind":"approval","name":"部门负责人","approver":{"type":"user","id":"4"}},
    {"key":"admin","kind":"approval","name":"管理员","approver":{"type":"user","id":"18"}},
    {"key":"cc_final","kind":"cc","name":"抄送人","approver":{"type":"user","id":"19"}}
  ]$json$::jsonb,
  '[]'::jsonb,
  TRUE
)
ON CONFLICT (business_type, name) DO NOTHING;

INSERT INTO approval_flows (name, business_type, steps, conditions, is_active)
VALUES (
  'OA-用印审批流',
  'seal',
  $json$[
    {"key":"dept_lead","kind":"approval","name":"部门负责人","approver":{"type":"user","id":"4"}},
    {"key":"admin","kind":"approval","name":"管理员","approver":{"type":"user","id":"18"}},
    {"key":"cc_final","kind":"cc","name":"抄送人","approver":{"type":"user","id":"19"}}
  ]$json$::jsonb,
  '[]'::jsonb,
  TRUE
)
ON CONFLICT (business_type, name) DO NOTHING;

INSERT INTO approval_flows (name, business_type, steps, conditions, is_active)
VALUES (
  'OA-请假审批流',
  'leave',
  $json$[
    {"key":"dept_lead","kind":"approval","name":"部门负责人","approver":{"type":"user","id":"4"}},
    {"key":"admin","kind":"approval","name":"管理员","approver":{"type":"user","id":"18"}},
    {"key":"cc_final","kind":"cc","name":"抄送人","approver":{"type":"user","id":"19"}}
  ]$json$::jsonb,
  '[]'::jsonb,
  TRUE
)
ON CONFLICT (business_type, name) DO NOTHING;

INSERT INTO approval_flows (name, business_type, steps, conditions, is_active)
VALUES (
  'OA-其他审批流',
  'other',
  $json$[
    {"key":"dept_lead","kind":"approval","name":"部门负责人","approver":{"type":"user","id":"4"}},
    {"key":"admin","kind":"approval","name":"管理员","approver":{"type":"user","id":"18"}},
    {"key":"cc_final","kind":"cc","name":"抄送人","approver":{"type":"user","id":"19"}}
  ]$json$::jsonb,
  '[]'::jsonb,
  TRUE
)
ON CONFLICT (business_type, name) DO NOTHING;

-- 刷新 PostgREST schema cache，确保新表 / RPC 立即可用
NOTIFY pgrst, 'reload schema';

COMMIT;
