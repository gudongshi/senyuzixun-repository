// ============================================================
// v20.17.0 审批流模板设计器 Phase A E2E 测试
//
// 前置条件：
//   1. 执行 docs/sql/approval-engine-v20.16.0.sql
//   2. 执行 docs/sql/approval-flow-designer-v20.17.0.sql
// 测试用户：李轶男(id=84) 发起；张新(id=4) 一级审批；赵莘(id=18) 管理员/二级审批；
//          赵莘（企业）(id=19) 抄送。
// ============================================================

import { test, expect, request as playwrightRequest } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

type TestUser = {
  id: number;
  userId: string;
  name: string;
  role?: string;
};

const ADMIN: TestUser = { id: 18, userId: 'RWATGRZfsEJGwSILSZyXvwiEiE', name: '赵莘', role: 'super_admin' };
const APPLICANT: TestUser = { id: 84, userId: 'e2e-applicant-84', name: '李轶男', role: 'user' };
const APPROVER_1: TestUser = { id: 4, userId: 'q75S9MBpYP58GY8OkNaCIQiEiE', name: '张新', role: 'user' };

function getJwtSecret(): string {
  const envPath = path.resolve(process.cwd(), 'server', '.env');
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*JWT_SECRET\s*=\s*(.*?)\s*$/);
    if (match) {
      const value = match[1].trim().replace(/^['"]|['"]$/g, '');
      if (value) return value;
    }
  }
  throw new Error('未在 server/.env 中找到 JWT_SECRET');
}

function base64url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function signJwt(user: TestUser): string {
  const secret = getJwtSecret();
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    id: user.id,
    userId: user.userId,
    user_id: user.userId,
    openId: user.userId,
    name: user.name,
    role: user.role || 'user',
    status: 'active',
    loginTime: Date.now(),
    iat: now,
    exp: now + 3600,
  }));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

function auth(user: TestUser) {
  return { Authorization: `Bearer ${signJwt(user)}` };
}

let engineReady = false;

// v20.17.1：记录测试创建的模板 ID，afterAll 兜底真删除，避免遗留停用测试模板
const createdFlowIds = new Set<number>();

async function hardDeleteFlow(request: any, flowId: number) {
  const resp = await request.delete(`/api/oa/approval-flow-defs/${flowId}?hard=true`, {
    headers: auth(ADMIN),
  });
  if (resp.status() === 200 || resp.status() === 404) {
    createdFlowIds.delete(flowId);
  }
  return resp;
}

test.afterAll(async () => {
  if (createdFlowIds.size === 0) return;
  const ctx = await playwrightRequest.newContext({ baseURL: 'http://localhost:5173' });
  try {
    for (const flowId of [...createdFlowIds]) {
      await ctx
        .delete(`/api/oa/approval-flow-defs/${flowId}?hard=true`, { headers: auth(ADMIN) })
        .catch(() => {});
    }
    createdFlowIds.clear();
  } finally {
    await ctx.dispose();
  }
});

test.beforeAll(async ({ request }) => {
  try {
    const resp = await request.get('/api/oa/approval-flow-defs?page=1&limit=1', {
      headers: auth(ADMIN),
    });
    if (resp.status() !== 200) {
      engineReady = false;
      return;
    }
    const json = await resp.json().catch(() => null);
    engineReady = !!json?.success;
  } catch {
    engineReady = false;
  }
});

test.beforeEach(() => {
  test.skip(
    !engineReady,
    '审批流设计器迁移未执行：请先执行 docs/sql/approval-engine-v20.16.0.sql 与 docs/sql/approval-flow-designer-v20.17.0.sql',
  );
});

