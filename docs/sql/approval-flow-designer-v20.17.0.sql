-- ============================================================
-- v20.17.0 审批流模板设计器 Phase A
-- 1) approval_flows 新增 form_schema / description / updated_at
-- 2) 更新 create_approval_request RPC，允许 custom_<英数> 业务类型
-- 幂等：可重复执行
-- ============================================================

BEGIN;

-- ============================================================
-- 1. 模板表扩展
-- ============================================================

ALTER TABLE public.approval_flows
  ADD COLUMN IF NOT EXISTS form_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

COMMENT ON COLUMN approval_flows.form_schema IS '表单字段定义数组：{key, type, title, required, placeholder, options?, default?}；为空表示使用旧版 title/type/content 默认表单';

CREATE INDEX IF NOT EXISTS idx_approval_flows_updated_at
  ON public.approval_flows (updated_at DESC);

-- ============================================================
-- 2. 更新 create_approval_request：
--    原 Phase 1 仅允许 5 个固定 business_type，
--    Phase A 支持自定义模板 custom_<英数>。
-- ============================================================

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
  IF p_business_type NOT IN ('reimbursement', 'contract', 'seal', 'leave', 'other')
     AND p_business_type !~ '^custom_[A-Za-z0-9]+$' THEN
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

GRANT EXECUTE ON FUNCTION public.create_approval_request(BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
