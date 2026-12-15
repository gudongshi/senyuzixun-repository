// ============================================================
// v20.16.0 通用审批流引擎 Phase 1 E2E 测试
//
// 前置条件：在 Supabase SQL Editor 执行 docs/sql/approval-engine-v20.16.0.sql
// 测试用户：李轶男(id=84) 发起；张新(id=4) 一级审批；赵莘(id=18) 二级审批；
//          赵莘（企业）(id=19) 抄送。
// ============================================================

import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

type TestUser = {
  id: number;
  userId: string;
  name: string;
  role?: string;
};

const APPLICANT: TestUser = { id: 84, userId: 'e2e-applicant-84', name: '李轶男', role: 'user' };
const APPROVER_1: TestUser = { id: 4, userId: 'q75S9MBpYP58GY8OkNaCIQiEiE', name: '张新', role: 'user' };
const APPROVER_2: TestUser = { id: 18, userId: 'RWATGRZfsEJGwSILSZyXvwiEiE', name: '赵莘', role: 'super_admin' };
const CC_USER: TestUser = { id: 19, userId: '472YwAzmhIbn6MhcXZ5gDAiEiE', name: '赵莘（企业）', role: 'super_admin' };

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

test.beforeAll(async ({ request }) => {
  try {
    const flowsResp = await request.get('/api/oa/approval-flows?business_type=reimbursement', {
      headers: auth(APPLICANT),
    });
    const cancelProbe = await request.post('/api/oa/approval-requests/999999999/cancel', {
      headers: auth(APPLICANT),
    });
    engineReady = flowsResp.status() === 200 && cancelProbe.status() !== 503;
  } catch {
    engineReady = false;
  }
});

test.beforeEach(() => {
  test.skip(
    !engineReady,
    '审批引擎数据库未初始化：请先在 Supabase SQL Editor 执行 docs/sql/approval-engine-v20.16.0.sql',
  );
});

async function createApproval(request: any, title: string, type = '报销') {
  const resp = await request.post('/api/oa/approval-requests', {
    headers: auth(APPLICANT),
    data: { title, type, content: 'E2E 审批测试内容' },
  });
  const json = await resp.json();
  expect(resp.status(), JSON.stringify(json)).toBe(200);
  expect(json.success).toBe(true);
  expect(json.data?.request?.status).toBe('pending');
  expect(json.data?.steps?.length).toBeGreaterThanOrEqual(2);
  return json.data.request.id as number;
}

async function action(request: any, user: TestUser, id: number, act: 'approve' | 'reject' | 'return', data: any = {}) {
  return request.put(`/api/oa/approval-requests/${id}/${act}`, {
    headers: auth(user),
    data,
  });
}