function buildFlowBody(overrides: Record<string, any> = {}) {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  return {
    name: `[E2E] 设计器模板-${suffix}`,
    description: 'E2E 模板设计器测试',
    category: '其他',
    business_type: `custom_e2e${suffix}`,
    is_active: true,
    form_schema: [
      { key: 'reason', type: 'text', title: '报销事由', required: true, placeholder: '请填写事由' },
      { key: 'amount', type: 'number', title: '报销金额', required: true },
      { key: 'category', type: 'select', title: '费用类别', required: true, options: ['差旅', '餐饮', '办公用品'] },
      { key: 'invoice_date', type: 'date', title: '发票日期', required: false },
    ],
    steps: [
      { key: 'dept_lead', kind: 'approval', name: '部门负责人审批', approver: { type: 'user', id: '4' } },
      { key: 'admin', kind: 'approval', name: '管理员审批', approver: { type: 'user', id: '18' } },
      { key: 'cc_final', kind: 'cc', name: '抄送存档', approver: { type: 'user', id: '19' } },
    ],
    conditions: [],
    ...overrides,
  };
}

async function createFlow(request: any, overrides: Record<string, any> = {}) {
  const resp = await request.post('/api/oa/approval-flow-defs', {
    headers: auth(ADMIN),
    data: buildFlowBody(overrides),
  });
  const json = await resp.json();
  expect(resp.status(), JSON.stringify(json)).toBe(200);
  expect(json.success).toBe(true);
  expect(json.data?.id).toBeTruthy();
  createdFlowIds.add(Number(json.data.id));
  return json.data;
}

