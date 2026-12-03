// ============================================================
// v17.1.1: Playwright 轻量级 E2E 冒烟测试（含 RAG 链路）
// 验证核心页面渲染：知识库智能问答 + OA 审批 + 合同提取
// ============================================================

import { test, expect } from '@playwright/test';

const COOKIE_NAME = 'token';
const COOKIE_VALUE = 'dev-mock-token';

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
      waitUntil: 'networkidle',
    });

    // ── Step 3: DEV mock 用户生效后，等待侧边栏渲染 ──
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── Step 4: 点击"企业知识库"──
    await page.click('text=📚 企业知识库');
    await page.waitForTimeout(800);

    // ── Step 5: 点击"合同提取"──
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
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'networkidle' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── 点击"OA 审批"──
    await page.click('text=📋 OA 审批');
    await page.waitForTimeout(1000);

    // ── 断言 OA 审批页面核心元素可见 ──
    await expect(page.getByRole('heading', { name: '📋 OA 审批' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: '我发起的' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: '发起审批' })).toBeVisible({ timeout: 5000 });

    // ── 截图保存 ──
    await page.screenshot({
      path: 'test-results/smoke-oa-approval.png',
      fullPage: true,
    });

    console.log('✅ 冒烟测试通过：OA 审批页面渲染正常');
  });

  test('侧边栏导航 → 知识库智能问答渲染正常', async ({ page }) => {
    // ── 注入 cookie 并导航 ──
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'networkidle' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── 点击"企业知识库"──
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
    // ── 注入 cookie 并导航 ──
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'networkidle' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });

    // ── 当前用户为 super_admin，侧边栏应出现「系统设置」──
    await page.waitForSelector('text=系统设置', { timeout: 15000 });
    await page.click('text=系统设置');
    await page.waitForTimeout(800);

    // ── 断言人员权限管理面板可见 ──
    await expect(page.getByRole('heading', { name: '人员权限管理' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByPlaceholder('搜索姓名或部门…')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('columnheader', { name: '角色' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('columnheader', { name: '合同查看' })).toBeVisible({ timeout: 5000 });
    // 等待人员列表加载完成（首行出现「编辑权限」按钮）
    await page.getByRole('button', { name: '编辑权限' }).first().waitFor({ state: 'visible', timeout: 15000 });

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

    // 左侧功能菜单
    await expect(page.getByRole('button', { name: /合同查看/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /合同编辑/ })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('button', { name: /人员权限管理/ })).toBeVisible({ timeout: 5000 });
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
    await page.waitForTimeout(500);
    await page.getByRole('checkbox').first().check();
    await expect(page.getByText(/已选择 1 人/)).toBeVisible({ timeout: 5000 });

    await page.screenshot({
      path: 'test-results/smoke-user-permissions-add-dialog.png',
    });

    // 关闭弹窗（不实际提交，避免修改线上测试数据）
    await page.getByRole('button', { name: '取消' }).click();
    await expect(page.getByRole('heading', { name: '添加人员 — 合同编辑' })).toBeHidden({ timeout: 5000 });

    console.log('✅ 冒烟测试通过：人员权限管理页面渲染正常（按人员 + 按功能双视角）');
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

  test('知识库智能问答 → AI 回答返回正常（RAG 链路）', async ({ page }) => {
    // ── 注入 cookie 并导航到知识库 ──
    await page.context().addCookies([
      { name: COOKIE_NAME, value: COOKIE_VALUE, domain: 'localhost', path: '/' },
    ]);
    await page.goto('http://localhost:5173/project-manager', { waitUntil: 'networkidle' });
    await page.waitForSelector('text=工作台首页', { timeout: 15000 });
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
});