test.describe('通用审批流引擎 Phase 1', () => {
  test('发起 → 多级通过 → 最终通过触发抄送', async ({ request }) => {
    const title = `[E2E] 多级通过-抄送-${Date.now()}`;
    const id = await createApproval(request, title, '报销');

    // 发起后默认停在第一级审批人（id=4 张新）
    const detail0 = await request.get(`/api/oa/approval-requests/${id}`, { headers: auth(APPLICANT) });
    const detail0Json = await detail0.json();
    expect(detail0.status()).toBe(200);
    expect(detail0Json.data.request.current_approver_id).toBe('4');
    expect(detail0Json.data.request.currentApproverName).toBe('张新');
    expect(detail0Json.data.cc).toEqual([]);

    // 一级通过
    const r1 = await action(request, APPROVER_1, id, 'approve', { comment: '一级通过' });
    const j1 = await r1.json();
    expect(r1.status(), JSON.stringify(j1)).toBe(200);
    expect(j1.data.completed).toBe(false);
    expect(j1.data.approvalStatus).toBe('pending');
    expect(j1.data.request.current_approver_id).toBe('18');

    // 二级通过 → 最终通过并触发抄送
    const r2 = await action(request, APPROVER_2, id, 'approve', { comment: '二级通过' });
    const j2 = await r2.json();
    expect(r2.status(), JSON.stringify(j2)).toBe(200);
    expect(j2.data.completed).toBe(true);
    expect(j2.data.approvalStatus).toBe('approved');
    expect(j2.data.ccUserIds).toContain('19');

    // 详情确认步骤与抄送落库
    const detail1 = await request.get(`/api/oa/approval-requests/${id}`, { headers: auth(APPLICANT) });
    const d1 = await detail1.json();
    expect(d1.data.request.status).toBe('approved');
    expect(d1.data.steps.map((s: any) => s.status)).toEqual(['approved', 'approved']);
    expect(d1.data.cc.length).toBe(1);
    expect(d1.data.cc[0].cc_user_id).toBe('19');

    // 抄送人列表可见 + 标记已读
    const ccListResp = await request.get('/api/oa/approval-requests?tab=cc&page=1&limit=50', {
      headers: auth(CC_USER),
    });
    const ccListJson = await ccListResp.json();
    expect(ccListResp.status()).toBe(200);
    const ccItem = ccListJson.data.find((item: any) => item.id === id);
    expect(ccItem).toBeTruthy();
    expect(ccItem.ccId).toBeTruthy();
    expect(ccItem.ccReadAt).toBeNull();

    const readResp = await request.post(`/api/oa/approval-requests/${id}/cc/${ccItem.ccId}/read`, {
      headers: auth(CC_USER),
    });
    const readJson = await readResp.json();
    expect(readResp.status(), JSON.stringify(readJson)).toBe(200);
    expect(readJson.success).toBe(true);
    expect(readJson.data.read_at).toBeTruthy();
  });

  test('发起 → 驳回（必须填写原因）', async ({ request }) => {
    const id = await createApproval(request, `[E2E] 驳回-${Date.now()}`, '合同');

    const noReason = await action(request, APPROVER_1, id, 'reject', {});
    expect(noReason.status()).toBe(400);

    const r = await action(request, APPROVER_1, id, 'reject', { reason: '材料不完整' });
    const j = await r.json();
    expect(r.status(), JSON.stringify(j)).toBe(200);
    expect(j.data.approvalStatus).toBe('rejected');
    expect(j.data.request.reject_reason).toBe('材料不完整');

    const detail = await request.get(`/api/oa/approval-requests/${id}`, { headers: auth(APPLICANT) });
    const d = await detail.json();
    expect(d.data.request.status).toBe('rejected');
    expect(d.data.steps[0].status).toBe('rejected');
    expect(d.data.steps[1].status).toBe('cancelled');
  });

  test('发起 → 退回 → 修改重提 → 多级通过', async ({ request }) => {
    const id = await createApproval(request, `[E2E] 退回重提-${Date.now()}`, '用印');

    // 退回修改
    const rReturn = await action(request, APPROVER_1, id, 'return', { reason: '请补充说明' });
    const jReturn = await rReturn.json();
    expect(rReturn.status(), JSON.stringify(jReturn)).toBe(200);
    expect(jReturn.data.approvalStatus).toBe('returned');

    // 非发起人不能重提
    const forbidden = await request.put(`/api/oa/approval-requests/${id}/resubmit`, {
      headers: auth(APPROVER_1),
      data: { title: '越权重提', content: 'x' },
    });
    expect(forbidden.status()).toBe(403);

    // 发起人修改后重提
    const resubmitResp = await request.put(`/api/oa/approval-requests/${id}/resubmit`, {
      headers: auth(APPLICANT),
      data: { title: `[E2E] 退回重提-已修改-${Date.now()}`, content: '已补充完整说明' },
    });
    const resubmitJson = await resubmitResp.json();
    expect(resubmitResp.status(), JSON.stringify(resubmitJson)).toBe(200);
    expect(resubmitJson.data.approvalStatus).toBe('pending');
    expect(resubmitJson.data.request.payload.content).toBe('已补充完整说明');

    // 重提后审批链重置，再次从第一级开始
    const detailAfter = await request.get(`/api/oa/approval-requests/${id}`, { headers: auth(APPLICANT) });
    const dAfter = await detailAfter.json();
    expect(dAfter.data.steps.map((s: any) => s.status)).toEqual(['pending', 'pending']);

    const r1 = await action(request, APPROVER_1, id, 'approve', { comment: '重提后一级通过' });
    expect(r1.status()).toBe(200);
    const r2 = await action(request, APPROVER_2, id, 'approve', { comment: '重提后二级通过' });
    const j2 = await r2.json();
    expect(r2.status(), JSON.stringify(j2)).toBe(200);
    expect(j2.data.approvalStatus).toBe('approved');
  });

  test('发起 → 撤回（仅发起人、仅 pending）', async ({ request }) => {
    const id = await createApproval(request, `[E2E] 撤回-${Date.now()}`, '请假');

    // 审批人不能撤回
    const wrongUser = await request.post(`/api/oa/approval-requests/${id}/cancel`, {
      headers: auth(APPROVER_1),
    });
    expect(wrongUser.status()).toBe(403);

    // 发起人撤回
    const cancelResp = await request.post(`/api/oa/approval-requests/${id}/cancel`, {
      headers: auth(APPLICANT),
    });
    const cancelJson = await cancelResp.json();
    expect(cancelResp.status(), JSON.stringify(cancelJson)).toBe(200);
    expect(cancelJson.data.approvalStatus).toBe('cancelled');

    const detail = await request.get(`/api/oa/approval-requests/${id}`, { headers: auth(APPLICANT) });
    const d = await detail.json();
    expect(d.data.request.status).toBe('cancelled');
    expect(d.data.steps.every((s: any) => s.status === 'cancelled')).toBe(true);

    // 撤回后不能再审批
    const approveAfterCancel = await action(request, APPROVER_1, id, 'approve', {});
    expect(approveAfterCancel.status()).toBe(409);
  });

  test('并发两次点击通过：仅一次成功', async ({ request }) => {
    const id = await createApproval(request, `[E2E] 并发通过-${Date.now()}`, '其他');

    const r1 = await action(request, APPROVER_1, id, 'approve', { comment: '一级通过' });
    expect(r1.status()).toBe(200);

    // 最后一级审批人同时提交两次通过
    const [respA, respB] = await Promise.all([
      action(request, APPROVER_2, id, 'approve', { comment: '并发通过 A' }),
      action(request, APPROVER_2, id, 'approve', { comment: '并发通过 B' }),
    ]);
    const statuses = [respA.status(), respB.status()].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const detail = await request.get(`/api/oa/approval-requests/${id}`, { headers: auth(APPLICANT) });
    const d = await detail.json();
    expect(d.data.request.status).toBe('approved');
    expect(d.data.steps[1].status).toBe('approved');
  });
});
