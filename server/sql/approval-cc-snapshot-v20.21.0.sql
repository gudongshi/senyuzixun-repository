-- ============================================================
-- v20.21.0 审批流 Phase B-2 收尾：最终通过时抄送对象读取提交时快照
-- 1) CREATE OR REPLACE FUNCTION approve_request
--    - 仅修改「最终通过时抄送来源」一段
--    - 优先读取 approval_requests.payload.resolved_steps 中 kind='cc' 的步骤
--    - 降级读取 approval_flows.steps 中 kind='cc' 的步骤（兼容旧提交实例）
--    - 其余状态流转与并发保护逻辑保持 v20.16.0 一致
-- 幂等：可重复执行
-- ============================================================

BEGIN;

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

  -- v20.21.0：最终通过时抄送对象优先读取提交时快照 payload.resolved_steps 中的 kind='cc' 步骤；
  -- 旧提交实例没有 resolved_steps 时降级读取当前 approval_flows.steps。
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
    FROM jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(v_req.payload->'resolved_steps') = 'array'
          THEN v_req.payload->'resolved_steps'
        ELSE COALESCE(
          (SELECT f.steps FROM approval_flows f WHERE f.id = v_req.flow_id),
          '[]'::jsonb
        )
      END
    ) AS s
    WHERE COALESCE(s->>'kind', 'approval') = 'cc'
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

GRANT EXECUTE ON FUNCTION public.approve_request(BIGINT, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