test.describe('审批流模板设计器 Phase A', () => {
  test('新建模板 → 发起（select/date 字段）→ 多级审批 → 通过 + 抄送', async ({ request }) => {
    const flowBody = buildFlowBody();
    const createResp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: flowBody,
    });
    const createJson = await createResp.json();
    expect(createResp.status(), JSON.stringify(createJson)).toBe(200);
    const flowId = createJson.data.id as number;
    createdFlowIds.add(Number(flowId));
    expect(createJson.data.form_schema_count).toBe(4);
    expect(createJson.data.approval_steps_count).toBe(2);
    expect(createJson.data.cc_steps_count).toBe(1);

    // 详情：审批人姓名已由 sys_users 联表补齐
    const detailResp = await request.get(`/api/oa/approval-flow-defs/${flowId}`, {
      headers: auth(ADMIN),
    });
    const detailJson = await detailResp.json();
    expect(detailResp.status()).toBe(200);
    expect(detailJson.data.steps.map((s: any) => s.approver_name)).toEqual(['张新', '赵莘', '赵莘（企业）']);
    expect(detailJson.data.form_schema[2].options).toEqual(['差旅', '餐饮', '办公用品']);

    // 发起审批：表单值含 number / select / date
    const launchResp = await request.post('/api/oa/approval-requests', {
      headers: auth(APPLICANT),
      data: {
        flow_id: flowId,
        form_data: {
          reason: '上海出差差旅报销',
          amount: 1280.5,
          category: '差旅',
          invoice_date: '2026-12-15',
        },
      },
    });
    const launchJson = await launchResp.json();
    expect(launchResp.status(), JSON.stringify(launchJson)).toBe(200);
    expect(launchJson.success).toBe(true);
    const requestId = launchJson.data.request.id as number;
    expect(launchJson.data.request.payload.title).toBe('上海出差差旅报销');
    expect(launchJson.data.request.payload.form_data).toMatchObject({
      reason: '上海出差差旅报销',
      amount: 1280.5,
      category: '差旅',
      invoice_date: '2026-12-15',
    });
    expect(launchJson.data.request.business_type).toBe(flowBody.business_type);

    // 一级审批
    const r1 = await request.put(`/api/oa/approval-requests/${requestId}/approve`, {
      headers: auth(APPROVER_1),
      data: { comment: '同意' },
    });
    expect(r1.status()).toBe(200);
    const j1 = await r1.json();
    expect(j1.data.approvalStatus).toBe('pending');
    expect(j1.data.request.current_approver_id).toBe('18');

    // 二级审批（最终通过触发抄送）
    const r2 = await request.put(`/api/oa/approval-requests/${requestId}/approve`, {
      headers: auth(ADMIN),
      data: { comment: '同意报销' },
    });
    const j2 = await r2.json();
    expect(r2.status(), JSON.stringify(j2)).toBe(200);
    expect(j2.data.approvalStatus).toBe('approved');
    expect(j2.data.ccUserIds).toContain('19');

    // 清理：v20.17.1 真删除测试模板（无 pending 在途，物理删除并保留历史实例）
    const delResp = await hardDeleteFlow(request, flowId);
    expect(delResp.status()).toBe(200);
  });

  test('动态表单必填校验：缺少字段返回 400 并列出 missingFields', async ({ request }) => {
    const flow = await createFlow(request);
    try {
      const missingResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { category: '差旅' },
        },
      });
      const missingJson = await missingResp.json();
      expect(missingResp.status()).toBe(400);
      expect(missingJson.success).toBe(false);
      expect(missingJson.error).toContain('缺少必填字段');
      expect(missingJson.missingFields.map((f: any) => f.key).sort()).toEqual(['amount', 'reason']);

      // 补齐必填项后可正常发起
      const okResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          title: '备用标题',
          form_data: {
            reason: '购买办公用品',
            amount: 99,
            category: '办公用品',
            invoice_date: '2026-12-20',
          },
        },
      });
      const okJson = await okResp.json();
      expect(okResp.status(), JSON.stringify(okJson)).toBe(200);
      const requestId = okJson.data.request.id;

      // 详情中 form_data 使用 form_schema.title 展示（接口保留 schema 快照）
      const detailResp = await request.get(`/api/oa/approval-requests/${requestId}`, {
        headers: auth(APPLICANT),
      });
      const detailJson = await detailResp.json();
      expect(detailJson.data.request.payload.form_schema.find((f: any) => f.key === 'category').title).toBe('费用类别');
      expect(detailJson.data.request.payload.form_data.category).toBe('办公用品');
      expect(detailJson.data.request.payload.form_data.invoice_date).toBe('2026-12-20');

      // 撤回并清理模板
      await request.post(`/api/oa/approval-requests/${requestId}/cancel`, { headers: auth(APPLICANT) });
    } finally {
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('模板校验 / 权限 / 启用停用 / pending 在途禁止删除', async ({ request }) => {
    // 1) 非法字段 key + select 无 options → 400
    const invalidSchemaResp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        form_schema: [
          { key: 'Bad-Key', type: 'text', title: '非法 key', required: true },
          { key: 'category', type: 'select', title: '类别', required: true, options: [] },
        ],
      }),
    });
    expect(invalidSchemaResp.status()).toBe(400);

    // 2) 仅抄送步骤（无 approval）→ 400
    const noApprovalResp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        steps: [
          { key: 'cc_only', kind: 'cc', name: '仅抄送', approver: { type: 'user', id: '19' } },
        ],
      }),
    });
    expect(noApprovalResp.status()).toBe(400);

    // 3) 审批人不存在 → 400
    const badApproverResp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        steps: [
          { key: 'bad', kind: 'approval', name: '不存在审批人', approver: { type: 'user', id: '99999999' } },
        ],
      }),
    });
    expect(badApproverResp.status()).toBe(400);

    // 4) 非 super_admin 不可创建模板 → 403
    const forbiddenResp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(APPLICANT),
      data: buildFlowBody(),
    });
    expect(forbiddenResp.status()).toBe(403);

    // 5) 正常创建 → 启用/停用 → 挂起在途禁止删除 → 撤回后可删除
    const flow = await createFlow(request);
    const toggleOff = await request.post(`/api/oa/approval-flow-defs/${flow.id}/toggle`, {
      headers: auth(ADMIN),
    });
    const toggleOffJson = await toggleOff.json();
    expect(toggleOff.status()).toBe(200);
    expect(toggleOffJson.data.is_active).toBe(false);

    const toggleOn = await request.post(`/api/oa/approval-flow-defs/${flow.id}/toggle`, {
      headers: auth(ADMIN),
    });
    const toggleOnJson = await toggleOn.json();
    expect(toggleOn.status()).toBe(200);
    expect(toggleOnJson.data.is_active).toBe(true);

    const launchResp = await request.post('/api/oa/approval-requests', {
      headers: auth(APPLICANT),
      data: {
        flow_id: flow.id,
        form_data: { reason: '挂起测试', amount: 1, category: '餐饮', invoice_date: '2026-12-15' },
      },
    });
    const launchJson = await launchResp.json();
    expect(launchResp.status(), JSON.stringify(launchJson)).toBe(200);
    const requestId = launchJson.data.request.id;

    const deleteBlocked = await request.delete(`/api/oa/approval-flow-defs/${flow.id}?hard=true`, {
      headers: auth(ADMIN),
    });
    expect(deleteBlocked.status()).toBe(409);

    const cancelResp = await request.post(`/api/oa/approval-requests/${requestId}/cancel`, {
      headers: auth(APPLICANT),
    });
    expect(cancelResp.status()).toBe(200);

    const deleteOk = await hardDeleteFlow(request, Number(flow.id));
    expect(deleteOk.status()).toBe(200);
  });

  // ============================================================
  // v20.22.0 Phase B-3：步骤级条件分支
  // ============================================================
  test('v20.22.0 条件过滤：amount > 50000 才加入步骤 2', async ({ request }) => {
    const flow = await createFlow(request, {
      form_schema: [
        { key: 'reason', type: 'text', title: '报销事由', required: true },
        { key: 'amount', type: 'number', title: '报销金额', required: true },
      ],
      steps: [
        { key: 'step_1', kind: 'approval', name: '部门负责人审批', approver: { type: 'user', id: '4' } },
        {
          key: 'step_2',
          kind: 'approval',
          name: '财务总监审批',
          approver: { type: 'user', id: '18' },
          conditions: [{ field: 'amount', op: 'gt', value: 50000 }],
        },
      ],
    });
    try {
      // 模板详情保留步骤条件
      const detailResp = await request.get(`/api/oa/approval-flow-defs/${flow.id}`, {
        headers: auth(ADMIN),
      });
      const detailJson = await detailResp.json();
      expect(detailResp.status(), JSON.stringify(detailJson)).toBe(200);
      expect(detailJson.data.steps[1].conditions).toEqual([
        { field: 'amount', op: 'gt', value: 50000 },
      ]);

      // amount=10000：条件不满足，只有步骤 1
      const lowResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '小额报销', amount: 10000 },
        },
      });
      const lowJson = await lowResp.json();
      expect(lowResp.status(), JSON.stringify(lowJson)).toBe(200);
      expect(lowJson.data.request.payload.resolved_steps).toHaveLength(1);
      expect(lowJson.data.request.payload.resolved_steps[0].name).toBe('部门负责人审批');
      expect(lowJson.data.steps).toHaveLength(1);
      expect(lowJson.data.steps[0].approver_id).toBe('4');
      expect(lowJson.data.request.current_approver_id).toBe('4');
      await request.post(`/api/oa/approval-requests/${lowJson.data.request.id}/cancel`, {
        headers: auth(APPLICANT),
      });

      // amount=60000：条件满足，步骤 1 + 步骤 2
      const highResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '大额报销', amount: 60000 },
        },
      });
      const highJson = await highResp.json();
      expect(highResp.status(), JSON.stringify(highJson)).toBe(200);
      expect(highJson.data.request.payload.resolved_steps).toHaveLength(2);
      expect(highJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual([
        '部门负责人审批',
        '财务总监审批',
      ]);
      expect(highJson.data.steps).toHaveLength(2);
      expect(highJson.data.steps.map((s: any) => s.approver_id)).toEqual(['4', '18']);
      expect(highJson.data.request.current_approver_id).toBe('4');
      await request.post(`/api/oa/approval-requests/${highJson.data.request.id}/cancel`, {
        headers: auth(APPLICANT),
      });
    } finally {
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('v20.22.0 条件不满足全部跳过返回 400', async ({ request }) => {
    const flow = await createFlow(request, {
      form_schema: [
        { key: 'amount', type: 'number', title: '报销金额', required: true },
      ],
      steps: [
        {
          key: 'step_1',
          kind: 'approval',
          name: '财务总监审批',
          approver: { type: 'user', id: '18' },
          conditions: [{ field: 'amount', op: 'gt', value: 100000 }],
        },
      ],
    });
    try {
      const resp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { amount: 10000 },
        },
      });
      const json = await resp.json();
      expect(resp.status(), JSON.stringify(json)).toBe(400);
      expect(json.success).toBe(false);
      expect(json.error).toContain('所有审批步骤条件不满足，无法发起');
    } finally {
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('v20.22.0 退回重提按新 form_data 重算条件', async ({ request }) => {
    const flow = await createFlow(request, {
      form_schema: [
        { key: 'reason', type: 'text', title: '报销事由', required: true },
        { key: 'amount', type: 'number', title: '报销金额', required: true },
      ],
      steps: [
        { key: 'step_1', kind: 'approval', name: '部门负责人审批', approver: { type: 'user', id: '4' } },
        {
          key: 'step_2',
          kind: 'approval',
          name: '财务总监审批',
          approver: { type: 'user', id: '18' },
          conditions: [{ field: 'amount', op: 'gt', value: 50000 }],
        },
      ],
    });
    let requestId: number | null = null;
    try {
      // 发起 amount=10000：步骤 2 被跳过
      const submitResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '初始小额', amount: 10000 },
        },
      });
      const submitJson = await submitResp.json();
      expect(submitResp.status(), JSON.stringify(submitJson)).toBe(200);
      requestId = submitJson.data.request.id as number;
      expect(submitJson.data.request.payload.resolved_steps).toHaveLength(1);
      expect(submitJson.data.steps).toHaveLength(1);

      // 审批人 4 退回
      const returnResp = await request.put(`/api/oa/approval-requests/${requestId}/return`, {
        headers: auth(APPROVER_1),
        data: { reason: '金额调整后可重新提交' },
      });
      expect(returnResp.status()).toBe(200);

      // 重提修改 amount=60000：条件重新评估，步骤 2 进入审批链
      const resubmitResp = await request.put(`/api/oa/approval-requests/${requestId}/resubmit`, {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '已调整为超额', amount: 60000 },
          attachmentIds: [],
        },
      });
      const resubmitJson = await resubmitResp.json();
      expect(resubmitResp.status(), JSON.stringify(resubmitJson)).toBe(200);
      expect(resubmitJson.data.request.payload.form_data.amount).toBe(60000);
      expect(resubmitJson.data.request.payload.resolved_steps).toHaveLength(2);
      expect(resubmitJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual([
        '部门负责人审批',
        '财务总监审批',
      ]);
      expect(resubmitJson.data.steps).toHaveLength(2);
      expect(resubmitJson.data.steps.map((s: any) => s.approver_id)).toEqual(['4', '18']);
      expect(resubmitJson.data.request.current_approver_id).toBe('4');

      await request.post(`/api/oa/approval-requests/${requestId}/cancel`, {
        headers: auth(APPLICANT),
      });
    } finally {
      if (requestId) {
        try {
          const detail = await request.get(`/api/oa/approval-requests/${requestId}`, { headers: auth(APPLICANT) });
          const d = await detail.json();
          if (d?.data?.request?.status === 'pending') {
            await request.post(`/api/oa/approval-requests/${requestId}/cancel`, { headers: auth(APPLICANT) });
          }
        } catch { /* ignore cleanup */ }
      }
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('v20.22.0 保存校验：条件 field 不存在于 form_schema → 400', async ({ request }) => {
    const resp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        steps: [
          {
            key: 'step_1',
            kind: 'approval',
            name: '部门负责人审批',
            approver: { type: 'user', id: '4' },
            conditions: [{ field: 'not_exists', op: 'eq', value: 'x' }],
          },
        ],
      }),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toContain('不存在于 form_schema');
  });

  test('v20.22.0 保存校验：条件 op 不在白名单 → 400', async ({ request }) => {
    const resp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        steps: [
          {
            key: 'step_1',
            kind: 'approval',
            name: '部门负责人审批',
            approver: { type: 'user', id: '4' },
            conditions: [{ field: 'amount', op: 'contains', value: 100 }],
          },
        ],
      }),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toContain('白名单');
  });

  test('v20.22.0 保存校验：text 类型字段使用 gt → 400', async ({ request }) => {
    const resp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        steps: [
          {
            key: 'step_1',
            kind: 'approval',
            name: '部门负责人审批',
            approver: { type: 'user', id: '4' },
            conditions: [{ field: 'reason', op: 'gt', value: 5 }],
          },
        ],
      }),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toContain('不支持运算符');
  });
});
