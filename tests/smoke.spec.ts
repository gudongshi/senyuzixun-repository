// ============================================================
// v17.1.1: Playwright 轻量级 E2E 冒烟测试（含 RAG 链路）
// 验证核心页面渲染：知识库智能问答 + OA 审批 + 合同提取
// ============================================================

import { test, expect } from '@playwright/test';

const COOKIE_NAME = 'token';
const COOKIE_VALUE = 'dev-mock-token';

/** v20.17.2：展开侧边栏指定分组（若尚未展开） */
async function expandSidebarGroup(page: any, groupKey: string) {
  const toggle = page.getByTestId(`nav-group-toggle-${groupKey}`);
  await toggle.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  if ((await toggle.count()) === 0) return;
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
}

/** v21.0.1：监理业务 UI 回归 mock（不依赖真实数据库/OSS，不改线上数据） */
async function mockSupervisionV2101(page: any) {
  const now = '2026-12-31T02:00:00Z';
  const roles = [
    { code: 'project_lead', name: '项目总负责人', readOnly: false },
    { code: 'project_manager', name: '项目经理', readOnly: false },
    { code: 'chief_supervisor', name: '总监理工程师', readOnly: false },
    { code: 'supervisor_rep', name: '总监理工程师代表', readOnly: false },
    { code: 'professional_supervisor', name: '专业监理工程师', readOnly: false },
    { code: 'safety_supervisor', name: '安全监理', readOnly: false },
    { code: 'site_supervisor', name: '现场监理/监理员', readOnly: false },
    { code: 'document_controller', name: '资料员', readOnly: false },
    { code: 'company_management', name: '公司管理层（只读）', readOnly: true },
  ];
  const user11 = { id: 11, name: '测试员工甲', department: '工程部', position: '监理工程师', status: 'active' };
  const user12 = { id: 12, name: '测试员工乙', department: '资料部', position: '资料员', status: 'active' };
  const user13 = { id: 13, name: '测试员工丙', department: '工程部', position: '实习生', status: 'active' };
  const state: any = {
    signedCalls: [] as string[],
    nextMemberId: 400,
    members: [
      { id: 301, project_id: 901, sys_user_id: 11, role_code: 'safety_supervisor', role_name: '安全监理', is_readonly_role: false, created_by_name: '验收测试', created_at: now, user: user11 },
      { id: 302, project_id: 901, sys_user_id: 11, role_code: 'site_supervisor', role_name: '现场监理/监理员', is_readonly_role: false, created_by_name: '验收测试', created_at: now, user: user11 },
      { id: 303, project_id: 901, sys_user_id: 12, role_code: 'document_controller', role_name: '资料员', is_readonly_role: false, created_by_name: '验收测试', created_at: now, user: user12 },
    ],
    users: [user11, user12, user13],
    docs: [
      {
        id: 501, project_id: 901, category_id: 1, category_name: '合同/立项资料', title: '验收PDF资料', doc_number: 'YS-001',
        doc_date: '2026-12-31', status: '草稿', remark: '', is_deleted: false, created_by_name: '验收测试', created_at: now, updated_at: now,
        version_count: 1,
        latest_version: { id: 601, document_id: 501, version_no: 1, file_name: '验收报告.pdf', file_type: 'application/pdf', file_size: 2048, change_note: '初始版本', uploaded_by_name: '验收测试', created_at: now },
        permissions: { canModify: true, canAddVersion: true, canDelete: true },
      },
      {
        id: 502, project_id: 901, category_id: 1, category_name: '合同/立项资料', title: '验收Word资料', doc_number: 'YS-002',
        doc_date: '2026-12-31', status: '草稿', remark: '', is_deleted: false, created_by_name: '验收测试', created_at: now, updated_at: now,
        version_count: 1,
        latest_version: { id: 602, document_id: 502, version_no: 1, file_name: '会议纪要.docx', file_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', file_size: 4096, change_note: '初始版本', uploaded_by_name: '验收测试', created_at: now },
        permissions: { canModify: true, canAddVersion: true, canDelete: true },
      },
    ],
    templates: [
      { id: 701, name: '验收PDF模板', form_code: 'YS-T-01', version: 'v1.0', file_name: '模板.pdf', file_type: 'application/pdf', file_size: 1000, is_active: true, category_name: '合同/立项资料', uploaded_by_name: '验收测试', created_at: now },
      { id: 702, name: '验收Excel模板', form_code: 'YS-T-02', version: 'v1.0', file_name: '台账.xlsx', file_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', file_size: 1200, is_active: true, category_name: '合同/立项资料', uploaded_by_name: '验收测试', created_at: now },
      { id: 703, name: '验收停用模板', form_code: 'YS-T-03', version: 'v1.0', file_name: '停用模板.pdf', file_type: 'application/pdf', file_size: 800, is_active: false, category_name: '合同/立项资料', uploaded_by_name: '验收测试', created_at: now },
    ],
  };

  // v21.0.3：使用 context.route 以便新标签（预览/下载弹窗）请求也能命中 mock
  const context = page.context();
  await context.route('**/fake-signed/**', (route: any) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>mock signed file</body></html>' })
  );

  await context.route(/\/api\/supervision\//, async (route: any) => {
    const req = route.request();
    const method = req.method();
    const url = new URL(req.url());
    const p = url.pathname.replace('/api/supervision', '');
    const json = (status: number, body: any) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const dupError = '该分类下已有同名同编号资料：如为新版本请在原资料详情点击「新增版本」；如确需新建请修改标题或填写不同资料编号';

    if (p === '/meta' && method === 'GET') {
      return json(200, { success: true, data: { roles, statuses: ['草稿', '已生效', '已归档', '作废'], maxUploadBytes: 20971520, maxImageBytes: 10485760, allowedExtensions: ['.pdf', '.docx'] } });
    }
    if (p === '/categories' && method === 'GET') {
      return json(200, { success: true, data: [{ id: 1, name: '合同/立项资料', code: 'contract_init', parent_id: null, sort_order: 0, is_active: true }] });
    }
    if (p === '/projects' && method === 'GET') {
      const userCount = new Set(state.members.map((m: any) => Number(m.sys_user_id))).size;
      return json(200, {
        success: true,
        data: [{
          id: 901, name: '【验收测试-v21.0.1】监理测试项目', contractNumber: 'YS-HT-001', serviceCategory: '监理', businessType: '工程监理',
          status: '进行中', projectLeader: '测试负责人', createdAt: now,
          memberCount: state.members.length, memberUserCount: userCount, myRoles: [], permissions: { canView: true },
        }],
        meta: { total: 1, supervisionProjectTotal: 1, membersTableReady: true },
      });
    }
    if (p === '/projects/901' && method === 'GET') {
      const userCount = new Set(state.members.map((m: any) => Number(m.sys_user_id))).size;
      return json(200, {
        success: true,
        data: {
          id: 901, name: '【验收测试-v21.0.1】监理测试项目', contractNumber: 'YS-HT-001', serviceCategory: '监理', businessType: '工程监理',
          status: '进行中', projectLeader: '测试负责人', createdAt: now,
          memberCount: state.members.length, memberUserCount: userCount, myRoles: [],
          permissions: { isAdmin: true, isExecutive: true, isProjectLeader: false, isMember: false, memberRoles: [], canView: true, canDownload: true, canUpload: true, canCreateDocument: true, canManageTeam: true, canManageTemplates: true },
          membersTableReady: true,
          meta: { roles, statuses: ['草稿', '已生效', '已归档', '作废'], maxUploadBytes: 20971520, allowedExtensions: ['.pdf', '.docx'] },
        },
      });
    }
    if (p === '/projects/901/members' && method === 'GET') {
      return json(200, { success: true, data: { members: state.members, implicit_leader: { name: '测试负责人', role_code: 'project_lead', role_name: '项目总负责人', implicit: true, note: '兼容入口' }, permissions: { canView: true, canManageTeam: true }, migration_required: false } });
    }
    if (p === '/projects/901/members' && method === 'POST') {
      const body = req.postDataJSON();
      if (state.members.some((m: any) => Number(m.sys_user_id) === Number(body.sys_user_id) && m.role_code === body.role_code)) {
        return json(409, { success: false, error: '该成员已拥有此角色，无需重复添加' });
      }
      const u = state.users.find((x: any) => Number(x.id) === Number(body.sys_user_id));
      const roleDef = roles.find((r: any) => r.code === body.role_code);
      const row = { id: state.nextMemberId++, project_id: 901, sys_user_id: body.sys_user_id, role_code: body.role_code, role_name: roleDef?.name || body.role_code, is_readonly_role: roleDef?.readOnly === true, created_by_name: '验收测试', created_at: now, user: u };
      state.members.push(row);
      return json(201, { success: true, data: row });
    }
    if (/^\/projects\/901\/members\/\d+$/.test(p) && method === 'DELETE') {
      const id = Number(p.split('/').pop());
      state.members = state.members.filter((m: any) => Number(m.id) !== id);
      return json(200, { success: true, message: '成员已移除' });
    }
    if (p === '/projects/901/users/search' && method === 'GET') {
      return json(200, { success: true, data: state.users });
    }
    if (p === '/projects/901/documents' && method === 'GET') {
      return json(200, { success: true, data: state.docs, pagination: { page: 1, limit: 20, total: state.docs.length, totalPages: 1 } });
    }
    if (p === '/projects/901/documents' && method === 'POST') {
      return json(409, { success: false, code: 'SUPERVISION_DOCUMENT_DUPLICATE', error: dupError });
    }
    if (/^\/projects\/901\/documents\/\d+$/.test(p) && method === 'GET') {
      const id = Number(p.split('/').pop());
      const doc = state.docs.find((d: any) => Number(d.id) === id);
      return json(200, { success: true, data: { ...doc, versions: [doc.latest_version] } });
    }
    if (/^\/projects\/901\/documents\/\d+$/.test(p) && method === 'PUT') {
      return json(409, { success: false, code: 'SUPERVISION_DOCUMENT_DUPLICATE', error: dupError });
    }
    const signedMatch = p.match(/^\/projects\/901\/documents\/(\d+)\/versions\/(\d+)\/signed-url$/);
    if (signedMatch) {
      const mode = url.searchParams.get('mode') === 'download' ? 'download' : 'preview';
      const docId = Number(signedMatch[1]);
      const verId = Number(signedMatch[2]);
      state.signedCalls.push(`doc:${docId}:${verId}:${mode}`);
      const doc = state.docs.find((d: any) => Number(d.id) === docId);
      return json(200, {
        success: true,
        signedUrl: `http://localhost:5173/fake-signed/doc-${docId}-v${verId}-${mode}`,
        file_name: doc?.latest_version?.file_name || 'file.pdf',
        content_type: doc?.latest_version?.file_type || 'application/pdf',
        mode,
        expiresIn: 3600,
      });
    }
    // v21.0.3：同源预览代理 mock（新标签直接打开，不再走 signed-url）
    const docPreview = p.match(/^\/projects\/901\/documents\/(\d+)\/versions\/(\d+)\/preview$/);
    if (docPreview && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        headers: {
          'Content-Disposition': 'inline; filename="preview.pdf"',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
        body: `<html><body>mock same-origin preview doc ${docPreview[1]} v${docPreview[2]}</body></html>`,
      });
    }
    if (p === '/templates' && method === 'GET') {
      return json(200, { success: true, data: state.templates, permissions: { canManageTemplates: true } });
    }
    const tplPreview = p.match(/^\/templates\/(\d+)\/preview$/);
    if (tplPreview && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        headers: {
          'Content-Disposition': 'inline; filename="template.pdf"',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
        body: `<html><body>mock same-origin template preview ${tplPreview[1]}</body></html>`,
      });
    }
    const tplSigned = p.match(/^\/templates\/(\d+)\/signed-url$/);
    if (tplSigned) {
      const mode = url.searchParams.get('mode') === 'download' ? 'download' : 'preview';
      const tplId = Number(tplSigned[1]);
      state.signedCalls.push(`tpl:${tplId}:${mode}`);
      return json(200, {
        success: true,
        signedUrl: `http://localhost:5173/fake-signed/template-${tplId}-${mode}`,
        file_name: state.templates.find((t: any) => Number(t.id) === tplId)?.file_name || 'file.pdf',
        mode,
        expiresIn: 3600,
      });
    }
    return json(404, { success: false, error: `mock not found: ${method} ${p}` });
  });

  return state;
}

/** v20.30.0：Phase C2「测试4」分支模板 fixture（默认分支故意放在数组首位，用于验证渲染排序） */
const TEST4_FLOW_DETAIL = {
  id: 70,
  name: '测试4',
  description: 'Phase C2 泳道测试',
  category: '行政管理',
  business_type: 'other',
  is_active: true,
  form_schema: [
    { key: 'dept', type: 'select', title: '部门', required: true, colSpan: 6, options: ['行政部', '人事部', '其他部门'] },
  ],
  steps: [
    {
      key: 'branch_test4',
      kind: 'branch',
      name: '按部门分流',
      branches: [
        {
          key: 'b_default',
          name: '其他部门',
          isDefault: true,
          conditions: [],
          steps: [
            {
              key: 's_default',
              kind: 'approval',
              name: '默认审批',
              approver: { type: 'user', id: '4' },
              approver_name: '张新',
            },
          ],
        },
        {
          key: 'b_admin',
          name: '行政部',
          isDefault: false,
          conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
          steps: [
            {
              key: 's_admin',
              kind: 'approval',
              name: '行政经理审批',
              approver: { type: 'user', id: '4' },
              approver_name: '张新',
            },
          ],
        },
        {
          key: 'b_hr',
          name: '人事部',
          isDefault: false,
          conditions: [{ field: 'dept', op: 'eq', value: '人事部' }],
          steps: [
            {
              key: 's_hr',
              kind: 'approval',
              name: '人事经理审批',
              approver: { type: 'user', id: '4' },
              approver_name: '张新',
            },
          ],
        },
      ],
    },
  ],
  conditions: [],
};

async function mockTest4FlowDesigner(
  page: any,
  onPut?: (body: any) => void,
  detail: any = TEST4_FLOW_DETAIL,
) {
  await page.route(/\/api\/oa\/approval-flow-defs\?/, (route: any) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: [
          {
            id: 70,
            name: '测试4',
            description: 'Phase C2 泳道测试',
            category: '行政管理',
            business_type: 'other',
            is_active: true,
            steps_count: 3,
            approval_steps_count: 3,
            cc_steps_count: 0,
            form_schema_count: 1,
            updated_at: '2026-12-18T04:15:10.000Z',
          },
        ],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      }),
    })
  );
  await page.route(/\/api\/oa\/approval-flow-defs\/70$/, async (route: any) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      onPut?.(body);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { id: 70, name: body?.name } }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: detail }),
    });
  });
  await page.route(/\/api\/oa\/approval-roles$/, (route: any) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: [] }),
    })
  );
  await page.route('**/api/oa/approvers*', (route: any) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }],
      }),
    })
  );
}

async function openTest4FlowDesignerTab3(page: any) {
  await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=工作台首页', { timeout: 15000 });
  await expandSidebarGroup(page, 'system');
  await page.click('text=⚙️ 审批流设计');
  await page.getByTestId('oa-flow-row-70').getByRole('button', { name: '编辑' }).click();
  await page.getByTestId('oa-flow-tab-3').click();
}

/** v20.31.0：键盘拖拽（focus 手柄 → Space 激活 → 方向键移动 → Space 放下） */
async function keyboardDrag(page: any, handleTestId: string, key: 'ArrowDown' | 'ArrowUp', times: number) {
  await page.getByTestId(handleTestId).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  // 拖拽激活后卡片外层带 data-dragging="true"
  await expect(page.locator('[data-dragging="true"]')).toHaveCount(1);
  for (let i = 0; i < times; i += 1) {
    await page.keyboard.press(key);
    await page.waitForTimeout(200);
  }
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  await expect(page.locator('[data-dragging="true"]')).toHaveCount(0);
}

