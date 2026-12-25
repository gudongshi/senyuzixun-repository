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

async function expandSidebarGroup(page: any, groupKey: string) {
  const toggle = page.getByTestId(`nav-group-toggle-${groupKey}`);
  await toggle.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  if ((await toggle.count()) === 0) return;
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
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

  // ============================================================
  // v20.23.0：审批流分支节点（kind='branch'）
  // ============================================================
  const DEPT_OPTIONS = ['行政部', '人事部', '财务部', '采购部', '工程部', '市场部', '法务部', '其他'];

  function branchFlowOverrides(overrides: Record<string, any> = {}) {
    return {
      form_schema: [
        { key: 'reason', type: 'text', title: '申请事由', required: true },
        { key: 'dept', type: 'select', title: '部门', required: true, options: DEPT_OPTIONS },
      ],
      ...overrides,
    };
  }

  function leafApproval(key: string, name: string, userId = '4') {
    return { key, kind: 'approval', name, approver: { type: 'user', id: userId } };
  }

  test('v20.23.0 分支节点创建：设计器创建 2 分支并保存模板', async ({ page, request }) => {
    await page.context().addCookies([
      { name: 'token', value: signJwt(ADMIN), domain: 'localhost', path: '/' },
    ]);

    let createdId = 0;
    await page.route('**/api/dingtalk/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user: {
            id: ADMIN.id,
            userId: ADMIN.userId,
            user_id: ADMIN.userId,
            name: ADMIN.name,
            role: 'super_admin',
          },
        }),
      })
    );
    await page.route(/\/api\/oa\/approval-flow-defs\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        }),
      })
    );
    await page.route(/\/api\/oa\/approvers/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }],
        }),
      })
    );
    await page.route(/\/api\/oa\/approval-roles$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );
    await page.route(/\/api\/oa\/approval-flow-defs$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      const json = await response.json().catch(() => null);
      if (json?.data?.id) {
        createdId = Number(json.data.id);
        createdFlowIds.add(createdId);
      }
      return route.fulfill({
        status: response.status(),
        contentType: 'application/json',
        body: JSON.stringify(json),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-new').click();
    await page.getByTestId('oa-flow-name').fill(`[E2E] 分支节点UI-${Date.now()}`);
    await page.getByTestId('oa-flow-category').selectOption('行政管理');

    // 加 dept 下拉字段，供分支条件选择
    await page.getByTestId('oa-flow-tab-2').click();
    await page.getByTestId('oa-flow-add-field').click();
    await page.getByRole('button', { name: '下拉单选' }).click();
    await page.getByPlaceholder('例如：报销金额').fill('部门');
    await page.getByPlaceholder('例如：amount').fill('dept');
    await page.getByTestId('oa-field-option-0').fill('行政部');
    await page.getByTestId('oa-field-add-option').click();
    await page.getByTestId('oa-field-option-1').fill('人事部');
    await page.getByTestId('oa-field-save').click();

    // 流程设计：添加分支节点 → 2 个分支各自配条件 + 1 个审批步骤
    await page.getByTestId('oa-flow-tab-3').click();
    await page.getByTestId('oa-flow-add-branch').click();
    await page.getByTestId('oa-branch-node-name').fill('按部门分流');
    await page.getByTestId('oa-branch-name-0').fill('行政部');
    await page.getByTestId('oa-branch-cond-add-0').click();
    await page.getByTestId('oa-branch-cond-field-0-0').selectOption('dept');
    await page.getByTestId('oa-branch-cond-value-0-0').selectOption('行政部');
    await page.getByTestId('oa-branch-add-approval-0').click();
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();
    await expect(page.getByTestId('oa-branch-modal-step-0-0')).toContainText('审批步骤');

    await page.getByTestId('oa-branch-add-branch').click();
    await page.getByTestId('oa-branch-name-1').fill('人事部');
    await page.getByTestId('oa-branch-cond-add-1').click();
    await page.getByTestId('oa-branch-cond-field-1-0').selectOption('dept');
    await page.getByTestId('oa-branch-cond-value-1-0').selectOption('人事部');
    await page.getByTestId('oa-branch-add-approval-1').click();
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();
    await expect(page.getByTestId('oa-branch-modal-step-1-0')).toContainText('审批步骤');
    await page.getByTestId('oa-branch-save').click();

    await expect(page.getByTestId('oa-branch-node-0')).toContainText('按部门分流');
    await expect(page.getByTestId('oa-branch-node-0')).toContainText('2 个分支');
    await page.getByTestId('oa-flow-save').click();

    await expect.poll(() => createdId, { timeout: 10000 }).toBeGreaterThan(0);
    const detailResp = await request.get(`/api/oa/approval-flow-defs/${createdId}`, {
      headers: auth(ADMIN),
    });
    const detailJson = await detailResp.json();
    expect(detailResp.status(), JSON.stringify(detailJson)).toBe(200);
    const branchStep = detailJson.data.steps.find((step: any) => step.kind === 'branch');
    expect(branchStep).toBeTruthy();
    expect(branchStep.name).toBe('按部门分流');
    expect(branchStep.branches).toHaveLength(2);
    expect(branchStep.branches[0]).toMatchObject({ name: '行政部', isDefault: false });
    expect(branchStep.branches[0].conditions).toEqual([{ field: 'dept', op: 'eq', value: '行政部' }]);
    expect(branchStep.branches[0].steps).toHaveLength(1);
    expect(branchStep.branches[0].steps[0].approver).toMatchObject({ type: 'user', id: '4' });
    expect(branchStep.branches[1].conditions).toEqual([{ field: 'dept', op: 'eq', value: '人事部' }]);
    await hardDeleteFlow(request, createdId);
  });

  test('v20.23.0 if-else 分支执行：按部门只执行对应分支', async ({ request }) => {
    const flow = await createFlow(request, branchFlowOverrides({
      steps: [
        {
          key: 'branch_dept',
          kind: 'branch',
          name: '按部门分流',
          branches: [
            {
              key: 'b_admin',
              name: '行政部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
              steps: [leafApproval('admin_step_1', '行政经理审批', '4')],
            },
            {
              key: 'b_hr',
              name: '人事部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '人事部' }],
              steps: [leafApproval('hr_step_1', '人事经理审批', '18')],
            },
          ],
        },
      ],
    }));
    try {
      const adminResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '行政部门申请', dept: '行政部' },
        },
      });
      const adminJson = await adminResp.json();
      expect(adminResp.status(), JSON.stringify(adminJson)).toBe(200);
      expect(adminJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual(['行政经理审批']);
      expect(adminJson.data.steps.map((s: any) => s.approver_id)).toEqual(['4']);
      await request.post(`/api/oa/approval-requests/${adminJson.data.request.id}/cancel`, {
        headers: auth(APPLICANT),
      });

      const hrResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '人事部门申请', dept: '人事部' },
        },
      });
      const hrJson = await hrResp.json();
      expect(hrResp.status(), JSON.stringify(hrJson)).toBe(200);
      expect(hrJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual(['人事经理审批']);
      expect(hrJson.data.steps.map((s: any) => s.approver_id)).toEqual(['18']);
      await request.post(`/api/oa/approval-requests/${hrJson.data.request.id}/cancel`, {
        headers: auth(APPLICANT),
      });
    } finally {
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('v20.23.0 默认分支：条件都不满足时走 isDefault 分支', async ({ request }) => {
    const flow = await createFlow(request, branchFlowOverrides({
      steps: [
        {
          key: 'branch_dept',
          kind: 'branch',
          name: '按部门分流',
          branches: [
            {
              key: 'b_admin',
              name: '行政部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
              steps: [leafApproval('admin_step_1', '行政经理审批', '4')],
            },
            {
              key: 'b_hr',
              name: '人事部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '人事部' }],
              steps: [leafApproval('hr_step_1', '人事经理审批', '18')],
            },
            {
              key: 'b_default',
              name: '其他部门',
              isDefault: true,
              conditions: [],
              steps: [leafApproval('default_step_1', '默认审批', '4')],
            },
          ],
        },
      ],
    }));
    try {
      const resp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '其他部门申请', dept: '其他' },
        },
      });
      const json = await resp.json();
      expect(resp.status(), JSON.stringify(json)).toBe(200);
      expect(json.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual(['默认审批']);
      expect(json.data.steps.map((s: any) => s.approver_id)).toEqual(['4']);
      await request.post(`/api/oa/approval-requests/${json.data.request.id}/cancel`, {
        headers: auth(APPLICANT),
      });
    } finally {
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('v20.23.0 无默认分支且条件不满足：跳过分支节点，无审批步骤返回 400', async ({ request }) => {
    const flow = await createFlow(request, branchFlowOverrides({
      steps: [
        {
          key: 'branch_dept',
          kind: 'branch',
          name: '仅行政部',
          branches: [
            {
              key: 'b_admin',
              name: '行政部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
              steps: [leafApproval('admin_step_1', '行政经理审批', '4')],
            },
          ],
        },
      ],
    }));
    try {
      const resp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '财务部门申请', dept: '财务部' },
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

  test('v20.23.0 分支内部步骤级条件：步骤 2 按条件执行', async ({ request }) => {
    const flow = await createFlow(request, branchFlowOverrides({
      form_schema: [
        { key: 'reason', type: 'text', title: '申请事由', required: true },
        { key: 'dept', type: 'select', title: '部门', required: true, options: DEPT_OPTIONS },
        { key: 'amount', type: 'number', title: '金额', required: true },
      ],
      steps: [
        {
          key: 'branch_dept',
          kind: 'branch',
          name: '按部门分流',
          branches: [
            {
              key: 'b_admin',
              name: '行政部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
              steps: [
                leafApproval('admin_step_1', '行政经理审批', '4'),
                {
                  key: 'admin_step_2',
                  kind: 'approval',
                  name: '财务总监审批',
                  approver: { type: 'user', id: '18' },
                  conditions: [{ field: 'amount', op: 'gt', value: 1000 }],
                },
              ],
            },
          ],
        },
      ],
    }));
    try {
      const lowResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '小额行政申请', dept: '行政部', amount: 500 },
        },
      });
      const lowJson = await lowResp.json();
      expect(lowResp.status(), JSON.stringify(lowJson)).toBe(200);
      expect(lowJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual(['行政经理审批']);
      await request.post(`/api/oa/approval-requests/${lowJson.data.request.id}/cancel`, {
        headers: auth(APPLICANT),
      });

      const highResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '大额行政申请', dept: '行政部', amount: 5000 },
        },
      });
      const highJson = await highResp.json();
      expect(highResp.status(), JSON.stringify(highJson)).toBe(200);
      expect(highJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual([
        '行政经理审批',
        '财务总监审批',
      ]);
      expect(highJson.data.steps.map((s: any) => s.approver_id)).toEqual(['4', '18']);
      await request.post(`/api/oa/approval-requests/${highJson.data.request.id}/cancel`, {
        headers: auth(APPLICANT),
      });
    } finally {
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('v20.23.0 保存校验：分支内部不允许嵌套分支节点 → 400', async ({ request }) => {
    const resp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody(branchFlowOverrides({
        steps: [
          {
            key: 'branch_outer',
            kind: 'branch',
            name: '外层分支',
            branches: [
              {
                key: 'outer_b1',
                name: '分支一',
                isDefault: false,
                conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
                steps: [
                  {
                    key: 'branch_inner',
                    kind: 'branch',
                    name: '嵌套分支',
                    branches: [
                      {
                        key: 'inner_b1',
                        name: '内层分支',
                        isDefault: true,
                        conditions: [],
                        steps: [leafApproval('inner_step_1', '内层审批', '4')],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      })),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toContain('分支内部不允许嵌套分支节点');
  });

  test('v20.23.0 保存校验：多个默认分支 → 400', async ({ request }) => {
    const resp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody(branchFlowOverrides({
        steps: [
          {
            key: 'branch_defaults',
            kind: 'branch',
            name: '默认分支校验',
            branches: [
              {
                key: 'b_default_1',
                name: '默认一',
                isDefault: true,
                conditions: [],
                steps: [leafApproval('default_step_1', '默认审批一', '4')],
              },
              {
                key: 'b_default_2',
                name: '默认二',
                isDefault: true,
                conditions: [],
                steps: [leafApproval('default_step_2', '默认审批二', '18')],
              },
            ],
          },
        ],
      })),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toContain('分支节点最多只能有一个默认分支');
  });

  test('v20.23.0 8 分支场景：不同部门只执行对应分支', async ({ request }) => {
    const branches = DEPT_OPTIONS.map((dept, index) => ({
      key: `b_${index + 1}`,
      name: `${dept}分支`,
      isDefault: false,
      conditions: [{ field: 'dept', op: 'eq', value: dept }],
      steps: [leafApproval(`step_${index + 1}`, `${dept}审批`, index % 2 === 0 ? '4' : '18')],
    }));
    const flow = await createFlow(request, branchFlowOverrides({
      steps: [
        {
          key: 'branch_8',
          kind: 'branch',
          name: '按部门 8 路分流',
          branches,
        },
      ],
    }));
    try {
      for (let index = 0; index < DEPT_OPTIONS.length; index++) {
        const dept = DEPT_OPTIONS[index];
        const resp = await request.post('/api/oa/approval-requests', {
          headers: auth(APPLICANT),
          data: {
            flow_id: flow.id,
            form_data: { reason: `${dept}申请`, dept },
          },
        });
        const json = await resp.json();
        expect(resp.status(), JSON.stringify(json)).toBe(200);
        expect(json.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual([`${dept}审批`]);
        expect(json.data.steps.map((s: any) => s.approver_id)).toEqual([index % 2 === 0 ? '4' : '18']);
        await request.post(`/api/oa/approval-requests/${json.data.request.id}/cancel`, {
          headers: auth(APPLICANT),
        });
      }
    } finally {
      await hardDeleteFlow(request, Number(flow.id));
    }
  });

  test('v20.23.0 退回重提分支切换：修改 dept 后 resolved_steps 切换分支', async ({ request }) => {
    const flow = await createFlow(request, branchFlowOverrides({
      steps: [
        {
          key: 'branch_dept',
          kind: 'branch',
          name: '按部门分流',
          branches: [
            {
              key: 'b_admin',
              name: '行政部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
              steps: [leafApproval('admin_step_1', '行政经理审批', '4')],
            },
            {
              key: 'b_hr',
              name: '人事部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '人事部' }],
              steps: [leafApproval('hr_step_1', '人事经理审批', '18')],
            },
          ],
        },
      ],
    }));
    let requestId: number | null = null;
    try {
      const submitResp = await request.post('/api/oa/approval-requests', {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '初始行政部门', dept: '行政部' },
        },
      });
      const submitJson = await submitResp.json();
      expect(submitResp.status(), JSON.stringify(submitJson)).toBe(200);
      requestId = submitJson.data.request.id as number;
      expect(submitJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual(['行政经理审批']);

      const returnResp = await request.put(`/api/oa/approval-requests/${requestId}/return`, {
        headers: auth(APPROVER_1),
        data: { reason: '需要改为人事部申请' },
      });
      expect(returnResp.status()).toBe(200);

      const resubmitResp = await request.put(`/api/oa/approval-requests/${requestId}/resubmit`, {
        headers: auth(APPLICANT),
        data: {
          flow_id: flow.id,
          form_data: { reason: '已改为人事部申请', dept: '人事部' },
          attachmentIds: [],
        },
      });
      const resubmitJson = await resubmitResp.json();
      expect(resubmitResp.status(), JSON.stringify(resubmitJson)).toBe(200);
      expect(resubmitJson.data.request.payload.resolved_steps.map((s: any) => s.name)).toEqual(['人事经理审批']);
      expect(resubmitJson.data.steps.map((s: any) => s.approver_id)).toEqual(['18']);
      expect(resubmitJson.data.request.current_approver_id).toBe('18');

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

  // ============================================================
  // v20.24.0：条件值类型校验 + 模板复制
  // ============================================================
  test('v20.24.0 保存校验：number 字段条件 value 非数字 → 400', async ({ request }) => {
    const resp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        form_schema: [
          { key: 'reason', type: 'text', title: '申请事由', required: true },
          { key: 'amount', type: 'number', title: '金额', required: true },
          { key: 'request_date', type: 'date', title: '申请日期', required: false },
        ],
        steps: [
          {
            key: 'step_1',
            kind: 'approval',
            name: '财务审批',
            approver: { type: 'user', id: '18' },
            conditions: [{ field: 'amount', op: 'gt', value: 'abc' }],
          },
        ],
      }),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toContain('必须为有效数字');

    // date 字段非法日期同样拒绝
    const dateResp = await request.post('/api/oa/approval-flow-defs', {
      headers: auth(ADMIN),
      data: buildFlowBody({
        form_schema: [
          { key: 'reason', type: 'text', title: '申请事由', required: true },
          { key: 'request_date', type: 'date', title: '申请日期', required: false },
        ],
        steps: [
          {
            key: 'step_1',
            kind: 'approval',
            name: '财务审批',
            approver: { type: 'user', id: '18' },
            conditions: [{ field: 'request_date', op: 'gt', value: '2026-02-30' }],
          },
        ],
      }),
    });
    const dateJson = await dateResp.json();
    expect(dateResp.status(), JSON.stringify(dateJson)).toBe(400);
    expect(dateJson.success).toBe(false);
    expect(dateJson.error).toContain('必须为 YYYY-MM-DD');
  });

  test('v20.24.0 模板复制：列表复制按钮预填并保存副本', async ({ page, request }) => {
    const original = await createFlow(request, branchFlowOverrides({
      description: '复制源模板',
      steps: [
        {
          key: 'branch_copy',
          kind: 'branch',
          name: '按部门分流',
          branches: [
            {
              key: 'b_admin',
              name: '行政部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
              steps: [leafApproval('admin_step_1', '行政经理审批', '4')],
            },
            {
              key: 'b_hr',
              name: '人事部',
              isDefault: false,
              conditions: [{ field: 'dept', op: 'eq', value: '人事部' }],
              steps: [leafApproval('hr_step_1', '人事经理审批', '18')],
            },
          ],
        },
      ],
    }));
    const originalDetailResp = await request.get(`/api/oa/approval-flow-defs/${original.id}`, {
      headers: auth(ADMIN),
    });
    const originalDetailJson = await originalDetailResp.json();
    expect(originalDetailResp.status(), JSON.stringify(originalDetailJson)).toBe(200);
    const originalDetail = originalDetailJson.data;

    let copiedId = 0;
    try {
      await page.context().addCookies([
        { name: 'token', value: signJwt(ADMIN), domain: 'localhost', path: '/' },
      ]);
      await page.route('**/api/dingtalk/me', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            user: {
              id: ADMIN.id,
              userId: ADMIN.userId,
              user_id: ADMIN.userId,
              name: ADMIN.name,
              role: 'super_admin',
            },
          }),
        })
      );

      await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('text=工作台首页', { timeout: 15000 });
      await expandSidebarGroup(page, 'system');
      await page.click('text=⚙️ 审批流设计');

      const originalRow = page.getByTestId(`oa-flow-row-${original.id}`);
      await expect(originalRow).toBeVisible({ timeout: 10000 });
      await page.getByTestId(`oa-flow-duplicate-${original.id}`).click();

      // 预填原模板内容
      await expect(page.getByTestId('oa-flow-name')).toHaveValue(`${original.name}（副本）`);
      await expect(page.getByTestId('oa-flow-category')).toHaveValue(originalDetail.category);
      await expect(page.getByPlaceholder('可选，说明该审批流的适用场景')).toHaveValue('复制源模板');
      await page.getByTestId('oa-flow-tab-2').click();
      await expect(page.getByTestId('oa-field-row-dept')).toBeVisible();
      await page.getByTestId('oa-flow-tab-3').click();
      await expect(page.getByTestId('oa-branch-node-0')).toContainText('按部门分流');

      // 改名保存
      await page.getByTestId('oa-flow-tab-1').click();
      const copyName = `[E2E] 复制副本-${Date.now()}`;
      await page.getByTestId('oa-flow-name').fill(copyName);
      const postResponsePromise = page.waitForResponse(
        (resp) => resp.url().endsWith('/api/oa/approval-flow-defs') && resp.request().method() === 'POST',
      );
      await page.getByTestId('oa-flow-save').click();
      const postResponse = await postResponsePromise;
      const postJson = await postResponse.json();
      expect(postResponse.status(), JSON.stringify(postJson)).toBe(200);
      copiedId = Number(postJson.data.id);
      createdFlowIds.add(copiedId);

      // 列表出现副本
      await expect(page.getByTestId(`oa-flow-row-${copiedId}`)).toContainText(copyName, { timeout: 10000 });

      // 副本与原模板 steps 一致（key 一致）
      const copyDetailResp = await request.get(`/api/oa/approval-flow-defs/${copiedId}`, {
        headers: auth(ADMIN),
      });
      const copyDetailJson = await copyDetailResp.json();
      expect(copyDetailResp.status(), JSON.stringify(copyDetailJson)).toBe(200);
      expect(copyDetailJson.data.name).toBe(copyName);
      expect(copyDetailJson.data.steps).toEqual(originalDetail.steps);
      expect(copyDetailJson.data.form_schema).toEqual(originalDetail.form_schema);
    } finally {
      if (copiedId) await hardDeleteFlow(request, copiedId);
      await hardDeleteFlow(request, Number(original.id));
    }
  });

  // ============================================================
  // v20.31.8：表单设计 Tab 实时预览（电脑端/手机端切换 + 只读）
  // ============================================================
  test('v20.31.8 表单设计实时预览：colSpan 布局 / 手机端单列 / 明细表格 / 删除同步', async ({ page }) => {
    await page.context().addCookies([
      { name: 'token', value: signJwt(ADMIN), domain: 'localhost', path: '/' },
    ]);
    await page.route('**/api/dingtalk/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user: {
            id: ADMIN.id,
            userId: ADMIN.userId,
            user_id: ADMIN.userId,
            name: ADMIN.name,
            role: 'super_admin',
          },
        }),
      })
    );
    await page.route(/\/api\/oa\/approval-flow-defs\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        }),
      })
    );
    await page.route(/\/api\/oa\/approvers/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }] }),
      })
    );
    await page.route(/\/api\/oa\/approval-roles$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-new').click();
    await page.getByTestId('oa-flow-tab-2').click();

    // 1) 预览面板可见，初始为空
    const previewPanel = page.getByTestId('oa-form-preview-panel');
    await expect(previewPanel).toBeVisible();
    await expect(page.getByTestId('oa-form-preview-mode-desktop')).toBeVisible();
    await expect(page.getByTestId('oa-form-preview-mode-mobile')).toBeVisible();
    await expect(page.getByTestId('oa-form-preview-empty')).toBeVisible();

    // 2) 添加 text 字段 colSpan=3 → 预览占 3 列（只读）
    await page.getByTestId('oa-flow-add-field').click();
    await page.getByRole('button', { name: '单行文本' }).click();
    await page.getByPlaceholder('例如：报销金额').fill('项目名称');
    await page.getByPlaceholder('例如：amount').fill('project_name');
    await page.getByTestId('oa-field-colspan').selectOption('3');
    await page.getByPlaceholder('选填').fill('请输入项目名称');
    await page.getByTestId('oa-field-save').click();

    const textPreview = page.getByTestId('oa-form-preview-field-project_name');
    await expect(textPreview).toBeVisible();
    await expect(textPreview).toHaveAttribute('data-col-span', '3');
    expect(await textPreview.evaluate((el) => (el as HTMLElement).style.gridColumn)).toContain('span 3');
    await expect(textPreview.locator('input')).toBeDisabled();
    await expect(textPreview.locator('input')).toHaveAttribute('placeholder', '请输入项目名称');
    await page.screenshot({ path: 'test-results/mcp-v20.31.8/e2e-preview-desktop.png' });

    // 3) 切换手机端 → 预览变单列（colSpan 强制 6）
    await page.getByTestId('oa-form-preview-mode-mobile').click();
    await expect(previewPanel).toHaveAttribute('data-device', 'mobile');
    await expect(textPreview).toHaveAttribute('data-col-span', '6');
    expect(await textPreview.evaluate((el) => (el as HTMLElement).style.gridColumn)).toContain('span 6');
    await page.screenshot({ path: 'test-results/mcp-v20.31.8/e2e-preview-mobile.png' });
    await page.getByTestId('oa-form-preview-mode-desktop').click();
    await expect(textPreview).toHaveAttribute('data-col-span', '3');

    // 4) 添加 table 字段 → 预览出现表头 + 一行空行 + 添加一行按钮（只读）
    await page.getByTestId('oa-flow-add-field').click();
    await page.getByRole('button', { name: '明细表格' }).click();
    await page.getByPlaceholder('例如：报销金额').fill('费用明细');
    await page.getByPlaceholder('例如：amount').fill('items');
    await page.getByTestId('oa-table-col-title-0').fill('项目');
    await page.getByTestId('oa-field-save').click();

    const tablePreview = page.getByTestId('oa-form-preview-table-items');
    await expect(page.getByTestId('oa-form-preview-field-items')).toBeVisible();
    await expect(tablePreview).toBeVisible();
    await expect(tablePreview.locator('thead')).toContainText('项目');
    await expect(tablePreview.locator('tbody tr')).toHaveCount(1);
    const addRowBtn = tablePreview.getByRole('button', { name: /添加一行/ });
    await expect(addRowBtn).toBeVisible();
    await expect(addRowBtn).toBeDisabled();
    await page.screenshot({ path: 'test-results/mcp-v20.31.8/e2e-preview-table.png' });

    // 5) 删除字段 → 预览同步消失
    await page.getByTestId('oa-field-row-project_name').getByTitle('删除').click();
    await expect(page.getByTestId('oa-form-preview-field-project_name')).toHaveCount(0);
    await expect(page.getByTestId('oa-form-preview-field-items')).toBeVisible();
    await page.screenshot({ path: 'test-results/mcp-v20.31.8/e2e-preview-after-delete.png' });

    console.log('✅ 审批流表单设计实时预览 E2E 通过');
  });
});
