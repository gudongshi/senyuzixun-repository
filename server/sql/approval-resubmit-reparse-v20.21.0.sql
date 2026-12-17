-- ============================================================
-- v20.21.0 审批流 Phase B-2 收尾：退回重提按 resolved_steps 重建审批链
-- 说明：
--   v20.16.0 的 resubmit_request 已消费 p_payload 并写回 payload，但仅重置旧步骤状态，
--   不会应用重提时重新解析出的新审批人。本函数在保留原校验（仅发起人、仅 returned）
--   与返回结构的前提下，优先使用 p_payload.resolved_steps 重建 approval_steps，
--   使角色/发起人自选审批人的变更在退回重提后真正生效。
--   无 resolved_steps 时降级沿用现有审批步骤。
-- 幂等：可重复执行
-- ============================================================

BEGIN;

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
  v_step JSONB;
  v_approver_id TEXT;
  v_approver_name TEXT;
  v_idx INTEGER := 0;
  v_steps_source JSONB;
  v_new_steps JSONB := '[]'::jsonb;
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

  -- v20.21.0：优先使用业务层重新解析的 resolved_steps；旧调用方无该字段时沿用现有步骤
  IF jsonb_typeof(p_payload->'resolved_steps') = 'array' THEN
    v_steps_source := p_payload->'resolved_steps';
  ELSE
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'kind', 'approval',
          'approver', jsonb_build_object('id', s.approver_id, 'name', s.approver_name)
        ) ORDER BY s.step_index
      ),
      '[]'::jsonb
    ) INTO v_steps_source
    FROM approval_steps s
    WHERE s.request_id = p_request_id;
  END IF;

  IF jsonb_typeof(v_steps_source) <> 'array' OR jsonb_array_length(v_steps_source) = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '审批流程未配置步骤');
  END IF;

  -- 先完成全部校验并构造新步骤，确认无误后再重建审批步骤（避免校验失败留下半成品）
  FOR v_step IN SELECT value FROM jsonb_array_elements(v_steps_source) LOOP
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
      RETURN jsonb_build_object(
        'success', false,
        'code', 'VALIDATION_ERROR',
        'error', format('审批流程第 %s 个审批步骤缺少审批人', v_idx + 1)
      );
    END IF;

    SELECT u.name INTO v_approver_name
    FROM sys_users u
    WHERE u.id::text = v_approver_id AND u.status = 'active'
    LIMIT 1;
    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'VALIDATION_ERROR',
        'error', format('审批流程第 %s 个审批步骤审批人不存在或已停用 (id=%s)', v_idx + 1, v_approver_id)
      );
    END IF;

    v_new_steps := v_new_steps || jsonb_build_array(jsonb_build_object(
      'step_index', v_idx,
      'approver_id', v_approver_id,
      'approver_name', COALESCE(v_approver_name, '')
    ));
    v_idx := v_idx + 1;
  END LOOP;

  IF v_idx = 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', '审批流程缺少审批步骤，无法重新提交');
  END IF;

  DELETE FROM approval_steps
  WHERE request_id = p_request_id;

  INSERT INTO approval_steps (
    request_id, step_index, approver_id, approver_name, status
  )
  SELECT
    p_request_id,
    (e->>'step_index')::INTEGER,
    e->>'approver_id',
    COALESCE(e->>'approver_name', ''),
    'pending'
  FROM jsonb_array_elements(v_new_steps) AS e;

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

  SELECT COALESCE(
    jsonb_agg(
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
    ),
    '[]'::jsonb
  ) INTO v_steps_json
  FROM approval_steps s
  WHERE s.request_id = p_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'data', jsonb_build_object(
      'request', to_jsonb(v_req),
      'steps', v_steps_json,
      'completed', false,
      'approvalStatus', 'pending',
      'nextStepIndex', v_first.step_index,
      'nextApprover', jsonb_build_object('id', v_first.approver_id, 'name', v_first.approver_name),
      'message', format(
        '已重新提交，等待第 %s 级审批人%s处理',
        v_first.step_index + 1,
        CASE WHEN v_first.approver_name <> '' THEN '（' || v_first.approver_name || '）' ELSE '' END
      )
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resubmit_request(BIGINT, TEXT, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