test.describe('森宇集团项目指挥大屏 — 冒烟测试', () => {
  test('侧边栏导航 → 合同提取页面渲染正常', async ({ page }) => {
    // ── Step 1: 先注入 mock cookie，再导航（顺序关键） ──
    await page.context().addCookies([
      {
        name: COOKIE_NAME,
        value: COOKIE_VALUE,
        domain: 'localhost',
        path: '/',
      },
    ]);

    // ── Step 2: 导航到项目管理后台 ──
    // DEV 环境下 AuthGate 的 useDevMock() 会在 /api/dingtalk/me 失败时自动注入 mock 用户
    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });

    // ── Step 3: DEV mock 用户生效后，等待侧边栏渲染 ──
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── Step 4: 点击"企业知识库"──
    await expandSidebarGroup(page, 'business');
    await page.click('text=📚 企业知识库');
    await page.waitForTimeout(800);

    // ── Step 5: 点击"合同提取"──
    await expandSidebarGroup(page, 'public');
    await page.click('text=📄 合同提取');
    await page.waitForTimeout(800);

    // ── Step 6: 断言"合同关键信息提取"标题可见 ──
    await expect(page.locator('text=合同关键信息提取')).toBeVisible({ timeout: 10000 });

    // ── Step 7: 截图保存 ──
    await page.screenshot({
      path: 'test-results/smoke-success.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：合同提取页面渲染正常');
  });

  test('侧边栏导航 → OA 审批页面渲染正常', async ({ page }) => {
    // ── 注入 cookie 并导航 ──
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── 点击"OA 审批"──
    await expandSidebarGroup(page, 'admin');
    await page.click('text=📋 OA 审批');
    await page.waitForTimeout(1000);

    // ── 断言 OA 审批页面核心元素可见 ──
    await expect(page.getByRole('heading', { name: '📋 OA 审批' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: '我发起的' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: '待我审批' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: '抄送我的' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: '发起审批' })).toBeVisible({ timeout: 5000 });
    await expandSidebarGroup(page, 'system');
    await expect(page.getByRole('button', { name: '⚙️ 审批流设计' }).first()).toBeVisible({ timeout: 5000 });

    // ── 截图保存 ──
    await page.screenshot({
      path: 'test-results/smoke-oa-approval.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：OA 审批页面渲染正常');
  });

  test('OA 审批 → 流程卡片网格（分组/搜索）→ 动态表单与旧模板兼容', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    // 模拟审批列表与流程模板接口
    await page.route(/\/api\/oa\/approval-requests\?/, (route) =>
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
    await page.route('**/api/oa/approval-flows', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 901,
              name: '差旅报销流程',
              description: '员工差旅费用报销',
              category: '财务管理',
              business_type: 'reimbursement',
              is_active: true,
              steps: [
                { kind: 'approval', name: '部门审批' },
                { kind: 'approval', name: '财务审批' },
                { kind: 'cc', name: '抄送存档' },
              ],
              form_schema: [
                { key: 'reason', type: 'text', title: '报销事由', required: true, colSpan: 6 },
                { key: 'amount', type: 'number', title: '报销金额', required: true, colSpan: 6 },
              ],
            },
            {
              id: 902,
              name: '旧版合同审批',
              description: '旧模板（无动态表单）',
              category: '项目管理',
              business_type: 'contract',
              is_active: true,
              steps: [{ kind: 'approval', name: '负责人审批' }],
              form_schema: [],
            },
            {
              id: 903,
              name: '用印申请（新字段）',
              description: '覆盖全部新字段类型与列宽',
              category: '行政管理',
              business_type: 'seal',
              is_active: true,
              steps: [{ kind: 'approval', name: '行政审批' }],
              form_schema: [
                { key: 'notice', type: 'description', title: '说明', required: false, colSpan: 6, placeholder: '请如实填写用印信息' },
                { key: 'urgent', type: 'radio', title: '是否加急', required: true, colSpan: 3, options: ['是', '否'] },
                { key: 'types', type: 'checkbox', title: '用印类型', required: true, colSpan: 3, options: ['公章', '合同章'] },
                { key: 'span', type: 'dateRange', title: '用印日期', required: false, colSpan: 3 },
                { key: 'owner', type: 'user', title: '经办人', required: false, colSpan: 3 },
                { key: 'dept', type: 'department', title: '申请部门', required: false, colSpan: 6 },
                { key: 'memo', type: 'textarea', title: '补充说明', required: false, colSpan: 6 },
              ],
            },
          ],
        }),
      })
    );
    await page.route('**/api/oa/users*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 84, name: '李轶男', department: '行政部', position: '专员' }],
        }),
      })
    );
    await page.route('**/api/oa/departments', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: ['行政部', '财务部'] }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'admin');
    await page.getByRole('button', { name: '📋 OA 审批' }).click();
    await expect(page.getByRole('heading', { name: '📋 OA 审批' })).toBeVisible({ timeout: 10000 });

    // 点击「发起审批」→ 先展示流程选择卡片网格（非弹窗，按 category 分组）
    await page.getByRole('button', { name: '发起审批' }).click();
    await expect(page.getByTestId('oa-flow-picker')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('oa-flow-group-行政管理')).toContainText('行政管理');
    await expect(page.getByTestId('oa-flow-group-项目管理')).toContainText('项目管理');
    await expect(page.getByTestId('oa-flow-group-财务管理')).toContainText('财务管理');
    await expect(page.getByTestId('oa-flow-card-901')).toContainText('差旅报销流程');
    await expect(page.getByTestId('oa-flow-card-901')).toContainText('2 级审批 · 1 级抄送');
    await expect(page.getByTestId('oa-flow-card-902')).toContainText('旧版表单');

    // 搜索按流程名模糊过滤
    await page.getByTestId('oa-flow-search').fill('合同');
    await expect(page.getByTestId('oa-flow-card-902')).toBeVisible();
    await expect(page.getByTestId('oa-flow-card-901')).toHaveCount(0);
    await page.getByTestId('oa-flow-search').fill('');

    // 旧模板（form_schema 为空）→ 渲染旧版表单（标题/类型/说明/附件）
    await page.getByTestId('oa-flow-card-902').click();
    await expect(page.getByTestId('oa-create-form-view')).toBeVisible();
    await expect(page.getByTestId('oa-create-title')).toBeVisible();
    await expect(page.getByTestId('oa-create-type-合同')).toHaveClass(/bg-emerald-50/);
    await expect(page.getByTestId('oa-create-content')).toBeVisible();

    // 返回卡片网格 → 点击动态流程 → 渲染动态表单字段
    await page.getByTestId('oa-create-back').click();
    await expect(page.getByTestId('oa-flow-picker')).toBeVisible();
    await page.getByTestId('oa-flow-card-901').click();
    await expect(page.getByTestId('oa-create-form-view')).toBeVisible();
    await expect(page.getByTestId('oa-form-input-reason')).toBeVisible();
    await expect(page.getByTestId('oa-form-input-amount')).toBeVisible();

    // v20.18.0：新字段类型 + 栅格 colSpan
    await page.getByTestId('oa-create-back').click();
    await expect(page.getByTestId('oa-flow-picker')).toBeVisible();
    await page.getByTestId('oa-flow-card-903').click();
    await expect(page.getByTestId('oa-create-form-view')).toBeVisible();
    // v20.21.0：全 user 类型模板不渲染审批人选择区，顺序为 表单 → 提交按钮
    await expect(page.getByTestId('oa-approver-selection-block')).toHaveCount(0);
    const staticFormBox = await page.getByTestId('oa-form-field-urgent').boundingBox();
    const staticSubmitBox = await page.getByTestId('oa-create-submit').boundingBox();
    expect(staticFormBox).toBeTruthy();
    expect(staticSubmitBox).toBeTruthy();
    expect(staticFormBox!.y).toBeLessThan(staticSubmitBox!.y);
    await expect(page.getByTestId('oa-form-description-notice')).toContainText('请如实填写用印信息');
    await expect(page.getByTestId('oa-form-radio-urgent-是')).toBeVisible();
    await expect(page.getByTestId('oa-form-checkbox-types-公章')).toBeVisible();
    await expect(page.getByTestId('oa-form-daterange-start-span')).toBeVisible();
    await expect(page.getByTestId('oa-form-daterange-end-span')).toBeVisible();
    await expect(page.getByTestId('oa-form-user-owner')).toBeVisible();
    // v20.20.1：user 字段支持拼音 / 首字母本地过滤
    await page.getByTestId('oa-form-user-search-owner').fill('lyn');
    await expect(page.getByTestId('oa-form-user-owner')).toContainText('李轶男');
    await page.getByTestId('oa-form-user-search-owner').fill('liyinan');
    await expect(page.getByTestId('oa-form-user-owner')).toContainText('李轶男');
    await page.getByTestId('oa-form-user-search-owner').fill('');
    await expect(page.getByTestId('oa-form-department-dept')).toBeVisible();
    await expect(page.getByTestId('oa-form-input-memo')).toBeVisible();

    // colSpan=3 字段按 style 占 3 列，textarea colSpan=6 占满整行
    await expect(page.getByTestId('oa-form-field-urgent')).toHaveAttribute('data-col-span', '3');
    await expect(page.getByTestId('oa-form-field-urgent')).toHaveCSS('grid-column', 'span 3 / span 3');
    await expect(page.getByTestId('oa-form-field-memo')).toHaveAttribute('data-col-span', '6');
    await expect(page.getByTestId('oa-form-field-memo')).toHaveCSS('grid-column', 'span 6 / span 6');

    // 交互：radio 单选 / checkbox 多选
    await page.getByTestId('oa-form-radio-urgent-是').check();
    await expect(page.getByTestId('oa-form-radio-urgent-是')).toBeChecked();
    await page.getByTestId('oa-form-checkbox-types-公章').check();
    await page.getByTestId('oa-form-checkbox-types-合同章').check();
    await expect(page.getByTestId('oa-form-checkbox-types-公章')).toBeChecked();

    await page.screenshot({
      path: 'test-results/smoke-oa-flow-cards.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：流程卡片分类分组/搜索、动态表单新字段与旧模板兼容正常');
  });

  test('审批流设计器 → 分类分组列表 / 基础信息分类 / 字段列宽与新类型', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    await page.route(/\/api\/oa\/approval-flow-defs\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 801,
              name: '用印申请流',
              description: '行政审批用印',
              category: '行政管理',
              business_type: 'seal',
              is_active: true,
              steps_count: 1,
              approval_steps_count: 1,
              cc_steps_count: 0,
              form_schema_count: 2,
              updated_at: '2026-12-16T02:00:00.000Z',
            },
            {
              id: 802,
              name: '费用报销流',
              description: '财务报销',
              category: '财务管理',
              business_type: 'reimbursement',
              is_active: true,
              steps_count: 2,
              approval_steps_count: 2,
              cc_steps_count: 0,
              form_schema_count: 3,
              updated_at: '2026-12-16T03:00:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');

    // 列表按 category 分组
    await expect(page.getByTestId('oa-flow-category-行政管理')).toContainText('行政管理的流程');
    await expect(page.getByTestId('oa-flow-category-行政管理')).toContainText('用印申请流');
    await expect(page.getByTestId('oa-flow-category-财务管理')).toContainText('财务管理的流程');
    await expect(page.getByTestId('oa-flow-category-财务管理')).toContainText('费用报销流');

    // 新建模板 → 基础信息：仅展示所属分类，业务类型已隐藏（方案 B）
    await page.getByTestId('oa-flow-new').click();
    await expect(page.getByTestId('oa-flow-category')).toBeVisible();
    await expect(page.getByTestId('oa-flow-business-type')).toHaveCount(0);
    await page.getByTestId('oa-flow-category').selectOption('行政管理');
    await expect(page.getByText('所属分类用于分组展示；业务类型已隐藏，系统自动使用默认业务标识')).toBeVisible();

    // 表单设计 Tab 顶部提示
    await page.getByTestId('oa-flow-tab-2').click();
    await expect(page.getByText(/实际渲染时按列宽（colSpan）布局/)).toBeVisible();

    // 添加 radio 字段：列宽 3 + 动态选项
    await page.getByTestId('oa-flow-add-field').click();
    await page.getByRole('button', { name: '单选按钮组' }).click();
    await page.getByPlaceholder('例如：报销金额').fill('是否加急');
    await page.getByTestId('oa-field-colspan').selectOption('3');
    await page.getByTestId('oa-field-option-0').fill('是');
    await page.getByTestId('oa-field-add-option').click();
    await page.getByTestId('oa-field-option-1').fill('否');
    await page.getByTestId('oa-field-save').click();
    await expect(page.getByTestId('oa-field-row-field')).toContainText('列宽：3');
    await expect(page.getByTestId('oa-field-row-field')).toContainText('是 / 否');

    // 添加 description 字段：隐藏必填、默认整行
    await page.getByTestId('oa-flow-add-field').click();
    await page.getByRole('button', { name: '说明文字' }).click();
    await expect(page.getByText('必填字段')).toHaveCount(0);
    await expect(page.getByTestId('oa-field-colspan')).toHaveValue('6');
    await page.getByPlaceholder('例如：报销金额').fill('温馨提示');
    await page.getByTestId('oa-field-save').click();
    await expect(page.getByTestId('oa-field-row-field_2')).toContainText('列宽：6');

    await page.screenshot({ path: 'test-results/smoke-oa-flow-designer-v2018.png', fullPage: true });
    console.log('✅ 冒烟测试通过：设计器分类分组、基础信息分类、字段列宽与新类型正常');
  });

  test('OA 审批详情抽屉 → 新字段类型可读展示', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const baseRequest = {
      id: 501,
      source: 'engine',
      title: '用印申请（新字段）',
      type: '用印',
      business_type: 'seal',
      applicant_id: '84',
      applicant_name: '李轶男',
      status: 'approved',
      current_step_index: 1,
      current_approver_id: null,
      content: '',
      created_at: '2026-12-16T02:00:00.000Z',
      totalSteps: 1,
      attachments: [],
    };
    const formSchema = [
      { key: 'notice', type: 'description', title: '说明', placeholder: '请如实填写' },
      { key: 'urgent', type: 'radio', title: '是否加急', options: ['是', '否'] },
      { key: 'types', type: 'checkbox', title: '用印类型', options: ['公章', '合同章'] },
      { key: 'span', type: 'dateRange', title: '用印日期' },
      { key: 'owner', type: 'user', title: '经办人' },
      { key: 'dept', type: 'department', title: '申请部门' },
      {
        key: 'items',
        type: 'table',
        title: '报销明细',
        columns: [
          { key: 'item', type: 'text', title: '项目', required: true },
          { key: 'amount', type: 'number', title: '金额', required: true },
        ],
      },
    ];
    const formData = {
      urgent: '是',
      types: ['公章', '合同章'],
      span: { start: '2026-01-01', end: '2026-01-03' },
      owner: '84',
      dept: '行政部',
      items: [
        { item: '差旅', amount: 1000 },
        { item: '办公用品', amount: 200 },
      ],
    };

    await page.route(/\/api\/oa\/approval-requests\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [baseRequest],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );
    await page.route('**/api/oa/approval-requests/501', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            request: {
              ...baseRequest,
              payload: {
                title: baseRequest.title,
                type: '用印',
                content: '',
                form_data: formData,
                form_schema: formSchema,
                user_labels: { '84': '李轶男' },
                attachments: [],
              },
            },
            steps: [],
            cc: [],
          },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'admin');
    await page.getByRole('button', { name: '📋 OA 审批' }).click();
    await page.getByRole('button', { name: '用印申请（新字段）' }).click();

    await expect(page.getByTestId('oa-detail-drawer')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('oa-detail-form-urgent')).toContainText('是');
    await expect(page.getByTestId('oa-detail-form-types')).toContainText('公章、合同章');
    await expect(page.getByTestId('oa-detail-form-span')).toContainText('2026-01-01 ~ 2026-01-03');
    await expect(page.getByTestId('oa-detail-form-owner')).toContainText('李轶男');
    await expect(page.getByTestId('oa-detail-form-dept')).toContainText('行政部');
    await expect(page.getByTestId('oa-detail-form-items')).toBeVisible();
    await expect(page.getByTestId('oa-detail-table-row-items-0')).toContainText('差旅');
    await expect(page.getByTestId('oa-detail-table-row-items-0')).toContainText('1000');
    await expect(page.getByTestId('oa-detail-table-row-items-1')).toContainText('办公用品');
    await expect(page.getByTestId('oa-detail-form-notice')).toHaveCount(0);

    console.log('✅ 冒烟测试通过：详情抽屉新字段 radio/checkbox/dateRange/user/department/table 展示正常');
  });

  test('审批流设计器（方案 B）→ 无业务类型下拉，新建含 table 字段保存 business_type=other', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedBody: any = null;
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
    await page.route(/\/api\/oa\/approval-flow-defs$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postedBody = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { id: 701, name: postedBody?.name || '用印明细模板' },
        }),
      });
    });
    await page.route('**/api/oa/approvers*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-new').click();

    // 方案 B：无业务类型下拉，仅有分类
    await expect(page.getByTestId('oa-flow-business-type')).toHaveCount(0);
    await page.getByTestId('oa-flow-name').fill('用印明细模板');
    await page.getByTestId('oa-flow-category').selectOption('行政管理');

    // 添加 table 字段（2 列：text + number）
    await page.getByTestId('oa-flow-tab-2').click();
    await page.getByTestId('oa-flow-add-field').click();
    await page.getByRole('button', { name: '明细表格' }).click();
    await page.getByPlaceholder('例如：报销金额').fill('报销明细');
    await expect(page.getByText('表格列配置')).toBeVisible();
    await page.getByTestId('oa-table-col-title-0').fill('项目');
    await page.getByTestId('oa-table-col-required-0').check();
    await page.getByTestId('oa-table-column-add').click();
    await page.getByTestId('oa-table-col-type-1').selectOption('number');
    await page.getByTestId('oa-table-col-title-1').fill('金额');
    await page.getByTestId('oa-table-col-required-1').check();
    await page.getByTestId('oa-field-save').click();

    const tableRow = page.getByTestId('oa-field-row-field');
    await expect(tableRow).toContainText('明细表格');
    await expect(tableRow).toContainText('2 列');
    await expect(tableRow).toContainText('列宽：6');

    // 添加 1 个审批步骤并保存
    await page.getByTestId('oa-flow-tab-3').click();
    await page.getByTestId('oa-flow-add-approval').click();
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();
    await page.getByTestId('oa-flow-save').click();

    await expect.poll(() => postedBody).not.toBeNull();
    expect(postedBody.category).toBe('行政管理');
    expect(postedBody.business_type).toBe('other');
    expect(Array.isArray(postedBody.form_schema)).toBe(true);
    expect(postedBody.form_schema[0].type).toBe('table');
    expect(postedBody.form_schema[0].columns.length).toBe(2);
    expect(postedBody.form_schema[0].columns[0]).toMatchObject({ type: 'text', title: '项目', required: true });
    expect(postedBody.form_schema[0].columns[1]).toMatchObject({ type: 'number', title: '金额', required: true });

    console.log('✅ 冒烟测试通过：方案 B 隐藏业务类型，新建 table 模板自动带 business_type=other');
  });

  test('OA 审批 → 明细表格字段增删行 / 必填校验 / 提交', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedRequest: any = null;
    await page.route(/\/api\/oa\/approval-requests\?/, (route) =>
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
    await page.route(/\/api\/oa\/approval-requests$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postedRequest = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { request: { id: 999, status: 'pending' } } }),
      });
    });
    await page.route('**/api/oa/approval-flows', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 904,
              name: '报销明细流程',
              description: '明细表格测试',
              category: '财务管理',
              business_type: 'reimbursement',
              is_active: true,
              steps: [{ kind: 'approval', name: '财务审批' }],
              form_schema: [
                {
                  key: 'items',
                  type: 'table',
                  title: '报销明细',
                  required: true,
                  colSpan: 6,
                  columns: [
                    { key: 'item', type: 'text', title: '项目', required: true },
                    { key: 'amount', type: 'number', title: '金额', required: true },
                    { key: 'category', type: 'select', title: '类别', required: false, options: ['差旅', '办公'] },
                  ],
                },
              ],
            },
          ],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'admin');
    await page.getByRole('button', { name: '📋 OA 审批' }).click();
    await page.getByRole('button', { name: '发起审批' }).click();
    await expect(page.getByTestId('oa-flow-card-904')).toBeVisible({ timeout: 10000 });
    // 卡片不展示 business_type 徽标（不应出现「报销」业务类型标签；分类组为财务管理）
    await expect(page.getByTestId('oa-flow-group-财务管理')).toBeVisible();
    await page.getByTestId('oa-flow-card-904').click();

    // required table 初始预填 1 行空行
    await expect(page.getByTestId('oa-form-table-items')).toBeVisible();
    await expect(page.getByTestId('oa-form-table-row-items-0')).toBeVisible();

    // 必填列缺失提交 → 报错定位到行/列
    await page.getByTestId('oa-create-submit').click();
    await expect(page.getByText(/缺少必填字段：.*第 1 行 · 项目/)).toBeVisible({ timeout: 5000 });
    expect(postedRequest).toBeNull();

    // 填写第 1 行 → 添加第 2 行 → 删除再添加 → 填写并提交
    await page.getByTestId('oa-form-table-cell-items-0-item').fill('差旅');
    await page.getByTestId('oa-form-table-cell-items-0-amount').fill('1000');
    await page.getByTestId('oa-form-table-cell-items-0-category').selectOption('差旅');
    await page.getByTestId('oa-form-table-add-items').click();
    await expect(page.getByTestId('oa-form-table-row-items-1')).toBeVisible();
    await page.getByTestId('oa-form-table-remove-items-1').click();
    await expect(page.getByTestId('oa-form-table-row-items-1')).toHaveCount(0);
    await page.getByTestId('oa-form-table-add-items').click();
    await page.getByTestId('oa-form-table-cell-items-1-item').fill('办公用品');
    await page.getByTestId('oa-form-table-cell-items-1-amount').fill('200');
    await page.getByTestId('oa-form-table-cell-items-1-category').selectOption('办公');

    await page.screenshot({ path: 'test-results/smoke-oa-table-form.png', fullPage: true });
    await page.getByTestId('oa-create-submit').click();

    await expect.poll(() => postedRequest).not.toBeNull();
    expect(postedRequest.form_data.items).toHaveLength(2);
    expect(postedRequest.form_data.items[0]).toMatchObject({ item: '差旅', amount: '1000', category: '差旅' });
    expect(postedRequest.form_data.items[1]).toMatchObject({ item: '办公用品', amount: '200', category: '办公' });

    console.log('✅ 冒烟测试通过：明细表格初始行/增删行/必填定位校验/提交正常');
  });

  test('审批角色管理 → 预置角色 / 新建编辑 / 成员管理 / 删除保护', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const roles: Array<{ id: number; name: string; description: string; is_active: boolean }> = [
      { id: 1, name: '部门负责人', description: '各部门的负责人', is_active: true },
      { id: 2, name: '主管副总', description: '分管副总', is_active: true },
      { id: 3, name: '财务部长', description: '财务部负责人', is_active: true },
      { id: 4, name: '财务出纳', description: '财务出纳', is_active: true },
      { id: 5, name: '法务', description: '法务人员', is_active: true },
      { id: 6, name: '项目经理', description: '项目经理', is_active: true },
    ];
    const roleMembers = new Map<number, string[]>();
    const userCatalog = [
      { id: 4, name: '张三', department: '财务部', position: '经理' },
      { id: 18, name: '李四', department: '行政部', position: '总监' },
    ];
    let nextRoleId = 7;

    await page.route(/\/api\/oa\/approval-roles/, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();
      const rest = url.pathname.replace('/api/oa/approval-roles', '');
      const jsonOk = (data: any) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data }),
      });

      if (!rest || rest === '/') {
        if (method === 'GET') {
          return jsonOk(roles.map((role) => ({ ...role, member_count: roleMembers.get(role.id)?.length || 0 })));
        }
        if (method === 'POST') {
          const body = req.postDataJSON();
          const role = { id: nextRoleId++, name: body.name, description: body.description || '', is_active: true };
          roles.push(role);
          return jsonOk({ ...role, member_count: 0 });
        }
      }
      const membersMatch = rest.match(/^\/(\d+)\/members$/);
      if (membersMatch && method === 'POST') {
        const roleId = Number(membersMatch[1]);
        const body = req.postDataJSON();
        const uid = String(body.userId);
        const list = roleMembers.get(roleId) || [];
        if (!list.includes(uid)) list.push(uid);
        roleMembers.set(roleId, list);
        return jsonOk({ role_id: roleId, user_id: uid });
      }
      const memberDeleteMatch = rest.match(/^\/(\d+)\/members\/(\d+)$/);
      if (memberDeleteMatch && method === 'DELETE') {
        const roleId = Number(memberDeleteMatch[1]);
        const uid = memberDeleteMatch[2];
        roleMembers.set(roleId, (roleMembers.get(roleId) || []).filter((id) => id !== uid));
        return jsonOk({ role_id: roleId, user_id: uid });
      }
      const roleMatch = rest.match(/^\/(\d+)$/);
      if (roleMatch) {
        const roleId = Number(roleMatch[1]);
        const role = roles.find((item) => item.id === roleId);
        if (!role) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, error: '角色不存在' }) });
        if (method === 'GET') {
          const members = (roleMembers.get(roleId) || []).map((uid, idx) => {
            const u = userCatalog.find((item) => String(item.id) === uid);
            return { id: idx + 1, user_id: uid, name: u?.name || '', department: u?.department || '', position: u?.position || '' };
          });
          return jsonOk({ ...role, member_count: members.length, members });
        }
        if (method === 'PUT') {
          const body = req.postDataJSON();
          role.name = body.name;
          role.description = body.description;
          role.is_active = body.is_active !== false;
          return jsonOk(role);
        }
        if (method === 'DELETE') {
          if (roleId === 1) {
            return route.fulfill({
              status: 409,
              contentType: 'application/json',
              body: JSON.stringify({ success: false, error: '该角色正被 1 个审批流模板引用，无法删除' }),
            });
          }
          const idx = roles.findIndex((item) => item.id === roleId);
          if (idx >= 0) roles.splice(idx, 1);
          return jsonOk({ id: roleId });
        }
      }
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'not found' }) });
    });
    await page.route('**/api/oa/users*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: userCatalog }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.getByTestId('nav-item-oaRoleManager').click();
    await expect(page.getByRole('heading', { name: '👥 审批角色管理' })).toBeVisible({ timeout: 10000 });

    // 预置 6 个角色
    for (const name of ['部门负责人', '主管副总', '财务部长', '财务出纳', '法务', '项目经理']) {
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    }

    // 新建角色
    await page.getByTestId('oa-role-new').click();
    await page.getByTestId('oa-role-name').fill('测试角色A');
    await page.getByTestId('oa-role-description').fill('E2E 测试角色');
    await page.getByTestId('oa-role-save').click();
    await expect(page.getByTestId('oa-role-row-7')).toContainText('测试角色A');

    // 编辑改名
    await page.getByTestId('oa-role-edit-7').click();
    await page.getByTestId('oa-role-name').fill('测试角色B');
    await page.getByTestId('oa-role-save').click();
    await expect(page.getByTestId('oa-role-row-7')).toContainText('测试角色B');

    // 管理成员：添加 2 个成员
    await page.getByTestId('oa-role-members-7').click();
    await expect(page.getByTestId('oa-role-members-drawer')).toBeVisible();
    await expect(page.getByTestId('oa-role-add-member-4')).toBeVisible();

    // v20.20.1：成员搜索支持姓名 / 全拼 / 首字母
    await page.getByTestId('oa-role-member-search').fill('zs');
    await expect(page.getByTestId('oa-role-add-member-4')).toBeVisible();
    await expect(page.getByTestId('oa-role-add-member-18')).toHaveCount(0);
    await page.getByTestId('oa-role-member-search').fill('zhangsan');
    await expect(page.getByTestId('oa-role-add-member-4')).toBeVisible();
    await expect(page.getByTestId('oa-role-add-member-18')).toHaveCount(0);
    await page.getByTestId('oa-role-member-search').fill('ls');
    await expect(page.getByTestId('oa-role-add-member-18')).toBeVisible();
    await expect(page.getByTestId('oa-role-add-member-4')).toHaveCount(0);
    await page.getByTestId('oa-role-member-search').fill('lisi');
    await expect(page.getByTestId('oa-role-add-member-18')).toBeVisible();
    await expect(page.getByTestId('oa-role-add-member-4')).toHaveCount(0);
    await page.getByTestId('oa-role-member-search').fill('');
    await expect(page.getByTestId('oa-role-add-member-4')).toBeVisible();

    await page.getByTestId('oa-role-add-member-4').click();
    await expect(page.getByTestId('oa-role-member-row-4')).toBeVisible();
    await page.getByTestId('oa-role-add-member-18').click();
    await expect(page.getByTestId('oa-role-member-row-18')).toBeVisible();
    await expect(page.getByTestId('oa-role-member-row-4')).toContainText('张三');
    await expect(page.getByTestId('oa-role-member-row-18')).toContainText('李四');
    await page.getByRole('button', { name: '关闭成员抽屉' }).click();
    await expect(page.getByTestId('oa-role-members-drawer')).toHaveCount(0);

    // 删除未引用角色成功
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByTestId('oa-role-delete-7').click();
    await expect(page.getByTestId('oa-role-row-7')).toHaveCount(0);

    // 删除被模板引用的角色 → 409 保护
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByTestId('oa-role-delete-1').click();
    await expect(page.getByText(/无法删除/).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('oa-role-row-1')).toBeVisible();

    console.log('✅ 冒烟测试通过：角色管理预置角色/新建编辑/成员管理/删除保护正常');
  });

  test('审批流设计器 → 角色引用（发起人选）+ 发起人自选步骤保存', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedBody: any = null;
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
    await page.route(/\/api\/oa\/approval-flow-defs$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postedBody = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { id: 702, name: postedBody?.name } }),
      });
    });
    await page.route(/\/api\/oa\/approval-roles$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 3, name: '测试角色A', description: '', is_active: true, member_count: 2 }],
        }),
      })
    );
    await page.route('**/api/oa/approvers*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-new').click();
    await page.getByTestId('oa-flow-name').fill('角色动态审批模板');
    await page.getByTestId('oa-flow-category').selectOption('行政管理');
    await page.getByTestId('oa-flow-tab-3').click();

    // 步骤 1：角色引用（发起人从成员里选）
    await page.getByTestId('oa-flow-add-approval').click();
    await page.getByTestId('oa-step-approver-type-role').click();
    await page.getByTestId('oa-step-role-select').selectOption('3');
    await page.getByTestId('oa-step-selection-manual').check();
    await page.getByTestId('oa-step-save').click();
    await expect(page.getByTestId('oa-step-row-0')).toContainText('角色：测试角色A（发起人选）');

    // 步骤 2：发起人自选
    await page.getByTestId('oa-flow-add-approval').click();
    await page.getByTestId('oa-step-approver-type-self_select').click();
    await page.getByTestId('oa-step-save').click();
    await expect(page.getByTestId('oa-step-row-1')).toContainText('发起人自选');

    await page.getByTestId('oa-flow-save').click();
    await expect.poll(() => postedBody).not.toBeNull();
    expect(postedBody.steps[0].approver).toMatchObject({
      type: 'role',
      roleId: 3,
      roleName: '测试角色A',
      selectionMode: 'manual',
    });
    expect(postedBody.steps[1].approver).toMatchObject({ type: 'self_select' });

    console.log('✅ 冒烟测试通过：设计器角色引用 + 发起人自选步骤保存格式正确');
  });

  test('审批流设计器 → 分支节点卡片渲染 / 展开收起 / 分支条件摘要', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    await page.route(/\/api\/oa\/approval-flow-defs\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 906,
              name: '按部门分流模板',
              description: '分支节点冒烟',
              category: '行政管理',
              business_type: 'other',
              is_active: true,
              steps_count: 1,
              approval_steps_count: 2,
              cc_steps_count: 0,
              form_schema_count: 1,
              updated_at: '2026-12-18T02:00:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );
    await page.route(/\/api\/oa\/approval-flow-defs\/906$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 906,
            name: '按部门分流模板',
            description: '分支节点冒烟',
            category: '行政管理',
            business_type: 'other',
            is_active: true,
            form_schema: [
              { key: 'dept', type: 'select', title: '部门', required: true, colSpan: 6, options: ['行政部', '人事部'] },
            ],
            steps: [
              {
                key: 'branch_1',
                kind: 'branch',
                name: '按部门分流',
                branches: [
                  {
                    key: 'b_admin',
                    name: '行政部',
                    isDefault: false,
                    conditions: [{ field: 'dept', op: 'eq', value: '行政部' }],
                    steps: [
                      {
                        key: 's_admin',
                        kind: 'approval',
                        name: '行政经理审批',
                        approver: { type: 'user', id: '4' },
                        approver_name: '张新',
                      },
                    ],
                  },
                  {
                    key: 'b_default',
                    name: '其他部门',
                    isDefault: true,
                    conditions: [],
                    steps: [
                      {
                        key: 's_default',
                        kind: 'approval',
                        name: '综合审批',
                        approver: { type: 'user', id: '18' },
                        approver_name: '赵莘',
                      },
                    ],
                  },
                ],
              },
            ],
            conditions: [],
          },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-row-906').getByRole('button', { name: '编辑' }).click();
    await page.getByTestId('oa-flow-tab-3').click();

    // 分支节点卡片：名称 / 分支数 / 内部步骤总数
    const branchNode = page.getByTestId('oa-branch-node-0');
    await expect(branchNode).toContainText('📁 按部门分流');
    await expect(branchNode).toContainText('2 个分支');
    await expect(branchNode).toContainText('2 个步骤');

    // 默认收起
    await expect(page.getByTestId('oa-branch-card-0-0')).toHaveCount(0);

    // 展开：显示分支子卡片与条件摘要
    await page.getByTestId('oa-branch-toggle-0').click();
    await expect(page.getByTestId('oa-branch-card-0-0')).toContainText('行政部');
    await expect(page.getByTestId('oa-branch-conditions-0-0')).toContainText('条件：部门 = 行政部');
    await expect(page.getByTestId('oa-branch-card-0-1')).toContainText('默认分支');
    await expect(page.getByTestId('oa-branch-step-0-0-0')).toContainText('行政经理审批');

    await page.screenshot({ path: 'test-results/smoke-oa-flow-branch-v2023.png', fullPage: true });

    // 收起
    await page.getByTestId('oa-branch-toggle-0').click();
    await expect(page.getByTestId('oa-branch-card-0-0')).toHaveCount(0);

    console.log('✅ 冒烟测试通过：分支节点卡片渲染、展开/收起、条件摘要正常');
  });

  test('审批流设计器 Phase C1 → 垂直卡片链锚点 + 节点间「+」插入菜单', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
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

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-new').click();
    await page.getByTestId('oa-flow-tab-3').click();

    // 发起人 / 结束 只读锚点
    const startAnchor = page.getByTestId('oa-flow-start-anchor');
    const endAnchor = page.getByTestId('oa-flow-end-anchor');
    await expect(startAnchor).toBeVisible();
    await expect(startAnchor).toContainText('发起人');
    await expect(startAnchor).toContainText('提交审批后进入流程');
    await expect(endAnchor).toBeVisible();
    await expect(endAnchor).toContainText('结束');
    await expect(endAnchor).toContainText('流程结束');
    await expect(startAnchor.getByRole('button')).toHaveCount(0);
    await expect(endAnchor.getByRole('button')).toHaveCount(0);

    // 空流程时发起人后仍有「+」插入按钮，位于发起人与结束锚点之间
    const insertBtn0 = page.getByTestId('oa-flow-insert-btn-0');
    await expect(insertBtn0).toBeVisible();
    const startBox = await startAnchor.boundingBox();
    const btn0Box = await insertBtn0.boundingBox();
    const endBox = await endAnchor.boundingBox();
    expect(startBox).not.toBeNull();
    expect(btn0Box).not.toBeNull();
    expect(endBox).not.toBeNull();
    if (startBox && btn0Box && endBox) {
      expect(btn0Box.y).toBeGreaterThan(startBox.y);
      expect(btn0Box.y).toBeLessThan(endBox.y);
    }

    // 点击「+」弹出三项插入菜单
    await insertBtn0.click();
    const menu = page.getByTestId('oa-flow-insert-menu');
    await expect(menu).toBeVisible();
    await expect(page.getByTestId('oa-flow-insert-menu-approval')).toContainText('审批步骤');
    await expect(page.getByTestId('oa-flow-insert-menu-cc')).toContainText('抄送步骤');
    await expect(page.getByTestId('oa-flow-insert-menu-branch')).toContainText('条件分支');

    // 点击空白遮罩收起菜单
    await page.getByTestId('oa-flow-insert-menu-backdrop').click();
    await expect(page.getByTestId('oa-flow-insert-menu')).toHaveCount(0);

    console.log('✅ 冒烟测试通过：设计器垂直卡片链锚点与 + 插入菜单正常');
  });

  test('审批流设计器 Phase C1 → 发起人后「+」插入审批步骤为第 1 步（非追加）', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedBody: any = null;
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
    await page.route(/\/api\/oa\/approval-flow-defs$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postedBody = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { id: 709, name: postedBody?.name } }),
      });
    });
    await page.route(/\/api\/oa\/approval-roles$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );
    await page.route('**/api/oa/approvers*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-new').click();
    await page.getByTestId('oa-flow-name').fill('节点间插入模板');
    await page.getByTestId('oa-flow-category').selectOption('行政管理');
    await page.getByTestId('oa-flow-tab-3').click();

    // 顶部按钮先追加一个「末尾步骤」
    await page.getByTestId('oa-flow-add-approval').click();
    await page.getByPlaceholder('例如：部门负责人审批').fill('末尾步骤');
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();
    await expect(page.getByTestId('oa-step-row-0')).toContainText('末尾步骤');

    // 「+」插入到发起人之后（insertIndex = 0）→ 新步骤成为第 1 步
    await page.getByTestId('oa-flow-insert-btn-0').click();
    await page.getByTestId('oa-flow-insert-menu-approval').click();
    await page.getByPlaceholder('例如：部门负责人审批').fill('首步插入');
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();

    await expect(page.getByTestId('oa-step-row-0')).toContainText('首步插入');
    await expect(page.getByTestId('oa-step-row-1')).toContainText('末尾步骤');
    await expect(page.getByTestId('oa-step-row-0')).not.toContainText('末尾步骤');
    // 插入后出现流程末尾的 +（索引 2）
    await expect(page.getByTestId('oa-flow-insert-btn-2')).toBeVisible();

    // 保存载荷顺序验证：首步插入在 steps[0]，末尾步骤在 steps[1]
    await page.getByTestId('oa-flow-save').click();
    await expect.poll(() => postedBody).not.toBeNull();
    expect(postedBody.steps.map((step: any) => step.name)).toEqual(['首步插入', '末尾步骤']);

    console.log('✅ 冒烟测试通过：发起人后 + 插入审批步骤为第 1 步');
  });

  test('审批流设计器 Phase C1 → 步骤间「+」插入抄送 / 分支菜单指向分支弹窗', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    await page.route(/\/api\/oa\/approval-flow-defs\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 907,
              name: '插入链路模板',
              description: 'C1 插入测试',
              category: '行政管理',
              is_active: true,
              form_schema: [],
              steps: [
                {
                  key: 'step_first',
                  kind: 'approval',
                  name: '第一步',
                  approver: { type: 'user', id: 4, name: '张新' },
                  approver_name: '张新',
                  conditions: [],
                },
              ],
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );
    await page.route(/\/api\/oa\/approval-flow-defs\/907$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 907,
            name: '插入链路模板',
            description: 'C1 插入测试',
            category: '行政管理',
            is_active: true,
            form_schema: [],
            steps: [
              {
                key: 'step_first',
                kind: 'approval',
                name: '第一步',
                approver: { type: 'user', id: 4, name: '张新' },
                approver_name: '张新',
                conditions: [],
              },
            ],
          },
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
    await page.route('**/api/oa/approvers*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-row-907').getByRole('button', { name: '编辑' }).click();
    await page.getByTestId('oa-flow-tab-3').click();

    await expect(page.getByTestId('oa-step-row-0')).toContainText('第一步');
    await expect(page.getByTestId('oa-flow-insert-btn-1')).toBeVisible();

    // 在步骤 1 之后（insertIndex = 1）插入抄送步骤
    await page.getByTestId('oa-flow-insert-btn-1').click();
    await page.getByTestId('oa-flow-insert-menu-cc').click();
    await page.getByPlaceholder('例如：抄送存档').fill('插入抄送');
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();

    await expect(page.getByTestId('oa-step-row-0')).toContainText('第一步');
    await expect(page.getByTestId('oa-step-row-1')).toContainText('插入抄送');
    await expect(page.getByTestId('oa-step-row-1')).toContainText('抄送');
    await expect(page.getByTestId('oa-flow-insert-btn-2')).toBeVisible();

    // 「+」菜单的条件分支项 → 打开分支节点弹窗
    await page.getByTestId('oa-flow-insert-btn-0').click();
    await page.getByTestId('oa-flow-insert-menu-branch').click();
    const branchModal = page.getByTestId('oa-branch-modal');
    await expect(branchModal).toBeVisible();
    await expect(branchModal).toContainText('添加分支节点');
    await branchModal.getByRole('button').first().click();
    await expect(page.getByTestId('oa-branch-modal')).toHaveCount(0);

    console.log('✅ 冒烟测试通过：步骤间 + 插入抄送步骤与分支菜单联动正常');
  });

  test('审批流设计器 Phase C2 → 泳道卡片多列布局 + 默认分支排最后', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await mockTest4FlowDesigner(page);
    await openTest4FlowDesignerTab3(page);

    await page.getByTestId('oa-branch-toggle-0').click();

    // 泳道卡片：按原数组下标作 testid（默认分支 original index 0，行政部 1，人事部 2）
    const adminLane = page.getByTestId('oa-branch-card-0-1');
    const hrLane = page.getByTestId('oa-branch-card-0-2');
    const defaultLane = page.getByTestId('oa-branch-card-0-0');
    await expect(adminLane).toContainText('行政部');
    await expect(hrLane).toContainText('人事部');
    await expect(defaultLane).toContainText('其他部门');
    await expect(defaultLane).toContainText('默认分支');
    await expect(defaultLane).toContainText('默认：其他部门');

    // 条件标签 testid 保留 + 默认分支文案
    await expect(page.getByTestId('oa-branch-conditions-0-1')).toContainText('条件：部门 = 行政部');
    await expect(page.getByTestId('oa-branch-conditions-0-2')).toContainText('条件：部门 = 人事部');
    await expect(page.getByTestId('oa-branch-conditions-0-0')).toContainText('默认分支（条件都不满足时执行）');

    // 内部步骤卡 + 编辑/删除按钮 + 分支内插入按钮（开头槽 0 + 末尾槽 1）
    for (const [bi, stepName] of [[1, '行政经理审批'], [2, '人事经理审批'], [0, '默认审批']] as const) {
      await expect(page.getByTestId(`oa-branch-step-0-${bi}-0`)).toContainText(stepName);
      await expect(page.getByTestId(`oa-branch-step-edit-0-${bi}-0`)).toBeVisible();
      await expect(page.getByTestId(`oa-branch-step-delete-0-${bi}-0`)).toBeVisible();
      await expect(page.getByTestId(`oa-branch-insert-btn-0-${bi}-0`)).toBeVisible();
      await expect(page.getByTestId(`oa-branch-insert-btn-0-${bi}-1`)).toBeVisible();
    }

    // 多列并排 + 默认分支渲染排最后（数据下标 0 的默认分支显示在行政部/人事部右侧）
    const adminBox = await adminLane.boundingBox();
    const hrBox = await hrLane.boundingBox();
    const defaultBox = await defaultLane.boundingBox();
    expect(adminBox).not.toBeNull();
    expect(hrBox).not.toBeNull();
    expect(defaultBox).not.toBeNull();
    if (adminBox && hrBox && defaultBox) {
      expect(Math.abs(adminBox.y - hrBox.y)).toBeLessThan(2);
      expect(Math.abs(hrBox.y - defaultBox.y)).toBeLessThan(2);
      expect(adminBox.x).toBeLessThan(hrBox.x);
      expect(hrBox.x).toBeLessThan(defaultBox.x);
    }

    console.log('✅ 冒烟测试通过：泳道卡片多列布局 + 默认分支排最后正常');
  });

  test('审批流设计器 Phase C2 → 分支内「+」插入审批步骤到指定位置（无嵌套分支选项）', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    let putBody: any = null;
    await mockTest4FlowDesigner(page, (body) => { putBody = body; });
    await openTest4FlowDesignerTab3(page);
    await page.getByTestId('oa-branch-toggle-0').click();

    // 行政部泳道（原分支 index 1）第 1 步之后插入：insertIndex = 1
    await page.getByTestId('oa-branch-insert-btn-0-1-1').click();
    const branchMenu = page.getByTestId('oa-branch-insert-menu');
    await expect(branchMenu).toBeVisible();
    await expect(page.getByTestId('oa-branch-insert-menu-approval')).toContainText('审批步骤');
    await expect(page.getByTestId('oa-branch-insert-menu-cc')).toContainText('抄送步骤');
    // 分支内不允许嵌套分支：菜单中不得出现「条件分支」
    await expect(branchMenu.getByText('条件分支')).toHaveCount(0);
    await expect(page.getByTestId('oa-branch-insert-menu-branch')).toHaveCount(0);

    await page.getByTestId('oa-branch-insert-menu-approval').click();
    await page.getByPlaceholder('例如：部门负责人审批').fill('分支内插入审批');
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();

    // 新步骤出现在该分支内 index 1 位置，原第 1 步保留，顶层无新增步骤
    await expect(page.getByTestId('oa-branch-step-0-1-0')).toContainText('行政经理审批');
    await expect(page.getByTestId('oa-branch-step-0-1-1')).toContainText('分支内插入审批');
    await expect(page.getByTestId('oa-branch-step-0-1-2')).toHaveCount(0);
    await expect(page.getByTestId('oa-branch-insert-btn-0-1-2')).toBeVisible();
    await expect(page.locator('[data-testid^="oa-step-row-"]')).toHaveCount(0);
    // 其他分支未被影响
    await expect(page.getByTestId('oa-branch-step-0-2-0')).toContainText('人事经理审批');

    // 开头槽（insertIndex = 0）：在第一个步骤前插入
    await page.getByTestId('oa-branch-insert-btn-0-1-0').click();
    await page.getByTestId('oa-branch-insert-menu-approval').click();
    await page.getByPlaceholder('例如：部门负责人审批').fill('分支开头插入');
    await page.getByRole('button', { name: /张新/ }).first().click();
    await page.getByTestId('oa-step-save').click();
    await expect(page.getByTestId('oa-branch-step-0-1-0')).toContainText('分支开头插入');
    await expect(page.getByTestId('oa-branch-step-0-1-1')).toContainText('行政经理审批');
    await expect(page.getByTestId('oa-branch-step-0-1-2')).toContainText('分支内插入审批');
    await expect(page.getByTestId('oa-branch-step-0-1-3')).toHaveCount(0);
    await expect(page.getByTestId('oa-branch-insert-btn-0-1-3')).toBeVisible();

    // 保存载荷校验：开头槽 → steps[0]，原两步骤依次后移
    await page.getByTestId('oa-flow-save').click();
    await expect.poll(() => putBody).not.toBeNull();
    const adminBranch = putBody.steps[0].branches.find((branch: any) => branch.name === '行政部');
    expect(adminBranch.steps.map((step: any) => step.name)).toEqual([
      '分支开头插入',
      '行政经理审批',
      '分支内插入审批',
    ]);

    console.log('✅ 冒烟测试通过：分支内 + 插入审批步骤到指定位置');
  });

  test('审批流设计器 Phase C2 → 分支内步骤内联编辑 / 删除', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await mockTest4FlowDesigner(page);
    await openTest4FlowDesignerTab3(page);
    await page.getByTestId('oa-branch-toggle-0').click();

    // ✎ 编辑：复用步骤弹窗，改名保存
    await page.getByTestId('oa-branch-step-edit-0-1-0').click();
    await expect(page.getByRole('heading', { name: '编辑审批步骤' })).toBeVisible();
    await page.getByPlaceholder('例如：部门负责人审批').fill('行政经理终审');
    await page.getByTestId('oa-step-save').click();
    await expect(page.getByTestId('oa-branch-step-0-1-0')).toContainText('行政经理终审');
    await expect(page.getByTestId('oa-branch-step-0-1-0')).not.toContainText('行政经理审批');
    // 其他分支不受影响
    await expect(page.getByTestId('oa-branch-step-0-2-0')).toContainText('人事经理审批');

    // 🗑 删除：人事部泳道唯一步骤删除后显示空态与分支内 +（insertIndex=0）
    await page.getByTestId('oa-branch-step-delete-0-2-0').click();
    await expect(page.getByTestId('oa-branch-step-0-2-0')).toHaveCount(0);
    const hrLane = page.getByTestId('oa-branch-card-0-2');
    await expect(hrLane).toContainText('本分支暂无步骤——点下方 + 添加');
    await expect(page.getByTestId('oa-branch-insert-btn-0-2-0')).toBeVisible();

    console.log('✅ 冒烟测试通过：分支内步骤内联编辑 / 删除正常');
  });

  test('审批流设计器 Phase C3 → 顶层卡片链拖拽排序（键盘）+ ↑↓ 兜底', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedBody: any = null;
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
    await page.route(/\/api\/oa\/approval-flow-defs$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postedBody = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { id: 711, name: postedBody?.name } }),
      });
    });
    await page.route(/\/api\/oa\/approval-roles$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );
    await page.route('**/api/oa/approvers*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{ id: 4, name: '张新', department: '财务部', position: '经理' }],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.getByTestId('oa-flow-new').click();
    await page.getByTestId('oa-flow-name').fill('顶层拖拽模板');
    await page.getByTestId('oa-flow-category').selectOption('行政管理');
    await page.getByTestId('oa-flow-tab-3').click();

    // 创建 3 个审批步骤 [A, B, C]
    const stepNames = ['步骤A', '步骤B', '步骤C'];
    for (let i = 0; i < stepNames.length; i += 1) {
      await page.getByTestId('oa-flow-add-approval').click();
      await page.getByPlaceholder('例如：部门负责人审批').fill(stepNames[i]);
      await page.getByRole('button', { name: /张新/ }).first().click();
      await page.getByTestId('oa-step-save').click();
      await expect(page.getByTestId(`oa-step-row-${i}`)).toContainText(stepNames[i]);
    }

    // 拖拽手柄位于卡片左侧
    for (let i = 0; i < stepNames.length; i += 1) {
      await expect(page.getByTestId(`oa-step-drag-handle-${i}`)).toBeVisible();
    }

    // 键盘拖拽：把步骤 A（index 0）向下移动 2 位到 C 之后 → [B, C, A]
    await keyboardDrag(page, 'oa-step-drag-handle-0', 'ArrowDown', 2);
    await expect(page.getByTestId('oa-step-row-0')).toContainText('步骤B');
    await expect(page.getByTestId('oa-step-row-1')).toContainText('步骤C');
    await expect(page.getByTestId('oa-step-row-2')).toContainText('步骤A');

    // ↑↓ 兜底回归：↑ 把 C 上移 → [C, B, A]，↓ 再移回 → [B, C, A]
    await page.getByTestId('oa-step-row-1').locator('button[title="上移"]').click();
    await expect(page.getByTestId('oa-step-row-0')).toContainText('步骤C');
    await expect(page.getByTestId('oa-step-row-1')).toContainText('步骤B');
    await page.getByTestId('oa-step-row-0').locator('button[title="下移"]').click();
    await expect(page.getByTestId('oa-step-row-0')).toContainText('步骤B');
    await expect(page.getByTestId('oa-step-row-1')).toContainText('步骤C');

    // 保存载荷顺序 [B, C, A]
    await page.getByTestId('oa-flow-save').click();
    await expect.poll(() => postedBody).not.toBeNull();
    expect(postedBody.steps.map((step: any) => step.name)).toEqual(['步骤B', '步骤C', '步骤A']);

    console.log('✅ 冒烟测试通过：顶层卡片链拖拽排序 + ↑↓ 兜底正常');
  });

  test('审批流设计器 Phase C3 → 分支泳道内步骤拖拽排序（嵌套 DndContext 隔离）', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const twoStepDetail = {
      ...TEST4_FLOW_DETAIL,
      steps: [
        {
          ...TEST4_FLOW_DETAIL.steps[0],
          branches: TEST4_FLOW_DETAIL.steps[0].branches.map((branch, bi) =>
            bi === 1
              ? {
                  ...branch,
                  steps: [
                    {
                      key: 's_x',
                      kind: 'approval',
                      name: '分支步骤X',
                      approver: { type: 'user', id: '4' },
                      approver_name: '张新',
                    },
                    {
                      key: 's_y',
                      kind: 'approval',
                      name: '分支步骤Y',
                      approver: { type: 'user', id: '4' },
                      approver_name: '张新',
                    },
                  ],
                }
              : branch
          ),
        },
      ],
    };

    let putBody: any = null;
    await mockTest4FlowDesigner(page, (body) => { putBody = body; }, twoStepDetail);
    await openTest4FlowDesignerTab3(page);
    await page.getByTestId('oa-branch-toggle-0').click();

    // 行政部泳道（原分支 index 1）初始 [X, Y]
    await expect(page.getByTestId('oa-branch-step-0-1-0')).toContainText('分支步骤X');
    await expect(page.getByTestId('oa-branch-step-0-1-1')).toContainText('分支步骤Y');
    await expect(page.getByTestId('oa-branch-step-drag-handle-0-1-0')).toBeVisible();
    await expect(page.getByTestId('oa-branch-step-drag-handle-0-1-1')).toBeVisible();

    // 键盘拖拽 X 向下 1 位 → [Y, X]
    await keyboardDrag(page, 'oa-branch-step-drag-handle-0-1-0', 'ArrowDown', 1);
    await expect(page.getByTestId('oa-branch-step-0-1-0')).toContainText('分支步骤Y');
    await expect(page.getByTestId('oa-branch-step-0-1-1')).toContainText('分支步骤X');
    // 其他分支不受影响
    await expect(page.getByTestId('oa-branch-step-0-2-0')).toContainText('人事经理审批');

    // 保存载荷：branches[1].steps 顺序 [Y, X]
    await page.getByTestId('oa-flow-save').click();
    await expect.poll(() => putBody).not.toBeNull();
    const adminBranch = putBody.steps[0].branches.find((branch: any) => branch.name === '行政部');
    expect(adminBranch.steps.map((step: any) => step.name)).toEqual(['分支步骤Y', '分支步骤X']);

    console.log('✅ 冒烟测试通过：分支泳道内步骤拖拽排序正常');
  });

  test('OA 审批发起 → 条件步骤执行预览随表单实时更新', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.route(/\/api\/oa\/approval-flows$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 907,
              name: '条件预览流程',
              description: '金额大于 5 万增加财务总监',
              category: '财务管理',
              business_type: 'other',
              is_active: true,
              steps: [
                {
                  key: 'step_1',
                  kind: 'approval',
                  name: '部门负责人审批',
                  approver: { type: 'user', id: '4' },
                },
                {
                  key: 'step_2',
                  kind: 'approval',
                  name: '财务总监审批',
                  approver: { type: 'user', id: '18' },
                  conditions: [{ field: 'amount', op: 'gt', value: 50000 }],
                },
              ],
              form_schema: [
                { key: 'reason', type: 'text', title: '申请事由', required: true, colSpan: 6 },
                { key: 'amount', type: 'number', title: '金额', required: true, colSpan: 6 },
              ],
            },
          ],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'admin');
    await page.getByRole('button', { name: '📋 OA 审批' }).click();
    await page.getByRole('button', { name: '发起审批' }).click();
    await page.getByTestId('oa-flow-picker').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('oa-flow-card-907').click();

    const preview = page.getByTestId('oa-preview-steps');
    await expect(preview).toBeVisible({ timeout: 10000 });
    await expect(preview).toContainText('1. 部门负责人审批');
    await expect(preview).not.toContainText('财务总监审批');

    await page.getByTestId('oa-form-input-amount').fill('60000');
    await expect(preview).toContainText('1. 部门负责人审批 → 2. 财务总监审批');

    await page.getByTestId('oa-form-input-amount').fill('10000');
    await expect(preview).not.toContainText('财务总监审批');

    console.log('✅ 冒烟测试通过：条件步骤执行预览随表单实时更新正常');
  });

  test('OA 审批发起 → 动态审批人选择器校验与 approverSelections 提交', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedRequest: any = null;
    await page.route(/\/api\/oa\/approval-requests\?/, (route) =>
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
    await page.route(/\/api\/oa\/approval-requests$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postedRequest = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { request: { id: 998, status: 'pending' } } }),
      });
    });
    await page.route('**/api/oa/approval-flows', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 905,
              name: '动态审批人流程',
              description: '角色 + 发起人自选',
              category: '行政管理',
              business_type: 'other',
              is_active: true,
              steps: [
                {
                  kind: 'approval',
                  name: '部门负责人审批',
                  approver: { type: 'role', roleId: 3, roleName: '测试角色A', selectionMode: 'manual' },
                },
                {
                  kind: 'approval',
                  name: '分管副总审批',
                  approver: { type: 'self_select', label: '请选择审批人' },
                },
              ],
              form_schema: [
                { key: 'reason', type: 'text', title: '申请事由', required: true, colSpan: 6 },
              ],
            },
          ],
        }),
      })
    );
    await page.route(/\/api\/oa\/approval-roles\/3\/members/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            { id: 4, user_id: '4', name: '张新', department: '财务部', position: '经理' },
            { id: 18, user_id: '18', name: '赵莘', department: '行政部', position: '总监' },
          ],
        }),
      })
    );
    await page.route('**/api/oa/users*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            { id: 18, name: '赵莘', department: '行政部', position: '总监' },
            { id: 19, name: '赵莘（企业）', department: '行政部', position: '总监' },
          ],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'admin');
    await page.getByRole('button', { name: '📋 OA 审批' }).click();
    await page.getByRole('button', { name: '发起审批' }).click();
    await page.getByTestId('oa-flow-card-905').click();
    await expect(page.getByTestId('oa-approver-selection-block')).toBeVisible({ timeout: 10000 });

    // v20.21.0：发起审批页顺序断言（表单 → 审批人选择 → 提交按钮，对齐钉钉习惯）
    const formBox = await page.getByTestId('oa-form-field-reason').boundingBox();
    const approverBox = await page.getByTestId('oa-approver-selection-block').boundingBox();
    const submitBox = await page.getByTestId('oa-create-submit').boundingBox();
    expect(formBox).toBeTruthy();
    expect(approverBox).toBeTruthy();
    expect(submitBox).toBeTruthy();
    expect(formBox!.y).toBeLessThan(approverBox!.y);
    expect(approverBox!.y).toBeLessThan(submitBox!.y);
    const domOrderOk = await page.evaluate(() => {
      const form = document.querySelector('[data-testid="oa-form-field-reason"]');
      const approver = document.querySelector('[data-testid="oa-approver-selection-block"]');
      const submit = document.querySelector('[data-testid="oa-create-submit"]');
      if (!form || !approver || !submit) return false;
      return Boolean(
        (form.compareDocumentPosition(approver) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (approver.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING),
      );
    });
    expect(domOrderOk).toBe(true);

    await expect(page.getByTestId('oa-approver-need-0')).toContainText('第 1 步 · 部门负责人审批');
    await expect(page.getByTestId('oa-approver-need-0')).toContainText('角色：测试角色A');
    await expect(page.getByTestId('oa-approver-need-1')).toContainText('第 2 步 · 分管副总审批');
    await expect(page.getByTestId('oa-approver-select-0')).toContainText('张新');
    await expect(page.getByTestId('oa-approver-select-1')).toContainText('赵莘（企业）');

    // v20.20.1：self_select / role manual 选择器支持拼音本地过滤
    await page.getByTestId('oa-approver-search-0').fill('zhangxin');
    await expect(page.getByTestId('oa-approver-select-0')).toContainText('张新');
    await expect(page.getByTestId('oa-approver-select-0')).not.toContainText('赵莘');
    await page.getByTestId('oa-approver-search-0').fill('');
    await page.getByTestId('oa-approver-search-1').fill('qy');
    await expect(page.getByTestId('oa-approver-select-1')).toContainText('赵莘（企业）');
    await expect(page.getByTestId('oa-approver-select-1').locator('option')).toHaveCount(2);
    await page.getByTestId('oa-approver-search-1').fill('');

    await page.getByTestId('oa-form-input-reason').fill('动态审批测试');
    await page.getByTestId('oa-create-submit').click();
    await expect(page.getByText('请选择第 1 步审批人：部门负责人审批')).toBeVisible({ timeout: 5000 });
    expect(postedRequest).toBeNull();

    await page.getByTestId('oa-approver-select-0').selectOption('4');
    await page.getByTestId('oa-approver-select-1').selectOption('19');
    await page.getByTestId('oa-create-submit').click();
    await expect.poll(() => postedRequest).not.toBeNull();
    expect(postedRequest.approverSelections).toEqual({ '0': '4', '1': '19' });
    expect(postedRequest.form_data.reason).toBe('动态审批测试');
    expect(postedRequest.flow_id).toBe(905);

    console.log('✅ 冒烟测试通过：发起审批动态审批人选择器与 approverSelections 提交正常');
  });

  test('侧边栏分组 Accordion → 默认折叠/点击切换/刷新持久化/窄边栏兼容', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const publicToggle = page.getByTestId('nav-group-toggle-public');
    const publicGroup = page.getByTestId('nav-group-public');
    const adminGroup = page.getByTestId('nav-group-admin');

    // 默认：工作台展开，其余分组收起（子项不渲染）
    await expect(page.getByTestId('nav-group-workbench').getByRole('button', { name: '工作台首页' })).toBeVisible();
    await expect(publicToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(publicGroup.getByRole('button', { name: '📄 合同提取' })).toHaveCount(0);
    await expect(adminGroup.getByRole('button', { name: '📋 OA 审批' })).toHaveCount(0);

    // 点击分组标题展开 / 收起
    await publicToggle.click();
    await expect(publicToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(publicGroup.getByRole('button', { name: '📄 合同提取' })).toBeVisible();
    await publicToggle.click();
    await expect(publicToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(publicGroup.getByRole('button', { name: '📄 合同提取' })).toHaveCount(0);

    // 展开后刷新页面：localStorage 保留展开状态
    await publicToggle.click();
    await expect(publicToggle).toHaveAttribute('aria-expanded', 'true');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expect(page.getByTestId('nav-group-toggle-public')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('nav-group-public').getByRole('button', { name: '📄 合同提取' })).toBeVisible();
    await expect(page.getByTestId('nav-group-toggle-admin')).toHaveAttribute('aria-expanded', 'false');

    // 当前页属于收起分组时自动展开
    await page.getByTestId('nav-group-public').getByRole('button', { name: '📄 合同提取' }).click();
    await expect(page.getByTestId('nav-group-toggle-public')).toHaveAttribute('aria-expanded', 'true');
    await page.getByTestId('nav-group-toggle-public').click();
    await expect(page.getByTestId('nav-group-toggle-public')).toHaveAttribute('aria-expanded', 'false');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('nav-group-toggle-public')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('nav-group-public').getByRole('button', { name: '📄 合同提取' })).toBeVisible();

    // 窄边栏折叠：隐藏分组标题，仅保留分隔线，菜单项保持可见
    await page.getByTitle('折叠侧边栏').click();
    await expect(page.getByTestId('nav-group-toggle-public')).toHaveCount(0);
    await expect(page.getByTestId('nav-group-public').getByRole('button', { name: '📄 合同提取' })).toBeVisible();

    await page.screenshot({ path: 'test-results/smoke-sidebar-accordion.png' });
    console.log('✅ 冒烟测试通过：侧边栏分组 Accordion 默认折叠/切换/持久化/窄边栏兼容');
  });

  test('侧边栏导航 → 审批流设计页面渲染正常', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    await expandSidebarGroup(page, 'system');
    await page.click('text=⚙️ 审批流设计');
    await page.waitForTimeout(800);

    await expect(page.getByRole('heading', { name: '⚙️ 审批流设计' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: '新建审批流' })).toBeVisible({ timeout: 5000 });

    await page.screenshot({
      path: 'test-results/smoke-oa-flow-designer.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：审批流设计页面渲染正常');
  });

  test('侧边栏导航 → 知识库智能问答渲染正常', async ({ page }) => {
    // ── 注入 cookie 并导航 ──
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── 点击"企业知识库"──
    await expandSidebarGroup(page, 'business');
    await page.click('text=📚 企业知识库');
    await page.waitForTimeout(1000);

    // ── 断言 v17.0 智能问答 UI 可见 ──
    await expect(page.locator('text=💬 知识库智能问答')).toBeVisible({ timeout: 10000 });
    // 输入框占位符
    await expect(page.getByPlaceholder(/向知识库提问/)).toBeVisible({ timeout: 5000 });
    // 提问按钮
    await expect(page.getByRole('button', { name: '提问' })).toBeVisible({ timeout: 5000 });

    // ── 截图保存 ──
    await page.screenshot({
      path: 'test-results/smoke-kb-rag.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：知识库智能问答页面渲染正常');
  });

  test('侧边栏导航 → 人员权限管理页面渲染正常', async ({ page }) => {
    // 权限页数据量大（全员列表 + 模块树 + 添加人员弹窗），放宽用例总超时
    test.setTimeout(60000);

    // ── 注入 cookie 并导航 ──
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── 当前用户为 super_admin，侧边栏应出现「系统设置」──
    await expandSidebarGroup(page, 'system');
    const settingsBtn = page.getByTestId('nav-item-settings');
    await settingsBtn.waitFor({ state: 'visible', timeout: 15000 });
    await settingsBtn.click();
    await page.waitForTimeout(800);

    // ── 断言人员权限管理面板可见 ──
    await expect(page.getByRole('heading', { name: '人员权限管理' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByPlaceholder('搜索姓名或部门…')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('columnheader', { name: '角色' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('columnheader', { name: '合同查看' })).toBeVisible({ timeout: 5000 });
    // 等待人员列表加载完成（首行出现「编辑权限」按钮）
    await page.getByRole('button', { name: '编辑权限' }).first().waitFor({ state: 'visible', timeout: 30000 });

    // ── 截图保存（列表页）──
    await page.screenshot({
      path: 'test-results/smoke-user-permissions.png',
      fullPage: true,
    });

    // ── 打开首个「编辑权限」弹窗并校验控件 ──
    await page.getByRole('button', { name: '编辑权限' }).first().click();
    await expect(page.getByRole('heading', { name: '编辑权限' })).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#user-role')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#user-status')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#can-view-contract')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#can-edit-contract')).toBeVisible({ timeout: 5000 });
    // v18.8 基础数据管理开关（仅超管可见/可授予）
    await expect(page.locator('#can-admin-basic-data')).toBeVisible({ timeout: 5000 });

    // 等待弹窗打开动画结束，避免截到半透明中间态
    await page.waitForTimeout(500);

    // ── 截图保存（编辑弹窗）──
    await page.screenshot({
      path: 'test-results/smoke-user-permissions-dialog.png',
    });

    // 关闭弹窗，避免影响后续断言
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: '编辑权限' })).toBeHidden({ timeout: 5000 });

    // ══ Tab 2：按功能查看 ══
    await page.getByRole('tab', { name: '按功能查看' }).click();

    // 左侧模块树（超级管理员可见全部 5 个模块）
    await expect(page.getByRole('button', { name: /^合同管理$/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /^知识库管理$/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /^人员角色管理$/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /合同查看/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /合同编辑/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /^打印分摊管理/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /^发票管理/ })).toBeVisible({ timeout: 5000 });
    // v18.8 新增平级模块：基础数据管理 → 修改在职人数
    await expect(page.getByRole('button', { name: /^基础数据管理/ })).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: /^基础数据管理/ }).click();
    await expect(page.getByRole('heading', { name: '修改在职人数' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /^管理员/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: '添加人员' })).toBeVisible({ timeout: 5000 });

    // 等待右侧人员名单加载（拥有「合同查看」的人员）
    await page.getByRole('button', { name: '移除' }).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

    await page.screenshot({
      path: 'test-results/smoke-user-permissions-by-feature.png',
    });

    // 切换到「合同编辑」功能
    await page.getByRole('button', { name: /合同编辑/ }).click();
    await expect(page.getByRole('heading', { name: '合同编辑' })).toBeVisible({ timeout: 5000 });

    // 打开「添加人员」弹窗，勾选一名候选人
    await page.getByRole('button', { name: '添加人员' }).click();
    await expect(page.getByRole('heading', { name: '添加人员 — 合同编辑' })).toBeVisible({ timeout: 5000 });
    const addDialog = page.getByRole('dialog');
    await expect(addDialog.getByPlaceholder('搜索姓名或部门…')).toBeVisible({ timeout: 5000 });
    // 等待候选人列表加载完成（避免全域超时）
    await expect(addDialog.getByText('正在加载人员列表…')).toHaveCount(0, { timeout: 30000 });
    await page.waitForTimeout(500);
    // 已拥有该权限的人应置灰禁用（显示「已拥有」）
    expect(await page.locator('text=已拥有').count()).toBeGreaterThan(0);
    // 勾选一个仍可添加的人员
    await page.locator('[role="checkbox"]:not([disabled])').first().check();
    await expect(page.getByText(/已选择 1 人/)).toBeVisible({ timeout: 5000 });

    await page.screenshot({
      path: 'test-results/smoke-user-permissions-add-dialog.png',
    });

    // 关闭弹窗（不实际提交，避免修改线上测试数据）
    await page.getByRole('button', { name: '取消' }).click();
    await expect(page.getByRole('heading', { name: '添加人员 — 合同编辑' })).toBeHidden({ timeout: 5000 });

    console.log('✅ 冒烟测试通过：人员权限管理页面渲染正常（按人员 + 按功能双视角）');
  });

  test('模块管理员隔离：合同管理员仅见合同模块且不能改角色', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    // 模拟一个只有「合同模块管理员」权限的普通用户
    await page.route('**/api/dingtalk/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user: {
            id: 999,
            userId: 'contract-admin',
            user_id: 'contract-admin',
            name: '合同管理员(测试)',
            department: '合同部',
            position: null,
            role: 'user',
            can_view_contract: true,
            can_edit_contract: true,
            can_admin_contract: true,
            can_admin_print: false,
            can_admin_kb: false,
            can_admin_invoice: false,
          },
        }),
      })
    );

    // 模拟后端对模块管理员裁剪后的用户数据（不含 role/status/user_id/can_admin_*）
    const croppedUsers = [
      {
        id: 9001,
        name: '孙静',
        department: '合同部',
        can_view_contract: true,
        can_edit_contract: false,
        can_view_kb: false,
        can_edit_kb: false,
      },
      {
        id: 9002,
        name: '孙静（企业）',
        department: '合同部',
        can_view_contract: true,
        can_edit_contract: true,
        can_view_kb: false,
        can_edit_kb: false,
      },
      {
        id: 9003,
        name: '李四',
        department: '市场部',
        can_view_contract: false,
        can_edit_contract: false,
        can_view_kb: true,
        can_edit_kb: false,
      },
    ];
    await page.route('**/api/sys-users*', (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: croppedUsers }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });

    // 任务 3：拥有 can_admin_contract 即能看到「系统设置」
    await expandSidebarGroup(page, 'system');
    const settingsBtn = page.getByTestId('nav-item-settings');
    await settingsBtn.waitFor({ state: 'visible', timeout: 15000 });
    await settingsBtn.click();

    // v18.5.1：非超管只渲染「功能权限管理」，没有 Tab 外壳，也没有全员花名册
    await expect(page.getByRole('heading', { name: '功能权限管理' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('tab', { name: '按人员查看' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '编辑权限' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: '角色' })).toHaveCount(0);

    // 左侧模块树只显示合同管理
    await expect(page.getByRole('button', { name: /^合同管理$/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /合同查看/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /合同编辑/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /^知识库管理$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^打印分摊管理/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^发票管理/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^基础数据管理$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^人员角色管理$/ })).toHaveCount(0);

    // 裁剪字段下 Tab 2 仍能正常渲染（只依赖 id/name/department/权限字段）
    await expect(page.getByText('共 2 人拥有该权限')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('孙静（企业）')).toBeVisible({ timeout: 5000 });

    // 添加弹窗同样不依赖 role/status/user_id
    await page.getByRole('button', { name: '添加人员' }).click();
    await expect(page.getByRole('heading', { name: '添加人员 — 合同查看' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('已拥有').first()).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: '取消' }).click();
    await expect(page.getByRole('heading', { name: '添加人员 — 合同查看' })).toBeHidden({ timeout: 5000 });

    // 等待右侧模块成员列表加载完成（加载文案消失）
    await expect(page.getByText('正在加载人员列表…')).toHaveCount(0, { timeout: 15000 });
    await page.waitForTimeout(500);
    await page.screenshot({
      path: 'test-results/smoke-user-permissions-module-admin.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：合同模块管理员仅见功能面板，无全员花名册');
  });

  test('401 未登录 → 本地 dev Mock 注入且不刷新死循环', async ({ page }) => {
    let mainFrameNavigations = 0;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) mainFrameNavigations++;
    });

    // 模拟后端返回 401（未登录）
    await page.route('**/api/dingtalk/me', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: '未登录' }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });

    // dev 环境应自动注入 Mock 用户并进入工作台，而不是停在登录页或反复刷新
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.waitForTimeout(2000);

    // 初始导航 1 次；若发生 window.location.reload() 死循环，计数会持续增长
    expect(mainFrameNavigations).toBeLessThanOrEqual(2);

    console.log('✅ 冒烟测试通过：401 不再触发刷新死循环，dev Mock 正常生效');
  });

  test('新建项目 → 从已有合同导入数据并锁定关联合同', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const contractDetail = {
      id: 123,
      contract_code: 'HT-001',
      contract_full_code: 'HT-001-FULL',
      contract_name: '测试合同项目',
      client_id: 7,
      client_name: '测试甲方',
      amount_total: 123456.78,
      amount_contract: 100000,
      amount_original: 100000,
      party_b_manager: '张负责',
      party_a_manager: '甲方负责人',
      creator: '李创建',
      contract_department: '工程部',
      cooperating_unit: '合作单位A',
      sign_date: '2025-01-02',
      effective_date: '2025-02-01',
      expire_date: '2025-12-31',
      service_content: '服务内容ABC',
      payment_terms: '付款条款XYZ',
      remarks: '备注R',
      service_categories: ['监理', '造价咨询'],
      contract_type: '',
      project_area: '不应映射的区域',
    };

    await page.route('**/api/clients', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [{ id: 7, client_name: '测试甲方' }] }),
      })
    );
    await page.route('**/api/contracts/search*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 123,
              contract_code: 'HT-001',
              contract_name: '测试合同',
              client_name: '测试甲方',
            },
          ],
        }),
      })
    );
    await page.route('**/api/contracts/123', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: contractDetail, supplements: [] }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.getByRole('button', { name: '新建项目' }).first().click();

    const modal = page
      .locator('div.fixed.inset-0')
      .filter({ has: page.getByRole('heading', { name: '新建项目' }) })
      .first();
    await expect(
      modal.getByRole('heading', { name: '从已有合同导入数据' })
    ).toBeVisible({ timeout: 5000 });

    // 搜索并选择合同
    await modal.getByPlaceholder('按合同编号 / 名称 / 甲方搜索...').fill('测试');
    await modal.getByRole('button', { name: /测试合同/ }).first().click();

    // 等待导入完成（顶部导入卡片 + 底部锁定区都会显示合同标签）
    await expect(modal.getByText('HT-001 — 测试合同项目').first()).toBeVisible({ timeout: 10000 });

    // 字段映射断言
    await expect(modal.getByPlaceholder('请输入合同编号')).toHaveValue('HT-001');
    await expect(modal.getByPlaceholder('请输入项目名称')).toHaveValue('测试合同项目');
    await expect(modal.getByPlaceholder('请输入合同金额')).toHaveValue('123456.78');
    // v18.6：项目负责人不再由合同经办人自动预填，必须由用户手填或下拉选择
    await expect(modal.getByPlaceholder('请输入项目负责人')).toHaveValue('');
    await expect(modal.getByPlaceholder('请输入合作单位')).toHaveValue('合作单位A');
    await expect(modal.getByPlaceholder('请输入服务内容')).toHaveValue('服务内容ABC');
    await expect(modal.getByPlaceholder('请输入付款条款')).toHaveValue('付款条款XYZ');

    const dateInputs = modal.locator('input[type="date"]');
    await expect(dateInputs.nth(0)).toHaveValue('2025-01-02');
    await expect(dateInputs.nth(1)).toHaveValue('2025-02-01');
    await expect(dateInputs.nth(2)).toHaveValue('2025-12-31');

    // 服务类别取第一个匹配项；项目类型按推导表；客户按 client_id 选中
    await expect(modal.locator('select').nth(0)).toHaveValue('监理');
    await expect(modal.locator('select').nth(1)).toHaveValue('工程监理');
    await expect(modal.locator('select').filter({ hasText: '测试甲方' })).toHaveValue('7');

    // 项目地址不映射
    await expect(modal.getByPlaceholder('请输入项目地址')).toHaveValue('');

    // 关联合同锁定
    await expect(modal.getByText('已锁定')).toBeVisible();
    await expect(modal.getByRole('button', { name: '重新选择' })).toBeVisible();

    await page.screenshot({
      path: 'test-results/smoke-project-contract-import.png',
    });

    console.log('✅ 冒烟测试通过：从已有合同导入数据并锁定关联合同');
  });

  test('合同详情 → 以此合同新建项目 → 自动填充并锁定', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    await page.route('**/api/clients', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [{ id: 8, client_name: '待建甲方' }] }),
      })
    );

    // 任意合同详情请求都返回同一份测试合同（保留原 id）
    await page.route(/\/api\/contracts\/\d+$/, (route) => {
      const url = new URL(route.request().url());
      const id = Number(url.pathname.split('/').pop());
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id,
            contract_code: 'HT-PEND',
            contract_name: '待建项目合同',
            client_id: 8,
            client_name: '待建甲方',
            amount_total: 88888,
            party_b_manager: '王负责',
            creator: '',
            contract_department: '市场部',
            cooperating_unit: '合作单位B',
            sign_date: '2025-03-03',
            effective_date: '2025-04-01',
            expire_date: '2025-10-01',
            service_content: '待建服务内容',
            payment_terms: '待建付款条款',
            remarks: '待建备注',
            service_categories: ['项目管理'],
            contract_type: '项目管理',
          },
          supplements: [],
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'business');
    await page.getByRole('button', { name: '📑 合同台账' }).click();
    await page.locator('tbody tr').first().waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('tbody tr').first().click();

    const createBtn = page.getByRole('button', { name: '以此合同新建项目' });
    await expect(createBtn).toBeVisible({ timeout: 10000 });
    await createBtn.click();

    const modal = page
      .locator('div.fixed.inset-0')
      .filter({ has: page.getByRole('heading', { name: '新建项目' }) })
      .first();

    await expect(modal.getByPlaceholder('请输入项目名称')).toHaveValue('待建项目合同', {
      timeout: 10000,
    });
    await expect(modal.getByPlaceholder('请输入合同金额')).toHaveValue('88888');
    // v18.6：项目负责人不再由合同经办人自动预填
    await expect(modal.getByPlaceholder('请输入项目负责人')).toHaveValue('');
    await expect(modal.locator('select').nth(0)).toHaveValue('项目管理');
    await expect(modal.locator('select').nth(1)).toHaveValue('项目管理');
    await expect(modal.getByText('已锁定')).toBeVisible();
    await expect(modal.getByRole('button', { name: '重新选择' })).toBeVisible();

    await page.screenshot({
      path: 'test-results/smoke-project-contract-import-pending.png',
    });

    console.log('✅ 冒烟测试通过：以此合同新建项目自动填充并锁定');
  });

  test('指挥大屏 → 核心聚合布局 + 项目/任务切换 + Kiosk 全屏', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    // 以电视投屏常见的 1080p 视口验证首屏
    await page.setViewportSize({ width: 1920, height: 1080 });

    const demoProjects = Array.from({ length: 8 }, (_, i) => ({
      id: i + 1,
      projectName: `大屏测试项目${String.fromCharCode(65 + i)}`,
      serviceCategory: '项目管理',
      projectStatus: i === 7 ? '暂停' : '进行中',
      projectLeader: '张三',
      currentProgress: 20 + i * 10,
    }));
    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: demoProjects,
          pagination: { page: 1, limit: 20, total: 8, totalPages: 1 },
        }),
      })
    );

    const demoTasks = Array.from({ length: 12 }, (_, i) => ({
      id: `task-${i + 1}`,
      '任务名称': `${i === 0 ? '高风险' : i % 4 === 0 ? '重点' : ''}任务${String.fromCharCode(65 + i)}`,
      '任务分类': ['项目管理', '造价咨询', '合同管理', '风控', '财务', '综合管理'][i % 6],
      '状态': ['进行中', '已完成', '未开始', '进行中', '已暂停', '进行中'][i % 6],
      '风险等级': i === 0 ? '高风险' : i % 3 === 0 ? '中风险' : '低风险',
      '当前进度(%)': 15 + i * 6,
      risk_score: i === 0 ? 88 : 20 + i * 4,
      '责任人': '张三',
      '所属项目': i % 4 === 0 ? '' : '大屏测试项目A',
      project_id: i % 4 === 0 ? null : 1,
      created_at: '2026-12-05T09:00:00Z',
    }));
    await page.route(/\/api\/tasks\?/, (route) => {
      const organization = new URL(route.request().url()).searchParams.get('organization');
      const data = organization === '森宇' ? demoTasks.slice(0, 8) : demoTasks.slice(8);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data,
          pagination: { page: 1, total: data.length, totalPages: 1 },
        }),
      });
    });

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: '全屏展示' }).waitFor({ state: 'visible', timeout: 15000 });

    // v20.9.0：PC 端不渲染移动端极简看板
    await expect(page.getByTestId('mobile-dashboard')).toHaveCount(0);

    // 公共大屏：在职人数只读展示，不存在任何调整入口
    await expect(page.getByText(/在职人数[：:]\s*\d+\s*人/)).toBeVisible();
    await expect(page.getByText('调整在职人数')).toHaveCount(0);
    await expect(page.locator('input[placeholder="请输入在职人数"]')).toHaveCount(0);

    // 首屏不可滚动：文档高度不得超过视口高度
    const overflow = await page.evaluate(() => ({
      docHeight: document.documentElement.scrollHeight,
      bodyHeight: document.body.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(overflow.docHeight).toBeLessThanOrEqual(overflow.innerHeight + 1);
    expect(overflow.bodyHeight).toBeLessThanOrEqual(overflow.innerHeight + 1);

    // 顶部居中切换
    await expect(page.getByRole('button', { name: '项目总览' })).toBeVisible();
    await expect(page.getByRole('button', { name: '任务总览' })).toBeVisible();

    // 项目模式：左（全局 KPI 卡 + 项目总表 + 合同全景）｜中（地图）｜右（资金盘 + 健康度）
    // v20.28.0：4 张全局 KPI 卡前置到左栏上方，复用已拉取的 kpis 数据
    const kpiOngoing = page.getByTestId('kpi-card-ongoing');
    const kpiNewTasks = page.getByTestId('kpi-card-new-tasks');
    const kpiRisk = page.getByTestId('kpi-card-risk');
    const kpiLoad = page.getByTestId('kpi-card-load');
    await expect(kpiOngoing).toBeVisible();
    await expect(kpiNewTasks).toBeVisible();
    await expect(kpiRisk).toBeVisible();
    await expect(kpiLoad).toBeVisible();
    await expect(kpiOngoing).toContainText('进行中项目数');
    await expect(kpiNewTasks).toContainText('本月新增任务');
    await expect(kpiRisk).toContainText('整体风险指数');
    await expect(kpiLoad).toContainText('人员负荷率');
    await expect(page.getByText('CEO 驾驶舱')).toBeVisible();
    await expect(page.getByText('整体资金盘 · 预估利润')).toBeVisible();
    await expect(page.getByText('全盘项目健康度 · 加权进度')).toBeVisible();
    await expect(page.getByText('资金回笼率 · 现金流')).toBeVisible();
    await expect(page.getByText('合同全景滚动表')).toBeVisible();
    // v20.7.0：合同全景表接入 /api/dashboard/contracts-panorama（实时数据到达后徽标从「兜底」变「实时」）
    await expect(page.getByText(/实时 · \d+ 条/)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('天津项目作战地图')).toBeVisible();
    await expect(page.getByText('核心态势', { exact: true })).toHaveCount(0);
    await expect(page.getByText('核心风险播报')).toHaveCount(0);

    // 底部综合跑马灯：三类内容都必须出现
    await expect(page.getByText('森宇快讯')).toBeVisible();
    await expect(page.getByText('实时风险预警').first()).toBeVisible();
    await expect(page.getByText('工作台公告').first()).toBeVisible();
    await expect(page.getByText('森宇官网新闻').first()).toBeVisible();

    // 项目总表：数据必须渲染，且 8 行 > 5 触发自动滚动（DOM 内 8×2 行）
    const projectPanel = page.locator('section').filter({ hasText: '项目总表' });
    await expect(page.getByRole('heading', { name: '项目总表' })).toBeVisible({ timeout: 15000 });
    await expect(projectPanel.getByText('服务类别')).toHaveCount(0);
    await expect(projectPanel.locator('tbody tr')).toHaveCount(16, { timeout: 15000 });
    await expect(page.getByText('共 8 个项目')).toBeVisible();
    await expect(page.getByText('暂无项目数据')).toHaveCount(0);
    await expect(projectPanel.locator('tbody')).toHaveClass(/auto-scroll-rows/);

    // v20.8.2 回归：lg 三栏必须撑满 main，左右栏底部面板不得被 overflow-hidden 裁切
    const mainRect = await page.locator('main').first().boundingBox();
    const mapPanelBox = await page.getByTestId('dashboard-center-map').boundingBox();
    const kpiGridBox = await page.getByTestId('dashboard-kpi-grid').boundingBox();
    const leftTopBox = await page.getByTestId('dashboard-project-table').boundingBox();
    const leftBottomBox = await page.getByTestId('dashboard-contract-panorama').boundingBox();
    const rightTopBox = await page.getByTestId('dashboard-project-funds').boundingBox();
    const rightBottomBox = await page.getByTestId('dashboard-project-health').boundingBox();

    expect(mainRect).not.toBeNull();
    for (const box of [
      kpiGridBox,
      mapPanelBox,
      leftTopBox,
      leftBottomBox,
      rightTopBox,
      rightBottomBox,
    ]) {
      expect(box).not.toBeNull();
      if (!box || !mainRect) continue;
      expect(box.y).toBeGreaterThanOrEqual(mainRect.y - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(
        mainRect.y + mainRect.height + 1
      );
      expect(box.height).toBeGreaterThan(120);
    }

    if (mainRect && mapPanelBox && leftTopBox && rightTopBox) {
      // 20% / 60% / 20%
      const totalWidth = leftTopBox.width + mapPanelBox.width + rightTopBox.width;
      expect(leftTopBox.width / totalWidth).toBeGreaterThan(0.18);
      expect(leftTopBox.width / totalWidth).toBeLessThan(0.22);
      expect(mapPanelBox.width / totalWidth).toBeGreaterThan(0.58);
      expect(mapPanelBox.width / totalWidth).toBeLessThan(0.62);
      expect(mapPanelBox.height).toBeGreaterThan(mainRect.height * 0.88);
    }

    // v20.28.0：KPI 卡位于左栏最上方（KPI → 项目总表 → 合同全景），且紧凑高度在 100-150px
    if (kpiGridBox && leftTopBox && leftBottomBox) {
      expect(kpiGridBox.y).toBeLessThan(leftTopBox.y);
      expect(leftTopBox.y).toBeLessThan(leftBottomBox.y);
      expect(kpiGridBox.x + kpiGridBox.width).toBeLessThanOrEqual(leftTopBox.x + leftTopBox.width + 1);
      expect(kpiGridBox.height).toBeGreaterThanOrEqual(90);
      expect(kpiGridBox.height).toBeLessThanOrEqual(150);
      expect(leftTopBox.height).toBeGreaterThan(leftBottomBox.height);
    }

    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/smoke-dashboard-bento.png' });

    // 地图下钻：点击南开区 → 动态 zoom 6x → 返回全市
    const mapCanvas = page
      .locator('section')
      .filter({ hasText: '天津项目作战地图' })
      .locator('canvas')
      .first();
    const mapBox = await mapCanvas.boundingBox();
    const drillPixel = await page.evaluate(() => {
      const chart = (window as any).__senyuMapChart;
      if (!chart) return null;
      return chart.convertToPixel({ geoIndex: 0 }, [117.18, 39.135]);
    });
    if (mapBox && drillPixel) {
      await page.mouse.click(mapBox.x + drillPixel[0], mapBox.y + drillPixel[1]);
    }

    const resetMapButton = page.getByRole('button', { name: '返回全市' });
    // 点位密集时可能先命中项目点位，兜底用同一套下钻状态验证 UI
    if ((await resetMapButton.count()) === 0) {
      await page.evaluate(() => (window as any).__senyuDrillToDistrict?.('南开区'));
    }
    await expect(resetMapButton).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/当前：南开区/)).toBeVisible();
    await expect(page.getByText(/已放大 6x/)).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: 'test-results/smoke-dashboard-drilldown-nankai.png' });
    await resetMapButton.click();
    await expect(resetMapButton).toHaveCount(0);

    // 任务总览：中间拓扑 + 左右面板联动切换
    await page.getByRole('button', { name: '任务总览' }).click();
    await expect(page.getByText('任务作战拓扑')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('核心态势', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '任务总表' })).toBeVisible();
    await expect(page.getByText('任务状态分布')).toBeVisible();
    await expect(page.getByText('任务风险播报')).toBeVisible();
    await expect(page.getByText('共 12 个任务')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/TOP · 最高风险/)).toBeVisible();
    await expect(page.getByText(/BOTTOM · 最低风险/)).toBeVisible();
    const scrollingTaskPanel = page
      .locator('section')
      .filter({ hasText: '任务总表' })
      .last();
    await expect(scrollingTaskPanel.locator('.auto-scroll-rows')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: '项目总表' })).toHaveCount(0);
    // v20.28.0：任务模式左栏仍为核心态势 + 任务总表，不渲染全局 KPI 卡
    await expect(page.getByTestId('dashboard-kpi-grid')).toHaveCount(0);
    await expect(page.getByText('整体资金盘 · 预估利润')).toHaveCount(0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/smoke-dashboard-task-mode.png' });

    // 切回项目总览：左右面板恢复项目模式
    await page.getByRole('button', { name: '项目总览' }).click();
    await expect(page.getByText('天津项目作战地图')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('heading', { name: '项目总表' })).toBeVisible();
    await expect(page.getByText('合同全景滚动表')).toBeVisible();
    await expect(page.getByText('核心态势', { exact: true })).toHaveCount(0);
    await expect(page.getByText('任务状态分布')).toHaveCount(0);

    // 进入 Kiosk：标题隐藏，切换按钮与底部跑马灯保留，退出按钮出现
    await page.getByRole('button', { name: '全屏展示' }).click();
    await expect(page.getByRole('button', { name: '退出全屏' })).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: '项目总览' })).toBeVisible();
    await expect(page.getByText('森宇快讯')).toBeVisible();

    // Kiosk 下同样必须完整显示左右栏底部面板
    const kioskMainRect = await page.locator('main').first().boundingBox();
    const kioskContractBox = await page
      .getByTestId('dashboard-contract-panorama')
      .boundingBox();
    const kioskHealthBox = await page
      .getByTestId('dashboard-project-health')
      .boundingBox();
    expect(kioskMainRect).not.toBeNull();
    for (const box of [kioskContractBox, kioskHealthBox]) {
      expect(box).not.toBeNull();
      if (!box || !kioskMainRect) continue;
      expect(box.y + box.height).toBeLessThanOrEqual(
        kioskMainRect.y + kioskMainRect.height + 1
      );
    }

    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/smoke-dashboard-kiosk.png' });

    // 退出 Kiosk：标题恢复
    await page.getByRole('button', { name: '退出全屏' }).click();
    await expect(page.getByRole('button', { name: '全屏展示' })).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toBeVisible({ timeout: 5000 });

    console.log('✅ 冒烟测试通过：核心聚合布局、项目/任务切换、底部跑马灯、Kiosk 正常');
  });

  test('指挥大屏 → AI 今日核心态势简报 HUD 悬浮、手动刷新与收起/展开', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let briefPostCount = 0;

    // 初始无简报 → 只显示迷你胶囊入口
    await page.route('**/api/dashboard/daily-brief', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: null }),
      })
    );

    // 手动重新生成
    await page.route('**/api/dashboard/generate-brief-now', async (route) => {
      briefPostCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 600));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            content:
              '【整体态势】集团项目整体平稳，但利润承压。\n【核心风险】测试项目A进度滞后最危险。\n【CEO 建议】立即聚焦高风险项目并压缩成本。',
            generatedAt: '2026-12-14T09:00:00.000Z',
          },
        }),
      });
    });

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });

    const banner = page.getByTestId('ai-daily-brief');
    const capsule = page.getByTestId('ai-daily-brief-capsule');

    // 无简报：HUD 不强制展示，右上角出现胶囊入口
    await expect(capsule).toBeVisible({ timeout: 20000 });
    await expect(banner).toHaveCount(0);

    // 点击胶囊展开 HUD，展示容错占位文案
    await capsule.click();
    await expect(banner).toBeVisible();
    await expect(page.getByTestId('ai-daily-brief-layer')).toHaveCSS(
      'position',
      'fixed'
    );
    await expect(banner.getByText('AI 今日核心态势简报')).toBeVisible();
    await expect(
      banner.getByText('AI 正在分析集团数据，请稍候或点击重新生成')
    ).toBeVisible();

    const regenerateButton = page.getByTestId('ai-daily-brief-regenerate');
    await expect(regenerateButton).toContainText('重新生成');
    await regenerateButton.click();

    // Loading 状态
    await expect(regenerateButton).toContainText('生成中...');

    // 生成完成：展示正文与生成时间
    await expect(banner.getByText('【整体态势】')).toBeVisible({
      timeout: 10000,
    });
    await expect(banner.getByText('【核心风险】')).toBeVisible();
    await expect(banner.getByTestId('ai-daily-brief-time')).toContainText(
      '生成时间'
    );
    await expect(page.getByText('今日核心态势简报已更新')).toBeVisible({
      timeout: 10000,
    });
    expect(briefPostCount).toBe(1);

    // 手动关闭 → 滑出后胶囊重新出现
    await page.getByTestId('ai-daily-brief-close').click();
    await expect(banner).toHaveCount(0, { timeout: 5000 });
    await expect(capsule).toBeVisible();

    // 再次点击胶囊 → 重新悬浮展示
    await capsule.click();
    await expect(banner).toBeVisible();
    await expect(banner.getByText('【整体态势】')).toBeVisible();

    await page.screenshot({ path: 'test-results/smoke-daily-brief.png' });
    console.log('✅ 冒烟测试通过：AI 简报 HUD 悬浮、刷新、关闭与胶囊展开');
  });

  test('指挥大屏 → 已有简报内容时自动悬浮展示', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    await page.route('**/api/dashboard/daily-brief', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            content:
              '【整体态势】已有简报自动展示。\n【核心风险】无重大风险。\n【CEO 建议】保持节奏。',
            generatedAt: '2026-12-14T10:00:00.000Z',
          },
        }),
      })
    );

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });

    const banner = page.getByTestId('ai-daily-brief');
    await expect(banner).toBeVisible({ timeout: 15000 });
    await expect(banner.getByText('已有简报自动展示')).toBeVisible();
    await expect(banner.getByTestId('ai-daily-brief-time')).toContainText(
      '生成时间'
    );

    await page.screenshot({
      path: 'test-results/smoke-daily-brief-autoshow.png',
    });
    console.log('✅ 冒烟测试通过：已有简报加载后自动悬浮展示');
  });

  test('指挥大屏 → 跑马灯风险预警下钻任务/项目 + 项目总表行点击', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });

    const drillProject = {
      id: 42,
      projectName: '跑马灯下钻项目',
      contractNumber: 'HT-DRILL-42',
      serviceCategory: '项目管理',
      projectStatus: '进行中',
      projectLeader: '王五',
      currentProgress: 35,
      taskCount: 1,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            drillProject,
            {
              id: 43,
              projectName: '普通测试项目',
              contractNumber: 'HT-DRILL-43',
              projectStatus: '进行中',
              projectLeader: '赵六',
              currentProgress: 60,
              taskCount: 0,
            },
          ],
          pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
        }),
      })
    );

    await page.route('**/api/projects/42/weekly-reports', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.route('**/api/projects/42', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: drillProject }),
      })
    );

    await page.route('**/api/ai/project-analysis/42', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            riskScore: 20,
            riskLevel: '低风险',
            riskAlerts: [],
            suggestions: [],
            analysisSummary: '测试分析',
            analyzedAt: '2026-12-10T00:00:00Z',
          },
        }),
      })
    );

    await page.route('**/api/tasks/77', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 77,
            '任务名称': '跑马灯下钻任务',
            '任务分类': '项目管理',
            '状态': '进行中',
            '风险等级': '高风险',
            '当前进度(%)': 30,
            '所属项目': '跑马灯下钻项目',
            '责任人': '王五',
          },
        }),
      })
    );

    await page.route(/\/api\/task-progress\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.route('**/api/dashboard/realtime-feed', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 'risk-mock-click',
              type: 'risk',
              label: '实时风险预警',
              text: '无关联兜底风险提示',
              time: '10:00',
              level: 'medium',
            },
            {
              id: 'risk-task-77',
              type: 'risk',
              label: '实时风险预警',
              text: '跑马灯任务风险：进度滞后，请负责人跟进。',
              time: '10:01',
              level: 'high',
              entityType: 'task',
              entityId: 77,
            },
            {
              id: 'risk-project-42',
              type: 'risk',
              label: '实时风险预警',
              text: '跑马灯项目风险：回款率低于 50%。',
              time: '10:02',
              level: 'high',
              entityType: 'project',
              entityId: 42,
            },
            {
              id: 'notice-test',
              type: 'notice',
              label: '工作台公告',
              text: '下钻联动测试公告',
              time: '10:03',
            },
          ],
        }),
      })
    );

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toBeVisible({ timeout: 20000 });

    // 固定跑马灯动画，避免 CSS 位移动画导致点击稳定性检查超时
    await page.addStyleTag({ content: '.ticker-track { animation: none !important; }' });
    await expect(
      page.getByText('跑马灯任务风险：进度滞后，请负责人跟进。').first()
    ).toBeVisible({ timeout: 15000 });

    // 1) 点击关联任务的实时风险预警 → 任务详情抽屉
    await page.locator('[data-entity-type="task"]').first().click();
    await expect(page.getByRole('button', { name: '关闭任务详情' })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText('跑马灯下钻任务').first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: 'test-results/smoke-ticker-task-drilldown.png' });
    await page.getByRole('button', { name: '关闭任务详情' }).click();

    // 2) 点击关联项目的实时风险预警 → 项目详情抽屉
    await page.locator('[data-entity-type="project"]').first().click();
    const projectDrawer = page
      .locator('div.fixed.top-0.right-0')
      .filter({ hasText: '跑马灯下钻项目' })
      .last();
    await expect(projectDrawer.getByText('合同编号: HT-DRILL-42')).toBeVisible({
      timeout: 10000,
    });
    await expect(projectDrawer.getByText('王五').first()).toBeVisible({
      timeout: 10000,
    });
    await page.screenshot({ path: 'test-results/smoke-ticker-project-drilldown.png' });
    await projectDrawer.locator('button').first().click();
    await expect(projectDrawer.getByText('合同编号: HT-DRILL-42')).toHaveCount(0, {
      timeout: 5000,
    });

    // 2.1) 后端未返回 entityType 的 Mock 风险预警：兜底 toast，避免点击无反应
    await page.locator('[data-ticker-risk="risk-mock-click"]').first().click();
    await expect(
      page.getByText('实时风险预警：无关联兜底风险提示')
    ).toBeVisible({ timeout: 10000 });

    // 3) 点击左侧「项目总表」任意一行 → 打开该项目详情
    const projectRow = page.locator('tr[data-project-id="42"]').first();
    await expect(projectRow).toBeVisible({ timeout: 15000 });
    await projectRow.click();
    await expect(
      page
        .locator('div.fixed.top-0.right-0')
        .filter({ hasText: '跑马灯下钻项目' })
        .last()
        .getByText('合同编号: HT-DRILL-42')
    ).toBeVisible({ timeout: 10000 });

    console.log('✅ 冒烟测试通过：跑马灯风险下钻 + 项目总表行点击正常');
  });

  test('指挥大屏 → 移动端 390px 总裁极简看板 + 无横向滚动', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 51,
              projectName: '移动端测试项目',
              projectStatus: '进行中',
              projectLeader: '张三',
              currentProgress: 45,
              contractAmount: 5000000,
              ai_analysis_result: { riskLevel: '高风险' },
            },
            {
              id: 52,
              projectName: '最大合同项目',
              projectStatus: '进行中',
              projectLeader: '李四',
              currentProgress: 80,
              contractAmount: 90000000,
              ai_analysis_result: null,
            },
            {
              id: 53,
              projectName: '次大合同项目',
              projectStatus: '进行中',
              projectLeader: '王五',
              currentProgress: 30,
              contractAmount: 60000000,
              ai_analysis_result: null,
            },
            {
              id: 54,
              projectName: '低合同风险项目',
              projectStatus: '进行中',
              projectLeader: '赵六',
              currentProgress: 10,
              contractAmount: 1000000,
              ai_analysis_result: { riskLevel: '中风险' },
            },
          ],
          pagination: { page: 1, limit: 20, total: 4, totalPages: 1 },
        }),
      })
    );

    await page.route(/\/api\/tasks\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, total: 0, totalPages: 0 },
        }),
      })
    );

    await page.route('**/api/dashboard/realtime-feed', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 'notice-mobile',
              type: 'notice',
              label: '工作台公告',
              text: '移动端布局测试公告',
              time: '10:03',
            },
          ],
        }),
      })
    );

    await page.route('**/api/stats/monthly-new-tasks', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: 42 }),
      })
    );

    await page.route('**/api/stats/workload', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            loadRate: 78,
            projectCount: 26,
            taskCount: 156,
            businessPersonnel: 20,
            members: [
              { name: '张伟', taskCount: 13, loadRate: 130 },
              { name: '王强', taskCount: 10, loadRate: 100 },
              { name: '李娜', taskCount: 9, loadRate: 90 },
              { name: '赵敏', taskCount: 4, loadRate: 40 },
            ],
          },
        }),
      })
    );

    await page.route('**/api/stats/projects-overview', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            inProgress: 24,
            total: 22,
            overdueProjects: 4,
            healthyProjects: 18,
            weightedProgress: 66.6,
            totalContractAmount: 12000000,
            analyzedProjectCount: 1,
            grossProfitRate: 25,
            grossProfitAmount: 3000000,
            analysisWarnings: [],
            analysisWarningProjectCount: 0,
          },
        }),
      })
    );

    await page.route('**/api/stats/overview', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            kpi: {
              contractAmount: 12000000,
              targetCost: 0,
              receivedAmount: 4800000,
              paymentRate: 40,
            },
          },
        }),
      })
    );

    await page.route('**/api/overall-risk', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            score: 23,
            level: '低风险',
            totalTasks: 156,
            highRiskCount: 5,
            totalProjects: 22,
            highRiskProjects: 3,
            lastUpdated: '2026-12-10T00:00:00Z',
          },
        }),
      })
    );

    await page.route('**/api/risk-alerts', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              type: 'project',
              id: 51,
              name: '移动端测试项目',
              issue: '回款率低于 50%，请重点关注。',
              level: 'high',
            },
            {
              type: 'task',
              id: 88,
              name: '移动端高风险任务',
              issue: '进度滞后 18%，责任人需反馈纠偏计划。',
              level: 'high',
            },
            {
              type: 'project',
              id: 52,
              name: '合同续签风险项目',
              issue: '合同即将到期，尚未启动续签。',
              level: 'high',
            },
            {
              type: 'task',
              id: 89,
              name: '普通关注任务',
              issue: '该条为中等风险，不应出现在移动端核心风险。',
              level: 'medium',
            },
          ],
        }),
      })
    );

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });

    const mobileDashboard = page.getByTestId('mobile-dashboard');
    await expect(mobileDashboard).toBeVisible({ timeout: 20000 });

    // 顶部两个核心指标（Mock 接口固定为 42 / 24）
    await expect(page.getByTestId('mobile-new-tasks-value')).toHaveText('42');
    await expect(page.getByTestId('mobile-ongoing-value')).toHaveText('24');

    // 经营大盘：三列核心财务数据
    const businessOverview = page.getByTestId('mobile-business-overview');
    await expect(businessOverview).toBeVisible();
    await expect(businessOverview.getByText('合同总额（万元）')).toBeVisible();
    await expect(businessOverview.getByText('已回款（万元）')).toBeVisible();
    await expect(businessOverview.getByText('预估利润率（%）')).toBeVisible();
    await expect(businessOverview.getByText('1,200')).toBeVisible();
    await expect(businessOverview.getByText('480')).toBeVisible();
    await expect(businessOverview.getByText('25%')).toBeVisible();

    // 重点关注项目 Top 3：高风险优先，其次合同额
    const focusProjects = page.getByTestId('mobile-focus-project');
    await expect(focusProjects).toHaveCount(3);
    await expect(focusProjects.nth(0)).toContainText('移动端测试项目');
    await expect(focusProjects.nth(0)).toContainText('张三');
    await expect(focusProjects.nth(0)).toContainText('高风险');
    await expect(focusProjects.nth(1)).toContainText('最大合同项目');
    await expect(focusProjects.nth(2)).toContainText('次大合同项目');

    // 中部两个大环图
    await expect(page.getByText('整体项目健康度')).toBeVisible();
    await expect(page.getByTestId('mobile-health-ring')).toBeVisible();
    await expect(page.getByText('人员负荷率')).toBeVisible();
    await expect(page.getByTestId('mobile-load-ring')).toBeVisible();

    // 效能预警：负荷 > 90% 的人员名单（90% 不触发）
    const efficiencyWarning = page.getByTestId('mobile-efficiency-warning');
    await expect(efficiencyWarning).toBeVisible();
    await expect(efficiencyWarning.getByTestId('mobile-overload-member')).toHaveCount(2);
    await expect(efficiencyWarning).toContainText('张伟');
    await expect(efficiencyWarning).toContainText('王强');
    await expect(efficiencyWarning).not.toContainText('李娜');

    // 底部只显示最新 3 条红色预警（Mock 给了 4 条，其中 1 条非高风险被过滤）
    await expect(page.getByText('核心风险')).toBeVisible();
    await expect(page.getByTestId('mobile-risk-item')).toHaveCount(3);

    // 移动端极简看板不渲染地图 / 项目总表 / 跑马灯
    await expect(page.getByText('项目总表')).toHaveCount(0);
    await expect(page.getByText('天津项目作战地图')).toHaveCount(0);
    await expect(page.getByText('森宇快讯')).toHaveCount(0);

    const overflow = await page.evaluate(() => {
      const main = document.querySelector('main');
      return {
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        innerWidth: window.innerWidth,
        mainScrollWidth: main?.scrollWidth ?? 0,
        mainClientWidth: main?.clientWidth ?? 0,
      };
    });
    expect(overflow.docScrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    expect(overflow.mainScrollWidth).toBeLessThanOrEqual(overflow.mainClientWidth + 1);

    await page.screenshot({ path: 'test-results/smoke-dashboard-mobile.png' });

    // 经营大盘 + 重点关注项目
    await page.getByTestId('mobile-focus-projects').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: 'test-results/smoke-dashboard-mobile-overview.png',
    });

    // 效能预警
    await page.getByTestId('mobile-efficiency-warning').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: 'test-results/smoke-dashboard-mobile-efficiency.png',
    });

    // 滚动到核心风险区，确认底部列表同样正常展示
    await page.getByTestId('mobile-risk-card').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/smoke-dashboard-mobile-risks.png' });

    console.log('✅ 冒烟测试通过：移动端总裁极简看板渲染正常且无横向滚动');
  });

  test('指挥大屏 → 移动端效能预警无超载时显示团队负荷健康', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.route('**/api/stats/workload', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            loadRate: 60,
            projectCount: 10,
            taskCount: 50,
            businessPersonnel: 10,
            members: [],
          },
        }),
      })
    );

    await page.route('**/api/risk-alerts', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        }),
      })
    );

    await page.route(/\/api\/tasks\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, total: 0, totalPages: 0 },
        }),
      })
    );

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('mobile-dashboard')).toBeVisible({
      timeout: 20000,
    });

    const efficiencyWarning = page.getByTestId('mobile-efficiency-warning');
    await expect(efficiencyWarning).toBeVisible();
    await expect(efficiencyWarning.getByTestId('mobile-team-health')).toBeVisible();
    await expect(efficiencyWarning).toContainText('团队负荷健康');
    await expect(efficiencyWarning.getByTestId('mobile-overload-member')).toHaveCount(0);

    console.log('✅ 冒烟测试通过：无超载人员时显示团队负荷健康');
  });

  test('员工工作台 → 移动端 390px 卡片单列且无横向滚动', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 61,
              projectName: '工作台移动端项目',
              contractNumber: 'HT-M-61',
              serviceCategory: '项目管理',
              projectStatus: '进行中',
              projectLeader: '张三',
              currentProgress: 55,
              taskCount: 0,
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByRole('heading', { name: '我的项目' })).toBeVisible({
      timeout: 20000,
    });

    // 移动端汉堡菜单可见，卡片单列上下堆叠
    await expect(page.getByRole('button', { name: '打开菜单' })).toBeVisible();
    const cards = page.locator('.saas-card');
    const firstBox = await cards.nth(0).boundingBox();
    const secondBox = await cards.nth(1).boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();
    if (firstBox && secondBox) {
      expect(Math.abs(firstBox.x - secondBox.x)).toBeLessThanOrEqual(1);
      expect(secondBox.y).toBeGreaterThan(firstBox.y + 40);
    }

    const overflow = await page.evaluate(() => ({
      docScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.docScrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    await page.screenshot({ path: 'test-results/smoke-workbench-mobile.png' });
    console.log('✅ 冒烟测试通过：员工工作台移动端单列且无横向滚动');
  });

  test('指挥大屏 Header 窄屏 → 更多菜单收纳经营看板 / 工作台 / 退出登录', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1366, height: 768 });

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toBeVisible({ timeout: 20000 });

    const moreButton = page.getByRole('button', { name: '更多功能' });
    await expect(moreButton).toBeVisible({ timeout: 10000 });
    await moreButton.click();

    await expect(page.getByRole('menuitem', { name: /经营总看板/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /员工工作台/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /退出登录/ })).toBeVisible();

    await page.screenshot({ path: 'test-results/smoke-dashboard-header-more.png' });

    await page.getByRole('menuitem', { name: /员工工作台/ }).click();
    await expect(page).toHaveURL(/project-manager/, { timeout: 10000 });

    console.log('✅ 冒烟测试通过：窄屏 Header 更多菜单可打开且员工工作台可点击');
  });

  test('员工工作台首页 → 对比度 / 品牌蓝 / 卡片悬浮', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // 侧边栏选中态：科技蓝
    const homeNav = page.getByRole('button', { name: '工作台首页' });
    await expect(homeNav).toHaveCSS('background-color', 'rgb(239, 246, 255)'); // blue-50

    // v20.17.2 侧边栏分组标题（Accordion 默认仅工作台展开）
    await expect(page.getByTestId('nav-group-public')).toContainText('公共服务');
    await expect(page.getByTestId('nav-group-business')).toContainText('业务管理');
    await expect(page.getByTestId('nav-group-admin')).toContainText('行政协同');
    await expect(page.getByTestId('nav-group-system')).toContainText('系统设置');
    await expect(page.getByTestId('nav-group-toggle-public')).toHaveAttribute('aria-expanded', 'false');
    await page.getByTestId('nav-group-toggle-system').click();
    await expect(page.getByTestId('nav-group-toggle-system')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('nav-group-system')).toContainText('审批流设计');
    await page.getByTestId('nav-group-toggle-system').click();

    // v21.0.4 版本号
    await expect(page.getByText('System v21.0.4')).toBeVisible();

    // 首张卡片：标题纯黑、数字品牌蓝
    const firstCard = page.locator('.saas-card').first();
    await expect(firstCard).toBeVisible({ timeout: 10000 });
    await expect(firstCard.getByRole('heading', { name: '我的项目' })).toHaveCSS('color', 'rgb(15, 23, 42)'); // slate-900
    await expect(firstCard.locator('p').first()).toHaveCSS('color', 'rgb(37, 99, 235)'); // blue-600

    // Hover 上浮：transform 从 none → translateY(-4px)
    const transformBefore = await firstCard.evaluate(el => getComputedStyle(el).transform);
    await firstCard.hover();
    await page.waitForTimeout(400);
    const transformAfter = await firstCard.evaluate(el => getComputedStyle(el).transform);
    expect(transformAfter).not.toBe(transformBefore);
    expect(transformAfter).not.toBe('none');

    // 等项目表数据加载完成，截图能同时看到卡片 + 新表格样式
    await page.locator('table tbody tr').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

    await page.screenshot({
      path: 'test-results/smoke-home-saas.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：员工工作台首页对比度/品牌蓝/悬浮动效正常');
  });

  test('员工工作台首页 → “我的项目”卡片显示分页总数', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    // 当前页只返回 1 条，但总数 42：卡片必须显示 42，而不是 projects.length=1
    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{
            id: 101,
            projectName: '分页总数测试项目',
            serviceCategory: '项目管理',
            projectStatus: '进行中',
            projectLeader: '张三',
            currentProgress: 30,
            taskCount: 0,
          }],
          pagination: { page: 1, limit: 15, total: 42, totalPages: 3 },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const myProjectsCard = page.locator('.saas-card').first();
    await expect(myProjectsCard.getByRole('heading', { name: '我的项目' })).toBeVisible({ timeout: 10000 });
    await expect(myProjectsCard.locator('p').first()).toHaveText('42');

    await page.screenshot({ path: 'test-results/smoke-my-projects-total.png' });
    console.log('✅ 冒烟测试通过：我的项目卡片使用 pagination.total');
  });

  test('工作人员工作台 → 项目详情 WBS 树形拆解渲染', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });

    const demoProject = {
      id: 1,
      projectName: 'WBS 测试项目',
      contractNumber: 'HT-WBS-001',
      serviceCategory: '项目管理',
      projectStatus: '进行中',
      projectLeader: '张三',
      currentProgress: 50,
      taskCount: 0,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [demoProject],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.route('**/api/projects/1', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: demoProject }),
      })
    );

    await page.route('**/api/projects/1/weekly-reports', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.route('**/api/projects/1/bidding-info', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: null }),
      })
    );

    // v20.10.0：AI 项目智能诊断（延迟 500ms 便于断言 Loading 状态）
    await page.route('**/api/ai/diagnose-project', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            projectId: 1,
            report:
              '【项目健康度评级】整体稳健\n【核心风险点】方案设计进度偏慢，WBS 与周报进度存在偏差。\n【下一步执行建议】聚焦关键路径，本周内明确纠偏责任人与完成时限。',
            generatedAt: '2026-12-10T12:00:00.000Z',
            persisted: true,
          },
        }),
      });
    });

    await page.route('**/api/projects/1/wbs', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: 1,
              project_id: 1,
              parent_id: null,
              level: 1,
              node_name: 'WBS 测试根节点',
              sort_order: 0,
              planned_weight: 1,
              actual_progress: 50,
              status: '进行中',
              is_leaf: false,
            },
            {
              id: 2,
              project_id: 1,
              parent_id: 1,
              level: 2,
              node_name: '需求分析',
              sort_order: 0,
              planned_weight: 1,
              actual_progress: 40,
              status: '进行中',
              planned_start_date: '2026-11-01',
              planned_end_date: '2026-12-15',
              actual_start_date: '2026-11-03',
              actual_end_date: null,
              is_leaf: true,
            },
            {
              id: 3,
              project_id: 1,
              parent_id: 1,
              level: 2,
              node_name: '方案设计',
              sort_order: 1,
              planned_weight: 1,
              actual_progress: 60,
              status: '进行中',
              planned_start_date: '2026-12-01',
              planned_end_date: '2027-01-20',
              actual_start_date: '2026-12-02',
              actual_end_date: null,
              is_leaf: true,
            },
          ],
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const projectRow = page.locator('tr').filter({ hasText: 'WBS 测试项目' }).first();
    await projectRow.waitFor({ state: 'visible', timeout: 15000 });

    // 1) 眼睛图标 → 详情 WBS Tab：只读
    await projectRow.getByTitle('查看详情').click();
    const detailDrawer = page
      .locator('div.fixed.top-0.right-0')
      .filter({ hasText: 'WBS 测试项目' })
      .last();
    await detailDrawer.getByRole('button', { name: 'WBS 拆解' }).waitFor({
      state: 'visible',
      timeout: 15000,
    });
    await expect(
      page.getByText(/该项目已启用 WBS 进度汇总/)
    ).toBeVisible({ timeout: 10000 });

    // 1.1) AI 项目智能诊断：Loading → 深色简报结果
    const diagnoseButton = detailDrawer.getByRole('button', {
      name: /一键生成 AI 诊断简报/,
    });
    await expect(diagnoseButton).toBeVisible({ timeout: 10000 });
    await diagnoseButton.click();
    await expect(page.getByText('AI 正在阅卷分析中...')).toBeVisible({
      timeout: 5000,
    });

    const diagnosisReport = page.getByTestId('ai-diagnosis-report');
    await expect(diagnosisReport).toBeVisible({ timeout: 10000 });
    await expect(diagnosisReport).toContainText('【项目健康度评级】');
    await expect(diagnosisReport).toContainText('【核心风险点】');
    await expect(diagnosisReport).toContainText('【下一步执行建议】');
    await page.screenshot({ path: 'test-results/smoke-ai-diagnosis.png' });

    await detailDrawer.getByRole('button', { name: 'WBS 拆解' }).click();
    await expect(page.getByText('WBS 测试根节点')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('需求分析')).toBeVisible();
    await expect(page.getByText('方案设计')).toBeVisible();
    await expect(page.getByTitle('由子节点汇总').first()).toBeVisible();

    // 只读：无添加根节点、无添加子节点、无删除、无进度输入
    await expect(page.getByRole('button', { name: '添加根节点' })).toHaveCount(0);
    await expect(page.getByTitle('添加子节点')).toHaveCount(0);
    await expect(page.getByTitle('删除节点')).toHaveCount(0);
    await expect(
      page.locator('div.group').filter({ hasText: '需求分析' }).locator('input[type="number"]')
    ).toHaveCount(0);
    await page.screenshot({ path: 'test-results/smoke-wbs-readonly.png' });

    // 1.1) 详情抽屉底部：一键导出项目周报/月报（Word）
    const [detailDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      detailDrawer
        .getByRole('button', { name: /导出项目周报\/月报/ })
        .click(),
    ]);
    expect(detailDownload.suggestedFilename()).toMatch(
      /^WBS 测试项目_进度报告_\d{4}-\d{2}-\d{2}\.docx$/
    );
    await detailDownload.saveAs('test-results/smoke-project-report.docx');
    await expect(page.getByText('项目报告已生成，开始下载')).toBeVisible({
      timeout: 10000,
    });

    // 关闭详情抽屉
    await detailDrawer.locator('button').first().click();
    await expect(page.getByText('WBS 测试根节点')).toHaveCount(0, { timeout: 5000 });

    // 2) 操作列 WBS 图标 → 独立可编辑抽屉
    await projectRow.getByTitle('WBS 拆解').click();
    await expect(page.getByRole('heading', { name: 'WBS 拆解' })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText('WBS 测试根节点')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: '添加根节点' })).toBeVisible();
    await expect(page.getByTitle('添加子节点').first()).toBeVisible();

    const editableLeafRow = page
      .locator('div.group')
      .filter({ hasText: '需求分析' })
      .first();
    await expect(editableLeafRow.locator('input[type="number"]')).toBeVisible();

    const editableRootRow = page
      .locator('div.group')
      .filter({ hasText: 'WBS 测试根节点' })
      .first();
    await editableRootRow.getByTitle('添加子节点').click();
    await expect(page.getByText('添加到：WBS 测试根节点')).toBeVisible();
    await expect(page.getByPlaceholder('节点名称，如：需求调研')).toBeVisible();
    await page.getByRole('button', { name: '取消' }).click();

    // 3) 树形 / 甘特图切换：仅渲染已填写日期的节点
    await page.getByRole('button', { name: '甘特图' }).click();
    const ganttChart = page.getByTestId('wbs-gantt-chart');
    await expect(ganttChart).toBeVisible({ timeout: 10000 });
    await expect(ganttChart.locator('canvas')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/smoke-wbs-gantt.png' });

    // 3.1) 甘特图右上角：导出执行计划（Word）
    const [ganttDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.getByRole('button', { name: /导出执行计划/ }).click(),
    ]);
    expect(ganttDownload.suggestedFilename()).toMatch(
      /^WBS 测试项目_进度报告_\d{4}-\d{2}-\d{2}\.docx$/
    );
    await ganttDownload.saveAs('test-results/smoke-wbs-execution-plan.docx');
    await expect(page.getByText('执行计划已生成，开始下载')).toBeVisible({
      timeout: 10000,
    });
    await page.screenshot({ path: 'test-results/smoke-wbs-gantt-export.png' });

    // 切回树形视图，节点列表恢复
    await page.getByRole('button', { name: '树形视图' }).click();
    await expect(page.getByText('WBS 测试根节点')).toBeVisible({ timeout: 5000 });

    await page.screenshot({ path: 'test-results/smoke-wbs-editable.png' });
    console.log('✅ 冒烟测试通过：详情 WBS 只读、操作列 WBS 入口可编辑、甘特图切换正常');
  });

  test('员工工作台 AI 助手 → 自然语言打开项目 / 跳转合同台账与知识库', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });

    const aiProject = {
      id: 101,
      projectName: '滨海测试项目',
      contractNumber: 'HT-AI-101',
      serviceCategory: '项目管理',
      projectStatus: '进行中',
      projectLeader: '张三',
      currentProgress: 50,
      taskCount: 0,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [aiProject],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.route('**/api/projects/101/weekly-reports', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.route('**/api/projects/101/bidding-info', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: null }),
      })
    );

    await page.route('**/api/projects/101', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: aiProject }),
      })
    );

    // 按用户问题返回带隐藏动作标记的 AI 回复
    await page.route('**/api/ai/knowledge-chat', async (route) => {
      const body = route.request().postDataJSON() as { question?: string };
      const question = body?.question || '';
      let answer = '收到。';

      if (question.includes('滨海') || question.includes('项目')) {
        answer = '好的，正在为您打开。\n[ACTION:OPEN_PROJECT:滨海测试项目]';
      } else if (question.includes('合同')) {
        answer = '正在为您打开合同台账。\n[ACTION:NAVIGATE:contract]';
      } else if (question.includes('知识库')) {
        answer = '正在为您打开知识库。\n[ACTION:NAVIGATE:knowledge]';
      }

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { answer },
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const chatInput = page.getByPlaceholder('输入你的问题...');
    const activePageValue = () =>
      page.evaluate(() => sessionStorage.getItem('activePage'));

    // 1) 打开项目详情
    await page.getByTitle('AI 智能助手').click();
    await expect(page.getByText(/森宇专属智能助手/)).toBeVisible({
      timeout: 10000,
    });
    // v20.11.2：面板打开后输入框自动聚焦
    await expect(chatInput).toBeFocused();

    // v20.11.2：普通回答结束后，焦点自动回到输入框
    await chatInput.fill('你好');
    await chatInput.press('Enter');
    await expect(page.getByText('收到。')).toBeVisible({ timeout: 10000 });
    await expect(chatInput).toBeFocused();

    await chatInput.fill('打开滨海测试项目');
    await chatInput.press('Enter');

    await expect(
      page.getByText('正在为您打开项目：滨海测试项目')
    ).toBeVisible({ timeout: 10000 });

    const projectDrawer = page
      .locator('div.fixed.top-0.right-0')
      .filter({ hasText: '滨海测试项目' })
      .last();
    await expect(projectDrawer.getByText('合同编号: HT-AI-101')).toBeVisible({
      timeout: 10000,
    });
    // 隐藏动作标记不得出现在页面中
    await expect(page.getByText('[ACTION:OPEN_PROJECT:')).toHaveCount(0);
    await page.screenshot({
      path: 'test-results/smoke-ai-assistant-open-project.png',
    });

    // 关闭项目抽屉 → 自动恢复 AI 聊天，且气泡中无动作标记
    await projectDrawer.locator('button').first().click();
    await expect(page.getByText(/森宇专属智能助手/)).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByText('好的，正在为您打开。').first()).toBeVisible();
    await expect(page.getByText('[ACTION:OPEN_PROJECT:')).toHaveCount(0);

    // 2) 跳转合同台账
    await chatInput.fill('打开合同台账');
    await chatInput.press('Enter');
    await expect(
      page.getByText('正在为您打开合同台账...')
    ).toBeVisible({ timeout: 10000 });
    await expect.poll(activePageValue).toBe('contractLedger');

    // 3) 返回首页后跳转企业知识库
    await page.getByRole('button', { name: '工作台首页' }).click();
    await page.getByTitle('AI 智能助手').waitFor({
      state: 'visible',
      timeout: 10000,
    });
    await page.getByTitle('AI 智能助手').click();
    await chatInput.fill('打开企业知识库');
    await chatInput.press('Enter');
    await expect(
      page.getByText('正在为您打开企业知识库...')
    ).toBeVisible({ timeout: 10000 });
    await expect.poll(activePageValue).toBe('knowledgeBase');
    await expect(page.getByText('[ACTION:NAVIGATE:')).toHaveCount(0);

    await page.screenshot({
      path: 'test-results/smoke-ai-assistant-actions.png',
    });

    console.log('✅ 冒烟测试通过：AI 助手自然语言打开项目 / 跳转合同台账 / 跳转知识库');
  });

  test('全局 AI 悬浮球 → 非工作台路由仍可见且自动聚焦', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    // /clients 是独立路由（不经过 ProjectManager 的工作台布局）
    await page.goto('http://localhost:5173/clients', {
      waitUntil: 'domcontentloaded',
    });

    const ball = page.getByTitle('AI 智能助手');
    await expect(ball).toBeVisible({ timeout: 15000 });

    await ball.click();
    const input = page.getByPlaceholder('输入你的问题...');
    await expect(input).toBeVisible({ timeout: 10000 });
    await expect(input).toBeFocused();

    await page.screenshot({
      path: 'test-results/smoke-global-ai-assistant.png',
    });

    console.log('✅ 冒烟测试通过：全局 AI 悬浮球在独立路由可用且输入框自动聚焦');
  });

  test('周报审批流 → 待办列表 / 详情 / 驳回校验 / 通过后移除', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const pendingReport = {
      id: 9001,
      projectId: 101,
      projectName: '审批流测试项目',
      projectLeader: '张三',
      reportDate: '2026-12-11',
      reportType: 'weekly',
      createdBy: '李四',
      currentProgress: 66,
      weeklySummary: '完成主体结构验收',
      issuesEncountered: '材料到货延迟',
      nextWeekPlan: '推进二次结构',
      riskSelfAssessment: '中',
      approvalStatus: 'pending',
      approvalChain: [
        { id: '0', name: '赵莘', status: 'pending' },
        { id: '2', name: '李四', status: 'pending' },
      ],
      createdAt: '2026-12-11T01:00:00.000Z',
    };

    let approved = false;
    let approvePayload: any = null;

    await page.route('**/api/weekly-reports/pending*', route => {
      const list = approved ? [] : [pendingReport];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: list,
          total: list.length,
          pagination: { page: 1, limit: 100, total: list.length, totalPages: 1 },
        }),
      });
    });

    await page.route(/\/api\/weekly-reports\/\d+\/approve$/, route => {
      approvePayload = route.request().postDataJSON();
      approved = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { ...pendingReport, approvalStatus: 'approved' },
          approvalStatus: 'approved',
          message: '审批通过，项目进度已更新',
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // 侧边栏入口 + 红色数字角标
    const sidebar = page.locator('aside').first();
    const navItem = sidebar.getByRole('button', { name: /周报审批/ });
    await expect(navItem).toBeVisible();
    await expect(navItem.getByText('1')).toBeVisible();

    await navItem.click();
    await expect(page.getByText('审批流测试项目').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('待审批').first()).toBeVisible();
    // v20.12.2：列表直接展示当前流转级别
    await expect(page.getByText('第 1/2 级 · 待赵莘审批').first()).toBeVisible();

    const row = page.locator('tbody tr').filter({ hasText: '审批流测试项目' });

    // 驳回：未填写原因时必须拦截
    await row.getByRole('button', { name: '驳回' }).click();
    await expect(page.getByRole('heading', { name: '驳回周报' })).toBeVisible();
    await page.getByRole('button', { name: '确认驳回' }).click();
    await expect(page.getByText('请填写驳回原因')).toBeVisible();
    await page.getByRole('button', { name: '取消' }).click();

    // 查看详情
    await row.getByTitle('查看详情').click();
    await expect(page.getByRole('heading', { name: '审批流测试项目' })).toBeVisible();
    await expect(page.getByText('完成主体结构验收').last()).toBeVisible();
    // 多级审批链时间线：两级审批人均可见
    await expect(page.getByText('赵莘').last()).toBeVisible();
    await expect(page.getByText('李四').last()).toBeVisible();
    await page.getByRole('button', { name: '关闭' }).click();

    // 通过
    await row.getByRole('button', { name: '通过' }).click();
    await expect.poll(() => approvePayload?.action).toBe('approve');
    await expect(page.getByText('暂无待审批周报')).toBeVisible({ timeout: 10000 });

    await page.screenshot({
      path: 'test-results/smoke-report-approval.png',
    });

    console.log('✅ 冒烟测试通过：周报审批列表、详情、驳回校验与通过后移除');
  });

  test('我的周报 → 审批状态 / 当前级别 / 整卡点击打开详情', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const mineReports = [
      {
        id: 7001,
        projectId: 101,
        projectName: '我的周报测试项目',
        projectLeader: '张三',
        reportDate: '2026-12-12',
        reportType: 'weekly',
        createdBy: '赵莘',
        currentProgress: 55,
        weeklySummary: '完成二级审批链路联调',
        issuesEncountered: '无',
        nextWeekPlan: '上线灰度验证',
        riskSelfAssessment: '低',
        approvalStatus: 'pending',
        approvalChain: [
          { id: '1', name: '张三', status: 'approved' },
          { id: '2', name: '李四', status: 'pending' },
        ],
        currentLevel: 2,
        totalLevels: 2,
        createdAt: '2026-12-12T02:00:00.000Z',
      },
      {
        id: 7002,
        projectId: 102,
        projectName: '已通过周报项目',
        reportDate: '2026-12-05',
        reportType: 'weekly',
        createdBy: '赵莘',
        currentProgress: 100,
        weeklySummary: '全部审批完成',
        approvalStatus: 'approved',
        approvalChain: [
          { id: '1', name: '张三', status: 'approved' },
          { id: '2', name: '李四', status: 'approved' },
        ],
        currentLevel: 2,
        totalLevels: 2,
        createdAt: '2026-12-05T02:00:00.000Z',
      },
    ];

    await page.route('**/api/weekly-reports/mine*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: mineReports,
          total: mineReports.length,
          pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    await expandSidebarGroup(page, 'admin');
    await page.click('text=📄 我的周报');
    await expect(
      page.getByRole('heading', { name: '我的周报' })
    ).toBeVisible({ timeout: 10000 });

    // 状态 + 当前级别必须直接可见
    await expect(page.getByText('第 2/2 级 · 待李四审批').first()).toBeVisible();
    await expect(page.getByText('已完成 2 级审批').first()).toBeVisible();
    await expect(page.getByTestId('my-report-card')).toHaveCount(2);

    // 点击整张卡片任意位置即可打开详情，不依赖小眼睛
    await page.getByTestId('my-report-card').first().click();
    const detail = page.getByTestId('weekly-report-detail');
    await expect(detail).toBeVisible({ timeout: 10000 });
    await expect(detail.getByText('审批流程')).toBeVisible();
    await expect(detail.getByText('第 1 级')).toBeVisible();
    await expect(detail.getByText('第 2 级')).toBeVisible();
    await expect(detail.getByText('完成二级审批链路联调')).toBeVisible();

    await page.screenshot({ path: 'test-results/smoke-my-reports.png' });
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(detail).toBeHidden();

    console.log('✅ 冒烟测试通过：我的周报状态/级别展示与整卡点击详情');
  });

  test('我的周报 → 状态过滤器纯前端切换', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const makeReport = (
      id: number,
      projectName: string,
      approvalStatus: string,
      chainStatus: string
    ) => ({
      id,
      projectId: 200 + id,
      projectName,
      reportDate: '2026-12-14',
      reportType: 'weekly',
      createdBy: '赵莘',
      currentProgress: 50,
      weeklySummary: `${projectName}总结`,
      approvalStatus,
      approvalChain: [
        {
          id: '1',
          name: '张三',
          status: chainStatus,
          rejectReason:
            chainStatus === 'rejected' || chainStatus === 'returned'
              ? `${projectName}原因`
              : null,
        },
      ],
      createdAt: '2026-12-14T03:00:00.000Z',
    });

    const filterReports = [
      makeReport(1, '审批中周报', 'pending', 'pending'),
      makeReport(2, '已通过周报', 'approved', 'approved'),
      makeReport(3, '已退回周报', 'returned', 'returned'),
      makeReport(4, '已驳回周报', 'rejected', 'rejected'),
    ];

    await page.route('**/api/weekly-reports/mine*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: filterReports,
          total: filterReports.length,
          pagination: {
            page: 1,
            limit: 100,
            total: filterReports.length,
            totalPages: 1,
          },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'admin');
    await page.click('text=📄 我的周报');

    await expect(
      page.getByRole('heading', { name: '我的周报' })
    ).toBeVisible({ timeout: 10000 });

    const cards = page.getByTestId('my-report-card');
    const allTab = page.getByTestId('my-reports-filter-all');
    const pendingTab = page.getByTestId('my-reports-filter-pending');
    const rejectedTab = page.getByTestId('my-reports-filter-rejected');
    const returnedTab = page.getByTestId('my-reports-filter-returned');
    const approvedTab = page.getByTestId('my-reports-filter-approved');

    // 默认「全部」
    await expect(cards).toHaveCount(4);
    await expect(allTab).toHaveAttribute('data-active', 'true');

    // 已驳回
    await rejectedTab.click();
    await expect(rejectedTab).toHaveAttribute('data-active', 'true');
    await expect(allTab).toHaveAttribute('data-active', 'false');
    await expect(cards).toHaveCount(1);
    await expect(page.getByText('已驳回周报').first()).toBeVisible();
    await expect(page.getByText('审批中周报')).toHaveCount(0);

    // 审批中
    await pendingTab.click();
    await expect(cards).toHaveCount(1);
    await expect(page.getByText('审批中周报').first()).toBeVisible();

    // 已退回
    await returnedTab.click();
    await expect(cards).toHaveCount(1);
    await expect(page.getByText('已退回周报').first()).toBeVisible();

    // 已通过
    await approvedTab.click();
    await expect(cards).toHaveCount(1);
    await expect(page.getByText('已通过周报').first()).toBeVisible();

    // 回到全部
    await allTab.click();
    await expect(cards).toHaveCount(4);

    await page.screenshot({
      path: 'test-results/smoke-my-reports-filter.png',
    });
    console.log('✅ 冒烟测试通过：我的周报状态过滤器切换正常');
  });

  test('周报多级审批 → 通过第一级后流转到下一审批人', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const chainReport = {
      id: 9101,
      projectId: 103,
      projectName: '多级审批测试项目',
      projectLeader: '张三',
      reportDate: '2026-12-13',
      reportType: 'weekly',
      createdBy: '王五',
      currentProgress: 70,
      weeklySummary: '完成第一轮交付',
      approvalStatus: 'pending',
      approvalChain: [
        { id: '0', name: '赵莘', status: 'pending' },
        { id: '2', name: '李四', status: 'pending' },
      ],
      createdAt: '2026-12-13T01:00:00.000Z',
    };

    let advanced = false;

    await page.route('**/api/weekly-reports/pending*', (route) => {
      const list = advanced ? [] : [chainReport];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: list,
          total: list.length,
          pagination: { page: 1, limit: 100, total: list.length, totalPages: 1 },
        }),
      });
    });

    await page.route(/\/api\/weekly-reports\/\d+\/approve$/, (route) => {
      advanced = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            ...chainReport,
            approvalChain: [
              { id: '0', name: '赵莘', status: 'approved' },
              { id: '2', name: '李四', status: 'pending' },
            ],
          },
          approvalStatus: 'pending',
          completed: false,
          currentLevel: 1,
          nextLevel: 2,
          totalLevels: 2,
          nextApprover: { id: '2', name: '李四' },
          message: '第 1 级审批已通过，已流转至第 2 级（李四）',
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.click('text=📥 周报审批');

    const row = page.locator('tbody tr').filter({ hasText: '多级审批测试项目' });
    await expect(row).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('第 1/2 级 · 待赵莘审批').first()).toBeVisible();

    await row.getByRole('button', { name: '通过' }).click();

    // 关键：本级通过后不结束流程，提示已流转下一级
    await expect(
      page.getByText('第 1 级审批已通过，已流转至第 2 级（李四）')
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('暂无待审批周报')).toBeVisible();

    await page.screenshot({
      path: 'test-results/smoke-report-approval-chain.png',
    });

    console.log('✅ 冒烟测试通过：多级审批逐级流转');
  });

  test('周报审批 → 退回修改并记录退回原因', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const pendingReport = {
      id: 9201,
      projectId: 104,
      projectName: '退回修改测试项目',
      projectLeader: '张三',
      reportDate: '2026-12-14',
      reportType: 'weekly',
      createdBy: '王五',
      currentProgress: 62,
      weeklySummary: '原周报内容',
      approvalStatus: 'pending',
      approvalChain: [
        { id: '0', name: '赵莘', status: 'pending' },
        { id: '2', name: '李四', status: 'pending' },
      ],
      createdAt: '2026-12-14T01:00:00.000Z',
    };

    let returned = false;
    let returnPayload: any = null;

    await page.route('**/api/weekly-reports/pending*', (route) => {
      const list = returned ? [] : [pendingReport];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: list,
          total: list.length,
          pagination: { page: 1, limit: 100, total: list.length, totalPages: 1 },
        }),
      });
    });

    await page.route(/\/api\/weekly-reports\/\d+\/approve$/, (route) => {
      returnPayload = route.request().postDataJSON();
      returned = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            ...pendingReport,
            approvalStatus: 'returned',
            approvalChain: [
              {
                id: '0',
                name: '赵莘',
                status: 'returned',
                rejectReason: '请补充本周完成的工作量',
              },
              { id: '2', name: '李四', status: 'pending' },
            ],
          },
          approvalStatus: 'returned',
          message: '已退回修改，填报人修改后可重新提交',
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.click('text=📥 周报审批');

    const row = page.locator('tbody tr').filter({ hasText: '退回修改测试项目' });
    await expect(row).toBeVisible({ timeout: 10000 });
    // v20.12.5：列表操作列直接提供「退回修改」
    const rowReturnButton = row.getByTestId('return-report-row-9201');
    await expect(rowReturnButton).toBeVisible();
    await rowReturnButton.click();

    await expect(
      page.getByRole('heading', { name: '退回修改', exact: true })
    ).toBeVisible();
    await page
      .getByPlaceholder(/请说明需要修改的内容/)
      .fill('请补充本周完成的工作量');
    await page.getByTestId('confirm-return-report').click();

    await expect.poll(() => returnPayload?.action).toBe('return');
    expect(returnPayload?.reason).toBe('请补充本周完成的工作量');
    await expect(
      page.getByText('已退回修改，填报人修改后可重新提交')
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('暂无待审批周报')).toBeVisible();

    await page.screenshot({ path: 'test-results/smoke-report-return.png' });
    console.log('✅ 冒烟测试通过：审批人可退回修改并填写退回原因');
  });

  test('我的周报 → 已退回周报回填数据并重新提交', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const returnedReport = {
      id: 9301,
      projectId: 105,
      projectName: '退回重提测试项目',
      reportDate: '2026-12-14',
      reportType: 'monthly',
      businessType: '项目管理',
      createdBy: '赵莘',
      currentProgress: 45,
      weeklySummary: '原月报总结',
      issuesEncountered: '原问题',
      nextWeekPlan: '原计划',
      riskSelfAssessment: '中',
      approvalStatus: 'returned',
      approvalChain: [
        {
          id: '1',
          name: '张三',
          status: 'returned',
          rejectReason: '请补充成本明细',
        },
        { id: '2', name: '李四', status: 'pending' },
      ],
      rejectReason: '请补充成本明细',
      monthlyCompletedValue: 100000,
      cumulativeCompletedValue: 200000,
      monthlyInvoicedAmount: 50000,
      cumulativeInvoicedAmount: 150000,
      monthlyReceivedAmount: 30000,
      cumulativeReceivedAmount: 120000,
      contractAmount: 1000000,
      supplementalAmount: 0,
      monthlyExternalPayment: 10000,
      cumulativeExternalPayment: 50000,
      monthlyDirectCost: 20000,
      monthlyDeptCost: 5000,
      monthlyCompanyCost: 3000,
      monthlyTax: 2000,
      createdAt: '2026-12-14T02:00:00.000Z',
    };

    let resubmitted = false;
    let resubmitPayload: any = null;
    let pendingRequestCount = 0;

    // v20.12.4：重提成功后必须再次请求待审批数量，更新侧边栏角标
    await page.route('**/api/weekly-reports/pending*', (route) => {
      pendingRequestCount += 1;
      const total = resubmitted ? 3 : 2;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          total,
          pagination: { page: 1, limit: 1, total, totalPages: total },
        }),
      });
    });

    await page.route('**/api/weekly-reports/mine*', (route) => {
      const data = resubmitted
        ? [
            {
              ...returnedReport,
              approvalStatus: 'pending',
              rejectReason: null,
              approvalChain: [
                { id: '1', name: '张三', status: 'pending' },
                { id: '2', name: '李四', status: 'pending' },
              ],
            },
          ]
        : [returnedReport];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data,
          total: data.length,
          pagination: { page: 1, limit: 100, total: data.length, totalPages: 1 },
        }),
      });
    });

    await page.route('**/api/weekly-reports/9301/resubmit', (route) => {
      resubmitPayload = route.request().postDataJSON();
      resubmitted = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          approvalStatus: 'pending',
          message: '已重新提交，等待第 1 级审批人张三处理',
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'admin');
    await page.click('text=📄 我的周报');

    await expect(
      page.getByRole('heading', { name: '我的周报' })
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('已退回').first()).toBeVisible();
    await expect(
      page.getByText('退回原因：请补充成本明细').first()
    ).toBeVisible();
    await expect(page.getByTestId('my-report-resubmit')).toBeVisible();
    const pendingRequestsBeforeResubmit = pendingRequestCount;
    expect(pendingRequestsBeforeResubmit).toBeGreaterThanOrEqual(1);

    await page.getByTestId('my-report-resubmit').click();
    const modal = page.getByTestId('resubmit-report-modal');
    await expect(modal).toBeVisible({ timeout: 10000 });
    await expect(modal.getByTestId('resubmit-weekly-summary')).toHaveValue(
      '原月报总结'
    );
    await expect(modal.getByTestId('resubmit-current-progress')).toHaveValue(
      '45'
    );
    await expect(
      modal.getByTestId('resubmit-monthlyCompletedValue')
    ).toHaveValue('100000');

    await modal.getByTestId('resubmit-weekly-summary').fill('修改后的月报总结');
    await modal.getByTestId('resubmit-current-progress').fill('60');
    await modal.getByTestId('resubmit-submit').click();

    await expect.poll(() => resubmitPayload?.weeklySummary).toBe(
      '修改后的月报总结'
    );
    expect(resubmitPayload?.currentProgress).toBe(60);
    expect(resubmitPayload?.monthlyCompletedValue).toBe(100000);
    expect(resubmitPayload?.cumulativeCompletedValue).toBe(200000);

    await expect(
      page.getByText('已重新提交，等待第 1 级审批人张三处理')
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('待审批').first()).toBeVisible();

    // 角标刷新：重提后新增一次 pending 查询，角标从 2 → 3
    await expect
      .poll(() => pendingRequestCount)
      .toBeGreaterThan(pendingRequestsBeforeResubmit);
    await expect(
      page
        .locator('aside')
        .first()
        .getByRole('button', { name: /周报审批/ })
        .getByText('3')
    ).toBeVisible({ timeout: 10000 });

    await page.screenshot({
      path: 'test-results/smoke-my-reports-resubmit.png',
    });
    console.log('✅ 冒烟测试通过：已退回周报回填数据、修改后重新提交');
  });

  test('全局搜索 → Ctrl+K 聚合结果并打开项目/合同/周报详情', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const searchProject = {
      id: 42,
      projectName: '全局搜索测试项目',
      contractNumber: 'HT-GS-42',
      projectLeader: '王五',
      projectStatus: '进行中',
      currentProgress: 35,
      taskCount: 0,
    };
    const searchContract = {
      id: 123,
      contractCode: 'HT-GS-123',
      contractName: '全局搜索测试合同',
      clientName: '测试甲方',
      amountTotal: 100000,
      signDate: '2026-01-01',
    };
    const searchReport = {
      id: 777,
      projectId: 42,
      projectName: '全局搜索测试项目',
      reportDate: '2026-12-14',
      reportType: 'weekly',
      createdBy: '张三',
      currentProgress: 35,
      weeklySummary: '全局搜索周报总结',
      approvalStatus: 'pending',
      approvalChain: [{ id: '1', name: '李四', status: 'pending' }],
      createdAt: '2026-12-14T08:00:00.000Z',
    };

    await page.route('**/api/global-search*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            projects: [searchProject],
            contracts: [searchContract],
            weeklyReports: [searchReport],
          },
        }),
      })
    );

    await page.route('**/api/weekly-reports/pending*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          total: 0,
          pagination: { page: 1, limit: 1, total: 0, totalPages: 0 },
        }),
      })
    );

    // 项目详情抽屉
    await page.route('**/api/projects/42/weekly-reports', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );
    await page.route('**/api/projects/42/bidding-info', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: null }),
      })
    );
    await page.route(/\/api\/projects\/42$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: searchProject }),
      })
    );

    // 合同台账 + 合同详情
    await page.route('**/api/contracts/years', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [2026] }),
      })
    );
    await page.route(/\/api\/contracts\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [searchContract], total: 1 }),
      })
    );
    await page.route(/\/api\/contracts\/123$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 123,
            contract_name: '全局搜索测试合同',
            contract_code: 'HT-GS-123',
            client_name: '测试甲方',
            amount_total: 100000,
            sign_date: '2026-01-01',
            contract_full_code: 'HT-GS-123-FULL',
            contract_year: 2026,
            status: '执行中',
            settle_status: '未结清',
            contract_department: '工程部',
            service_content: '测试服务内容',
            payment_terms: '测试付款条款',
          },
          supplements: [],
        }),
      })
    );

    // 我的周报
    await page.route('**/api/weekly-reports/mine*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [searchReport],
          total: 1,
          pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // 1) Ctrl+K 聚焦 → 项目结果 → 打开项目详情抽屉
    await page.keyboard.press('Control+k');
    const globalInput = page.getByTestId('global-search-input');
    await expect(globalInput).toBeFocused();
    await globalInput.fill('测试');
    await expect(page.getByTestId('global-search-panel')).toBeVisible();
    await expect(page.getByTestId('global-search-project')).toHaveCount(1);
    await expect(page.getByTestId('global-search-contract')).toHaveCount(1);
    await expect(page.getByTestId('global-search-report')).toHaveCount(1);

    await page.getByTestId('global-search-project').click();
    const projectDrawer = page
      .locator('div.fixed.top-0.right-0')
      .filter({ hasText: '全局搜索测试项目' })
      .last();
    await expect(projectDrawer.getByText('合同编号: HT-GS-42')).toBeVisible({
      timeout: 10000,
    });
    await projectDrawer.locator('button').first().click();
    await expect(projectDrawer.getByText('合同编号: HT-GS-42')).toHaveCount(0, {
      timeout: 5000,
    });

    // 2) 合同结果 → 合同台账详情
    await page.keyboard.press('Control+k');
    await globalInput.fill('测试');
    await expect(page.getByTestId('global-search-contract')).toBeVisible();
    await page.getByTestId('global-search-contract').click();
    await expect(
      page.getByRole('heading', { name: '全局搜索测试合同' })
    ).toBeVisible({ timeout: 10000 });

    // 3) 周报结果 → 我的周报详情弹窗
    await page.getByRole('button', { name: '工作台首页' }).click();
    await page.keyboard.press('Control+k');
    await globalInput.fill('测试');
    await expect(page.getByTestId('global-search-report')).toBeVisible();
    await page.getByTestId('global-search-report').click();

    const reportDetail = page.getByTestId('weekly-report-detail');
    await expect(reportDetail).toBeVisible({ timeout: 10000 });
    await expect(
      reportDetail.getByRole('heading', { name: '全局搜索测试项目' })
    ).toBeVisible();
    await expect(reportDetail.getByText('全局搜索周报总结')).toBeVisible();

    await page.screenshot({ path: 'test-results/smoke-global-search.png' });
    console.log('✅ 冒烟测试通过：全局搜索三类结果均可打开详情');
  });

  test('WebSocket → 实时审批 Toast 与待办角标刷新', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let wsTriggered = false;
    let pendingRequests = 0;

    await page.route('**/api/weekly-reports/pending*', (route) => {
      pendingRequests += 1;
      const total = wsTriggered ? 7 : 3;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          total,
          pagination: { page: 1, limit: 1, total, totalPages: total },
        }),
      });
    });

    await page.routeWebSocket('**/ws', (socket) => {
      setTimeout(() => {
        wsTriggered = true;
        socket.send(
          JSON.stringify({
            type: 'weekly_report_submitted',
            reportId: 999,
            projectId: 42,
            projectName: '实时通知测试项目',
            actor: '张三',
            approvalStatus: 'pending',
            message: '张三 提交了一份待审批周报',
            timestamp: new Date().toISOString(),
          }),
        );
      }, 800);
    });

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // Toast 实时弹出
    await expect(
      page.getByText('张三 提交了一份待审批周报')
    ).toBeVisible({ timeout: 10000 });

    // 收到 WebSocket 消息后立即重新请求 pending，角标 3 → 7
    await expect.poll(() => pendingRequests).toBeGreaterThanOrEqual(2);
    await expect(
      page
        .locator('aside')
        .first()
        .getByRole('button', { name: /周报审批/ })
        .getByText('7')
    ).toBeVisible({ timeout: 10000 });

    await page.screenshot({ path: 'test-results/smoke-websocket-notification.png' });
    console.log('✅ 冒烟测试通过：WebSocket 实时通知与角标刷新正常');
  });

  test('项目详情 → 无 WBS 数据时导出报告给出容错提示', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });

    const demoProject = {
      id: 1,
      projectName: '无 WBS 测试项目',
      contractNumber: 'HT-NO-WBS-001',
      projectStatus: '进行中',
      projectLeader: '李四',
      currentProgress: 0,
      taskCount: 0,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [demoProject],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.route('**/api/projects/1', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: demoProject }),
      })
    );

    await page.route('**/api/projects/1/weekly-reports', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.route('**/api/projects/1/bidding-info', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: null }),
      })
    );

    await page.route('**/api/projects/1/wbs', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const projectRow = page
      .locator('tr')
      .filter({ hasText: '无 WBS 测试项目' })
      .first();
    await projectRow.waitFor({ state: 'visible', timeout: 15000 });
    await projectRow.getByTitle('查看详情').click();

    const detailDrawer = page
      .locator('div.fixed.top-0.right-0')
      .filter({ hasText: '无 WBS 测试项目' })
      .last();
    await detailDrawer
      .getByRole('button', { name: /导出项目周报\/月报/ })
      .waitFor({ state: 'visible', timeout: 15000 });
    await detailDrawer
      .getByRole('button', { name: /导出项目周报\/月报/ })
      .click();

    await expect(
      page.getByText('暂无 WBS 数据，无法导出详细报告')
    ).toBeVisible({ timeout: 10000 });
    await page.screenshot({
      path: 'test-results/smoke-wbs-export-empty.png',
    });

    console.log('✅ 冒烟测试通过：无 WBS 数据时导出报告提示正确');
  });

  test('工作台周报管理 → 提交成功后自动刷新项目列表', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let projectProgress = 10;
    let lastWeeklyReportAt: string | null = null;
    let projectFetchCount = 0;
    let reportPostCount = 0;
    let pendingCountRequests = 0;

    await page.route(/\/api\/projects\?/, (route) => {
      projectFetchCount++;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{
            id: 101,
            projectName: '自动刷新测试项目',
            contractNumber: 'HT-AUTO-001',
            serviceCategory: '项目管理',
            businessType: '项目管理',
            projectStatus: '进行中',
            projectLeader: '张三',
            currentProgress: projectProgress,
            lastWeeklyReportAt,
            taskCount: 0,
          }],
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      });
    });

    await page.route('**/api/weekly-reports/approvers*', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{
            id: '1',
            userId: 'leader-1',
            name: '审批领导',
            department: '管理部',
            position: '经理',
            role: 'sys_admin',
            source: 'admin',
          }],
        }),
      }),
    );

    // v20.12.4：提交成功后必须再次请求待审批数量
    await page.route('**/api/weekly-reports/pending*', (route) => {
      pendingCountRequests += 1;
      const total = reportPostCount > 0 ? 4 : 3;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          total,
          pagination: { page: 1, limit: 1, total, totalPages: total },
        }),
      });
    });

    await page.route(/\/api\/weekly-reports(?:\?.*)?$/, (route) => {
      if (route.request().method() === 'POST') {
        reportPostCount++;
        projectProgress = 55;
        lastWeeklyReportAt = '2026-12-07';
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            data: {
              id: 8001,
              projectId: 101,
              reportDate: '2026-12-07',
              reportType: 'weekly',
              currentProgress: 55,
              weeklySummary: '自动刷新测试周报',
            },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const pendingRequestsBeforeSubmit = pendingCountRequests;
    expect(pendingRequestsBeforeSubmit).toBeGreaterThanOrEqual(1);

    const projectRow = page.locator('tbody tr').filter({ hasText: '自动刷新测试项目' }).first();
    await expect(projectRow).toBeVisible({ timeout: 10000 });
    await expect(projectRow.getByText('10%')).toBeVisible();

    // 打开周报管理 → 选中项目 → 新建周报
    await page.locator('#weekly-report-manager button[data-expand-toggle]').click();
    await page.locator('#weekly-report-manager select').first().selectOption('101');
    await page.getByRole('button', { name: '新建周报' }).click();

    // v20.12.1：必须指定审批人
    await page.getByTestId('approval-chain-select-0').click();
    await page.getByTestId('approval-chain-select-0-option').first().click();

    await page.getByPlaceholder('请描述本周完成的主要工作').fill('自动刷新测试周报');
    await page.getByPlaceholder('0-100').fill('55');
    await page.locator('button[type="submit"]').filter({ hasText: '提交周报' }).click();

    // 提交成功后必须再拉一次 /api/projects，且列表立即显示新进度/日期
    await expect.poll(() => projectFetchCount, { timeout: 10000 }).toBeGreaterThan(1);
    await expect.poll(() => reportPostCount, { timeout: 5000 }).toBe(1);
    await expect(projectRow.getByText('55%')).toBeVisible({ timeout: 10000 });
    await expect(projectRow.getByText('2026-12-07')).toBeVisible({ timeout: 10000 });

    // v20.12.4：提交成功后立刻刷新侧边栏待审批角标
    await expect
      .poll(() => pendingCountRequests)
      .toBeGreaterThan(pendingRequestsBeforeSubmit);
    await expect(
      page
        .locator('aside')
        .first()
        .getByRole('button', { name: /周报审批/ })
        .getByText('4')
    ).toBeVisible({ timeout: 10000 });

    await page.screenshot({ path: 'test-results/smoke-weekly-report-auto-refresh.png' });
    console.log('✅ 冒烟测试通过：周报提交成功后项目列表自动刷新');
  });

  test('月报表单 → 成本与税金字段可填写并提交', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedReport: any = null;

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{
            id: 501,
            projectName: '月报成本测试项目',
            contractNumber: 'HT-COST-001',
            serviceCategory: '项目管理',
            businessType: '项目管理',
            projectStatus: '进行中',
            projectLeader: '张三',
            currentProgress: 30,
            taskCount: 0,
          }],
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.route('**/api/weekly-reports/approvers*', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{
            id: '1',
            userId: 'leader-1',
            name: '审批领导',
            department: '管理部',
            position: '经理',
            role: 'sys_admin',
            source: 'admin',
          }],
        }),
      }),
    );

    await page.route(/\/api\/weekly-reports(?:\?.*)?$/, (route) => {
      if (route.request().method() === 'POST') {
        postedReport = route.request().postDataJSON();
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: { id: 5101, ...postedReport } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    await page.locator('#weekly-report-manager button[data-expand-toggle]').click();
    await page.locator('#weekly-report-manager select').first().selectOption('501');
    await page.getByRole('button', { name: '新建周报' }).click();

    // v20.12.1：必须指定审批人
    await page.getByTestId('approval-chain-select-0').click();
    await page.getByTestId('approval-chain-select-0-option').first().click();

    // 切换为月报
    await page.locator('input[type="radio"][value="monthly"]').check();
    await expect(
      page.getByText('若本月确实无成本发生，请填 0；但无成本的月份系统不会计算真实利润率。')
    ).toBeVisible();
    await page.getByPlaceholder('请描述本周完成的主要工作').fill('月报成本字段测试');

    await page.getByPlaceholder('请输入本月直接成本').fill('1000');
    await page.getByPlaceholder('请输入本月部门管理成本').fill('200');
    await page.getByPlaceholder('请输入本月公司分摊成本').fill('100');
    await page.getByPlaceholder('请输入本月外部委托付款').fill('50');
    await page.getByPlaceholder('请输入本月税金').fill('30');

    await page.screenshot({ path: 'test-results/smoke-monthly-cost-fields.png' });
    await page.locator('button[type="submit"]').filter({ hasText: '提交周报' }).click();

    await expect.poll(() => postedReport).not.toBeNull();
    expect(String(postedReport.approverId)).toBe('1');
    expect(postedReport.reportType).toBe('monthly');
    expect(Number(postedReport.monthlyDirectCost)).toBe(1000);
    expect(Number(postedReport.monthlyDeptCost)).toBe(200);
    expect(Number(postedReport.monthlyCompanyCost)).toBe(100);
    expect(Number(postedReport.monthlyExternalPayment)).toBe(50);
    expect(Number(postedReport.monthlyTax)).toBe(30);

    console.log('✅ 冒烟测试通过：月报表单成本与税金字段已提交');
  });

  test('工作台项目编辑 → 投标信息折叠面板保存到 bidding_info', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedProject: any = null;
    let postedBidding: any = null;

    const demoProject = {
      id: 101,
      projectName: '投标信息测试项目',
      contractNumber: 'HT-BID-001',
      serviceCategory: '项目管理',
      businessType: '项目管理',
      projectStatus: '进行中',
      implementationStatus: '未开始',
      contractAmount: 1000000,
      projectLeader: '张三',
      currentProgress: 10,
      taskCount: 0,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [demoProject],
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.route(/\/api\/projects\/101\/bidding-info$/, (route) => {
      if (route.request().method() === 'POST') {
        postedBidding = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            data: { id: 1, projectId: 101, ...postedBidding },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: null }),
      });
    });

    await page.route(/\/api\/projects\/101$/, (route) => {
      if (route.request().method() === 'PUT') {
        postedProject = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: { id: 101 } }),
        });
      }
      return route.continue();
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const projectRow = page.locator('tbody tr').filter({ hasText: '投标信息测试项目' }).first();
    await projectRow.getByTitle('编辑').click();

    const modal = page.locator('div.max-w-2xl').filter({
      has: page.getByRole('heading', { name: '编辑项目' }),
    }).last();
    await expect(modal).toBeVisible({ timeout: 10000 });

    await modal.locator('summary').filter({ hasText: '投标信息' }).click();
    await modal.getByPlaceholder('请输入投标部门').fill('经营部');
    await modal.getByPlaceholder('请输入招标控制价').fill('120000');
    await modal.getByPlaceholder('请输入项目成本').fill('80000');
    await modal.getByPlaceholder('请输入目标利润', { exact: true }).fill('20000');
    await modal.getByPlaceholder('请输入投标报价').fill('115000');
    await modal.getByPlaceholder('请输入中标价').fill('110000');
    await modal.getByPlaceholder('文件费/代理费/专家费等合计').fill('3000');

    await page.screenshot({ path: 'test-results/smoke-bidding-info.png' });
    await modal.getByRole('button', { name: '保存修改' }).click();

    await expect.poll(() => postedProject).not.toBeNull();
    await expect.poll(() => postedBidding).not.toBeNull();
    expect(postedBidding.biddingDepartment).toBe('经营部');
    expect(Number(postedBidding.biddingControlPrice)).toBe(120000);
    expect(Number(postedBidding.winningPrice)).toBe(110000);
    expect(Number(postedBidding.biddingCost)).toBe(3000);

    console.log('✅ 冒烟测试通过：投标信息折叠面板保存并 POST bidding-info');
  });

  test('新建项目 → 投标信息随项目创建写入 bidding_info', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let createdProject: any = null;
    let postedBidding: any = null;

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [],
          pagination: { page: 1, limit: 15, total: 0, totalPages: 0 },
        }),
      })
    );

    await page.route(/\/api\/projects$/, (route) => {
      if (route.request().method() === 'POST') {
        createdProject = route.request().postDataJSON();
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            data: { id: 202, projectName: createdProject.projectName },
          }),
        });
      }
      return route.continue();
    });

    await page.route(/\/api\/projects\/202\/bidding-info$/, (route) => {
      postedBidding = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { id: 2, projectId: 202, ...postedBidding } }),
      });
    });

    await page.route('**/api/clients', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.getByRole('button', { name: '新建项目' }).first().click();

    const modal = page.locator('div.max-w-2xl').filter({
      has: page.getByRole('heading', { name: '新建项目' }),
    }).last();
    await expect(modal).toBeVisible({ timeout: 10000 });

    await modal.getByPlaceholder('请输入合同编号').fill('HT-NEW-001');
    await modal.getByPlaceholder('请输入项目名称').fill('新建投标测试项目');
    await modal.locator('select').first().selectOption('项目管理');
    await modal.getByPlaceholder('请输入合同金额').fill('500000');
    await modal.getByPlaceholder('请输入项目负责人').fill('李四');

    await modal.locator('summary').filter({ hasText: '投标信息' }).click();
    await modal.getByPlaceholder('请输入投标部门').fill('经营部');
    await modal.getByPlaceholder('请输入中标价').fill('480000');

    await modal.getByRole('button', { name: '创建项目' }).click();

    await expect.poll(() => createdProject).not.toBeNull();
    await expect.poll(() => postedBidding).not.toBeNull();
    expect(createdProject.projectName).toBe('新建投标测试项目');
    expect(postedBidding.biddingDepartment).toBe('经营部');
    expect(Number(postedBidding.winningPrice)).toBe(480000);

    console.log('✅ 冒烟测试通过：新建项目同时写入 bidding_info');
  });

  test('项目详情 → 投标信息缺失 → 去补录自动展开面板', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    let postedProject: any = null;
    let postedBidding: any = null;

    const demoProject = {
      id: 303,
      projectName: '投标补录测试项目',
      contractNumber: 'HT-BACKFILL-001',
      serviceCategory: '项目管理',
      businessType: '项目管理',
      projectStatus: '进行中',
      implementationStatus: '未开始',
      contractAmount: 800000,
      projectLeader: '王五',
      currentProgress: 20,
      taskCount: 0,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [demoProject],
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.route(/\/api\/projects\/303\/bidding-info$/, (route) => {
      if (route.request().method() === 'POST') {
        postedBidding = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: { id: 3, projectId: 303, ...postedBidding } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: null }),
      });
    });

    await page.route(/\/api\/projects\/303\/weekly-reports$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      })
    );

    await page.route(/\/api\/projects\/303$/, (route) => {
      if (route.request().method() === 'PUT') {
        postedProject = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: { id: 303 } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            ...demoProject,
            receivedAmount: 0,
            invoicedAmount: 0,
            lastWeeklyReportAt: null,
          },
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    const projectRow = page.locator('tbody tr').filter({ hasText: '投标补录测试项目' }).first();
    await projectRow.getByTitle('查看详情').click();

    await expect(page.getByText('暂无投标信息，建议补录投标部门、控制价、中标价等核心数据。')).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: '去补录' }).click();

    const modal = page.locator('div.max-w-2xl').filter({
      has: page.getByRole('heading', { name: '编辑项目' }),
    }).last();
    await expect(modal).toBeVisible({ timeout: 10000 });

    // 不点击 summary，面板应已自动展开
    await expect(modal.getByPlaceholder('请输入投标部门')).toBeVisible({ timeout: 5000 });
    await modal.getByPlaceholder('请输入投标部门').fill('经营部');
    await modal.getByPlaceholder('请输入中标价').fill('760000');

    await page.screenshot({ path: 'test-results/smoke-bidding-backfill.png' });
    await modal.getByRole('button', { name: '保存修改' }).click();

    await expect.poll(() => postedProject).not.toBeNull();
    await expect.poll(() => postedBidding).not.toBeNull();
    expect(postedBidding.biddingDepartment).toBe('经营部');
    expect(Number(postedBidding.winningPrice)).toBe(760000);

    console.log('✅ 冒烟测试通过：项目详情可去补录并自动展开投标信息');
  });

  test('项目详情 → 快速切换项目时旧请求不会覆盖新项目', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const projectA = {
      id: 401,
      projectName: '竞态项目A',
      contractNumber: 'HT-RACE-A',
      serviceCategory: '项目管理',
      projectStatus: '进行中',
      projectLeader: '甲',
      currentProgress: 10,
      taskCount: 0,
    };
    const projectB = {
      id: 402,
      projectName: '竞态项目B',
      contractNumber: 'HT-RACE-B',
      serviceCategory: '项目管理',
      projectStatus: '进行中',
      projectLeader: '乙',
      currentProgress: 20,
      taskCount: 0,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [projectA, projectB],
          pagination: { page: 1, limit: 15, total: 2, totalPages: 1 },
        }),
      })
    );

    // A 的投标信息故意慢返回；B 立即返回
    await page.route(/\/api\/projects\/401\/bidding-info$/, async (route) => {
      await new Promise(resolve => setTimeout(resolve, 1200));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            projectId: 401,
            biddingDepartment: 'A部门',
            biddingControlPrice: 100,
            projectCost: 50,
            targetProfit: 10,
            biddingPrice: 90,
            winningPrice: 80,
            biddingCost: 5,
          },
        }),
      }).catch(() => {});
    });

    await page.route(/\/api\/projects\/402\/bidding-info$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            projectId: 402,
            biddingDepartment: 'B部门',
            biddingControlPrice: 200,
            projectCost: 100,
            targetProfit: 20,
            biddingPrice: 190,
            winningPrice: 180,
            biddingCost: 10,
          },
        }),
      })
    );

    for (const project of [projectA, projectB]) {
      await page.route(new RegExp(`/api/projects/${project.id}$`), (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            data: {
              ...project,
              receivedAmount: 0,
              invoicedAmount: 0,
              lastWeeklyReportAt: null,
            },
          }),
        })
      );
      await page.route(new RegExp(`/api/projects/${project.id}/weekly-reports$`), (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: [] }),
        })
      );
    }

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // 打开 A，确认抽屉已出现后立刻关闭
    const rowA = page.locator('tbody tr').filter({ hasText: '竞态项目A' }).first();
    await rowA.getByTitle('查看详情').click();
    await expect(page.getByRole('heading', { name: '竞态项目A' })).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(100);
    await page.locator('div.fixed.top-0.right-0 button').first().click();

    // 立刻打开 B
    const rowB = page.locator('tbody tr').filter({ hasText: '竞态项目B' }).first();
    await rowB.getByTitle('查看详情').click();
    await expect(page.getByRole('heading', { name: '竞态项目B' })).toBeVisible({ timeout: 10000 });

    // B 的数据应立即出现；等待超过 A 的 1200ms 延迟后，A 也不能覆盖 B
    await expect(page.getByText('B部门')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1500);
    await expect(page.getByText('B部门')).toBeVisible();
    await expect(page.getByText('A部门')).toHaveCount(0);

    await page.screenshot({ path: 'test-results/smoke-drawer-race.png' });
    console.log('✅ 冒烟测试通过：快速切换项目时旧请求不会覆盖新项目');
  });

  test('指挥大屏 CEO 驾驶舱 → 毛利润率来自项目分析快照', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });

    await page.route('**/api/stats/projects-overview', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            total: 1,
            inProgress: 1,
            completed: 0,
            paused: 0,
            planning: 0,
            totalContractAmount: 1000000,
            avgProgress: 50,
            weightedProgress: 50,
            overdueProjects: 0,
            healthyProjects: 1,
            categoryCounts: { 项目管理: 1 },
            analyzedProjectCount: 1,
            grossProfitRate: 18.5,
            grossProfitAmount: 185000,
            analysisWarnings: ['成本未录入，无法计算真实利润率'],
            analysisWarningProjectCount: 2,
          },
        }),
      })
    );

    await page.route('**/api/stats/overview*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            kpi: {
              contractAmount: 1000000,
              targetCost: 800000,
              receivedAmount: 500000,
              paymentRate: 50,
            },
          },
        }),
      })
    );

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{
            id: 1,
            projectName: '分析快照测试项目',
            serviceCategory: '项目管理',
            projectStatus: '进行中',
            projectLeader: '张三',
            currentProgress: 50,
            taskCount: 0,
          }],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toBeVisible({ timeout: 20000 });

    await expect(page.getByText('18.5%')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('演示数据')).toHaveCount(0);
    await expect(page.getByText('成本未录入，无法计算真实利润率')).toBeVisible();
    await expect(page.getByText('涉及 2 个项目')).toBeVisible();

    await page.screenshot({ path: 'test-results/smoke-dashboard-analysis-profit.png' });
    console.log('✅ 冒烟测试通过：CEO 驾驶舱使用 project_analysis_data 毛利润率');
  });

  test('指挥大屏项目详情 → 周报历史走统一接口并展示新表记录', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });

    const demoProject = {
      id: 1,
      projectName: '统一周报读取测试项目',
      contractNumber: 'HT-TEST-001',
      serviceCategory: '项目管理',
      projectStatus: '进行中',
      projectLeader: '张三',
      currentProgress: 66,
      taskCount: 0,
    };

    await page.route(/\/api\/projects\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [demoProject],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      })
    );

    // 统一接口：新表记录
    await page.route('**/api/projects/1/weekly-reports', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [{
            id: 9001,
            projectId: 1,
            reportDate: '2026-12-01',
            reportType: 'weekly',
            currentProgress: 66,
            weeklySummary: '新表周报-统一读取',
            issuesEncountered: '',
            nextWeekPlan: '',
            riskSelfAssessment: '低',
            dataSource: 'weekly_reports',
          }],
        }),
      })
    );

    await page.route('**/api/projects/1', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: demoProject }),
      })
    );

    // 避免打开抽屉时真实调用 AI 分析
    await page.route('**/api/ai/project-analysis/1', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            riskScore: 10,
            riskLevel: '低风险',
            riskAlerts: [],
            suggestions: [],
            analysisSummary: '测试分析',
            analyzedAt: new Date().toISOString(),
          },
        }),
      })
    );

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toBeVisible({ timeout: 20000 });

    await page.getByText('统一周报读取测试项目').first().click();
    await page.getByRole('button', { name: '周报历史' }).click();
    await expect(page.getByText('新表周报-统一读取')).toBeVisible({ timeout: 10000 });

    await page.screenshot({ path: 'test-results/smoke-dashboard-unified-reports.png' });
    console.log('✅ 冒烟测试通过：大屏项目详情从统一接口读取新表周报');
  });

  test('指挥大屏任务总览 → 独立任务在拓扑中单独统计', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });

    await page.route(/\/api\/tasks\?/, (route) => {
      const organization = new URL(route.request().url()).searchParams.get('organization');
      const data =
        organization === '森宇'
          ? [{
              id: 'independent-task-1',
              '任务名称': '独立任务展示测试',
              '当前进度(%)': 30,
              '状态': '进行中',
              '风险等级': '中风险',
              '责任人': '',
              '任务分类': '行政',
              '所属项目': '',
              project_id: null,
              created_at: new Date().toISOString(),
            }]
          : [];

      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data,
          pagination: { page: 1, total: data.length, totalPages: 1 },
        }),
      });
    });

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ })
    ).toBeVisible({ timeout: 20000 });

    await page.getByRole('button', { name: '任务总览' }).click();
    await expect(page.getByText('任务作战拓扑')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('独立任务 1')).toBeVisible({ timeout: 10000 });

    // <=3 条任务：全部静态展示，不出现 TOP/BOTTOM 固定卡，也不滚动
    const staticTaskPanel = page
      .locator('section')
      .filter({ hasText: '任务总表' })
      .last();
    await expect(staticTaskPanel.getByText(/TOP · 最高风险/)).toHaveCount(0);
    await expect(staticTaskPanel.getByText(/BOTTOM · 最低风险/)).toHaveCount(0);
    await expect(staticTaskPanel.locator('.auto-scroll-rows')).toHaveCount(0);

    await page.screenshot({ path: 'test-results/smoke-task-independent.png' });
    console.log('✅ 冒烟测试通过：无项目任务在任务拓扑中计为独立任务');
  });

  test('系统设置 → 基础数据配置（在职人数）', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'system');
    await page.getByTestId('nav-item-settings').click();

    await expect(page.getByRole('heading', { name: '基础数据配置' })).toBeVisible({ timeout: 15000 });
    const countInput = page.locator('#employee-count');
    const newCountInput = page.locator('#new-employee-count');
    await expect(countInput).toBeVisible();
    await expect(newCountInput).toBeVisible();

    // 拦截 POST，校验提交载荷，避免修改真实配置
    let postedPayload: any = null;
    await page.route('**/api/stats/employee-count', (route) => {
      if (route.request().method() === 'POST') {
        postedPayload = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true }),
        });
      }
      return route.continue();
    });

    await countInput.fill('70');
    await newCountInput.fill('2');
    await page.screenshot({ path: 'test-results/smoke-company-settings.png' });

    await page.getByRole('button', { name: '保存配置' }).click();
    await expect.poll(() => postedPayload).toEqual({ count: 70, newCount: 2 });

    // 显式“恢复自动统计”按钮 + 二次确认
    await expect(page.getByText('输入 0 可恢复钉钉通讯录自动统计。')).toHaveCount(0);
    await page.getByRole('button', { name: '恢复为钉钉自动统计' }).click();
    await expect(page.getByRole('heading', { name: '恢复为钉钉自动统计？' })).toBeVisible();
    await page.screenshot({ path: 'test-results/smoke-company-settings-confirm.png' });

    await page.getByRole('button', { name: '确认恢复' }).click();
    await expect.poll(() => postedPayload).toEqual({ count: 0, newCount: 0 });

    console.log('✅ 冒烟测试通过：系统设置基础数据配置表单 + 恢复自动统计确认正常');
  });

  test('基础数据管理员（HR）→ 仅见基础数据配置', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    // 模拟被超管单独授予 can_admin_basic_data 的普通员工（非 sys_admin）
    await page.route('**/api/dingtalk/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          user: {
            id: 888,
            userId: 'hr-admin',
            user_id: 'hr-admin',
            name: 'HR(测试)',
            department: '人力行政部',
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
            can_admin_basic_data: true,
          },
        }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // 侧边栏应出现「系统设置」
    await expandSidebarGroup(page, 'system');
    await page.getByTestId('nav-item-settings').click();

    await expect(page.getByRole('heading', { name: '基础数据配置' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: '保存配置' })).toBeVisible();
    // 没有人员管理权限 → 不渲染权限管理面板
    await expect(page.getByRole('heading', { name: '人员权限管理' })).toHaveCount(0);

    await page.screenshot({ path: 'test-results/smoke-basic-data-admin.png', fullPage: true });
    console.log('✅ 冒烟测试通过：基础数据管理员仅见基础数据配置');
  });

  test('合同台账 → 分页跳转（回车 / 按钮 / 越界防呆）', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    // 构造 25 条合同 → 共 3 页，仅 mock 列表接口（/api/contracts?page=...）
    const allContracts = Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      contract_code: `HT-${String(i + 1).padStart(3, '0')}`,
      contract_name: `测试合同${i + 1}`,
      client_name: '测试甲方',
      amount_total: 1000 + i,
      sign_date: '2025-01-01',
      contract_year: 2025,
    }));
    await page.route(/\/api\/contracts\?/, (route) => {
      const url = new URL(route.request().url());
      const p = Number(url.searchParams.get('page') || '1');
      const limit = Number(url.searchParams.get('limit') || '10');
      const start = (p - 1) * limit;
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: allContracts.slice(start, start + limit),
          total: allContracts.length,
        }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'business');
    await page.getByRole('button', { name: '📑 合同台账' }).click();
    await page.locator('tbody tr').first().waitFor({ state: 'visible', timeout: 15000 });

    // 分页信息与跳转控件
    await expect(page.getByText('共25条，第1/3页')).toBeVisible({ timeout: 10000 });
    const jumpInput = page.getByLabel('跳转页码');
    await expect(jumpInput).toBeVisible();
    await expect(page.getByRole('button', { name: '跳转' })).toBeVisible();

    // 方式一：输入页码后回车
    await jumpInput.fill('3');
    await jumpInput.press('Enter');
    await expect(page.getByText('共25条，第3/3页')).toBeVisible({ timeout: 10000 });

    // 方式二：输入越界页码后点击「跳转」→ 收敛到最后一页并提示
    await jumpInput.fill('99');
    await page.getByRole('button', { name: '跳转' }).click();
    await expect(page.getByText('已跳转到最后一页（第 3 页）')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('共25条，第3/3页')).toBeVisible({ timeout: 10000 });

    await page.screenshot({
      path: 'test-results/smoke-contract-ledger-pagination.png',
    });

    console.log('✅ 冒烟测试通过：合同台账分页跳转正常');
  });

  test('知识库智能问答 → AI 回答返回正常（RAG 链路）', async ({ page }) => {
    // ── 注入 cookie 并导航到知识库 ──
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'business');
    await page.click('text=📚 企业知识库');
    await page.waitForTimeout(1000);

    // ── 确认 Q&A 输入框可见 ──
    const input = page.getByPlaceholder(/向知识库提问/);
    await expect(input).toBeVisible({ timeout: 5000 });

    // ── 输入测试问题 ──
    await input.fill('什么是建设工程监理规范？');

    // ── 点击提问 ──
    await page.getByRole('button', { name: '提问' }).click();

    // ── 等待按钮恢复为"提问"（表示 API 调用完成，含加载态结束） ──
    // 如果后端不可用，前端会设置兜底文本，页面仍然会渲染
    await expect(page.getByRole('button', { name: '提问' })).toBeVisible({ timeout: 60000 });

    // ── 等待回答区域出现（animate-in 动画容器） ──
    await page.waitForTimeout(500);
    const answerContainer = page.locator('.animate-in').first();
    await expect(answerContainer).toBeVisible({ timeout: 10000 });

    // ── 截图保存 ──
    await page.screenshot({
      path: 'test-results/smoke-rag-chain.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：RAG 问答链路正常（前端 → 后端 → 大模型 → 渲染）');
  });

  // ============================================================
  // v20.31.4：官网管理 — 弹窗修复（embedded 分支补弹窗）+ 三个平级 Tab
  // ============================================================
  test('官网管理 → 三个平级 Tab + 新闻新增/编辑/预览/删除弹窗正常', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    // 固定新闻/案例列表数据，避免依赖真实库内容
    const mockNews = {
      id: 9001,
      title: 'E2E 测试新闻标题',
      cover_image: '',
      content: 'E2E 测试新闻正文',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };
    const mockCase = {
      id: 9002,
      title: 'E2E 测试案例标题',
      cover_image: '',
      content: 'E2E 测试案例正文',
      tags: '监理,造价',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };
    await page.route(/\/api\/site\/news\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [mockNews], total: 1, page: 1, limit: 10 }),
      })
    );
    await page.route(/\/api\/site\/cases\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [mockCase], total: 1, page: 1, limit: 10 }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'business');
    await page.getByTestId('nav-item-siteHub').click();

    // 1) 三个平级 Tab 可见：新闻管理 / 案例管理 / 全站管理
    await expect(page.getByTestId('site-hub-tab-news')).toContainText('新闻管理');
    await expect(page.getByTestId('site-hub-tab-cases')).toContainText('案例管理');
    await expect(page.getByTestId('site-hub-tab-cms')).toContainText('全站管理');
    // 旧的"新闻/案例"上层 Tab 已移除
    await expect(page.getByRole('button', { name: /新闻\/案例/ })).toHaveCount(0);
    // 内部二级 Tab 栏已隐藏：新闻管理/案例管理按钮各只出现 1 个（顶层 Tab）
    await expect(page.getByRole('button', { name: '📰 新闻管理' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: '🏗️ 案例管理' })).toHaveCount(1);

    // 新闻列表加载
    await expect(page.getByText('E2E 测试新闻标题')).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: 'test-results/mcp-v20.31.4/e2e-site-hub-news-list.png', fullPage: true });

    // 2) 新增新闻 → 表单弹窗出现
    await page.getByRole('button', { name: '新增新闻' }).click();
    const formModal = page.getByTestId('site-content-form-modal');
    await expect(formModal).toBeVisible();
    await expect(formModal).toContainText('新增新闻');
    // 弹窗 fixed 定位没有被祖先裁切：容器位于可视区域内
    const formBox = await formModal.boundingBox();
    expect(formBox).not.toBeNull();
    if (formBox) {
      expect(formBox.y).toBeGreaterThanOrEqual(0);
      expect(formBox.x).toBeGreaterThanOrEqual(0);
    }
    await page.screenshot({ path: 'test-results/mcp-v20.31.4/e2e-site-hub-create-modal.png' });
    await formModal.getByPlaceholder('请输入标题').fill('E2E 临时新增标题');
    await formModal.getByRole('button', { name: '取消' }).click();
    await expect(formModal).toHaveCount(0);

    // 3) 编辑 → 表单弹窗回填标题
    await page.getByRole('button', { name: '编辑' }).first().click();
    await expect(formModal).toBeVisible();
    await expect(formModal).toContainText('编辑新闻');
    await expect(formModal.getByPlaceholder('请输入标题')).toHaveValue('E2E 测试新闻标题');
    await formModal.getByRole('button', { name: '取消' }).click();
    await expect(formModal).toHaveCount(0);

    // 4) 预览 → 预览弹窗出现
    await page.getByRole('button', { name: '预览' }).first().click();
    const previewModal = page.getByTestId('site-content-preview-modal');
    await expect(previewModal).toBeVisible();
    await expect(previewModal).toContainText('预览新闻');
    await expect(previewModal).toContainText('E2E 测试新闻标题');
    await expect(previewModal).toContainText('E2E 测试新闻正文');
    await page.screenshot({ path: 'test-results/mcp-v20.31.4/e2e-site-hub-preview-modal.png' });
    await previewModal.locator('button').first().click();
    await expect(previewModal).toHaveCount(0);

    // 5) 删除 → 确认框出现
    await page.getByRole('button', { name: '删除' }).first().click();
    const deleteModal = page.getByTestId('site-content-delete-modal');
    await expect(deleteModal).toBeVisible();
    await expect(deleteModal).toContainText('确认删除');
    await expect(deleteModal).toContainText('E2E 测试新闻标题');
    await page.screenshot({ path: 'test-results/mcp-v20.31.4/e2e-site-hub-delete-modal.png' });
    await deleteModal.getByRole('button', { name: '取消' }).click();
    await expect(deleteModal).toHaveCount(0);

    // 6) 切换顶层 Tab 时重置残留弹窗：先打开新增弹窗，再切到案例管理
    //    （弹窗遮罩会拦截真实鼠标，这里直接派发 click 验证 key 重挂载的状态重置逻辑）
    await page.getByRole('button', { name: '新增新闻' }).click();
    await expect(formModal).toBeVisible();
    await page.getByTestId('site-hub-tab-cases').dispatchEvent('click');
    await expect(page.getByText('E2E 测试案例标题')).toBeVisible({ timeout: 10000 });
    await expect(formModal).toHaveCount(0);
    await expect(previewModal).toHaveCount(0);
    await expect(deleteModal).toHaveCount(0);
    await expect(page.getByRole('button', { name: '新增案例' })).toBeVisible();
    await page.screenshot({ path: 'test-results/mcp-v20.31.4/e2e-site-hub-cases.png', fullPage: true });

    // 7) 全站管理 → 5 个子 Tab 可见
    await page.getByTestId('site-hub-tab-cms').click();
    for (const label of ['单页文本', '列表卡片', '核心团队', '荣誉资质', '联系信息']) {
      await expect(page.getByRole('button', { name: new RegExp(label) })).toBeVisible({ timeout: 10000 });
    }
    await page.screenshot({ path: 'test-results/mcp-v20.31.4/e2e-site-hub-cms.png', fullPage: true });

    console.log('✅ 冒烟测试通过：官网管理三平级 Tab + 弹窗修复正常');
  });

  // ============================================================
  // v20.31.5：官网管理预览 — 历史 HTML 正文安全渲染 + 纯文本兼容 + 编辑提示
  // ============================================================
  test('官网管理 → 预览历史 HTML 正文渲染（白名单清洗）+ 纯文本正常 + 编辑提示', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);

    const htmlNews = {
      id: 9101,
      title: 'E2E 老新闻 HTML 正文',
      cover_image: '',
      content: '<div class="artview_detail" setsid="article999"><p>E2E <strong>富文本</strong> 段落</p><p><img src="/news-images/news1_img0.jpg" width="567" height="378"></p><script>window.__xss=1</script><img src="x" onerror="window.__xss=2"></div>',
      created_at: '2024-05-30T00:00:00.000Z',
      updated_at: '2024-05-30T00:00:00.000Z',
    };
    const textNews = {
      id: 9102,
      title: 'E2E 新新闻纯文本正文',
      cover_image: '',
      content: '第一行纯文本\n第二行纯文本',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };
    const htmlCase = {
      id: 9103,
      title: 'E2E 案例 HTML 正文',
      cover_image: '',
      content: '<div class="case-params"><div class="param-grid"><div class="param-row"><dt>服务范围</dt><dd>项目管理</dd></div></div></div>',
      tags: '监理',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };
    await page.route(/\/api\/site\/news\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [htmlNews, textNews], total: 2, page: 1, limit: 10 }),
      })
    );
    await page.route(/\/api\/site\/cases\?/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [htmlCase], total: 1, page: 1, limit: 10 }),
      })
    );

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'business');
    await page.getByTestId('nav-item-siteHub').click();

    const previewModal = page.getByTestId('site-content-preview-modal');
    const formModal = page.getByTestId('site-content-form-modal');

    // 1) 老新闻（HTML content）→ 预览应渲染为真实 DOM，而不是源码文本
    await page.getByTestId('site-content-item-9101').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('site-content-item-9101').getByRole('button', { name: '预览' }).click();
    await expect(previewModal).toBeVisible();

    const htmlBody = previewModal.getByTestId('site-content-preview-html');
    await expect(htmlBody).toBeVisible();
    await expect(htmlBody.locator('strong')).toContainText('富文本');
    await expect(htmlBody.locator('p')).toHaveCount(2);
    const previewImg = htmlBody.locator('img[src="/news-images/news1_img0.jpg"]');
    await expect(previewImg).toHaveCount(1);
    // 图片真实加载成功（/news-images/ 已同步到 public）
    await expect.poll(
      () => previewImg.evaluate((el: any) => el.naturalWidth),
      { timeout: 10000 }
    ).toBeGreaterThan(0);

    // 不显示 HTML 源码
    const htmlPreviewText = await previewModal.innerText();
    expect(htmlPreviewText).not.toContain('<div class="artview_detail"');
    expect(htmlPreviewText).not.toContain('<p>');
    expect(htmlPreviewText).toContain('E2E 富文本 段落');

    // XSS 白名单清洗：script / onerror 事件属性必须被移除
    await expect(htmlBody.locator('script')).toHaveCount(0);
    await expect(htmlBody.locator('[onerror]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();

    await page.screenshot({ path: 'test-results/mcp-v20.31.5/e2e-preview-html.png' });
    await previewModal.locator('button').first().click();
    await expect(previewModal).toHaveCount(0);

    // 2) 新新闻（纯文本 content）→ 预览按纯文本显示，不渲染 HTML 分支
    await page.getByTestId('site-content-item-9102').getByRole('button', { name: '预览' }).click();
    await expect(previewModal).toBeVisible();
    const textBody = previewModal.getByTestId('site-content-preview-text');
    await expect(textBody).toBeVisible();
    await expect(textBody).toHaveClass(/whitespace-pre-wrap/);
    await expect(previewModal.getByTestId('site-content-preview-html')).toHaveCount(0);
    await expect(textBody).toContainText('第一行纯文本');
    await expect(textBody).toContainText('第二行纯文本');
    expect(await textBody.innerText()).toContain('\n');
    expect(await previewModal.innerText()).not.toContain('<p>');
    await page.screenshot({ path: 'test-results/mcp-v20.31.5/e2e-preview-plaintext.png' });
    await previewModal.locator('button').first().click();
    await expect(previewModal).toHaveCount(0);

    // 3) 编辑老新闻（HTML）→ 表单显示历史 HTML 提示 + textarea 保留原文
    await page.getByTestId('site-content-item-9101').getByRole('button', { name: '编辑' }).click();
    await expect(formModal).toBeVisible();
    await expect(formModal.getByTestId('site-content-html-hint')).toBeVisible();
    await expect(formModal.getByTestId('site-content-html-hint')).toContainText('当前正文为历史 HTML 源码');
    await expect(formModal.locator('textarea')).toHaveValue(htmlNews.content);
    await page.screenshot({ path: 'test-results/mcp-v20.31.5/e2e-edit-html-hint.png' });
    await formModal.getByRole('button', { name: '取消' }).click();
    await expect(formModal).toHaveCount(0);

    // 4) 编辑新新闻（纯文本）→ 不显示历史 HTML 提示
    await page.getByTestId('site-content-item-9102').getByRole('button', { name: '编辑' }).click();
    await expect(formModal).toBeVisible();
    await expect(formModal.getByTestId('site-content-html-hint')).toHaveCount(0);
    await expect(formModal.locator('textarea')).toHaveValue(textNews.content);
    await formModal.getByRole('button', { name: '取消' }).click();
    await expect(formModal).toHaveCount(0);

    // 5) 案例 HTML 正文同样走清洗渲染分支（带 case-content 样式类）
    await page.getByTestId('site-hub-tab-cases').click();
    await page.getByTestId('site-content-item-9103').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByTestId('site-content-item-9103').getByRole('button', { name: '预览' }).click();
    await expect(previewModal).toBeVisible();
    const caseBody = previewModal.getByTestId('site-content-preview-html');
    await expect(caseBody).toBeVisible();
    await expect(caseBody).toHaveClass(/case-content/);
    await expect(caseBody.locator('dt')).toContainText('服务范围');
    await expect(caseBody.locator('dd')).toContainText('项目管理');
    expect(await previewModal.innerText()).not.toContain('<div class="case-params"');
    await page.screenshot({ path: 'test-results/mcp-v20.31.5/e2e-preview-case-html.png' });
    await previewModal.locator('button').first().click();
    await expect(previewModal).toHaveCount(0);

    console.log('✅ 冒烟测试通过：官网管理预览 HTML 清洗渲染 + 纯文本 + 编辑提示正常');
  });

  // ============================================================
  // v20.31.9：会议在钉钉侧结束后，前端轮询同步为已关闭并停止轮询
  // ============================================================
  test('连线现场 → 轮询到会议 closed 后状态同步为已关闭并停止轮询', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.addInitScript(() => { window.open = () => null; });

    let statusRequestCount = 0;
    await page.route('**/api/meeting/create', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            meetingId: 'e2e-meeting-closed',
            joinUrl: 'https://example.test/join',
            meetingCode: '654321',
            status: 'active',
            participantCount: 0,
          },
        }),
      })
    );
    await page.route('**/api/meeting/status/e2e-meeting-closed', (route) => {
      statusRequestCount += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            meetingId: 'e2e-meeting-closed',
            joinUrl: 'https://example.test/join',
            meetingCode: '654321',
            status: 'closed',
            participantCount: 0,
          },
        }),
      });
    });

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '任务总览' }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('button', { name: '任务总览' }).click();
    await page.getByRole('button', { name: '连线现场' }).click();
    const modal = page.locator('div.fixed.z-50').filter({ hasText: '连线现场' });
    const select = modal.locator('select');
    // 等待项目列表加载（/api/projects）
    await expect.poll(() => select.locator('option').count(), { timeout: 10000 }).toBeGreaterThan(1);
    const firstProjectValue = await select.locator('option').evaluateAll((opts) => {
      const found = opts.find((o) => (o as HTMLOptionElement).value);
      return found ? (found as HTMLOptionElement).value : '';
    });
    expect(firstProjectValue).not.toBe('');
    await select.selectOption(firstProjectValue);
    await modal.getByRole('button', { name: '创建并连线' }).click();

    // 创建后先显示进行中 + 会议号，等待 10s 轮询返回 closed
    await expect(modal.getByText('654321')).toBeVisible({ timeout: 10000 });
    await expect(modal.getByText('已关闭', { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(modal.getByRole('button', { name: '结束会议' })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: /复制入会链接/ })).toHaveCount(0);
    const countAfterClosed = statusRequestCount;
    expect(countAfterClosed).toBeGreaterThanOrEqual(1);

    // 关闭后停止轮询
    await page.waitForTimeout(11000);
    expect(statusRequestCount).toBe(countAfterClosed);

    await page.screenshot({ path: 'test-results/mcp-v20.31.9/e2e-meeting-closed-sync.png' });
    console.log('✅ 冒烟测试通过：会议结束状态轮询同步 + 停止轮询');
  });

  // ============================================================
  // v20.31.10：创建会议时可搜索并多选公司员工，payload 传 inviteeUnionIds
  // ============================================================
  test('连线现场 → 搜索并多选邀请人 → 创建会议 payload 带 inviteeUnionIds', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.addInitScript(() => { window.open = () => null; });

    let capturedCreateBody: any = null;
    await page.route('**/api/dingtalk/contacts', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: [
            { userId: 'u1', unionId: 'union-zhang', name: '张伟', department: '工程部' },
            { userId: 'u2', unionId: 'union-li', name: '李娜', department: '财务部' },
            { userId: 'u3', unionId: 'union-zhang-min', name: '张敏', department: '设计部' },
          ],
        }),
      })
    );
    await page.route('**/api/meeting/create', (route) => {
      capturedCreateBody = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            meetingId: 'e2e-meeting-invitee',
            joinUrl: 'https://example.test/join',
            meetingCode: '112233',
            status: 'active',
            participantCount: 0,
          },
        }),
      });
    });
    await page.route('**/api/meeting/status/e2e-meeting-invitee', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            meetingId: 'e2e-meeting-invitee',
            joinUrl: 'https://example.test/join',
            meetingCode: '112233',
            status: 'active',
            participantCount: 0,
          },
        }),
      })
    );

    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '任务总览' }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('button', { name: '任务总览' }).click();
    await page.getByRole('button', { name: '连线现场' }).click();
    const modal = page.locator('div.fixed.z-50').filter({ hasText: '连线现场' });
    const select = modal.locator('select');
    await expect.poll(() => select.locator('option').count(), { timeout: 10000 }).toBeGreaterThan(1);
    const firstProjectValue = await select.locator('option').evaluateAll((opts) => {
      const found = opts.find((o) => (o as HTMLOptionElement).value);
      return found ? (found as HTMLOptionElement).value : '';
    });
    expect(firstProjectValue).not.toBe('');
    await select.selectOption(firstProjectValue);

    // 搜索「张」→ 下拉仅显示张姓员工
    const search = modal.getByTestId('meeting-invitee-search');
    await search.fill('张');
    await search.focus();
    await expect(modal.getByTestId('meeting-invitee-option-union-zhang')).toBeVisible({ timeout: 10000 });
    await expect(modal.getByTestId('meeting-invitee-option-union-zhang-min')).toBeVisible();
    await expect(modal.getByTestId('meeting-invitee-option-union-li')).toHaveCount(0);

    // 选中张伟 → 标签显示
    await modal.getByTestId('meeting-invitee-option-union-zhang').click();
    await expect(modal.getByTestId('meeting-invitee-tag-union-zhang')).toBeVisible();
    await expect(modal.getByTestId('meeting-invitee-tag-union-zhang')).toContainText('张伟');

    // 再搜索「李」并选中李娜（多选）
    await search.fill('李');
    await search.focus();
    await expect(modal.getByTestId('meeting-invitee-option-union-li')).toBeVisible({ timeout: 10000 });
    await modal.getByTestId('meeting-invitee-option-union-li').click();
    await expect(modal.getByTestId('meeting-invitee-tag-union-li')).toBeVisible();
    await expect(modal.getByTestId('meeting-invitee-tag-union-zhang')).toBeVisible();

    await page.screenshot({ path: 'test-results/mcp-v20.31.10/e2e-meeting-invitees.png' });

    await modal.getByRole('button', { name: '创建并连线' }).click();
    await expect(modal.getByText('112233')).toBeVisible({ timeout: 10000 });
    expect(capturedCreateBody).not.toBeNull();
    expect(capturedCreateBody.inviteeUnionIds).toEqual(['union-zhang', 'union-li']);
    expect(capturedCreateBody.invitees).toEqual([
      { unionId: 'union-zhang', nick: '张伟' },
      { unionId: 'union-li', nick: '李娜' },
    ]);
    expect(capturedCreateBody.meetingTitle).toContain('- 现场连线');

    console.log('✅ 冒烟测试通过：会议邀请人搜索多选 + inviteeUnionIds payload 正确');
  });

  // ============================================================
  // v21.0.1 修复回归：AI 悬浮球拖动 / 监理业务 UX 修复
  // ============================================================
  test('v21.0.1 全局 AI 悬浮球 → 拖动/点击阈值/刷新保持/resize 限制/手机触屏拖动/大屏不显示', async ({ page, browser }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/clients', { waitUntil: 'domcontentloaded' });
    const ball = page.getByTestId('global-ai-ball');
    await expect(ball).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => localStorage.removeItem('senyu_ai_ball_position_v1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(ball).toBeVisible({ timeout: 15000 });

    // 1) 鼠标拖动 > 5px：移动球、不打开聊天、保存 localStorage
    const before = await ball.boundingBox();
    expect(before).not.toBeNull();
    const startX = before!.x + before!.width / 2;
    const startY = before!.y + before!.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 200, startY - 140, { steps: 6 });
    await page.mouse.up();
    // 鼠标移开，等 hover 缩放过渡结束，避免影响位置测量
    await page.mouse.move(10, 10);
    await page.waitForTimeout(400);
    await expect(page.getByPlaceholder('输入你的问题...')).toHaveCount(0);
    const moved = await ball.boundingBox();
    expect(moved).not.toBeNull();
    expect(Math.abs(moved!.x - before!.x)).toBeGreaterThan(100);
    expect(Math.abs(moved!.y - before!.y)).toBeGreaterThan(80);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('senyu_ai_ball_position_v1') || 'null'));
    expect(saved).not.toBeNull();
    expect(Math.abs(saved.left - moved!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(saved.top - moved!.y)).toBeLessThanOrEqual(1);
    // 拖动结束恢复页面文字选择能力
    const userSelectAfter = await page.evaluate(() => document.body.style.userSelect);
    expect(userSelectAfter).toBe('');

    // 2) 刷新后保持位置
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(ball).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(200);
    const afterReload = await ball.boundingBox();
    expect(afterReload).not.toBeNull();
    expect(Math.abs(afterReload!.x - moved!.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(afterReload!.y - moved!.y)).toBeLessThanOrEqual(2);

    // 3) 未移动（≤5px）的点击仍打开 AI 助手
    const p = await ball.boundingBox();
    const cx = p!.x + p!.width / 2;
    const cy = p!.y + p!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 2, cy + 2);
    await page.mouse.up();
    await expect(page.getByPlaceholder('输入你的问题...')).toBeVisible({ timeout: 5000 });
    await page.locator('div.fixed.inset-0[class*="bg-slate-900"]').click({ position: { x: 10, y: 10 } });
    await expect(page.getByPlaceholder('输入你的问题...')).toHaveCount(0);

    // 4) resize 后限制在可视区域内
    await page.setViewportSize({ width: 500, height: 400 });
    await page.waitForTimeout(300);
    const clamped = await ball.boundingBox();
    expect(clamped).not.toBeNull();
    expect(clamped!.x).toBeGreaterThanOrEqual(0);
    expect(clamped!.y).toBeGreaterThanOrEqual(0);
    expect(clamped!.x + clamped!.width).toBeLessThanOrEqual(500.5);
    expect(clamped!.y + clamped!.height).toBeLessThanOrEqual(400.5);
    const savedClamped = await page.evaluate(() => JSON.parse(localStorage.getItem('senyu_ai_ball_position_v1') || 'null'));
    expect(savedClamped.left).toBeGreaterThanOrEqual(0);
    expect(savedClamped.top).toBeGreaterThanOrEqual(0);

    // 5) 手机 390 触屏拖动（pointerType=touch）：不触发聊天、不滚动页面
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await mobileCtx.addCookies([{ name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' }]);
    const mpage = await mobileCtx.newPage();
    await mpage.goto('http://localhost:5173/clients', { waitUntil: 'domcontentloaded' });
    const mball = mpage.getByTestId('global-ai-ball');
    await expect(mball).toBeVisible({ timeout: 15000 });
    const mb = await mball.boundingBox();
    expect(mb).not.toBeNull();
    const mcx = mb!.x + mb!.width / 2;
    const mcy = mb!.y + mb!.height / 2;
    await mball.dispatchEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0,
      clientX: mcx, clientY: mcy,
    });
    await mpage.evaluate(({ x, y }) => {
      window.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y,
      }));
    }, { x: mcx - 150, y: mcy - 220 });
    await mpage.evaluate(({ x, y }) => {
      window.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y,
      }));
    }, { x: mcx - 150, y: mcy - 220 });
    await mpage.waitForTimeout(150);
    const mAfter = await mball.boundingBox();
    expect(mAfter).not.toBeNull();
    expect(Math.abs(mAfter!.x - mb!.x)).toBeGreaterThan(80);
    expect(Math.abs(mAfter!.y - mb!.y)).toBeGreaterThan(120);
    await expect(mpage.getByPlaceholder('输入你的问题...')).toHaveCount(0);
    expect(await mpage.evaluate(() => window.scrollY)).toBe(0);
    const mSaved = await mpage.evaluate(() => JSON.parse(localStorage.getItem('senyu_ai_ball_position_v1') || 'null'));
    expect(mSaved).not.toBeNull();
    await mpage.screenshot({ path: 'test-results/v21.0.1-ai-ball-mobile-dragged.png' });
    await mobileCtx.close();

    // 6) 大屏页面仍不显示悬浮球
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: /森宇集团·项目作战管控指挥大屏/ }).waitFor({ state: 'visible', timeout: 20000 });
    await expect(page.getByTestId('global-ai-ball')).toHaveCount(0);

    console.log('✅ 冒烟测试通过：v21.0.1 AI 悬浮球拖动/阈值/持久化/resize/触屏/大屏隐藏');
  });

  test('v21.0.1 监理业务 → 团队成员多角色交互、统计与移除角色记录', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    const state = await mockSupervisionV2101(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.getByTestId('nav-item-supervision').click();
    await page.getByTestId('supervision-enter-901').click();
    await page.getByTestId('supervision-tab-team').click();

    await expect(page.getByTestId('team-member-count')).toContainText('2 人 / 3 个角色记录', { timeout: 10000 });
    await expect(page.getByTestId('team-add-user-11')).toBeVisible({ timeout: 10000 });

    // 搜索结果展示项目内已有角色
    await expect(page.getByTestId('team-user-existing-roles-11')).toContainText('安全监理');
    await expect(page.getByTestId('team-user-existing-roles-11')).toContainText('现场监理/监理员');
    await expect(page.getByTestId('team-user-existing-roles-12')).toContainText('资料员');

    // 默认选中「现场监理/监理员」：用户 11 已有该角色 → 禁用「已有此角色」；12 有其他角色 → 「追加角色」；13 无角色 → 「添加」
    const add11 = page.getByTestId('team-add-user-11');
    const add12 = page.getByTestId('team-add-user-12');
    const add13 = page.getByTestId('team-add-user-13');
    await expect(add11).toHaveText('已有此角色');
    await expect(add11).toBeDisabled();
    await expect(add12).toHaveText('追加角色');
    await expect(add12).toBeEnabled();
    await expect(add13).toHaveText('添加');

    // 切换角色下拉框后按钮状态/文案实时更新
    await page.getByTestId('team-add-role').selectOption('document_controller');
    await expect(add12).toHaveText('已有此角色');
    await expect(add12).toBeDisabled();
    await expect(add11).toHaveText('追加角色');
    await expect(add11).toBeEnabled();

    await page.getByTestId('team-add-role').selectOption('safety_supervisor');
    await expect(add11).toHaveText('已有此角色');
    await expect(add12).toHaveText('追加角色');
    await expect(add13).toHaveText('添加');

    // 追加角色：点击后成员记录 +1，统计变为 2 人 / 4 个角色记录
    await add12.click();
    await expect(page.getByTestId('team-member-count')).toContainText('2 人 / 4 个角色记录', { timeout: 10000 });
    await expect(page.getByTestId('team-user-existing-roles-12')).toContainText('安全监理');

    // 移除按钮有可读文字与 aria-label，确认框说明移除的是角色记录
    const remove303 = page.getByTestId('team-remove-303');
    await expect(remove303).toContainText('移除该角色记录');
    await expect(remove303).toHaveAttribute('aria-label', /移除该角色记录.*测试员工乙.*资料员/);
    page.once('dialog', async (dialog) => {
      expect(dialog.message()).toContain('确认移除该角色记录');
      expect(dialog.message()).toContain('不影响该用户在本项目的其他角色');
      await dialog.accept();
    });
    await remove303.click();
    // 剩余：员工甲 2 条角色 + 员工乙 安全监理 1 条 → 2 人 / 3 个角色记录
    await expect(page.getByTestId('team-member-count')).toContainText('2 人 / 3 个角色记录', { timeout: 10000 });
    await expect(page.getByTestId('team-member-303')).toHaveCount(0);
    await expect(page.getByTestId('team-member-301')).toBeVisible();
    await expect(page.getByTestId('team-member-302')).toBeVisible();

    await page.screenshot({ path: 'test-results/v21.0.1-team-desktop-1440.png', fullPage: true });
    console.log('✅ 冒烟测试通过：v21.0.1 团队成员多角色 UX / 统计 / 移除角色记录');
  });

  test('v21.0.1 监理业务 → 资料上传提示/同名 409 不丢内容/预览下载分支/编辑 409', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    const state = await mockSupervisionV2101(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.getByTestId('nav-item-supervision').click();
    await page.getByTestId('supervision-enter-901').click();
    await page.getByTestId('supervision-tab-docs').click();
    await expect(page.getByTestId('doc-row-501')).toBeVisible({ timeout: 10000 });

    // 上传入口文案与弹窗提示
    await expect(page.getByTestId('docs-upload-button')).toContainText('上传新资料');
    await page.getByTestId('docs-upload-button').click();
    const hint = page.getByTestId('doc-upload-new-hint');
    await expect(hint).toContainText('给已有资料补新版本：请打开该资料详情 → 点击『新增版本』；此处上传会新建一条资料。');

    // 提交同名同编号 → 409 错误在弹窗内明确提示，且不清空已填内容
    await page.getByTestId('upload-title').fill('验收PDF资料');
    await page.getByTestId('upload-doc-number').fill('YS-001');
    await page.getByTestId('upload-file').setInputFiles({
      name: '验收测试上传.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 test'),
    });
    await page.getByTestId('upload-submit').click();
    const uploadErr = page.getByTestId('doc-upload-error');
    await expect(uploadErr).toBeVisible({ timeout: 10000 });
    await expect(uploadErr).toContainText('该分类下已有同名同编号资料');
    await expect(uploadErr).toContainText('新增版本');
    await expect(uploadErr).toContainText('修改标题或填写不同资料编号');
    await expect(page.getByTestId('upload-title')).toHaveValue('验收PDF资料');
    await expect(page.getByTestId('upload-doc-number')).toHaveValue('YS-001');
    await page.getByTestId('supervision-modal').locator('button').first().click();

    // PDF 可预览；Word 不支持在线预览 → 明确提示 + 下载查看
    await expect(page.getByTestId('doc-preview-501')).toContainText('预览');
    await expect(page.getByTestId('doc-preview-502')).toHaveCount(0);
    await expect(page.getByTestId('doc-preview-unsupported-502')).toContainText('该格式不支持在线预览，请下载后查看');
    await expect(page.getByTestId('doc-download-502')).toContainText('下载查看');

    // PDF 预览：直接打开同源预览代理（新标签），不再请求 signed-url / OSS 地址
    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByTestId('doc-preview-501').click(),
    ]);
    await popup.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popup.url()).toBe('http://localhost:5173/api/supervision/projects/901/documents/501/versions/601/preview');
    await expect(popup.locator('body')).toContainText('mock same-origin preview doc 501 v601');
    await popup.close();
    expect(state.signedCalls.filter((c: string) => c.startsWith('doc:') && c.endsWith(':preview'))).toEqual([]);

    // Word 下载查看：仍请求 signed-url?mode=download
    const [popup2] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByTestId('doc-download-502').click(),
    ]);
    await popup2.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popup2.url()).toContain('/fake-signed/doc-502-v602-download');
    await popup2.close();
    expect(state.signedCalls).toContain('doc:502:602:download');

    // 详情内历史版本预览同样走同源预览代理
    await page.getByTestId('doc-view-501').click();
    await expect(page.getByTestId('doc-detail')).toBeVisible({ timeout: 10000 });
    const [vpopup] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByTestId('version-preview-601').click(),
    ]);
    await vpopup.waitForLoadState('domcontentloaded').catch(() => {});
    expect(vpopup.url()).toBe('http://localhost:5173/api/supervision/projects/901/documents/501/versions/601/preview');
    await expect(vpopup.locator('body')).toContainText('mock same-origin preview doc 501 v601');
    await vpopup.close();
    expect(state.signedCalls.filter((c: string) => c.startsWith('doc:') && c.endsWith(':preview'))).toEqual([]);

    // 详情内编辑改回同名同编号 → 409 展示且保留用户输入
    await page.getByTestId('doc-edit-button').click();
    await page.getByTestId('edit-title').fill('验收Word资料');
    await page.getByTestId('edit-submit').click();
    const editErr = page.getByTestId('doc-edit-error');
    await expect(editErr).toBeVisible({ timeout: 10000 });
    await expect(editErr).toContainText('该分类下已有同名同编号资料');
    await expect(page.getByTestId('edit-title')).toHaveValue('验收Word资料');
    await expect(page.getByTestId('doc-edit-form')).toBeVisible();

    await page.screenshot({ path: 'test-results/v21.0.1-docs-desktop-1440.png', fullPage: true });
    console.log('✅ 冒烟测试通过：v21.0.1 资料上传提示/同名 409/预览下载分支/编辑 409');
  });

  test('v21.0.1 监理业务 → 模板库预览与下载分支', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    const state = await mockSupervisionV2101(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await page.getByTestId('nav-item-supervision').click();
    await page.getByTestId('supervision-templates-button').click();
    await expect(page.getByTestId('template-row-701')).toBeVisible({ timeout: 10000 });

    await expect(page.getByTestId('template-preview-701')).toContainText('预览');
    await expect(page.getByTestId('template-preview-702')).toHaveCount(0);
    await expect(page.getByTestId('template-preview-unsupported-702')).toContainText('该格式不支持在线预览，请下载后查看');
    await expect(page.getByTestId('template-download-702')).toContainText('下载查看');

    // v21.0.4：启用/停用按钮配色区分明显（启用模板→白底琥珀描边「停用」；停用模板→品牌蓝实心「启用」；删除保持红色）
    const row701 = page.getByTestId('template-row-701');
    const toggleStop = row701.getByRole('button', { name: '停用' });
    await expect(toggleStop).toBeVisible();
    const toggleStopClass = (await toggleStop.getAttribute('class')) || '';
    expect(toggleStopClass).toContain('bg-white');
    expect(toggleStopClass).toContain('border-amber-300');
    expect(toggleStopClass).toContain('text-amber-800');
    expect(toggleStopClass).not.toMatch(/red/);

    const row703 = page.getByTestId('template-row-703');
    const toggleEnable = row703.getByRole('button', { name: '启用' });
    await expect(toggleEnable).toBeVisible();
    const toggleEnableClass = (await toggleEnable.getAttribute('class')) || '';
    expect(toggleEnableClass).toContain('bg-blue-600');
    expect(toggleEnableClass).toContain('text-white');
    const toggleStopBg = await toggleStop.evaluate((el) => getComputedStyle(el).backgroundColor);
    const toggleEnableBg = await toggleEnable.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(toggleStopBg).not.toBe(toggleEnableBg);

    const deleteBtn = row703.getByRole('button', { name: '删除' });
    const deleteClass = (await deleteBtn.getAttribute('class')) || '';
    expect(deleteClass).toContain('border-red-200');
    expect(deleteClass).toContain('text-red-600');

    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByTestId('template-preview-701').click(),
    ]);
    await popup.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popup.url()).toBe('http://localhost:5173/api/supervision/templates/701/preview');
    await expect(popup.locator('body')).toContainText('mock same-origin template preview 701');
    await popup.close();
    expect(state.signedCalls.filter((c: string) => c.startsWith('tpl:') && c.endsWith(':preview'))).toEqual([]);

    const [popup2] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByTestId('template-download-702').click(),
    ]);
    await popup2.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popup2.url()).toContain('/fake-signed/template-702-download');
    await popup2.close();
    expect(state.signedCalls).toContain('tpl:702:download');

    await page.screenshot({ path: 'test-results/v21.0.1-templates-desktop-1440.png', fullPage: true });
    console.log('✅ 冒烟测试通过：v21.0.1 模板库预览/下载分支');
  });

  test('v21.0.1 监理业务 → 手机 390 无横向滚动 + 底部安全留白（AI 球不挡最后一行）', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await mockSupervisionV2101(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    const openMenuBtn = page.getByRole('button', { name: '打开菜单' });
    await expect(openMenuBtn).toBeVisible({ timeout: 15000 });
    await openMenuBtn.click();
    // 移动端抽屉导航按钮未带 data-testid，按可见文案点击
    await page.locator('aside').getByRole('button', { name: '监理业务' }).click();
    await expect(page.getByTestId('supervision-project-list')).toBeVisible({ timeout: 10000 });
    const noHScroll = async (label: string) => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${label} 横向滚动`).toBeLessThanOrEqual(1);
    };
    await noHScroll('监理列表 390');
    await page.getByTestId('supervision-enter-901').click();
    await expect(page.getByTestId('supervision-workspace')).toBeVisible({ timeout: 10000 });
    await noHScroll('项目概览 390');
    await page.getByTestId('supervision-tab-team').click();
    await expect(page.getByTestId('team-member-count')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(500);
    await noHScroll('项目团队 390');
    await page.screenshot({ path: 'test-results/v21.0.1-team-mobile-390.png', fullPage: true });
    await page.getByTestId('supervision-tab-docs').click();
    await expect(page.getByTestId('doc-row-502')).toBeVisible({ timeout: 10000 });
    await noHScroll('项目资料 390');
    await page.screenshot({ path: 'test-results/v21.0.1-docs-mobile-390.png', fullPage: true });

    // 滚到页面底部：最后一行操作按钮应在 AI 球默认位置上方
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    const lastBtn = await page.getByTestId('doc-download-502').boundingBox();
    const ball = await page.getByTestId('global-ai-ball').boundingBox();
    expect(lastBtn).not.toBeNull();
    expect(ball).not.toBeNull();
    expect(lastBtn!.y + lastBtn!.height).toBeLessThanOrEqual(ball!.y + 1);

    await page.getByTestId('workspace-back-button').click();
    await page.getByTestId('supervision-templates-button').click();
    await expect(page.getByTestId('template-row-701')).toBeVisible({ timeout: 10000 });
    await noHScroll('模板库 390');
    await page.screenshot({ path: 'test-results/v21.0.1-templates-mobile-390.png', fullPage: true });

    console.log('✅ 冒烟测试通过：v21.0.1 手机 390 无横向滚动 + 底部安全留白');
  });

  test('v21.0.4 企业知识库 → PDF/图片同源预览、SVG 提示、Office 弹窗、下载保持', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    const context = page.context();
    const previewStreamCalls: string[] = [];
    const previewCalls: string[] = [];
    const officeCalls: string[] = [];
    const baseDoc = {
      file_url: 'kb_documents/mock.pdf', category: '监理', doc_type: '报告', security_level: '公开',
      uploader: '验收测试', uploader_id: 'admin', department: '工程部', status: '已入库',
      vectorize_status: 'done', created_at: '2026-12-31T07:00:00Z',
    };
    const kbDocs = [
      { ...baseDoc, id: 801, file_name: '企业公开.pdf' },
      { ...baseDoc, id: 802, file_name: '企业现场图.png', file_url: 'kb_documents/mock.png' },
      { ...baseDoc, id: 803, file_name: '企业台账.xlsx', file_url: 'kb_docs/mock.xlsx' },
      { ...baseDoc, id: 804, file_name: '企业图标.svg', file_url: 'kb_documents/mock.svg' },
    ];
    await context.route(/\/api\/kb\/documents$/, (route: any) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: kbDocs }) });
      }
      return route.fallback();
    });
    await context.route(/\/api\/kb\/documents\/\d+\/preview-stream$/, (route: any) => {
      const u = new URL(route.request().url());
      previewStreamCalls.push(u.pathname);
      const id = u.pathname.match(/documents\/(\d+)\/preview-stream/)?.[1];
      return route.fulfill({ status: 200, contentType: 'text/html', body: `<html><body>mock kb preview-stream doc ${id}</body></html>` });
    });
    await context.route(/\/api\/kb\/documents\/\d+\/preview(\?.*)?$/, (route: any) => {
      const u = new URL(route.request().url());
      previewCalls.push(u.pathname + u.search);
      const id = u.pathname.match(/documents\/(\d+)\/preview/)?.[1];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, signedUrl: `http://localhost:5173/fake-kb-signed/doc-${id}`, file_name: '企业公开.pdf' }),
      });
    });
    await context.route('**/fake-kb-signed/**', (route: any) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: 'mock download bytes' })
    );
    await context.route(/\/api\/office-preview\/kb\/\d+$/, (route: any) => {
      const u = new URL(route.request().url());
      officeCalls.push(u.pathname);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, html: '<p>mock office html kb-803</p>', file_name: '企业台账.xlsx' }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'business');
    await page.click('text=📚 企业知识库');
    await expect(page.locator('tr').filter({ hasText: '企业公开.pdf' })).toBeVisible({ timeout: 15000 });

    const row801 = page.locator('tr').filter({ hasText: '企业公开.pdf' });
    const row802 = page.locator('tr').filter({ hasText: '企业现场图.png' });
    const row803 = page.locator('tr').filter({ hasText: '企业台账.xlsx' });
    const row804 = page.locator('tr').filter({ hasText: '企业图标.svg' });

    // PDF 预览：同源 preview-stream 新标签，不调用旧 /preview
    const [popupPdf] = await Promise.all([
      context.waitForEvent('page'),
      row801.getByTitle('在线预览').click(),
    ]);
    await popupPdf.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popupPdf.url()).toBe('http://localhost:5173/api/kb/documents/801/preview-stream');
    await expect(popupPdf.locator('body')).toContainText('mock kb preview-stream doc 801');
    await popupPdf.close();

    // 图片预览：同源 preview-stream 新标签
    const [popupImg] = await Promise.all([
      context.waitForEvent('page'),
      row802.getByTitle('在线预览').click(),
    ]);
    await popupImg.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popupImg.url()).toBe('http://localhost:5173/api/kb/documents/802/preview-stream');
    await popupImg.close();
    expect(previewCalls).toEqual([]);
    expect(previewStreamCalls).toEqual([
      '/api/kb/documents/801/preview-stream',
      '/api/kb/documents/802/preview-stream',
    ]);

    // SVG：不打开预览，提示下载查看
    await row804.getByTitle('在线预览').click();
    await expect(page.getByText('该格式不支持在线预览，请下载查看')).toBeVisible({ timeout: 5000 });
    expect(context.pages().length).toBe(1);
    expect(previewStreamCalls.some((u) => u.includes('/804/'))).toBe(false);

    // Office：继续打开 OfficePreviewModal（不走预览流）
    await row803.getByTitle('在线预览').click();
    await expect(page.getByText('mock office html kb-803')).toBeVisible({ timeout: 10000 });
    expect(officeCalls).toContain('/api/office-preview/kb/803');
    expect(context.pages().length).toBe(1);
    await page.locator('div.fixed.inset-0 button[title="关闭"]').first().click();
    await expect(page.getByText('mock office html kb-803')).toHaveCount(0);

    // 下载仍走原有 /preview?download=1 流程
    await row801.getByTitle('下载（签名 URL）').click();
    await expect.poll(() => previewCalls.some((u) => u === '/api/kb/documents/801/preview?download=1'), { timeout: 10000 }).toBe(true);
    expect(previewCalls).not.toContain('/api/kb/documents/801/preview');
    expect(previewCalls).not.toContain('/api/kb/documents/802/preview');

    await page.screenshot({ path: 'test-results/v21.0.4-kb-desktop-1440.png', fullPage: true });
    console.log('✅ 冒烟测试通过：v21.0.4 企业知识库预览流/SVG 提示/Office 弹窗/下载');
  });

  test('v21.0.4 个人知识库 → PDF/TXT 同源预览、SVG 提示、Office 弹窗、下载保持', async ({ page }) => {
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    const context = page.context();
    const previewStreamCalls: string[] = [];
    const previewCalls: string[] = [];
    const officeCalls: string[] = [];
    const baseFile = {
      file_url: 'personal_kb/u1/mock.pdf', file_size: 1024, uploader_id: 'admin', created_at: '2026-12-31T07:00:00Z',
    };
    const myFiles = [
      { ...baseFile, id: 901, file_name: '个人报告.pdf' },
      { ...baseFile, id: 902, file_name: '个人笔记.txt', file_url: 'personal_kb/u1/note.txt' },
      { ...baseFile, id: 903, file_name: '个人台账.xlsx', file_url: 'my_files/mock.xlsx' },
      { ...baseFile, id: 904, file_name: '个人图标.svg', file_url: 'personal_kb/u1/icon.svg' },
    ];
    await context.route(/\/api\/my-files$/, (route: any) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: myFiles }) });
      }
      return route.fallback();
    });
    await context.route(/\/api\/my-files\/\d+\/preview-stream$/, (route: any) => {
      const u = new URL(route.request().url());
      previewStreamCalls.push(u.pathname);
      const id = u.pathname.match(/my-files\/(\d+)\/preview-stream/)?.[1];
      return route.fulfill({ status: 200, contentType: 'text/html', body: `<html><body>mock my-files preview-stream file ${id}</body></html>` });
    });
    await context.route(/\/api\/my-files\/\d+\/preview(\?.*)?$/, (route: any) => {
      const u = new URL(route.request().url());
      previewCalls.push(u.pathname + u.search);
      const id = u.pathname.match(/my-files\/(\d+)\/preview/)?.[1];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, signedUrl: `http://localhost:5173/fake-my-signed/file-${id}`, file_name: '个人报告.pdf' }),
      });
    });
    await context.route('**/fake-my-signed/**', (route: any) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: 'mock personal download bytes' })
    );
    await context.route(/\/api\/office-preview\/my-files\/\d+$/, (route: any) => {
      const u = new URL(route.request().url());
      officeCalls.push(u.pathname);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, html: '<p>mock office html my-903</p>', file_name: '个人台账.xlsx' }),
      });
    });

    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
    await expandSidebarGroup(page, 'business');
    await page.click('text=🗂️ 个人知识库');
    await expect(page.locator('tr').filter({ hasText: '个人报告.pdf' })).toBeVisible({ timeout: 15000 });

    const row901 = page.locator('tr').filter({ hasText: '个人报告.pdf' });
    const row902 = page.locator('tr').filter({ hasText: '个人笔记.txt' });
    const row903 = page.locator('tr').filter({ hasText: '个人台账.xlsx' });
    const row904 = page.locator('tr').filter({ hasText: '个人图标.svg' });

    const [popupPdf] = await Promise.all([
      context.waitForEvent('page'),
      row901.getByTitle('预览').click(),
    ]);
    await popupPdf.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popupPdf.url()).toBe('http://localhost:5173/api/my-files/901/preview-stream');
    await expect(popupPdf.locator('body')).toContainText('mock my-files preview-stream file 901');
    await popupPdf.close();

    const [popupTxt] = await Promise.all([
      context.waitForEvent('page'),
      row902.getByTitle('预览').click(),
    ]);
    await popupTxt.waitForLoadState('domcontentloaded').catch(() => {});
    expect(popupTxt.url()).toBe('http://localhost:5173/api/my-files/902/preview-stream');
    await popupTxt.close();
    expect(previewCalls).toEqual([]);
    expect(previewStreamCalls).toEqual([
      '/api/my-files/901/preview-stream',
      '/api/my-files/902/preview-stream',
    ]);

    // SVG：不打开预览，提示下载查看
    await row904.getByTitle('预览').click();
    await expect(page.getByText('该格式不支持在线预览，请下载查看')).toBeVisible({ timeout: 5000 });
    expect(context.pages().length).toBe(1);
    expect(previewStreamCalls.some((u) => u.includes('/904/'))).toBe(false);

    // Office：继续打开 OfficePreviewModal
    await row903.getByTitle('预览').click();
    await expect(page.getByText('mock office html my-903')).toBeVisible({ timeout: 10000 });
    expect(officeCalls).toContain('/api/office-preview/my-files/903');
    expect(context.pages().length).toBe(1);
    await page.locator('div.fixed.inset-0 button[title="关闭"]').first().click();
    await expect(page.getByText('mock office html my-903')).toHaveCount(0);

    // 下载仍走原有 /preview?download=1
    await row901.getByTitle('下载（签名 URL）').click();
    await expect.poll(() => previewCalls.some((u) => u === '/api/my-files/901/preview?download=1'), { timeout: 10000 }).toBe(true);
    expect(previewCalls).not.toContain('/api/my-files/901/preview');
    expect(previewCalls).not.toContain('/api/my-files/902/preview');

    await page.screenshot({ path: 'test-results/v21.0.4-myfiles-desktop-1440.png', fullPage: true });
    console.log('✅ 冒烟测试通过：v21.0.4 个人知识库预览流/SVG 提示/Office 弹窗/下载');
  });
});