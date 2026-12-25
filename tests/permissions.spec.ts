// ============================================================
// v20.25.0 权限加固 E2E 测试
// 覆盖：无权限 403 / 有 can_* 权限 200 / super_admin 200 / guest 拒绝
// ============================================================

import { test, expect, type Page } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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

function signJwt(payload: Record<string, any>): string {
  const secret = getJwtSecret();
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify({
    id: 9001,
    userId: 'e2e-perm-user',
    user_id: 'e2e-perm-user',
    openId: 'e2e-perm-user',
    name: '权限测试用户',
    status: 'active',
    loginTime: Date.now(),
    iat: now,
    exp: now + 3600,
    ...payload,
  }));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

function auth(payload: Record<string, any>) {
  return { Authorization: `Bearer ${signJwt(payload)}` };
}

test.describe('v20.25.0 权限加固', () => {
  test('普通用户无 can_view_contract 调 GET /api/contracts → 403', async ({ request }) => {
    const resp = await request.get('/api/contracts?page=1&limit=1', {
      headers: auth({ role: 'user' }),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(403);
    expect(json.success).toBe(false);
    expect(json.error).toContain('无权限');
  });

  test('有 can_view_contract 的普通用户调 GET /api/contracts → 200', async ({ request }) => {
    const resp = await request.get('/api/contracts?page=1&limit=1', {
      headers: auth({ role: 'user', can_view_contract: true }),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(200);
    expect(json.success).toBe(true);
    expect(Array.isArray(json.data)).toBe(true);
  });

  test('super_admin 调 GET /api/contracts → 200', async ({ request }) => {
    const resp = await request.get('/api/contracts?page=1&limit=1', {
      headers: auth({ role: 'super_admin' }),
    });
    const json = await resp.json();
    expect(resp.status(), JSON.stringify(json)).toBe(200);
    expect(json.success).toBe(true);
  });

  test('客户列表：普通用户 GET /api/clients → 200，guest → 403', async ({ request }) => {
    const userResp = await request.get('/api/clients?page=1&limit=1', {
      headers: auth({ role: 'user' }),
    });
    expect(userResp.status()).toBe(200);
    const userJson = await userResp.json();
    expect(userJson.success).toBe(true);
    expect(Array.isArray(userJson.data)).toBe(true);

    const guestResp = await request.get('/api/clients?page=1&limit=1', {
      headers: auth({ role: 'guest' }),
    });
    expect(guestResp.status()).toBe(403);
  });

  test('客户写操作：普通用户 POST /api/clients → 403，有 can_admin_basic_data → 非 403', async ({ request }) => {
    const userResp = await request.post('/api/clients', {
      headers: auth({ role: 'user' }),
      data: { client_name: '__e2e_should_be_forbidden__' },
    });
    expect(userResp.status()).toBe(403);

    // 有权限时进入业务校验（缺少必填/重名等可能返回 400/200，但不应是 401/403）
    const adminResp = await request.post('/api/clients', {
      headers: auth({ role: 'user', can_admin_basic_data: true }),
      data: {},
    });
    expect(adminResp.status()).not.toBe(401);
    expect(adminResp.status()).not.toBe(403);
  });

  test('无明确 can_* 模块：guest 调 GET /api/projects → 403，普通用户 → 非 403', async ({ request }) => {
    const guestResp = await request.get('/api/projects', {
      headers: auth({ role: 'guest' }),
    });
    expect(guestResp.status()).toBe(403);

    const userResp = await request.get('/api/projects', {
      headers: auth({ role: 'user' }),
    });
    expect(userResp.status()).not.toBe(403);
    expect(userResp.status()).not.toBe(401);
  });
});

// ============================================================
// v20.25.1 ProjectFormModal「快速新增客户」按钮权限可见性
// ============================================================
async function mockUserAndOpenProjectForm(
  page: Page,
  overrides: Record<string, any>
) {
  await page.context().addCookies([
    { name: 'token', value: 'dev-mock-token', domain: 'localhost', path: '/' },
  ]);

  const me = {
    id: 9002,
    userId: 'e2e-ui-user',
    user_id: 'e2e-ui-user',
    name: '前端权限测试用户',
    department: '测试部',
    position: null,
    role: 'user',
    can_view_contract: false,
    can_edit_contract: false,
    can_view_kb: false,
    can_edit_kb: false,
    can_access_print: false,
    can_access_invoice: false,
    can_admin_contract: false,
    can_admin_kb: false,
    can_admin_basic_data: false,
    loginTime: Date.now(),
    ...overrides,
  };

  await page.route('**/api/dingtalk/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, user: me }),
    })
  );

  await page.goto('http://localhost:5173/project-manager', {
    waitUntil: 'domcontentloaded',
  });

  const newProjectBtn = page.getByRole('button', { name: '新建项目' }).first();
  await newProjectBtn.waitFor({ state: 'visible', timeout: 15000 });
  await newProjectBtn.click();

  const modal = page
    .locator('div.fixed.inset-0')
    .filter({ has: page.getByRole('heading', { name: '新建项目' }) })
    .first();
  await expect(modal).toBeVisible({ timeout: 10000 });
  return modal;
}

test.describe('v20.25.1 ProjectFormModal 快速新增客户权限', () => {
  test('普通用户（can_admin_basic_data=false）打开新建项目 → 不显示「快速新增客户」按钮', async ({ page }) => {
    const modal = await mockUserAndOpenProjectForm(page, {
      role: 'user',
      can_admin_basic_data: false,
    });

    await expect(modal.locator('button[title="新增客户"]')).toHaveCount(0);
  });

  test('有 can_admin_basic_data 的普通用户打开新建项目 → 显示「快速新增客户」按钮', async ({ page }) => {
    const modal = await mockUserAndOpenProjectForm(page, {
      role: 'user',
      can_admin_basic_data: true,
    });

    await expect(modal.locator('button[title="新增客户"]')).toBeVisible();
  });

  test('super_admin 打开新建项目 → 显示「快速新增客户」按钮', async ({ page }) => {
    const modal = await mockUserAndOpenProjectForm(page, {
      role: 'super_admin',
      can_admin_basic_data: false,
    });

    await expect(modal.locator('button[title="新增客户"]')).toBeVisible();
  });
});

// ============================================================
// v20.26.0 WBS 根路径鉴权拦截修复 + 无 auth 路由鉴权归属回归
// ============================================================
test.describe('v20.26.0 WBS 鉴权范围修复', () => {
  test('无 token GET /api/health → 200', async ({ request }) => {
    const resp = await request.get('/api/health');
    expect(resp.status()).toBe(200);
    const json = await resp.json();
    expect(json.status).toBe('ok');
  });

  test('无 token GET /api/__no_such_route__ → 404（不是 401）', async ({ request }) => {
    const resp = await request.get('/api/__no_such_route__');
    expect(resp.status()).toBe(404);
  });

  // v20.31.6: 会议回调端点已下线——匿名/带 token 请求均应返回 404
  test('会议回调端点已下线 → 匿名/带 token POST /api/meeting/callback 均 404', async ({ request }) => {
    const anon = await request.post('/api/meeting/callback', {
      data: { conferenceId: 'test', status: 'closed' },
    });
    expect(anon.status()).toBe(404);
    const anonJson = await anon.json();
    expect(anonJson.success).toBe(false);
    expect(anonJson.code).toBe('MEETING_CALLBACK_DEPRECATED');

    const authed = await request.post('/api/meeting/callback', {
      headers: auth({ role: 'user' }),
      data: { conferenceId: 'test', status: 'closed' },
    });
    expect(authed.status()).toBe(404);
  });

  test('guest token 调 WBS 路由 → 403', async ({ request }) => {
    const resp = await request.get('/api/projects/999999/wbs', {
      headers: auth({ role: 'guest' }),
    });
    expect(resp.status()).toBe(403);
  });

  test('普通用户 token 调 WBS 路由 → 正常（非 401/403）', async ({ request }) => {
    const resp = await request.get('/api/projects/999999/wbs', {
      headers: auth({ role: 'user', name: '权限测试用户' }),
    });
    const json = await resp.json().catch(() => ({}));
    expect(resp.status(), JSON.stringify(json)).toBe(200);
    expect(json.success).toBe(true);
    expect(Array.isArray(json.data)).toBe(true);
  });

  test('原被动鉴权的敏感接口：无 token → 401，guest → 403', async ({ request }) => {
    for (const path of [
      '/api/overall-risk',
      '/api/risk-alerts',
      '/api/stats/projects-overview',
      '/api/stats/monthly-new-tasks',
      '/api/dashboard/daily-brief',
    ]) {
      const noToken = await request.get(path);
      expect(noToken.status(), `GET ${path} 无 token`).toBe(401);

      const guest = await request.get(path, { headers: auth({ role: 'guest' }) });
      expect(guest.status(), `GET ${path} guest`).toBe(403);
    }

    const noTokenPost = await request.post('/api/ai/user-analysis', { data: {} });
    expect(noTokenPost.status()).toBe(401);
  });
});
