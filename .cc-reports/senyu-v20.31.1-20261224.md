# 森宇 v20.31.1 交卷报告

## L1 · 改动文件清单

| 文件 | 改动行数 | 一句话说明 |
|---|---:|---|
| .gitignore | 1 | 新增 screenshots/ 忽略项（test-results/ 原已存在） |
| CLAUDE.md | 2 | AI Services 文档去掉 qwen-turbo，改为 DASHSCOPE_AI_MODEL（默认 qwen-plus） |
| package.json | 2 | 版本号 20.31.0 → 20.31.1 |
| src/components/dashboard/MobileDashboard.tsx | 2 | 移动端看板优先读取 aiAnalysisResult，兼容旧 ai_analysis_result |
| src/components/dashboard/types.ts | 1 | DashboardProject 类型补充 aiAnalysisResult 字段声明 |
| src/components/layout/Sidebar.tsx | 2 | 侧边栏版本号升至 System v20.31.1 |
| src/pages/Dashboard.tsx | 12 | 5 处 AI 字段读取改为 aiAnalysisResult ?? ai_analysis_result + 版本号升至 v20.31.1 |
| src/pages/OAApproval.tsx | 2 | OA 审批页版本号徽标升至 v20.31.1 |
| tests/smoke.spec.ts | 4 | 版本号断言与注释更新为 v20.31.1 |
| **合计** | **28** | 9 个文件（15 插入 / 13 删除） |

### 任务一：AI 字段名对照表（修复前 / 修复后）

| 位置 | 修复前 | 修复后 | 说明 |
|---|---|---|---|
| 后端 mapDbToResponse 输出 | aiAnalysisResult | aiAnalysisResult（未改后端） | server/index.js:2903/2924 输出驼峰字段 |
| Dashboard.tsx:1229 / 1538 / 1717 / 2160 | (p as any).ai_analysis_result | (p as any).aiAnalysisResult ?? (p as any).ai_analysis_result | 原先读蛇形字段恒为 undefined；现优先读驼峰，兼容旧 mock/历史响应 |
| Dashboard.tsx:1565 | (p as any).aiAnalysisResult?.riskLevel | ((p as any).aiAnalysisResult ?? (p as any).ai_analysis_result)?.riskLevel | 补齐蛇形回退 |
| MobileDashboard.tsx:134 | project.ai_analysis_result | project.aiAnalysisResult ?? project.ai_analysis_result | 同上 |
| types.ts DashboardProject | 仅 ai_analysis_result?: any | 新增 aiAnalysisResult?: any（保留旧字段兼容） | 类型对齐 |
| ai_analyzed_at | 后端仅存库（server/index.js:3350），mapDbToResponse 未映射 | 前端无任何读取；分析时间实际取 aiAnalysisResult.analyzedAt（嵌套 JSON，Dashboard.tsx:626-628） | 本版不改后端，故未新增顶层映射 |

### 任务二：qwen-turbo 残留检查
- CLAUDE.md：已改为 `DASHSCOPE_AI_MODEL`（默认 qwen-plus）；全仓 grep CLAUDE.md、docs/ 已无 qwen-turbo。
- 代码残留：仅 `server/index.js:110` 与 `server/index.js:173` 两处注释（记录“qwen-turbo 已下线”），无实际模型调用残留。
- 实际调用均使用 `DASHSCOPE_AI_MODEL`（默认 qwen-plus）。

### 任务三：.gitignore 与追踪状态
- 已新增 `screenshots/`；`test-results/` 与 `playwright-report/` 原已存在。
- `git ls-files | grep -E "screenshots/|test-results/"` 输出为空：两目录均未被追踪，无需 `git rm --cached`。

### 校验与自测结果
- `node --check server/index.js`：通过（NODE_CHECK_OK），后端未改动。
- `npm run build`：通过（vite build，7.32s）。
- E2E 回归（指定 5 文件）：**110 passed**（7.6m），`test-results/smoke-success.png` 已生成。
- API/逻辑验证（后端 9000 端口在运行，已现场请求 `GET /api/projects`）：返回 4 个项目，4 个均含 camelCase `aiAnalysisResult`；样本 id=5「天津博苑高性能制卡材料项目」→ `aiAnalysisResult.riskLevel = 高风险`、`aiAnalysisResult.analyzedAt = 2026-12-24T00:34:01.654Z`；修复前前端读取的 `ai_analysis_result` 为 null（即修复前展示为空），修复后读到非空驼峰字段。响应中 AI 字段仅 `aiAnalysisResult`。
- 范围约束：未改 server/、未改 OAFlowDesigner.tsx/审批流组件、未新增依赖、未 commit。


## L2 · 关键代码 diff

### .gitignore（行 2-7）

```diff
diff --git a/.gitignore b/.gitignore
index 518cdb2b..31f30a07 100644
--- a/.gitignore
+++ b/.gitignore
@@ -2,5 +2,6 @@ node_modules/
 .env
 dist/
 server/node_modules/
+screenshots/
 test-results/
 playwright-report/
\ No newline at end of file
```

### CLAUDE.md（行 13-19）

```diff
diff --git a/CLAUDE.md b/CLAUDE.md
index 06e51e77..6fa10e07 100644
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -13,7 +13,7 @@ The codebase follows a modern architecture with the following major components:
 - **Frontend**: React 18 + Vite + Tailwind CSS (Vercel Minimalist Style).
 - **Backend**: Node.js (Express) with PM2.
 - **Database & Storage**: Supabase (PostgreSQL + RLS) for metadata, 阿里云 OSS for large files.
-- **AI Services**: 阿里云百炼 (DashScope) for text (qwen-turbo / qwen-plus) and vision (qwen4-max) models.
+- **AI Services**: 阿里云百炼 (DashScope) for text (`DASHSCOPE_AI_MODEL`, 默认 qwen-plus) and vision (qwen4-max) models.
 
 ## 3. Development Tips (开发避坑指南)
 - 确保本地同时启动前后端（前端 `npm run dev`，后端 `cd server && npm start`）。
```

### package.json（行 1-7）

```diff
diff --git a/package.json b/package.json
index c9b0d212..3d5356cd 100644
--- a/package.json
+++ b/package.json
@@ -1,7 +1,7 @@
 {
   "name": "senyu-dashboard",
   "private": true,
-  "version": "20.31.0",
+  "version": "20.31.1",
   "type": "module",
   "scripts": {
     "dev": "vite",
```

### src/components/dashboard/MobileDashboard.tsx（行 131-137）

```diff
diff --git a/src/components/dashboard/MobileDashboard.tsx b/src/components/dashboard/MobileDashboard.tsx
index eff64d6e..9c05a0a3 100644
--- a/src/components/dashboard/MobileDashboard.tsx
+++ b/src/components/dashboard/MobileDashboard.tsx
@@ -131,7 +131,7 @@ export default function MobileDashboard({
   const focusProjects = (Array.isArray(projects) ? projects : [])
     .filter((project) => project.projectName)
     .map((project) => {
-      const ai = parseSnapshot(project.ai_analysis_result);
+      const ai = parseSnapshot(project.aiAnalysisResult ?? project.ai_analysis_result);
       const riskLevel = String(ai?.riskLevel || '');
       return {
         project,
```

### src/components/dashboard/types.ts（行 11-17）

```diff
diff --git a/src/components/dashboard/types.ts b/src/components/dashboard/types.ts
index 89bfcfd9..40747902 100644
--- a/src/components/dashboard/types.ts
+++ b/src/components/dashboard/types.ts
@@ -11,6 +11,7 @@ export interface DashboardProject {
   currentProgress?: number | null;
   projectStatus?: string | null;
   contractAmount?: number | null;
+  aiAnalysisResult?: any;
   ai_analysis_result?: any;
 }
```

### src/components/layout/Sidebar.tsx（行 358-364）

```diff
diff --git a/src/components/layout/Sidebar.tsx b/src/components/layout/Sidebar.tsx
index 1443051d..be572378 100644
--- a/src/components/layout/Sidebar.tsx
+++ b/src/components/layout/Sidebar.tsx
@@ -358,7 +358,7 @@ export default function Sidebar({
           {/* 底部：版本号
               ⚠️ 发版纪律：每次大的发版任务，必须顺手递增这里的版本号，
                  并保持与 package.json / README 等对外版本号一致。 */}
-          <div className="text-[10px] text-slate-400 text-center pb-1">System v20.31.0</div>
+          <div className="text-[10px] text-slate-400 text-center pb-1">System v20.31.1</div>
 
           {/* 折叠切换 */}
           <button
```

### src/pages/Dashboard.tsx（行 1226-1232, 1535-1541, 1562-1568, 1714-1720, 2157-2163, 2884-2890）

```diff
diff --git a/src/pages/Dashboard.tsx b/src/pages/Dashboard.tsx
index 3f578ff6..526c802c 100644
--- a/src/pages/Dashboard.tsx
+++ b/src/pages/Dashboard.tsx
@@ -1226,7 +1226,7 @@ export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
     if (highRiskProjectsData.length > 0) return;
 
     const refreshedHighRiskProjects = projects.filter(p => {
-      const ai = (p as any).ai_analysis_result;
+      const ai = (p as any).aiAnalysisResult ?? (p as any).ai_analysis_result;
       if (!ai || typeof ai !== 'object') return false;
       const level = ai.riskLevel || '';
       return level === '高风险' || level === '极高风险';
@@ -1535,7 +1535,7 @@ export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
 
     // 收集高风险项目
     const highRiskProjectsList = projects.filter(p => {
-      const ai = (p as any).ai_analysis_result;
+      const ai = (p as any).aiAnalysisResult ?? (p as any).ai_analysis_result;
       if (!ai || typeof ai !== 'object') return false;
       const level = ai.riskLevel || '';
       return level === '高风险' || level === '极高风险';
@@ -1562,7 +1562,7 @@ export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
         if (highRiskList.length > 0) {
           setHighRiskProjectsData(highRiskList);
           // 如果有未分析的项目（缺少 ai_analysis_result 或 riskLevel），触发后台分析
-          const unanalyzed = highRiskList.filter(p => !(p as any).aiAnalysisResult?.riskLevel);
+          const unanalyzed = highRiskList.filter(p => !((p as any).aiAnalysisResult ?? (p as any).ai_analysis_result)?.riskLevel);
           if (unanalyzed.length > 0) {
             console.log(`📋 有 ${unanalyzed.length} 个高风险项目尚未分析，触发后台分析...`);
             for (const p of unanalyzed) {
@@ -1714,7 +1714,7 @@ export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
     setHighRiskAIAnalysis(null);
     try {
       const payload = highRiskProjects.map(p => {
-        const ai = (p as any).ai_analysis_result;
+        const ai = (p as any).aiAnalysisResult ?? (p as any).ai_analysis_result;
         return {
           id: p.id,
           name: p.projectName,
@@ -2157,7 +2157,7 @@ export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
                 </div>
               ) : (
                 highRiskProjectsData.map((proj) => {
-                const ai = (proj as any).ai_analysis_result;
+                const ai = (proj as any).aiAnalysisResult ?? (proj as any).ai_analysis_result;
                 const riskAlerts = ai?.riskAlerts && Array.isArray(ai.riskAlerts) ? ai.riskAlerts : [];
                 return (
                   <div
@@ -2884,7 +2884,7 @@ export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
           </div>
         </>
       )}
-    <div className="text-[10px] text-slate-600 text-center py-2">森宇集团 · 项目指挥大屏 · System v20.31.0</div>
+    <div className="text-[10px] text-slate-600 text-center py-2">森宇集团 · 项目指挥大屏 · System v20.31.1</div>
     </div>
   );
 }
```

### src/pages/OAApproval.tsx（行 2031-2037）

```diff
diff --git a/src/pages/OAApproval.tsx b/src/pages/OAApproval.tsx
index a7d30a31..c2ad5f10 100644
--- a/src/pages/OAApproval.tsx
+++ b/src/pages/OAApproval.tsx
@@ -2031,7 +2031,7 @@ export default function OAApproval() {
             <p className="text-xs text-slate-500 mt-0.5">通用审批流引擎 · 多级审批 · 附件存阿里云 OSS</p>
           </div>
           <div className="ml-auto">
-            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 font-mono font-medium border border-emerald-100">v20.31.0</span>
+            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 font-mono font-medium border border-emerald-100">v20.31.1</span>
           </div>
         </div>
       </div>
```

### tests/smoke.spec.ts（行 3591-3598）

```diff
diff --git a/tests/smoke.spec.ts b/tests/smoke.spec.ts
index 90a4e020..65ffeab3 100644
--- a/tests/smoke.spec.ts
+++ b/tests/smoke.spec.ts
@@ -3591,8 +3591,8 @@ test.describe('森宇集团项目指挥大屏 — 冒烟测试', () => {
     await expect(page.getByTestId('nav-group-system')).toContainText('审批流设计');
     await page.getByTestId('nav-group-toggle-system').click();
 
-    // v20.31.0 版本号
-    await expect(page.getByText('System v20.31.0')).toBeVisible();
+    // v20.31.1 版本号
+    await expect(page.getByText('System v20.31.1')).toBeVisible();
 
     // 首张卡片：标题纯黑、数字品牌蓝
     const firstCard = page.locator('.saas-card').first();
```


## L3 · 完整代码块

=== .gitignore 完整 ===
````
node_modules/
.env
dist/
server/node_modules/
screenshots/
test-results/
playwright-report/
````

=== CLAUDE.md 完整 ===
````
# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## 1. Commands (常用命令)
- **Build**: `npm run build`
- **Lint**: `npm run lint`
- **Run E2E Tests**: `npm run test:e2e`
- **Run a Single Test**: `npx playwright test tests/smoke.spec.ts`

## 2. Code Architecture (系统架构)
The codebase follows a modern architecture with the following major components:
- **Frontend**: React 18 + Vite + Tailwind CSS (Vercel Minimalist Style).
- **Backend**: Node.js (Express) with PM2.
- **Database & Storage**: Supabase (PostgreSQL + RLS) for metadata, 阿里云 OSS for large files.
- **AI Services**: 阿里云百炼 (DashScope) for text (`DASHSCOPE_AI_MODEL`, 默认 qwen-plus) and vision (qwen4-max) models.

## 3. Development Tips (开发避坑指南)
- 确保本地同时启动前后端（前端 `npm run dev`，后端 `cd server && npm start`）。
- **严禁在前端使用 `pdfjs-dist`** 解析 PDF（Vite 环境下 Worker 会报 `UnknownErrorException`）。PDF 解析必须通过 FormData 传给 Node.js 后端处理。
- **严禁在服务器硬盘写入临时文件**（如 `writeFileSync`）。图片 Buffer 必须在内存中转为 Base64 直接发送给大模型，避免撑爆服务器硬盘。

## 4. 🚨 AI 协同与自动验证闭环 (Crucial Rules)
作为 AI 代码手，在交付任何代码前，必须严格遵守以下铁律：
1. **强制 E2E 验证**：凡涉及前端 UI 或路由的新增/修改，必须同步更新 `tests/smoke.spec.ts`，并运行 `npm run test:e2e`。必须确保 `test-results/smoke-success.png` 生成，并在简报中附带截图。
2. **三轮修复限制**：遇到 Bug 时，最多尝试自动修复 3 次。如果 3 次仍未通过，**立刻停止瞎猜**，输出完整的报错堆栈、你的排查思路以及卡壳点，请求人类介入。
3. **防幻觉红线**：调用视觉大模型时，必须在 Prompt 中加入“绝对禁止凭空捏造，看不清必须返回【未识别】”的指令，并确保 `temperature: 0.1`。

## 5. Important Files (关键文件索引)
- `server/index.js`: 后端主路由 + AI 核心逻辑（发票、合同、知识库）；子模块 router 位于 `server/wbs.js`（WBS）、`server/oaApproval.js`（审批流）、`server/aiDiagnose.js`（AI 诊断），权限中间件在 `server/permissions.js`。
- `src/components/ocr/UniversalOcr.tsx`: 通用 OCR 组件（支持 PDF/图片，自带进度条与防幻觉）。
- `src/pages/`: 包含发票提取、合同提取、OA审批、个人/企业知识库等页面。
````

=== package.json 完整 ===
````
{
  "name": "senyu-dashboard",
  "private": true,
  "version": "20.31.1",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "lint": "eslint .",
    "test:e2e": "playwright test",
    "test:e2e:ui": "playwright test --ui"
  },
  "dependencies": {
    "@alicloud/pop-core": "^1.8.0",
    "@dnd-kit/core": "^6.3.1",
    "@dnd-kit/sortable": "^10.0.0",
    "@dnd-kit/utilities": "^3.2.2",
    "@radix-ui/react-accordion": "^1.2.12",
    "@radix-ui/react-alert-dialog": "^1.1.15",
    "@radix-ui/react-aspect-ratio": "^1.1.8",
    "@radix-ui/react-avatar": "^1.1.11",
    "@radix-ui/react-checkbox": "^1.3.3",
    "@radix-ui/react-collapsible": "^1.1.12",
    "@radix-ui/react-context-menu": "^2.2.16",
    "@radix-ui/react-dialog": "^1.1.15",
    "@radix-ui/react-dropdown-menu": "^2.1.16",
    "@radix-ui/react-hover-card": "^1.1.15",
    "@radix-ui/react-label": "^2.1.8",
    "@radix-ui/react-menubar": "^1.1.16",
    "@radix-ui/react-navigation-menu": "^1.2.14",
    "@radix-ui/react-popover": "^1.1.15",
    "@radix-ui/react-progress": "^1.1.8",
    "@radix-ui/react-radio-group": "^1.3.8",
    "@radix-ui/react-scroll-area": "^1.2.10",
    "@radix-ui/react-select": "^2.2.6",
    "@radix-ui/react-separator": "^1.1.8",
    "@radix-ui/react-slider": "^1.3.6",
    "@radix-ui/react-slot": "^1.2.4",
    "@radix-ui/react-switch": "^1.2.6",
    "@radix-ui/react-tabs": "^1.1.13",
    "@radix-ui/react-toggle": "^1.1.10",
    "@radix-ui/react-toggle-group": "^1.1.11",
    "@radix-ui/react-tooltip": "^1.2.8",
    "@supabase/supabase-js": "^2.106.0",
    "ali-oss": "^6.23.0",
    "axios": "^1.16.1",
    "class-variance-authority": "^0.7.1",
    "clsx": "^2.1.1",
    "cmdk": "^1.1.1",
    "date-fns": "^4.1.0",
    "docx": "^9.16.2",
    "echarts": "^5.4.3",
    "embla-carousel-react": "^8.6.0",
    "file-saver": "^2.0.5",
    "flv.js": "^1.6.2",
    "input-otp": "^1.4.2",
    "lucide-react": "^1.11.0",
    "next-themes": "^0.4.6",
    "pinyin-pro": "^3.29.5",
    "react": "^18",
    "react-day-picker": "^9.14.0",
    "react-dom": "^18",
    "react-dropzone": "^15.0.0",
    "react-resizable-panels": "^4.10.0",
    "react-router-dom": "^6",
    "recharts": "2.15.4",
    "sonner": "^2.0.7",
    "tailwind-merge": "^2.6.0",
    "vaul": "^1.1.2",
    "xlsx": "^0.18.5",
    "xlsx-js-style": "^1.2.0"
  },
  "devDependencies": {
    "@eslint/js": "^9.36.0",
    "@playwright/test": "^1.65.1",
    "@types/file-saver": "^2.0.7",
    "@types/node": "^22.10.0",
    "@types/react": "^18",
    "@types/react-dom": "^18",
    "@vitejs/plugin-react": "^5.0.3",
    "autoprefixer": "^10.4.20",
    "eslint": "^9.36.0",
    "eslint-plugin-react-hooks": "^5.2.0",
    "eslint-plugin-react-refresh": "^0.4.20",
    "globals": "^16.4.0",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.17",
    "tailwindcss-animate": "^1.0.7",
    "typescript": "~5.8.3",
    "typescript-eslint": "^8.44.0",
    "vite": "^7.1.7",
    "vite-plugin-pwa": "^2.0.0"
  }
}
````

=== src/components/dashboard/MobileDashboard.tsx 完整 ===
````
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  FileText,
  TrendingUp,
} from 'lucide-react';
import type {
  DashboardCeoMetrics,
  DashboardProject,
  OverallRiskLike,
  RiskAlertLike,
} from './types';

interface MobileWorkloadMember {
  name: string;
  taskCount: number;
  loadRate: number;
}

interface MobileWorkload {
  loadRate: number;
  projectCount: number;
  taskCount: number;
  businessPersonnel: number;
  members?: MobileWorkloadMember[];
}

interface MobileDashboardProps {
  /** 本月新增任务数 */
  monthlyNewTasks: number;
  /** 进行中项目数 */
  ongoingProjects: number;
  /** CEO 指标（健康度环图 / 经营大盘使用） */
  ceoMetrics: DashboardCeoMetrics;
  /** 人员负荷率（环图 / 效能预警使用） */
  workloadData: MobileWorkload | null;
  /** 风险预警（底部只取最新 3 条红色预警） */
  riskAlerts: RiskAlertLike[];
  /** 项目列表（重点关注项目 Top 3） */
  projects: DashboardProject[];
  /** 整体风险（效能预警使用） */
  overallRisk?: OverallRiskLike | null;
  /** 点击风险行，复用现有任务/项目详情抽屉 */
  onRiskClick: (alert: RiskAlertLike) => void;
  /** 点击重点项目，打开项目详情 */
  onProjectClick: (project: DashboardProject) => void;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** 金额换算为万元数值（经营大盘三列财务口径） */
function formatWanAmount(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  return Math.round(amount / 1e4).toLocaleString('zh-CN');
}

function parseSnapshot(value: unknown): any {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return null;
}

function progressBarClass(progress: number): string {
  if (progress < 50) return 'bg-gradient-to-r from-red-500 to-orange-400';
  if (progress < 80) return 'bg-gradient-to-r from-amber-400 to-yellow-300';
  return 'bg-gradient-to-r from-cyan-500 to-blue-600';
}

/**
 * 移动端总裁极简看板（v20.10.1）
 *
 * 信息层级：
 * - 本月新增任务 / 进行中项目
 * - 经营大盘（合同总额 / 已回款 / 预估利润率）
 * - 重点关注项目 Top 3（高风险优先，其次合同额）
 * - 整体项目健康度 / 人员负荷率 两个大环图
 * - 效能预警（单人在办任务负荷 > 90% 名单）
 * - 最新 3 条核心风险
 *
 * 不渲染地图、雷达图、跑马灯等重组件；接口缺数据时展示占位文案。
 */
export default function MobileDashboard({
  monthlyNewTasks,
  ongoingProjects,
  ceoMetrics,
  workloadData,
  riskAlerts,
  projects,
  overallRisk,
  onRiskClick,
  onProjectClick,
}: MobileDashboardProps) {
  const totalProjects = Math.max(1, Number(ceoMetrics.totalProjects) || 0);
  const healthy = clamp(Number(ceoMetrics.healthyProjects) || 0, 0, totalProjects);
  const delayed = clamp(
    Number(ceoMetrics.delayedProjects) || 0,
    0,
    Math.max(0, totalProjects - healthy),
  );
  const risky = Math.max(0, totalProjects - healthy - delayed);

  const healthyPct = Math.round((healthy / totalProjects) * 100);
  const delayedPct = Math.round((delayed / totalProjects) * 100);
  const avgProgress = clamp(Number(ceoMetrics.avgProgress) || 0, 0, 100);

  const loadRate = clamp(Number(workloadData?.loadRate) || 0, 0, 100);

  // 后端 /api/risk-alerts 的风险均为 high；兼容“高/红”文案
  const coreRisks = (Array.isArray(riskAlerts) ? riskAlerts : [])
    .filter((alert) => alert.level === 'high' || /高|红/.test(String(alert.level || '')))
    .slice(0, 3);

  // 重点关注项目 Top 3：优先 riskLevel === '高风险'，其次合同额最大
  const focusProjects = (Array.isArray(projects) ? projects : [])
    .filter((project) => project.projectName)
    .map((project) => {
      const ai = parseSnapshot(project.aiAnalysisResult ?? project.ai_analysis_result);
      const riskLevel = String(ai?.riskLevel || '');
      return {
        project,
        riskLevel,
        isHighRisk: riskLevel === '高风险',
        contractAmount: Number(project.contractAmount) || 0,
        progress: clamp(Number(project.currentProgress) || 0, 0, 100),
      };
    })
    .sort(
      (a, b) =>
        Number(b.isHighRisk) - Number(a.isHighRisk) ||
        b.contractAmount - a.contractAmount,
    )
    .slice(0, 3);

  // 效能预警：单人在办任务负荷 > 90% 名单
  const businessPersonnel = Math.max(
    0,
    Number(workloadData?.businessPersonnel) || 0,
  );
  const taskCount = Math.max(0, Number(workloadData?.taskCount) || 0);
  const managedProjects = Math.max(0, Number(workloadData?.projectCount) || 0);
  const perCapitaTasks = businessPersonnel > 0 ? taskCount / businessPersonnel : taskCount;
  const highRiskTasks = Math.max(0, Number(overallRisk?.highRiskTasks) || 0);

  const overloadedMembers = (
    Array.isArray(workloadData?.members) ? workloadData!.members : []
  )
    .filter((member) => Number(member.loadRate) > 90)
    .sort((a, b) => Number(b.loadRate) - Number(a.loadRate));

  const hasSevereOverload = overloadedMembers.some(
    (member) => Number(member.loadRate) >= 120,
  );

  const efficiencyBadge = overloadedMembers.length > 0
    ? hasSevereOverload
      ? { label: '红色预警', className: 'border-red-500/30 bg-red-500/10 text-red-300' }
      : { label: '黄色预警', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' }
    : { label: '健康', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' };

  return (
    <main
      data-testid="mobile-dashboard"
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-24 pt-3"
    >
      <div className="space-y-4">
        {/* 标题 */}
        <div className="flex items-end justify-between px-1">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-white">
              总裁极简看板
            </h1>
            <p className="mt-1 text-xs text-slate-500">关键指标 · 实时概览</p>
          </div>
          <span className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 text-[10px] font-medium text-cyan-300">
            实时
          </span>
        </div>

        {/* 顶部两个核心指标 */}
        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/15 via-slate-900/80 to-slate-950 p-4 shadow-lg shadow-cyan-950/20">
            <div className="flex items-center gap-2 text-cyan-300">
              <FileText size={16} className="shrink-0" />
              <span className="text-xs font-medium">本月新增任务</span>
            </div>
            <div
              data-testid="mobile-new-tasks-value"
              className="mt-3 text-4xl font-extrabold leading-none text-white"
            >
              {Number.isFinite(monthlyNewTasks) ? monthlyNewTasks : 0}
            </div>
            <div className="mt-2 text-[11px] text-slate-400">本月累计新增</div>
          </div>

          <div className="rounded-3xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/15 via-slate-900/80 to-slate-950 p-4 shadow-lg shadow-emerald-950/20">
            <div className="flex items-center gap-2 text-emerald-300">
              <Building2 size={16} className="shrink-0" />
              <span className="text-xs font-medium">进行中项目</span>
            </div>
            <div
              data-testid="mobile-ongoing-value"
              className="mt-3 text-4xl font-extrabold leading-none text-white"
            >
              {Number.isFinite(ongoingProjects) ? ongoingProjects : 0}
            </div>
            <div className="mt-2 text-[11px] text-slate-400">当前在执行项目</div>
          </div>
        </section>

        {/* 经营大盘：顶部指标下方的长条形卡片（三列核心财务数据） */}
        <section
          data-testid="mobile-business-overview"
          className="rounded-3xl border border-amber-500/15 bg-gradient-to-r from-amber-950/35 via-slate-900/80 to-slate-950 p-4 shadow-xl shadow-amber-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp size={15} className="text-amber-300" />
              <h2 className="text-sm font-bold text-white">经营大盘</h2>
            </div>
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[9px] text-amber-300">
              财务口径
            </span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="min-w-0 rounded-2xl border border-white/5 bg-slate-950/40 px-2.5 py-2">
              <div className="text-[10px] text-slate-400">合同总额（万元）</div>
              <div className="mt-1 truncate text-lg font-extrabold text-white">
                {formatWanAmount(Number(ceoMetrics.contractAmount) || 0)}
              </div>
            </div>
            <div className="min-w-0 rounded-2xl border border-white/5 bg-slate-950/40 px-2.5 py-2">
              <div className="text-[10px] text-slate-400">已回款（万元）</div>
              <div className="mt-1 truncate text-lg font-extrabold text-amber-300">
                {formatWanAmount(Number(ceoMetrics.receivedAmount) || 0)}
              </div>
            </div>
            <div className="min-w-0 rounded-2xl border border-white/5 bg-slate-950/40 px-2.5 py-2">
              <div className="text-[10px] text-slate-400">预估利润率（%）</div>
              <div className="mt-1 truncate text-lg font-extrabold text-emerald-300">
                {formatPercent(Number(ceoMetrics.profitRate) || 0)}%
              </div>
            </div>
          </div>
        </section>

        {/* 重点关注项目 Top 3（经营大盘下方） */}
        <section
          data-testid="mobile-focus-projects"
          className="rounded-3xl border border-violet-500/15 bg-slate-900/70 p-5 shadow-xl shadow-violet-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">重点关注项目</h2>
            <span className="rounded-full bg-violet-500/10 px-2.5 py-1 text-[10px] text-violet-300">
              Top 3
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {focusProjects.length > 0 ? (
              focusProjects.map(({ project, riskLevel, progress }, index) => {
                const riskLabel = riskLevel || '未评级';
                const riskClass = /极高|高/.test(riskLevel)
                  ? 'bg-red-500/15 text-red-300'
                  : /中/.test(riskLevel)
                    ? 'bg-amber-500/15 text-amber-300'
                    : riskLevel
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-slate-500/15 text-slate-300';
                return (
                  <button
                    key={project.id}
                    type="button"
                    data-testid="mobile-focus-project"
                    onClick={() => onProjectClick(project)}
                    className="flex w-full items-center gap-2.5 rounded-2xl border border-white/5 bg-slate-950/40 p-3 text-left transition-colors active:bg-violet-500/10"
                  >
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                        index === 0
                          ? 'bg-red-500/15 text-red-300'
                          : index === 1
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-cyan-500/15 text-cyan-300'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-100">
                          {project.projectName || '未命名项目'}
                        </span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] ${riskClass}`}>
                          {riskLabel}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                        负责人：{project.projectLeader || '未指定'}
                      </span>
                      <span className="mt-1.5 flex items-center gap-2">
                        <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-800">
                          <span
                            className={`block h-full rounded-full ${progressBarClass(progress)}`}
                            style={{ width: `${progress}%` }}
                          />
                        </span>
                        <span className="w-9 shrink-0 text-right text-[10px] text-cyan-300">
                          {formatPercent(progress)}%
                        </span>
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-slate-600" />
                  </button>
                );
              })
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-700 px-4 py-6 text-center text-xs text-slate-500">
                暂无项目数据
              </div>
            )}
          </div>
        </section>

        {/* 整体项目健康度 */}
        <section
          data-testid="mobile-health-card"
          className="rounded-3xl border border-cyan-500/15 bg-slate-900/70 p-5 shadow-xl shadow-cyan-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">整体项目健康度</h2>
            <span className="rounded-full bg-cyan-500/10 px-2.5 py-1 text-[10px] text-cyan-300">
              {totalProjects} 个项目
            </span>
          </div>

          <div className="mt-4 flex items-center gap-5">
            <div
              data-testid="mobile-health-ring"
              className="relative flex size-40 shrink-0 items-center justify-center rounded-full"
              style={{
                background: `conic-gradient(
                  #34d399 0% ${healthyPct}%,
                  #fbbf24 ${healthyPct}% ${healthyPct + delayedPct}%,
                  #fb7185 ${healthyPct + delayedPct}% 100%
                )`,
              }}
            >
              <div className="flex size-[124px] flex-col items-center justify-center rounded-full bg-slate-950 ring-1 ring-white/5">
                <span className="text-3xl font-extrabold leading-none text-cyan-300">
                  {formatPercent(avgProgress)}%
                </span>
                <span className="mt-1.5 text-[11px] text-slate-400">加权进度</span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm text-emerald-300">
                  <span className="size-2 rounded-full bg-emerald-400" />
                  健康
                </span>
                <span className="text-sm font-bold text-emerald-300">{healthy}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm text-amber-300">
                  <span className="size-2 rounded-full bg-amber-400" />
                  关注
                </span>
                <span className="text-sm font-bold text-amber-300">{delayed}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm text-red-300">
                  <span className="size-2 rounded-full bg-red-400" />
                  风险
                </span>
                <span className="text-sm font-bold text-red-300">{risky}</span>
              </div>
            </div>
          </div>
        </section>

        {/* 人员负荷率 */}
        <section
          data-testid="mobile-workload-card"
          className="rounded-3xl border border-blue-500/15 bg-slate-900/70 p-5 shadow-xl shadow-blue-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">人员负荷率</h2>
            <span className="rounded-full bg-blue-500/10 px-2.5 py-1 text-[10px] text-blue-300">
              业务人员
            </span>
          </div>

          <div className="mt-4 flex items-center gap-5">
            <div
              data-testid="mobile-load-ring"
              className="relative flex size-40 shrink-0 items-center justify-center rounded-full"
              style={{
                background: `conic-gradient(
                  #22d3ee 0% ${loadRate}%,
                  rgba(51, 65, 85, 0.75) ${loadRate}% 100%
                )`,
              }}
            >
              <div className="flex size-[124px] flex-col items-center justify-center rounded-full bg-slate-950 ring-1 ring-white/5">
                <span className="text-4xl font-extrabold leading-none text-cyan-300">
                  {formatPercent(loadRate)}%
                </span>
                <span className="mt-1.5 text-[11px] text-slate-400">当前负荷</span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-400">业务人员</span>
                <span className="text-sm font-bold text-slate-200">
                  {workloadData?.businessPersonnel ?? 0} 人
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-400">在管项目</span>
                <span className="text-sm font-bold text-slate-200">
                  {workloadData?.projectCount ?? 0} 个
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-400">任务总量</span>
                <span className="text-sm font-bold text-slate-200">
                  {workloadData?.taskCount ?? 0} 项
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 效能预警 */}
        <section
          data-testid="mobile-efficiency-warning"
          className="rounded-3xl border border-orange-500/15 bg-slate-900/70 p-5 shadow-xl shadow-orange-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">效能预警</h2>
            <span className={`rounded-full border px-2.5 py-1 text-[10px] ${efficiencyBadge.className}`}>
              {efficiencyBadge.label}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white/5 bg-slate-950/50 p-2.5 text-center">
              <div className="text-lg font-extrabold text-cyan-300">
                {formatPercent(loadRate)}%
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">人员负荷</div>
            </div>
            <div className="rounded-2xl border border-white/5 bg-slate-950/50 p-2.5 text-center">
              <div className="text-lg font-extrabold text-amber-300">
                {perCapitaTasks.toFixed(1)}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">人均任务</div>
            </div>
            <div className="rounded-2xl border border-white/5 bg-slate-950/50 p-2.5 text-center">
              <div className="text-lg font-extrabold text-red-300">{highRiskTasks}</div>
              <div className="mt-0.5 text-[10px] text-slate-500">高风险任务</div>
            </div>
          </div>

          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-500">
              <span>人员负荷预警</span>
              <span>基准 10 项在办任务/人</span>
            </div>

            {overloadedMembers.length > 0 ? (
              <div className="space-y-2">
                {overloadedMembers.slice(0, 5).map((member) => {
                  const severe = Number(member.loadRate) >= 120;
                  return (
                    <div
                      key={member.name}
                      data-testid="mobile-overload-member"
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                        severe
                          ? 'border-red-500/30 bg-red-500/10'
                          : 'border-amber-500/30 bg-amber-500/10'
                      }`}
                    >
                      <span
                        className={`truncate text-sm font-semibold ${
                          severe ? 'text-red-200' : 'text-amber-200'
                        }`}
                      >
                        {member.name}
                      </span>
                      <span
                        className={`shrink-0 text-xs font-bold ${
                          severe ? 'text-red-300' : 'text-amber-300'
                        }`}
                      >
                        {formatPercent(Number(member.loadRate) || 0)}% ·{' '}
                        {Number(member.taskCount) || 0} 项
                      </span>
                    </div>
                  );
                })}

                {overloadedMembers.length > 5 && (
                  <div className="text-center text-[10px] text-slate-500">
                    另有 {overloadedMembers.length - 5} 人负荷超过 90%
                  </div>
                )}
              </div>
            ) : (
              <div
                data-testid="mobile-team-health"
                className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-sm font-medium text-emerald-300"
              >
                <span className="size-2 rounded-full bg-emerald-400" />
                团队负荷健康
              </div>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
            <span>在管项目 {managedProjects} 个</span>
            <span>业务人员 {businessPersonnel} 人</span>
          </div>
        </section>

        {/* 最新 3 条核心风险 */}
        <section
          data-testid="mobile-risk-card"
          className="rounded-3xl border border-red-500/20 bg-slate-900/70 p-5 shadow-xl shadow-red-950/10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">核心风险</h2>
            <span className="rounded-full bg-red-500/10 px-2.5 py-1 text-[10px] text-red-300">
              最新 3 条
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {coreRisks.length > 0 ? (
              coreRisks.map((alert, index) => (
                <button
                  key={`${alert.type}-${alert.id}-${index}`}
                  type="button"
                  data-testid="mobile-risk-item"
                  onClick={() => onRiskClick(alert)}
                  className="flex w-full items-start gap-2.5 rounded-2xl border border-red-500/15 bg-red-500/5 p-3 text-left transition-colors active:bg-red-500/10"
                >
                  <AlertTriangle
                    size={16}
                    className="mt-0.5 shrink-0 text-red-400"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-red-100">
                        {alert.name || '未命名'}
                      </span>
                      <span className="shrink-0 rounded bg-red-500/15 px-1.5 py-0.5 text-[9px] text-red-300">
                        高风险
                      </span>
                    </span>
                    <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-slate-400">
                      {alert.issue || '暂无风险描述'}
                    </span>
                  </span>
                  <ChevronRight size={16} className="mt-0.5 shrink-0 text-slate-600" />
                </button>
              ))
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-700 px-4 py-6 text-center text-xs text-slate-500">
                暂无高风险预警
              </div>
            )}
          </div>
        </section>

        <p className="pt-1 text-center text-[10px] text-slate-600">
          森宇集团 · 总裁极简看板 · 实时同步
        </p>
      </div>
    </main>
  );
}
````

=== src/components/dashboard/types.ts 完整 ===
````
export interface DashboardKpi {
  label: string;
  value: string | number;
  key: string;
}

export interface DashboardProject {
  id: number;
  projectName: string | null;
  projectLeader?: string | null;
  currentProgress?: number | null;
  projectStatus?: string | null;
  contractAmount?: number | null;
  aiAnalysisResult?: any;
  ai_analysis_result?: any;
}

export interface DashboardPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DashboardCeoMetrics {
  profitAmount: number;
  profitRate: number;
  contractAmount: number;
  targetCost: number;
  avgProgress: number;
  healthyProjects: number;
  delayedProjects: number;
  totalProjects: number;
  receivedAmount: number;
  receivableAmount: number;
  unreceivedAmount: number;
  collectionRate: number;
  isMock: boolean;
}

export interface RiskAlertLike {
  type: 'task' | 'project';
  id: number;
  name: string;
  issue: string;
  level: string;
}

export interface OverallRiskLike {
  score: number;
  level: string;
  totalTasks: number;
  highRiskTasks: number;
  totalProjects: number;
  highRiskProjects: number;
}

export type TaskStatusKey = '未开始' | '进行中' | '已完成' | '已暂停' | '已取消';

export interface TaskRow {
  id: number | string;
  '任务名称'?: string;
  '任务分类'?: string;
  '状态'?: string;
  '风险等级'?: string;
  '当前进度(%)'?: number | string;
  '所属项目'?: string;
  '责任人'?: string;
  project_id?: number | string | null;
  risk_score?: number | string;
  created_at?: string;
  __org?: string;
}

export interface TaskStats {
  total: number;
  statusCounts: Record<TaskStatusKey, number>;
  highRisk: number;
  completed: number;
  completionRate: number;
  independent: number;
  thisMonthNew: number;
  inProgress: number;
  categories: [string, number][];
  topRiskTasks: TaskRow[];
}
````

=== src/components/layout/Sidebar.tsx 完整 ===
````
import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard, ClipboardList, ShieldCheck, Globe, Settings,
  Menu, X, LogOut, ChevronLeft, ChevronDown, ChevronRight, Printer, BookOpen, FolderOpen, Receipt, FileText, FileSpreadsheet, Inbox, Users,
} from 'lucide-react';

// ============================================================
// 类型
// ============================================================
export type PageKey = 'home' | 'myReports' | 'reportApproval' | 'qualifications' | 'siteHub' | 'print' | 'knowledgeBase' | 'myFiles' | 'oaApproval' | 'oaFlowDesigner' | 'oaRoleManager' | 'invoiceExtractor' | 'contractExtractor' | 'contractLedger' | 'settings';

export interface NavItem {
  key: PageKey;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: string;
}

export interface NavGroup {
  key: string;
  /** 分组标题；为空表示无分组标题（工作台置顶） */
  title?: string;
  items: NavItem[];
}

const NAV_ITEM_DEFS: Record<PageKey, NavItem> = {
  home:              { key: 'home',              label: '工作台首页',     icon: LayoutDashboard },
  myReports:         { key: 'myReports',         label: '📄 我的周报',     icon: FileText },
  reportApproval:    { key: 'reportApproval',    label: '📥 周报审批',     icon: Inbox },
  qualifications:    { key: 'qualifications',    label: '人员资质',       icon: ShieldCheck },
  siteHub:           { key: 'siteHub',           label: '官网管理',       icon: Globe },
  print:             { key: 'print',             label: '🖨️ 打印分摊',   icon: Printer },
  knowledgeBase:     { key: 'knowledgeBase',     label: '📚 企业知识库',   icon: BookOpen },
  myFiles:           { key: 'myFiles',           label: '🗂️ 个人知识库',  icon: FolderOpen },
  oaApproval:        { key: 'oaApproval',        label: '📋 OA 审批',     icon: ClipboardList },
  oaFlowDesigner:    { key: 'oaFlowDesigner',    label: '⚙️ 审批流设计', icon: Settings },
  oaRoleManager:     { key: 'oaRoleManager',     label: '👥 审批角色管理', icon: Users },
  invoiceExtractor:  { key: 'invoiceExtractor',  label: '🧾 发票提取器',   icon: Receipt },
  contractExtractor: { key: 'contractExtractor', label: '📄 合同提取',     icon: FileText },
  contractLedger:    { key: 'contractLedger',    label: '📑 合同台账',     icon: FileSpreadsheet },
  settings:          { key: 'settings',          label: '系统设置',       icon: Settings },
};

/** v20.17.1：按业务性质分组的侧边栏菜单结构 */
export const NAV_GROUPS: NavGroup[] = [
  {
    key: 'workbench',
    items: [
      NAV_ITEM_DEFS.home,
      NAV_ITEM_DEFS.reportApproval,
    ],
  },
  {
    key: 'public',
    title: '公共服务',
    items: [
      NAV_ITEM_DEFS.qualifications,
      NAV_ITEM_DEFS.contractExtractor,
      NAV_ITEM_DEFS.invoiceExtractor,
      NAV_ITEM_DEFS.print,
    ],
  },
  {
    key: 'business',
    title: '业务管理',
    items: [
      NAV_ITEM_DEFS.contractLedger,
      NAV_ITEM_DEFS.siteHub,
      NAV_ITEM_DEFS.knowledgeBase,
      NAV_ITEM_DEFS.myFiles,
    ],
  },
  {
    key: 'admin',
    title: '行政协同',
    items: [
      NAV_ITEM_DEFS.oaApproval,
      NAV_ITEM_DEFS.myReports,
    ],
  },
  {
    key: 'system',
    title: '系统设置',
    items: [
      NAV_ITEM_DEFS.oaFlowDesigner,
      NAV_ITEM_DEFS.oaRoleManager,
      NAV_ITEM_DEFS.settings,
    ],
  },
];

/** 扁平菜单（供移动端抽屉与外部复用） */
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

// ============================================================
// Props
// ============================================================
/** v18.5 模块管理员标记（打印/发票没有管理员概念） */
export interface ModuleAdminFlags {
  can_admin_contract?: boolean;
  can_admin_kb?: boolean;
  /** v18.8 基础数据管理（修改在职人数），仅超级管理员可授予 */
  can_admin_basic_data?: boolean;
}

interface SidebarProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  userName?: string;
  userAvatar?: string;
  /** 当前登录用户角色 */
  userRole?: string;
  /** 当前登录用户的模块管理员标记 */
  moduleAdminFlags?: ModuleAdminFlags;
  onLogout: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  /** v20.12.0：待审批周报数量角标 */
  pendingApprovalCount?: number;
}

/**
 * v18.5: 「系统设置」入口可见性
 * 超级管理员、合同模块管理员或知识库模块管理员。
 */
function canAccessSettings(
  userRole?: string,
  flags?: ModuleAdminFlags
): boolean {
  return (
    userRole === 'super_admin' ||
    flags?.can_admin_contract === true ||
    flags?.can_admin_kb === true ||
    flags?.can_admin_basic_data === true
  );
}

/** 按权限过滤单个导航项 */
function isNavItemVisible(
  item: NavItem,
  userRole?: string,
  flags?: ModuleAdminFlags
): boolean {
  if (item.key === 'settings') return canAccessSettings(userRole, flags);
  if (item.key === 'oaFlowDesigner') return userRole === 'super_admin';
  if (item.key === 'oaRoleManager') return userRole === 'super_admin';
  return true;
}

/** 按权限过滤导航分组（空分组自动隐藏） */
function getVisibleNavGroups(
  userRole?: string,
  flags?: ModuleAdminFlags
): NavGroup[] {
  return NAV_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => isNavItemVisible(item, userRole, flags)),
    }))
    .filter((group) => group.items.length > 0);
}

/** 按权限过滤导航项（移动端保持平铺） */
function getVisibleNavItems(
  userRole?: string,
  flags?: ModuleAdminFlags
): NavItem[] {
  return getVisibleNavGroups(userRole, flags).flatMap((group) => group.items);
}

// ============================================================
// v20.17.2：分组折叠状态（localStorage 持久化）
// ============================================================
const GROUP_STORAGE_KEY = 'senyu-sidebar-groups-v1';

function createDefaultExpandedGroups(): Record<string, boolean> {
  const state: Record<string, boolean> = {};
  for (const group of NAV_GROUPS) {
    state[group.key] = group.key === 'workbench';
  }
  return state;
}

function readExpandedGroups(): Record<string, boolean> {
  const state = createDefaultExpandedGroups();
  if (typeof window === 'undefined') return state;
  try {
    const raw = window.localStorage.getItem(GROUP_STORAGE_KEY);
    if (!raw) return state;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const group of NAV_GROUPS) {
        if (typeof parsed[group.key] === 'boolean') {
          state[group.key] = parsed[group.key];
        }
      }
    }
  } catch {
    // localStorage 不可用或内容损坏时回退默认状态
  }
  return state;
}

// ============================================================
// 组件
// ============================================================
export default function Sidebar({
  activePage,
  onNavigate,
  userName,
  userAvatar,
  userRole,
  moduleAdminFlags,
  onLogout,
  collapsed,
  onToggleCollapse,
  pendingApprovalCount = 0,
}: SidebarProps) {
  const visibleGroups = getVisibleNavGroups(userRole, moduleAdminFlags);

  // v20.17.2：分组展开/收起状态（默认仅「工作台」分组展开）
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(readExpandedGroups);

  // 持久化到 localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(expandedGroups));
    } catch {
      // 忽略隐私模式 / 配额异常
    }
  }, [expandedGroups]);

  // 当前页面所在分组自动展开，避免选中项藏在收起的菜单里
  const activeGroupKey = visibleGroups.find((group) =>
    group.items.some((item) => item.key === activePage)
  )?.key;

  useEffect(() => {
    if (!activeGroupKey) return;
    setExpandedGroups((prev) => (
      prev[activeGroupKey] ? prev : { ...prev, [activeGroupKey]: true }
    ));
  }, [activeGroupKey, activePage]);

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  return (
    <>
      {/* ── 桌面端侧边栏 ── */}
      <aside
        className={`
          hidden lg:flex flex-col fixed inset-y-0 left-0 z-40
          bg-white border-r border-slate-200
          transition-all duration-300 ease-in-out
          ${collapsed ? 'w-[72px]' : 'w-[240px]'}
        `}
      >
        {/* Logo 区域 */}
        <div className={`
          flex items-center h-16 px-4 border-b border-slate-100 shrink-0
          ${collapsed ? 'justify-center' : 'gap-3'}
        `}>
          {!collapsed && (
            <img
              src="/logo.png"
              alt="森宇集团"
              className="h-8 object-contain"
            />
          )}
          {collapsed && (
            <div className="size-9 rounded-lg bg-slate-900 flex items-center justify-center text-white text-xs font-bold">
              SY
            </div>
          )}
        </div>

        {/* 导航菜单（v20.17.2：按业务性质分组 + 可折叠 Accordion） */}
        <nav className="flex-1 px-3 py-4 overflow-y-auto">
          {visibleGroups.map((group, groupIndex) => {
            const isExpanded = Boolean(expandedGroups[group.key]);
            // 窄边栏折叠 / 无标题的工作台分组：始终保持原有展示行为
            const showItems = collapsed || !group.title || isExpanded;
            return (
              <div
                key={group.key}
                data-testid={`nav-group-${group.key}`}
                className={groupIndex > 0 ? 'mt-3' : ''}
              >
                {group.title && (
                  collapsed ? (
                    groupIndex > 0 && <div className="mx-2 mb-2 border-t border-slate-100" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.key)}
                      aria-expanded={isExpanded}
                      data-testid={`nav-group-toggle-${group.key}`}
                      className="w-full flex items-center justify-between px-3 py-1.5 mb-1 rounded-lg
                                 text-[11px] font-medium text-slate-400 hover:text-slate-600 hover:bg-slate-50
                                 transition-colors select-none"
                    >
                      <span className="truncate">{group.title}</span>
                      {isExpanded
                        ? <ChevronDown size={13} className="shrink-0" />
                        : <ChevronRight size={13} className="shrink-0" />}
                    </button>
                  )
                )}
                {showItems && (
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const isActive = activePage === item.key;
                      const badge =
                        item.key === 'reportApproval' && pendingApprovalCount > 0
                          ? String(pendingApprovalCount)
                          : item.badge;
                      return (
                        <button
                          key={item.key}
                          data-testid={`nav-item-${item.key}`}
                          onClick={() => onNavigate(item.key)}
                          className={`
                            w-full flex items-center rounded-xl text-sm font-medium
                            transition-all duration-200
                            ${collapsed ? 'justify-center px-0 py-3' : 'px-3 py-2.5 gap-3'}
                            ${isActive
                              ? 'bg-blue-50 text-blue-700 shadow-sm border-l-2 border-blue-600'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                            }
                          `}
                          title={collapsed ? item.label : undefined}
                        >
                          <item.icon size={20} className={isActive ? 'text-blue-600' : 'text-slate-400'} />
                          {!collapsed && (
                            <>
                              <span className="flex-1 text-left truncate">{item.label}</span>
                              {badge && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-600 font-semibold">
                                  {badge}
                                </span>
                              )}
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* 底部：折叠按钮 + 用户 + 登出 */}
        <div className="border-t border-slate-100 p-3 space-y-2 shrink-0">
          {/* 底部：版本号
              ⚠️ 发版纪律：每次大的发版任务，必须顺手递增这里的版本号，
                 并保持与 package.json / README 等对外版本号一致。 */}
          <div className="text-[10px] text-slate-400 text-center pb-1">System v20.31.1</div>

          {/* 折叠切换 */}
          <button
            onClick={onToggleCollapse}
            className="w-full flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition-colors"
            title={collapsed ? '展开侧边栏' : '折叠侧边栏'}
          >
            <ChevronLeft size={18} className={`transition-transform duration-300 ${collapsed ? 'rotate-180' : ''}`} />
          </button>

          {!collapsed && userName && (
            <div className="flex items-center gap-2.5 px-2 py-1.5">
              <div className="size-7 rounded-full bg-gradient-to-br from-slate-600 to-slate-800 flex items-center justify-center text-white text-xs font-bold shrink-0">
                {userName.charAt(0) || '?'}
              </div>
              <span className="text-xs text-slate-600 truncate flex-1">{userName}</span>
            </div>
          )}

          <button
            onClick={onLogout}
            className={`
              w-full flex items-center rounded-lg text-sm text-slate-400
              hover:text-red-500 hover:bg-red-50 transition-colors
              ${collapsed ? 'justify-center py-2.5' : 'px-3 py-2 gap-2.5'}
            `}
            title="登出"
          >
            <LogOut size={17} />
            {!collapsed && <span>登出</span>}
          </button>
        </div>
      </aside>

      {/* ── 移动端汉堡菜单按钮 ── */}
      <MobileSidebar
        activePage={activePage}
        onNavigate={onNavigate}
        userName={userName}
        userAvatar={userAvatar}
        userRole={userRole}
        moduleAdminFlags={moduleAdminFlags}
        onLogout={onLogout}
        pendingApprovalCount={pendingApprovalCount}
      />
    </>
  );
}

// ============================================================
// 移动端：汉堡按钮 + 滑出抽屉
// ============================================================
function MobileSidebar({
  activePage,
  onNavigate,
  userName,
  userAvatar,
  userRole,
  moduleAdminFlags,
  onLogout,
  pendingApprovalCount = 0,
}: Omit<SidebarProps, 'collapsed' | 'onToggleCollapse'>) {
  const [open, setOpen] = useState(false);
  const visibleItems = getVisibleNavItems(userRole, moduleAdminFlags);

  return (
    <>
      {/* 汉堡按钮 — 固定左上角 */}
      <button
        onClick={() => setOpen(true)}
        className="lg:hidden fixed top-3 left-3 z-50 p-2 rounded-lg bg-white border border-slate-200 shadow-sm text-slate-600 hover:text-slate-900 transition-colors"
        aria-label="打开菜单"
      >
        <Menu size={20} />
      </button>

      {/* 遮罩 */}
      {open && (
        <div
          className="lg:hidden fixed inset-0 bg-black/40 backdrop-blur-sm z-50"
          onClick={() => setOpen(false)}
        />
      )}

      {/* 抽屉 */}
      <aside
        className={`
          lg:hidden fixed inset-y-0 left-0 z-50 w-[260px] bg-white border-r border-slate-200
          shadow-2xl transform transition-transform duration-300 ease-in-out
          ${open ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Logo */}
        <div className="flex items-center justify-between h-16 px-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="森宇集团"
              className="h-8 object-contain"
            />
          </div>
          <button
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        {/* 导航 */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleItems.map((item) => {
            const isActive = activePage === item.key;
            const badge =
              item.key === 'reportApproval' && pendingApprovalCount > 0
                ? String(pendingApprovalCount)
                : item.badge;
            return (
              <button
                key={item.key}
                onClick={() => { onNavigate(item.key); setOpen(false); }}
                className={`
                  w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium
                  transition-all duration-200
                  ${isActive
                    ? 'bg-blue-50 text-blue-700 shadow-sm border-l-2 border-blue-600'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }
                `}
              >
                <item.icon size={20} className={isActive ? 'text-blue-600' : 'text-slate-400'} />
                <span className="flex-1 text-left">{item.label}</span>
                {badge && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-600 font-semibold">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* 用户 + 登出 */}
        <div className="border-t border-slate-100 p-4 space-y-3">
          {userName && (
            <div className="flex items-center gap-2.5">
              <div className="size-7 rounded-full bg-gradient-to-br from-slate-600 to-slate-800 flex items-center justify-center text-white text-xs font-bold">
                {userName.charAt(0) || '?'}
              </div>
              <span className="text-sm text-slate-700">{userName}</span>
            </div>
          )}
          <button
            onClick={onLogout}
            className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-slate-500 hover:text-red-500 hover:bg-red-50 transition-colors w-full"
          >
            <LogOut size={17} />
            <span>登出</span>
          </button>
        </div>
      </aside>
    </>
  );
}
````

=== src/pages/Dashboard.tsx 完整 ===
````
import TaskDetailDrawer from '../components/TaskDetailDrawer';
import { useEffect, useRef, useState, useCallback } from 'react';
import * as echarts from 'echarts';
import { X, RefreshCw, FileText, Bot, Loader2, Building2, Video, Phone, Users, Search, Send } from 'lucide-react';
import { rateLimitedAI } from '../utils/rateLimiter';
import { supabase } from '../lib/supabase';
import DashboardHeader, { type DashboardCenterMode } from '../components/dashboard/DashboardHeader';
import DashboardCommandLayout from '../components/dashboard/DashboardCommandLayout';
import MobileDashboard from '../components/dashboard/MobileDashboard';
import { useMediaQuery } from '../hooks/useMediaQuery';
import type { TickerItem } from '../mock/tickerData';
import { toast } from 'sonner';
import ApprovalBadge from '../components/weekly-report/ApprovalBadge';
import WeeklyReportDetailModal from '../components/weekly-report/WeeklyReportDetailModal';

// ============================================================
// Mock Data（降级数据，API 失败时使用）
// ============================================================
const mockData = {
  rankings: [
    { name: '张伟', score: 98, completed: 45 },
    { name: '李娜', score: 95, completed: 42 },
    { name: '王强', score: 92, completed: 38 },
    { name: '刘芳', score: 89, completed: 36 },
    { name: '陈明', score: 87, completed: 34 }
  ]
};

// ============================================================
// CEO 驾驶舱指标
// v19.6：
// 1. 利润优先取 /api/stats/projects-overview 的 grossProfitAmount / grossProfitRate
//    （后端由 project_analysis_data.gross_profit_rate 按合同额加权汇总）
// 2. 无有效分析快照时，才退化为“合同额 - 目标成本”，不再使用 78% 估算
// 3. receivableAmount 仍用合同总额代替应收总额（待财务台账补充）
// ============================================================
interface CeoMetrics {
  profitAmount: number;
  profitRate: number;
  contractAmount: number;
  targetCost: number;
  avgProgress: number;
  healthyProjects: number;
  delayedProjects: number;
  totalProjects: number;
  receivedAmount: number;
  receivableAmount: number;
  unreceivedAmount: number;
  collectionRate: number;
  /** true = 后端数据不足时的兜底演示数据 */
  isMock: boolean;
}

const MOCK_CEO_METRICS: CeoMetrics = {
  profitAmount: 12_680_000,
  profitRate: 21.4,
  contractAmount: 59_200_000,
  targetCost: 46_520_000,
  avgProgress: 68.2,
  healthyProjects: 27,
  delayedProjects: 3,
  totalProjects: 30,
  receivedAmount: 36_200_000,
  receivableAmount: 59_200_000,
  unreceivedAmount: 23_000_000,
  collectionRate: 61.1,
  isMock: true,
};

// ============================================================
// 类型定义
// ============================================================
interface KPI {
  label: string;
  value: string | number;
  key: string;
}

interface Project {
  id: number;
  contractNumber: string | null;
  projectName: string | null;
  serviceCategory: string | null;
  projectStatus: string | null;
  contractAmount: number | null;
  finalContractAmount: number | null;
  receivedAmount: number | null;
  invoicedAmount: number | null;
  projectLeader: string | null;
  department: string | null;
  partnerUnit: string | null;
  signedDate: string | null;
  plannedEndDate: string | null;
  currentProgress: number | null;
  lastWeeklyReportAt: string | null;
  remark: string | null;
  taskCount: number;
  createdAt: string;
  updatedAt: string;
}

interface WeeklyReport {
  id: number;
  projectId: number;
  businessType: string | null;
  reportDate: string;
  reportType: string;
  currentProgress: number | null;
  weeklySummary: string;
  issuesEncountered: string | null;
  nextWeekPlan: string | null;
  riskSelfAssessment: string | null;
  monthlyCompletedValue: number | null;
  cumulativeCompletedValue: number | null;
  monthlyInvoicedAmount: number | null;
  cumulativeInvoicedAmount: number | null;
  monthlyReceivedAmount: number | null;
  cumulativeReceivedAmount: number | null;
  createdBy?: string | null;
  approvalStatus?: string | null;
  approvalChain?: unknown;
  rejectReason?: string | null;
  createdAt: string;
}

interface AIAnalysis {
  riskScore: number;
  riskLevel: string;
  riskAlerts: string[];
  suggestions: string[];
  analysisSummary: string;
  analyzedAt: string;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface RiskAlert {
  type: 'task' | 'project';
  id: number;
  name: string;
  issue: string;
  level: string;
}

interface HighRiskTask {
  id: number;
  taskName: string;
  project: string;
  responsible: string;
  riskLevel: string;
  progress: number;
  status: string;
}

interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
}

// ============================================================
// 工具函数（与 ProjectManager.tsx 保持一致）
// ============================================================
function getStatusColor(status: string) {
  switch (status) {
    case '进行中': return 'bg-emerald-900/20 border-emerald-500/30 text-emerald-400';
    case '已结项': return 'bg-blue-900/20 border-blue-500/30 text-blue-400';
    case '暂停': return 'bg-amber-900/20 border-amber-500/30 text-amber-400';
    case '规划中': return 'bg-slate-700/50 border-slate-500/30 text-slate-400';
    default: return 'bg-slate-700/50 border-slate-500/30 text-slate-400';
  }
}

function getRiskColor(level: string) {
  switch (level) {
    case '极高风险': return 'text-red-400 bg-red-900/20 border-red-500/30';
    case '高风险': return 'text-red-400 bg-red-900/20 border-red-500/30';
    case '中风险': return 'text-amber-400 bg-amber-900/20 border-amber-500/30';
    case '低风险': return 'text-emerald-400 bg-emerald-900/20 border-emerald-500/30';
    default: return 'text-slate-400 bg-slate-700/50 border-slate-500/30';
  }
}

function formatMoney(amount: number | null) {
  if (amount === null || amount === undefined) return '-';
  return amount.toLocaleString('zh-CN');
}

/** 大屏金额：自动换算为 万 / 亿 */
function formatWan(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return '0';
  if (Math.abs(amount) >= 1e8) return `${(amount / 1e8).toFixed(2)}亿`;
  return `${Math.round(amount / 1e4).toLocaleString('zh-CN')}万`;
}

// ============================================================
// 简化版项目详情抽屉（Dashboard 专用）
// 仅展示基本信息 + 周报历史 + AI 分析，不含编辑/删除/周报提交
// ============================================================
function ProjectDetailDrawerSimple({
  open, project, onClose
}: {
  open: boolean;
  project: Project | null;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'info' | 'reports' | 'ai'>('info');
  const [detail, setDetail] = useState<any>(null);
  // v20.8.1：首次打开先显示 loading，避免请求返回前闪出「加载失败」
  const [loading, setLoading] = useState(true);
  const [weeklyReports, setWeeklyReports] = useState<WeeklyReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [viewingReport, setViewingReport] = useState<WeeklyReport | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    if (!open || !project) return;

    const projectId = project.id;
    const controller = new AbortController();
    let active = true;

    console.log('[Dashboard] 打开项目详情抽屉, projectId:', projectId);
    setActiveTab('info');
    setDetail(null);
    setWeeklyReports([]);
    setAiAnalysis(null);

    const loadDetail = async () => {
      setLoading(true);
      try {
        const resp = await fetch(`/api/projects/${projectId}`, { signal: controller.signal });
        const result = await resp.json();
        if (!active) return;
        if (result.success) {
          console.log('[Dashboard] 项目详情:', result.data);
          setDetail(result.data);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (active) console.error('[Dashboard] 获取项目详情失败:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    const loadWeeklyReports = async () => {
      setReportsLoading(true);
      try {
        console.log(`📋 获取项目周报历史 projectId=${projectId}（统一接口：新表优先 + 旧表补历史）`);
        const resp = await fetch(`/api/projects/${projectId}/weekly-reports`, {
          signal: controller.signal,
        });
        const result = await resp.json();
        if (!active) return;
        if (result.success) {
          console.log(`✅ 周报历史返回 ${result.data?.length || 0} 条记录`);
          setWeeklyReports(result.data || []);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (active) console.error('❌ 获取周报历史失败:', err);
      } finally {
        if (active) setReportsLoading(false);
      }
    };

    const loadAIAnalysis = async () => {
      setAiLoading(true);
      try {
        // v16.4: 限流排队，避免并发 AI 调用触发 429
        const resp = await rateLimitedAI(() =>
          fetch(`/api/ai/project-analysis/${projectId}`, {
            method: 'POST',
            signal: controller.signal,
          })
        );
        const result = await resp.json();
        if (!active) return;
        if (result.success && result.data) {
          console.log('[Dashboard] AI 分析结果:', result.data);
          setAiAnalysis(result.data);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (active) console.error('[Dashboard] 获取 AI 分析失败:', err);
      } finally {
        if (active) setAiLoading(false);
      }
    };

    void loadDetail();
    void loadWeeklyReports();
    void loadAIAnalysis();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, project?.id]);

  if (!open || !project) return null;

  const tabs = [
    { key: 'info' as const, label: '基本信息', icon: Building2 },
    { key: 'reports' as const, label: '周报历史', icon: FileText },
    { key: 'ai' as const, label: 'AI 分析', icon: Bot },
  ];

  const fieldClass = "flex justify-between py-2.5 border-b border-slate-700/30";
  const fieldLabelClass = "text-slate-400 text-sm";
  const fieldValueClass = "text-slate-200 text-sm text-right max-w-[55%]";

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed top-0 right-0 w-[600px] max-w-[90vw] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-cyan-400 z-50 shadow-2xl shadow-blue-900/50 overflow-y-auto">
        {/* Header */}
        <div className="flex justify-between items-center p-6 border-b border-cyan-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-bold text-cyan-400 truncate">
              {project.projectName || '项目详情'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">合同编号: {project.contractNumber || '-'}</p>
          </div>
          <button onClick={onClose}
            className="w-10 h-10 rounded-full border-2 border-cyan-400/50 text-cyan-400 hover:bg-cyan-500/20 hover:border-cyan-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center shrink-0 ml-4">
            <X size={22} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-700/50">
          {tabs.map(tab => (
            <button key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${
                activeTab === tab.key
                  ? 'border-cyan-400 text-cyan-400'
                  : 'border-transparent text-slate-500 hover:text-slate-300'
              }`}>
              <tab.icon size={16} />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="p-6">
          {/* 基本信息 Tab */}
          {activeTab === 'info' && (
            loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="size-8 text-cyan-400 animate-spin" />
              </div>
            ) : detail ? (
              <div className="space-y-1 bg-slate-800/40 border border-blue-900/30 rounded-xl p-5">
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目名称</span>
                  <span className={fieldValueClass}>{detail.projectName || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>合同编号</span>
                  <span className={fieldValueClass}>{detail.contractNumber || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>服务类别</span>
                  <span className={fieldValueClass}>{detail.serviceCategory || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目状态</span>
                  <span className={`px-2 py-0.5 rounded text-xs border ${getStatusColor(detail.projectStatus || '')}`}>
                    {detail.projectStatus || '-'}
                  </span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>合同金额</span>
                  <span className={fieldValueClass}>¥{formatMoney(detail.contractAmount)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>已收款</span>
                  <span className={fieldValueClass}>¥{formatMoney(detail.receivedAmount)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>已开票</span>
                  <span className={fieldValueClass}>¥{formatMoney(detail.invoicedAmount)}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>当前进度</span>
                  <span className={fieldValueClass}>{detail.currentProgress ?? '-'}%</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>项目负责人</span>
                  <span className={fieldValueClass}>{detail.projectLeader || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>所属部门</span>
                  <span className={fieldValueClass}>{detail.department || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>合作单位</span>
                  <span className={fieldValueClass}>{detail.partnerUnit || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>签订日期</span>
                  <span className={fieldValueClass}>{detail.signedDate || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>计划结束日期</span>
                  <span className={fieldValueClass}>{detail.plannedEndDate || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>最近周报日期</span>
                  <span className={fieldValueClass}>{detail.lastWeeklyReportAt || '-'}</span>
                </div>
                <div className={fieldClass}>
                  <span className={fieldLabelClass}>关联任务数</span>
                  <span className={fieldValueClass}>{detail.taskCount ?? 0}</span>
                </div>
                <div className="pt-2.5">
                  <span className={fieldLabelClass}>备注</span>
                  <p className="text-slate-300 text-sm mt-1">{detail.remark || '无'}</p>
                </div>
              </div>
            ) : (
              <div className="text-center py-20 text-slate-500">加载失败</div>
            )
          )}

          {/* 周报历史 Tab */}
          {activeTab === 'reports' && (
            reportsLoading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="size-8 text-cyan-400 animate-spin" />
              </div>
            ) : weeklyReports.length === 0 ? (
              <div className="text-center py-20 text-slate-500">
                <FileText className="size-12 mx-auto mb-3 text-slate-600" />
                <p>暂无周报记录</p>
              </div>
            ) : (
              <div className="space-y-4">
                {weeklyReports.map((report) => (
                  <div
                    key={report.id}
                    role="button"
                    tabIndex={0}
                    title="点击查看周报详情"
                    onClick={() => setViewingReport(report)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setViewingReport(report);
                      }
                    }}
                    className="bg-slate-800/40 border border-blue-900/30 rounded-xl p-4 cursor-pointer transition-colors hover:border-cyan-500/50"
                  >
                    <div className="flex justify-between items-center mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-cyan-400 font-semibold text-sm">{report.reportDate}</span>
                        <span className={`px-2 py-0.5 rounded text-xs border ${
                          report.reportType === 'monthly'
                            ? 'bg-purple-900/20 text-purple-400 border-purple-500/30'
                            : 'bg-cyan-900/20 text-cyan-400 border-cyan-500/30'
                        }`}>
                          {report.reportType === 'monthly' ? '月报' : '周报'}
                        </span>
                        <ApprovalBadge status={report.approvalStatus} variant="dark" />
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-400 text-xs">进度: {report.currentProgress ?? 0}%</span>
                        {report.riskSelfAssessment && (
                          <span className={`px-2 py-0.5 rounded text-xs border ${
                            report.riskSelfAssessment === '高' ? 'border-red-500/30 text-red-400 bg-red-900/20' :
                            report.riskSelfAssessment === '中' ? 'border-amber-500/30 text-amber-400 bg-amber-900/20' :
                            'border-emerald-500/30 text-emerald-400 bg-emerald-900/20'
                          }`}>
                            风险: {report.riskSelfAssessment}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="w-full bg-slate-600/50 rounded-full h-2 mb-3">
                      <div className="bg-gradient-to-r from-cyan-500 to-blue-600 h-2 rounded-full transition-all"
                        style={{ width: `${report.currentProgress ?? 0}%` }} />
                    </div>
                    <div className="space-y-2 text-sm">
                      <div>
                        <span className="text-slate-500">本周总结：</span>
                        <p className="text-slate-300 mt-0.5">{report.weeklySummary || '无'}</p>
                      </div>
                      {report.issuesEncountered && (
                        <div>
                          <span className="text-amber-500">遇到的问题：</span>
                          <p className="text-amber-300/80 mt-0.5">{report.issuesEncountered}</p>
                        </div>
                      )}
                      {report.nextWeekPlan && (
                        <div>
                          <span className="text-blue-500">下周计划：</span>
                          <p className="text-blue-300/80 mt-0.5">{report.nextWeekPlan}</p>
                        </div>
                      )}
                      {report.approvalStatus === 'rejected' && report.rejectReason && (
                        <div>
                          <span className="text-red-400">驳回原因：</span>
                          <p className="text-red-300/80 mt-0.5">{report.rejectReason}</p>
                        </div>
                      )}
                      {report.approvalStatus === 'returned' && report.rejectReason && (
                        <div>
                          <span className="text-orange-400">退回原因：</span>
                          <p className="text-orange-300/80 mt-0.5">{report.rejectReason}</p>
                        </div>
                      )}
                      {/* 月报数据 */}
                      {report.reportType === 'monthly' && (
                        <div className="mt-3 pt-3 border-t border-slate-700/50">
                          <span className="text-purple-400 text-xs font-medium mb-2 block">📊 月报数据</span>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            {report.monthlyCompletedValue != null && (
                              <div><span className="text-slate-500">本月产值：</span><span className="text-slate-300">{formatMoney(report.monthlyCompletedValue)}</span></div>
                            )}
                            {report.cumulativeCompletedValue != null && (
                              <div><span className="text-slate-500">累计产值：</span><span className="text-slate-300">{formatMoney(report.cumulativeCompletedValue)}</span></div>
                            )}
                            {report.monthlyInvoicedAmount != null && (
                              <div><span className="text-slate-500">本月开票：</span><span className="text-slate-300">{formatMoney(report.monthlyInvoicedAmount)}</span></div>
                            )}
                            {report.cumulativeInvoicedAmount != null && (
                              <div><span className="text-slate-500">累计开票：</span><span className="text-slate-300">{formatMoney(report.cumulativeInvoicedAmount)}</span></div>
                            )}
                            {report.monthlyReceivedAmount != null && (
                              <div><span className="text-slate-500">本月回款：</span><span className="text-slate-300">{formatMoney(report.monthlyReceivedAmount)}</span></div>
                            )}
                            {report.cumulativeReceivedAmount != null && (
                              <div><span className="text-slate-500">累计回款：</span><span className="text-slate-300">{formatMoney(report.cumulativeReceivedAmount)}</span></div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* AI 分析 Tab */}
          {activeTab === 'ai' && (
            <div className="space-y-4">
              {aiLoading ? (
                <div className="flex items-center justify-center py-20">
                  <Loader2 className="size-8 text-cyan-400 animate-spin" />
                </div>
              ) : aiAnalysis ? (
                <>
                  {/* 风险评分 */}
                  <div className="bg-slate-800/40 border border-blue-900/30 rounded-xl p-5">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-cyan-400 font-semibold">风险评分</h3>
                      <span className={`px-3 py-1 rounded-lg text-sm font-bold border ${getRiskColor(aiAnalysis.riskLevel)}`}>
                        {aiAnalysis.riskLevel}
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-4xl font-bold text-cyan-400">{aiAnalysis.riskScore}</div>
                      <div className="text-slate-500 text-sm">/ 100</div>
                    </div>
                    <div className="w-full bg-slate-600/50 rounded-full h-3 mt-3">
                      <div className={`h-3 rounded-full transition-all ${
                        aiAnalysis.riskScore >= 70 ? 'bg-gradient-to-r from-red-500 to-red-400' :
                        aiAnalysis.riskScore >= 40 ? 'bg-gradient-to-r from-amber-500 to-amber-400' :
                        'bg-gradient-to-r from-emerald-500 to-emerald-400'
                      }`} style={{ width: `${aiAnalysis.riskScore}%` }} />
                    </div>
                  </div>

                  {/* 分析摘要 */}
                  {aiAnalysis.analysisSummary && (
                    <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5">
                      <p className="text-slate-200 text-sm leading-relaxed">💡 {aiAnalysis.analysisSummary}</p>
                    </div>
                  )}

                  {/* 风险预警 */}
                  {aiAnalysis.riskAlerts && aiAnalysis.riskAlerts.length > 0 && (
                    <div className="bg-red-900/10 border border-red-500/30 rounded-xl p-5">
                      <h3 className="text-red-400 font-semibold mb-3 flex items-center gap-2">
                        ⚠️ 风险预警
                      </h3>
                      <ul className="space-y-2">
                        {aiAnalysis.riskAlerts.map((alert, i) => (
                          <li key={i} className="text-red-300/80 text-sm flex items-start gap-2">
                            <span className="text-red-400 mt-0.5">⚠️</span> {alert}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 建议 */}
                  {aiAnalysis.suggestions && aiAnalysis.suggestions.length > 0 && (
                    <div className="bg-blue-900/20 border border-blue-500/30 rounded-xl p-5">
                      <h3 className="text-blue-400 font-semibold mb-3 flex items-center gap-2">
                        💡 AI 建议
                      </h3>
                      <ul className="space-y-2">
                        {aiAnalysis.suggestions.map((s, i) => (
                          <li key={i} className="text-blue-300/80 text-sm flex items-start gap-2">
                            <span className="text-blue-400 mt-0.5">💡</span> {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {aiAnalysis.analyzedAt && (
                    <p className="text-xs text-slate-600 text-right">
                      分析时间: {new Date(aiAnalysis.analyzedAt).toLocaleString('zh-CN')}
                    </p>
                  )}
                </>
              ) : (
                <div className="text-center py-16">
                  <Bot className="size-16 mx-auto mb-4 text-slate-600" />
                  <p className="text-slate-500">暂无 AI 分析结果</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <WeeklyReportDetailModal
        open={Boolean(viewingReport)}
        report={
          viewingReport
            ? {
                ...viewingReport,
                projectName: project.projectName || '',
              }
            : null
        }
        onClose={() => setViewingReport(null)}
      />
    </>
  );
}

// ============================================================
// 主页面组件 Dashboard
// ============================================================
interface DashboardProps {
  /** 全屏（Kiosk）状态变化回调：预留供父容器隐藏 Sidebar 等外壳使用 */
  onKioskChange?: (kiosk: boolean) => void;
}

export default function Dashboard({ onKioskChange }: DashboardProps = {}) {
  // ── 临时测试后门：自动为所有 fetch 请求注入 x-test-bypass 头 ──
  useEffect(() => {
    const isTestBypass = new URLSearchParams(window.location.search).get('test_bypass') === '1';
    if (isTestBypass) {
      console.log('⚠️ [Dashboard] 检测到测试参数，已开启 fetch 后门自动注入');
      const originalFetch = window.fetch;
      window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
        const headers = new Headers(init?.headers);
        if (!headers.has('x-test-bypass')) {
          headers.set('x-test-bypass', '1');
        }
        return originalFetch(input, { ...init, headers });
      };
    }
  }, []);

  // ---- 数据是否已请求标记 ----
  const statsFetchedRef = useRef(false);
  const projectsFetchedRef = useRef(false);

  // ---- KPI 状态 ----
  const [kpis, setKpis] = useState<KPI[]>([
    { label: '进行中项目数', value: 24, key: 'ongoing' },
    { label: '本月新增任务', value: 156, key: 'newTasks' },
    { label: '整体风险指数', value: 23, key: 'risk' },
    { label: '人员负荷率', value: '78%', key: 'load' }
  ]);

  // ---- 面板状态 ----
  /** v20.9.0：< 768px 渲染移动端总裁极简看板，>= 768px 保留 PC 大屏 */
  const isMobileDashboard = useMediaQuery('(max-width: 767px)');
  /** 沉浸式全屏模式：隐藏 Header，大屏数据撑满整个屏幕（电视投屏） */
  const [isKioskMode, setIsKioskMode] = useState(false);
  const [centerMode, setCenterMode] = useState<DashboardCenterMode>('project');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string>('');
  const [currentTime, setCurrentTime] = useState(new Date());
  const [user, setUser] = useState<{ userId: string; name: string; roles: { dashboard: boolean; manager: boolean } } | null>(null);
  const [overallRisk, setOverallRisk] = useState<{
  score: number;
  level: string;
  totalTasks: number;
  highRiskTasks: number;
  totalProjects: number;
  highRiskProjects: number;
  lastUpdated: string;
} | null>(null);
  const [riskAlerts, setRiskAlerts] = useState<RiskAlert[]>([]);
  const [monthlyNewTasks, setMonthlyNewTasks] = useState<number>(156);
  const [rankingData, setRankingData] = useState<{ name: string; score: number; completed: number }[]>(mockData.rankings);
  const [ceoMetrics, setCeoMetrics] = useState<CeoMetrics>(MOCK_CEO_METRICS);
  const [analysisWarnings, setAnalysisWarnings] = useState<string[]>([]);
  const [analysisWarningProjectCount, setAnalysisWarningProjectCount] = useState(0);
  const [workloadData, setWorkloadData] = useState<{
    loadRate: number;
    projectCount: number;
    taskCount: number;
    businessPersonnel: number;
    members?: Array<{ name: string; taskCount: number; loadRate: number }>;
  } | null>(null);

  // ---- 会议管理（连线现场）状态 ----
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [meetingLoading, setMeetingLoading] = useState(false);
  const [meetingInfo, setMeetingInfo] = useState<{ meetingId: string; joinUrl: string; meetingCode: string; status: string; participantCount: number } | null>(null);
  const [meetingStatusTimer, setMeetingStatusTimer] = useState<NodeJS.Timeout | null>(null);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingDuration, setMeetingDuration] = useState(60);

  // ---- 连线现场模式切换 ----
  const [liveMode, setLiveMode] = useState<'meeting' | 'stream'>('meeting');
  const [streamStatus, setStreamStatus] = useState<'idle' | 'loading' | 'playing' | 'disconnected'>('idle');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const flvPlayerRef = useRef<any>(null);
  const disconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  const userPausedRef = useRef(false);

  // ---- 任务效能组织切换 ----
  const [rankingOrganization, setRankingOrganization] = useState<'森宇' | '风控中心'>('森宇');

  // ---- 经营总看板弹窗 ----
  const [overviewModalOpen, setOverviewModalOpen] = useState(false);

  // ---- 在职人数（大屏只读展示，修改入口在工作台系统设置）----
  const [employeeCount, setEmployeeCount] = useState<number>(0);

  // ---- 自动 AI 分析跟踪（避免重复触发）----
  const autoAnalyzedRef = useRef<Set<number>>(new Set());

  // ---- 任务 A：项目总表状态 ----
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectPagination, setProjectPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false);
  const [highRiskDrawerOpen, setHighRiskDrawerOpen] = useState(false);
  const [highRiskProjectsData, setHighRiskProjectsData] = useState<Project[]>([]);
  const [highRiskAIAnalysis, setHighRiskAIAnalysis] = useState<{ summary: string; keyFindings: string[]; suggestions: string[] } | null>(null);
  const [highRiskAnalysisLoading, setHighRiskAnalysisLoading] = useState(false);
  const [highRiskTaskDrawerOpen, setHighRiskTaskDrawerOpen] = useState(false);
  const [highRiskTasks, setHighRiskTasks] = useState<HighRiskTask[]>([]);
  const [highRiskTasksLoading, setHighRiskTasksLoading] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  const [selectedTaskForDrawer, setSelectedTaskForDrawer] = useState<any>(null);
  const projectPageRef = useRef(1);

  // ---- AI 智能问答助手 ----
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('AI 正在理解您的问题...');
  const [chatHistory, setChatHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);
  const wasAiTriggered = useRef<boolean>(false);

  const handleSendChat = useCallback(async () => {
    const question = chatInput.trim();
    if (!question || chatLoading) return;

    // 存入历史 & 重置光标
    setChatHistory(prev => [question, ...prev.filter(q => q !== question)]);
    setHistoryIndex(-1);

    const userMsg: ChatMessage = { role: 'user', content: question };
    setChatMessages(prev => [...prev, userMsg]);
    setChatInput('');
    setChatLoading(true);
    setLoadingText('🤔 AI 正在理解您的问题...');

    const loadingTimer = setInterval(() => {
      setLoadingText(prev => {
        if (prev.includes('理解')) return '📊 正在检索数据库...';
        if (prev.includes('检索')) return '📝 正在生成分析报告...';
        return prev;
      });
    }, 1500);

    try {
      const resp = await fetch('/api/ai/knowledge-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, mode: 'dashboard' }),
      });
      const result = await resp.json();

      if (result.success) {
        let aiText = result.data.answer;
        console.log('🔍 前端已收到 AI 回复:', aiText);

        // 强制拦截动作
        const kpiMatch = aiText.match(/\[ACTION:OPEN_KPI:(.*?)\]/);
        if (kpiMatch) {
          const userName = kpiMatch[1].trim();
          console.log(`🤖 成功解析动作：打开 ${userName} 的效能面板`);

          wasAiTriggered.current = true; // 标记 AI 触发

          setSelectedTarget(userName);
          setAiPanelOpen(true);

          aiText = aiText.replace(/\[ACTION:OPEN_KPI:.*?\]/g, '').trim();
          setChatOpen(false);
        }

        if (aiText.includes('[ACTION:OPEN_OVERVIEW]')) {
          console.log(`🤖 成功解析动作：打开经营总看板`);

          wasAiTriggered.current = true; // 标记 AI 触发

          setOverviewModalOpen(true);
          aiText = aiText.replace(/\[ACTION:OPEN_OVERVIEW\]/g, '').trim();
          setChatOpen(false);
        }

        // 拦截打开任务详情
        const taskMatch = aiText.match(/\[ACTION:OPEN_TASK:(.*?)\]/);
        if (taskMatch) {
          const taskName = taskMatch[1].trim();
          console.log(`🤖 成功解析动作：打开任务详情 ${taskName}`);

          wasAiTriggered.current = true;
          setChatOpen(false);

          // 异步请求任务详情
          fetch(`/api/tasks?search=${encodeURIComponent(taskName)}`)
            .then(res => res.json())
            .then(data => {
              if (data.success && data.data && data.data.length > 0) {
                const targetTask = data.data.find((t: any) => t['任务名称'] === taskName) || data.data[0];
                setSelectedTaskForDrawer(targetTask);
                setTaskDrawerOpen(true);
              } else {
                toast.error(`未找到任务：${taskName}`);
              }
            });

          aiText = aiText.replace(/\[ACTION:OPEN_TASK:.*?\]/g, '').trim();
        }

        // 如果有剩余文本，再添加到消息列表
        if (aiText) {
          setChatMessages(prev => [...prev, { role: 'ai', content: aiText }]);
        }
      } else {
        setChatMessages(prev => [...prev, { role: 'ai', content: '抱歉，AI 回答暂时不可用，请稍后重试。' }]);
      }
    } catch (err: any) {
      console.error('❌ AI 问答请求失败:', err.message);
      setChatMessages(prev => [...prev, { role: 'ai', content: '网络错误，请稍后重试。' }]);
    } finally {
      clearInterval(loadingTimer);
      setChatLoading(false);
    }
  }, [chatInput, chatLoading]);

  // 聊天消息自动滚动到底部
  useEffect(() => {
    if (chatOpen) {
      chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, chatOpen]);

  // ============================================================
  // 获取项目统计 + CEO 驾驶舱指标
  // ============================================================
  const fetchProjectStats = useCallback(async () => {
    console.log('[Dashboard] 开始获取项目统计与 CEO 指标...');
    try {
      const [overviewRes, financeRes] = await Promise.all([
        fetch('/api/stats/projects-overview').then(r => r.json()).catch(() => null),
        fetch('/api/stats/overview').then(r => r.json()).catch(() => null),
      ]);

      const po = overviewRes?.success ? overviewRes.data : null;
      const fin = financeRes?.success ? financeRes.data?.kpi : null;

      if (!po && !fin) {
        console.warn('[Dashboard] CEO 指标接口不可用，保留 mock 数据');
        return;
      }

      if (po) {
        console.log('[Dashboard] 项目概览数据:', po);
        if (po.inProgress !== undefined && po.inProgress !== null) {
          setKpis(prev => prev.map(kpi => (
            kpi.key === 'ongoing' ? { ...kpi, value: po.inProgress } : kpi
          )));
        }
      }

      const warnings = Array.isArray(po?.analysisWarnings)
        ? po.analysisWarnings.filter((warning: unknown) => typeof warning === 'string' && warning.trim())
        : [];
      setAnalysisWarnings(warnings);
      setAnalysisWarningProjectCount(Number(po?.analysisWarningProjectCount ?? 0));

      const contractAmount = Number(fin?.contractAmount ?? po?.totalContractAmount ?? 0);
      const targetCost = Number(fin?.targetCost ?? 0);
      const costAvailable = targetCost > 0;

      // v19.6: 优先使用 project_analysis_data 汇总出的真实毛利润率；
      // 没有分析快照时才退化为“合同额 - 目标成本”，不再使用 78% 估算。
      const analyzedProjectCount = Number(po?.analyzedProjectCount ?? 0);
      const hasAnalysis =
        analyzedProjectCount > 0 &&
        po?.grossProfitRate !== null &&
        po?.grossProfitRate !== undefined &&
        Number.isFinite(Number(po.grossProfitRate));

      const fallbackProfitAmount = costAvailable ? contractAmount - targetCost : 0;
      const profitAmount = hasAnalysis
        ? Number(po.grossProfitAmount ?? 0)
        : fallbackProfitAmount;
      const profitRate = hasAnalysis
        ? Number(po.grossProfitRate)
        : contractAmount > 0
          ? (fallbackProfitAmount / contractAmount) * 100
          : 0;

      const receivedAmount = Number(fin?.receivedAmount ?? 0);
      const collectionRate = contractAmount > 0
        ? (receivedAmount / contractAmount) * 100
        : Number(fin?.paymentRate ?? 0);

      const total = Number(po?.total ?? 0);
      const delayed = Number(po?.overdueProjects ?? 0);

      // 分析快照里的毛利润率是加权后的真实值；targetCost 仍展示财务目标成本
      setCeoMetrics({
        profitAmount,
        profitRate,
        contractAmount,
        targetCost: costAvailable ? targetCost : 0,
        avgProgress: Number(po?.weightedProgress ?? po?.avgProgress ?? 0),
        healthyProjects: Number(po?.healthyProjects ?? Math.max(0, total - delayed)),
        delayedProjects: delayed,
        totalProjects: total,
        receivedAmount,
        receivableAmount: contractAmount,
        unreceivedAmount: Math.max(0, contractAmount - receivedAmount),
        collectionRate,
        isMock: !hasAnalysis,
      });
    } catch (err) {
      console.error('[Dashboard] 获取 CEO 指标失败:', err);
    }
  }, []);

  // ============================================================
  // 获取在职人数
  // ============================================================
  const fetchEmployeeCount = useCallback(async () => {
    console.log('📋 获取集团在职人数...');
    try {
      const resp = await fetch('/api/stats/employee-count');
      const result = await resp.json();
      if (result.success && result.data) {
        console.log(`✅ 在职人数: count=${result.data.count}`);
        setEmployeeCount(result.data.count);
      } else {
        console.warn('⚠️ 获取在职人数失败:', result.error);
      }
    } catch (err: any) {
      console.error('❌ 获取在职人数异常:', err.message);
    }
  }, []);

  // ============================================================
  // 任务 A：获取项目列表
  // ============================================================
  const fetchProjects = useCallback(async (page = 1) => {
    console.log(`[Dashboard] 获取项目列表 page=${page} limit=20...`);
    projectPageRef.current = page;
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const resp = await fetch(`/api/projects?page=${page}&limit=20`);
      const result = await resp.json();
      if (!resp.ok || !result.success) {
        throw new Error(result.error || `获取项目列表失败 (${resp.status})`);
      }

      // 防御：data 必须是数组，避免异常响应把表格打空
      const rows: Project[] = Array.isArray(result.data) ? result.data : [];
      const pagination: Pagination = result.pagination || {
        page, limit: 20, total: rows.length, totalPages: Math.ceil(rows.length / 20),
      };

      console.log('[Dashboard] 项目列表:', rows.length, '条, 总计:', pagination.total);
      setProjects(rows);
      setProjectPagination(pagination);

      // 总数与明细不一致（常见于后端越权过滤/页码越界）→ 明确提示，不再误显示“暂无数据”
      if (rows.length === 0 && (pagination.total || 0) > 0) {
        setProjectsError(`接口返回共 ${pagination.total} 个项目，但明细为空，请点击刷新重试`);
      }
    } catch (err: any) {
      console.error('[Dashboard] 获取项目列表失败:', err);
      setProjectsError(err?.message || '项目列表加载失败');
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  // ============================================================
  // 全屏（Kiosk）模式：进入 / 退出 / Esc
  // ============================================================
  const enterKiosk = useCallback(() => {
    setIsKioskMode(true);
    onKioskChange?.(true);
    // 浏览器原生全屏失败不影响 CSS 沉浸式全屏
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, [onKioskChange]);

  const exitKiosk = useCallback(() => {
    setIsKioskMode(false);
    onKioskChange?.(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, [onKioskChange]);

  useEffect(() => {
    if (!isKioskMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitKiosk();
    };
    // 浏览器原生全屏被 Esc 退出时，同步退出 CSS Kiosk 模式
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) exitKiosk();
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [isKioskMode, exitKiosk]);

  // ============================================================
  // 初始数据加载（仅执行一次）
  // ============================================================
  useEffect(() => {
    if (!statsFetchedRef.current) {
      statsFetchedRef.current = true;
      fetchProjectStats();
    }
    if (!projectsFetchedRef.current) {
      projectsFetchedRef.current = true;
      fetchProjects(1);
    }
  }, [fetchProjectStats, fetchProjects]);

  // ============================================================
  // 大屏常开自动静默更新
  // 每 30 分钟拉取线上 index.html，对比入口 JS 的 hash 指纹；
  // 发版后 hash 变化 → 自动 reload，避免电视长期显示旧版本。
  // ============================================================
  useEffect(() => {
    // 收集构建产物指纹（JS + CSS 都参与比较，避免只改样式时漏检）
    const collectAssetUrls = (root: Document | HTMLElement): string[] => {
      const urls: string[] = [];
      root.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach(el => {
        const raw = el.getAttribute('src') || el.getAttribute('href') || '';
        if (/\/assets\/.+\.(js|css)(\?|$)/.test(raw)) {
          try {
            urls.push(new URL(raw, window.location.origin).href);
          } catch {
            /* ignore malformed url */
          }
        }
      });
      return urls;
    };

    const currentAssets = collectAssetUrls(document);

    // 开发环境（Vite /src/main.tsx）没有 hash 指纹，跳过检测
    if (currentAssets.length === 0) {
      console.log('[Dashboard] 未检测到构建产物指纹，跳过自动版本检测（dev 模式）');
      return;
    }

    const checkVersion = async () => {
      try {
        const resp = await fetch(`/index.html?__v=${Date.now()}`, { cache: 'no-store' });
        if (!resp.ok) return;

        const html = await resp.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const remoteAssets = collectAssetUrls(doc);

        const hasNewAsset = remoteAssets.some(src => !currentAssets.includes(src));
        if (hasNewAsset) {
          console.log('🚀 [Dashboard] 检测到线上版本更新，自动刷新页面', {
            current: currentAssets,
            remote: remoteAssets,
          });
          window.location.reload();
        } else {
          console.log('[Dashboard] 版本检测：已是最新');
        }
      } catch (err) {
        console.warn('[Dashboard] 版本检测失败（不影响大屏运行）:', err);
      }
    };

    const timer = setInterval(checkVersion, 30 * 60 * 1000); // 30 分钟
    const firstCheck = setTimeout(checkVersion, 60 * 1000);   // 启动 1 分钟后先查一次
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkVersion();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(timer);
      clearTimeout(firstCheck);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // ============================================================
  // 页面加载时获取在职人数
  // ============================================================
  useEffect(() => {
    fetchEmployeeCount();
  }, [fetchEmployeeCount]);

  // ============================================================
  // 获取当前用户信息
  // ============================================================
  useEffect(() => {
    console.log('📋 获取当前用户信息...');
    fetch('/api/dingtalk/me')
      .then(res => res.json())
      .then(result => {
        if (result.success && result.user) {
          console.log(`✅ 用户信息获取成功: ${result.user.name} (${result.user.userId})`);
          setUser(result.user);
        } else {
          console.warn('⚠️ 获取用户信息失败:', result.error);
        }
      })
      .catch(err => {
        console.error('❌ 获取用户信息异常:', err.message);
      });
  }, []);

  // ============================================================
  // ============================================================
  // 【已禁用】自动触发未分析项目的 AI 分析（避免 429 限流影响正常问答）
  // ============================================================
  // useEffect(() => {
  //   if (projects.length === 0) return;
  //
  //   const unanalyzed = projects.filter(p => {
  //     const ai = (p as any).ai_analysis_result;
  //     return !ai || !ai.riskLevel;
  //   });
  //
  //   if (unanalyzed.length === 0) return;
  //
  //   console.log(`📋 发现 ${unanalyzed.length} 个未分析项目，开始后台异步 AI 分析...`);
  //
  //   unanalyzed.forEach((p, index) => {
  //     setTimeout(() => {
  //       if (autoAnalyzedRef.current.has(p.id)) return;
  //       autoAnalyzedRef.current.add(p.id);
  //
  //       console.log(`📋 自动触发项目 AI 分析: id=${p.id}, name=${p.projectName}`);
  //       fetch(`/api/ai/project-analysis/${p.id}`, { method: 'POST' })
  //         .then(res => res.json())
  //         .then(result => {
  //           if (result.success) {
  //             console.log(`✅ 项目 ${p.id} AI 分析完成: ${result.data?.riskLevel}`);
  //           } else {
  //             console.warn(`⚠️ 项目 ${p.id} AI 分析失败: ${result.error}`);
  //           }
  //         })
  //         .catch(err => {
  //           console.error(`❌ 项目 ${p.id} AI 分析异常:`, err.message);
  //         });
  //     }, index * 500); // 间隔 500ms 避免限流
  //   });
  // }, [projects]);

  // ============================================================
  // 高风险项目抽屉：projects 更新后自动触发综合诊断
  // ============================================================
  useEffect(() => {
    if (!highRiskDrawerOpen || !highRiskAnalysisLoading) return;
    if (highRiskProjectsData.length > 0) return;

    const refreshedHighRiskProjects = projects.filter(p => {
      const ai = (p as any).aiAnalysisResult ?? (p as any).ai_analysis_result;
      if (!ai || typeof ai !== 'object') return false;
      const level = ai.riskLevel || '';
      return level === '高风险' || level === '极高风险';
    });

    if (refreshedHighRiskProjects.length > 0) {
      console.log(`📋 检测到 ${refreshedHighRiskProjects.length} 个高风险项目，触发综合诊断...`);
      setHighRiskProjectsData(refreshedHighRiskProjects);
      triggerHighRiskAIAnalysis(refreshedHighRiskProjects);
    } else {
      // 筛选不到高风险项目，结束加载状态
      if (overallRisk?.highRiskProjects && overallRisk.highRiskProjects > 0) {
        console.log('⏳ 高风险项目正在分析中，请稍后手动刷新...');
        toast.info('高风险项目正在分析中，请稍后手动刷新页面查看');
      } else {
        console.log('📋 暂无高风险项目');
      }
      setHighRiskAnalysisLoading(false);
    }
  }, [projects, highRiskDrawerOpen, highRiskAnalysisLoading]);

  // ============================================================
  // Supabase Realtime 订阅 projects 表变更
  // ============================================================
  useEffect(() => {
    console.log('[Dashboard] 订阅 Supabase Realtime: projects 表...');
    const channel = supabase
      .channel('dashboard-projects')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'projects' },
        (payload) => {
          console.log('[Dashboard] Realtime projects 变更:', payload.eventType, payload.new);
          // 变更后刷新当前页项目列表
          fetchProjects(projectPageRef.current);
        }
      )
      .subscribe((status) => {
        console.log('[Dashboard] Supabase Realtime 订阅状态:', status);
      });

    return () => {
      console.log('[Dashboard] 取消 Supabase Realtime 订阅');
      supabase.removeChannel(channel);
    };
  }, [fetchProjects]);

  // Fetch monthly new tasks
  useEffect(() => {
    fetch('/api/stats/monthly-new-tasks')
      .then(res => res.json())
      .then(result => {
        if (result.success && typeof result.data === 'number') {
          setMonthlyNewTasks(result.data);
          setKpis(prev => prev.map(kpi => {
            if (kpi.key === 'newTasks') return { ...kpi, value: result.data };
            return kpi;
          }));
        }
      })
      .catch(err => console.error('获取本月新增任务数失败:', err));
  }, []);

  // Fetch user ranking
  useEffect(() => {
    console.log(`📋 获取用户排名: organization=${rankingOrganization}`);
    fetch(`/api/stats/user-ranking?organization=${encodeURIComponent(rankingOrganization)}`)
      .then(res => res.json())
      .then(result => {
        if (result.success && result.data && result.data.length > 0) {
          console.log(`✅ 用户排名获取成功: ${result.data.length} 人`);
          setRankingData(result.data);
        }
      })
      .catch(err => console.error('❌ 获取用户排名失败:', err));
  }, [rankingOrganization]);

  // Fetch workload（人员负荷率）
  useEffect(() => {
    console.log('📋 获取人员负荷率...');
    fetch('/api/stats/workload')
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          const d = result.data;
          console.log(`✅ 人员负荷率: ${d.loadRate}%`);
          setWorkloadData({
            loadRate: d.loadRate,
            projectCount: d.projectCount,
            taskCount: d.taskCount,
            businessPersonnel: d.businessPersonnel,
            members: Array.isArray(d.members) ? d.members : [],
          });
          setKpis(prev => prev.map(kpi => {
            if (kpi.key === 'load') {
              return { ...kpi, value: `${d.loadRate}%` };
            }
            return kpi;
          }));
        }
      })
      .catch(err => console.error('❌ 获取人员负荷率失败:', err));
  }, []);

  // Update time
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch overall risk index
  useEffect(() => {
    fetch('/api/overall-risk')
      .then(res => res.json())
      .then(result => {
        if (result.success && result.data) {
          const d = result.data;
          setOverallRisk({
            score: d.score ?? 0,
            level: d.level ?? '未知',
            totalTasks: d.totalTasks ?? 0,
            highRiskTasks: d.highRiskCount ?? 0,
            totalProjects: d.totalProjects ?? 0,
            highRiskProjects: d.highRiskProjects ?? 0,
            lastUpdated: d.lastUpdated ?? '',
          });
          setKpis(prev => prev.map(kpi => {
            if (kpi.key === 'risk') {
              return { ...kpi, value: d.score };
            }
            return kpi;
          }));
        }
      })
      .catch(err => {
        console.error('获取整体风险指数失败:', err);
      });
  }, []);

  // Fetch risk alerts
  useEffect(() => {
    const fetchRiskAlerts = () => {
      fetch('/api/risk-alerts')
        .then(res => res.json())
        .then(result => {
          if (result.success) {
            setRiskAlerts(result.data);
          }
        })
        .catch(console.error);
    };
    fetchRiskAlerts();
    const interval = setInterval(fetchRiskAlerts, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Auto refresh (60s)
  useEffect(() => {
    const interval = setInterval(() => {
      // 刷新项目统计数据（图表 + KPI）
      fetchProjectStats();
      // 刷新项目列表
      fetchProjects(projectPageRef.current);
      // 刷新在职人数（工作台修改后大屏静默同步）
      fetchEmployeeCount();
      // 刷新 KPI 中非实时数据
      setKpis(prev => prev.map(kpi => {
        // risk KPI 由 API 驱动，不再 mock
        return kpi;
      }));
      // 刷新整体风险指数
      fetch('/api/overall-risk')
        .then(res => res.json())
        .then(result => {
          if (result.success && result.data) {
            const d = result.data;
            setOverallRisk({
              score: d.score ?? 0,
              level: d.level ?? '未知',
              totalTasks: d.totalTasks ?? 0,
              highRiskTasks: d.highRiskCount ?? 0,
              totalProjects: d.totalProjects ?? 0,
              highRiskProjects: d.highRiskProjects ?? 0,
              lastUpdated: d.lastUpdated ?? '',
            });
            setKpis(prev => prev.map(kpi => {
              if (kpi.key === 'risk') {
                return { ...kpi, value: d.score };
              }
              return kpi;
            }));
          }
        })
        .catch(() => {});
      // 刷新本月新增任务数
      fetch('/api/stats/monthly-new-tasks')
        .then(res => res.json())
        .then(result => {
          if (result.success && typeof result.data === 'number') {
            setMonthlyNewTasks(result.data);
            setKpis(prev => prev.map(kpi => {
              if (kpi.key === 'newTasks') return { ...kpi, value: result.data };
              return kpi;
            }));
          }
        })
        .catch(() => {});
    }, 60000);

    return () => clearInterval(interval);
  }, [fetchProjectStats, fetchProjects, fetchEmployeeCount]);

  // ============================================================
  // 事件处理
  // ============================================================
  const handleKPIClick = (target: string) => {
    setSelectedTarget(target);
    setAiPanelOpen(true);
  };

  const handleProjectPageChange = (newPage: number) => {
    if (newPage < 1 || newPage > projectPagination.totalPages) return;
    fetchProjects(newPage);
  };

  const handleViewProjectDetail = (project: Project) => {
    console.log('[Dashboard] 查看项目详情:', project.id, project.projectName);
    setSelectedProject(project);
    setProjectDrawerOpen(true);
  };

  const handleRefreshProjects = () => {
    console.log('[Dashboard] 手动刷新项目列表');
    fetchProjects(projectPageRef.current);
  };

  const handleLogout = async () => {
    try {
      const resp = await fetch('/api/dingtalk/logout', { method: 'POST' });
      const result = await resp.json();
      if (result.success) {
        localStorage.clear();
        window.location.href = '/';
      }
    } catch (err: any) {
      console.error('退出登录异常:', err?.message || err);
    }
  };

  // 项目表自动滚动：行数超过可视区域时启用（每行 3 秒）
  const projectAutoScroll = !projectsLoading && projects.length > 5;
  const rankingList = rankingData.length > 0 ? rankingData : mockData.rankings;

  const fetchHighRiskTasks = async () => {
    setHighRiskTasksLoading(true);
    try {
      console.log('📋 查询高风险任务列表...');
      const { data, error } = await supabase
        .from('tasks')
        .select('id, 任务名称, 所属项目, 责任人, 风险等级, "当前进度(%)", 状态')
        .in('风险等级', ['高风险', '极高风险']);
      if (error) throw error;
      const tasks: HighRiskTask[] = (data || []).map((t: any) => ({
        id: t.id,
        taskName: t['任务名称'] || '未知任务',
        project: t['所属项目'] || '',
        responsible: t['责任人'] || '',
        riskLevel: t['风险等级'] || '高风险',
        progress: parseFloat(t['当前进度(%)']) || 0,
        status: t['状态'] || '未开始',
      }));
      console.log(`✅ 高风险任务: ${tasks.length} 个`);
      setHighRiskTasks(tasks);
    } catch (err: any) {
      console.error('❌ 查询高风险任务失败:', err?.message || err);
      setHighRiskTasks([]);
    } finally {
      setHighRiskTasksLoading(false);
    }
  };

  const fetchHighRiskProjects = async () => {
    try {
      const resp = await fetch('/api/projects/high-risk');
      const result = await resp.json();
      if (result.success) {
        return result.data;
      }
      return [];
    } catch (err) {
      console.error('❌ 获取高风险项目失败:', err);
      return [];
    }
  };

  const handleRiskClick = async (type: 'task' | 'project', filter: 'high' | 'all') => {
    if (type === 'task') {
      console.log(`📋 点击任务: ${filter}`);
      if (filter === 'high') {
        await fetchHighRiskTasks();
        setHighRiskTaskDrawerOpen(true);
      } else {
        toast.info('全部任务列表功能开发中');
      }
      return;
    }

    // 收集高风险项目
    const highRiskProjectsList = projects.filter(p => {
      const ai = (p as any).aiAnalysisResult ?? (p as any).ai_analysis_result;
      if (!ai || typeof ai !== 'object') return false;
      const level = ai.riskLevel || '';
      return level === '高风险' || level === '极高风险';
    });

    if (filter === 'high') {
      // 情况1：有已分析的高风险项目
      if (highRiskProjectsList.length > 0) {
        setHighRiskProjectsData(highRiskProjectsList);
        setHighRiskDrawerOpen(true);
        triggerHighRiskAIAnalysis(highRiskProjectsList);
        return;
      }

      // 情况2：overallRisk 显示有高风险项目，但 projects 中尚未有分析结果（正在分析中）
      if (overallRisk?.highRiskProjects && overallRisk.highRiskProjects > 0) {
        setHighRiskProjectsData([]);
        setHighRiskAIAnalysis(null);
        setHighRiskAnalysisLoading(true);
        setHighRiskDrawerOpen(true);

        // 直接获取高风险项目列表
        const highRiskList = await fetchHighRiskProjects();
        if (highRiskList.length > 0) {
          setHighRiskProjectsData(highRiskList);
          // 如果有未分析的项目（缺少 ai_analysis_result 或 riskLevel），触发后台分析
          const unanalyzed = highRiskList.filter(p => !((p as any).aiAnalysisResult ?? (p as any).ai_analysis_result)?.riskLevel);
          if (unanalyzed.length > 0) {
            console.log(`📋 有 ${unanalyzed.length} 个高风险项目尚未分析，触发后台分析...`);
            for (const p of unanalyzed) {
              await new Promise(r => setTimeout(r, 500));
              fetch(`/api/ai/project-analysis/${p.id}`, { method: 'POST' }).catch(() => {});
            }
            // 延迟后重新获取
            await new Promise(r => setTimeout(r, 3000));
            const updatedList = await fetchHighRiskProjects();
            setHighRiskProjectsData(updatedList);
            await triggerHighRiskAIAnalysis(updatedList);
          } else {
            // 全部已分析，直接触发综合诊断
            await triggerHighRiskAIAnalysis(highRiskList);
          }
        } else {
          toast.info('暂无高风险项目');
          setHighRiskAnalysisLoading(false);
        }
        return;
      }

      // 情况3：无高风险项目
      toast.info('暂无高风险项目');
      return;
    } else {
      // 总项目数：查找第一个项目
      if (projects.length === 0) {
        toast.info('暂无项目数据');
        return;
      }
      setSelectedProject(projects[0]);
      setProjectDrawerOpen(true);
    }
  };

  const handleAlertClick = async (alert: RiskAlert) => {
    if (alert.type === 'task') {
      console.log(`📋 打开任务详情: ${alert.id}`);
      try {
        const resp = await fetch(`/api/tasks/${alert.id}`);
        const result = await resp.json();
        if (result.success && result.data) {
          setSelectedTaskForDrawer(result.data);
          setTaskDrawerOpen(true);
        } else {
          toast.error(result.error || '任务详情加载失败');
        }
      } catch {
        toast.error('任务详情加载失败，请稍后重试');
      }
    } else {
      console.log(`📋 打开项目详情: ${alert.id}`);
      // 通过 id 查找项目并打开详情抽屉
      const proj = projects.find(p => p.id === alert.id);
      if (proj) {
        setSelectedProject(proj);
        setProjectDrawerOpen(true);
      } else {
        toast.info('未在当前项目列表中找到该项目');
      }
    }
  };

  /** v20.8.1：底部跑马灯风险预警下钻；v20.8.2 增加无 entity 字段时的兜底响应 */
  const handleTickerEntityClick = async (item: TickerItem) => {
    const { entityType, entityId } = item;

    if (entityType === 'project' && entityId != null) {
      const cached = projects.find(p => p.id === entityId);
      if (cached) {
        setSelectedProject(cached);
        setProjectDrawerOpen(true);
        return;
      }

      try {
        const resp = await fetch(`/api/projects/${entityId}`);
        const result = await resp.json();
        if (result.success && result.data) {
          setSelectedProject(result.data);
          setProjectDrawerOpen(true);
        } else {
          toast.error(result.error || '项目详情加载失败');
        }
      } catch {
        toast.error('项目详情加载失败，请稍后重试');
      }
      return;
    }

    if (entityType === 'task' && entityId != null) {
      try {
        const resp = await fetch(`/api/tasks/${entityId}`);
        const result = await resp.json();
        if (result.success && result.data) {
          setSelectedTaskForDrawer(result.data);
          setTaskDrawerOpen(true);
        } else {
          toast.error(result.error || '任务详情加载失败');
        }
      } catch {
        toast.error('任务详情加载失败，请稍后重试');
      }
      return;
    }

    // 兜底：后端尚未部署 entityType 或命中 Mock 预警时，按项目名匹配；
    // 仍无法匹配也要给出 toast 反馈，避免“点击无反应”。
    const matchedProject = projects.find(
      (project) => project.projectName && item.text.includes(project.projectName)
    );
    if (matchedProject) {
      setSelectedProject(matchedProject);
      setProjectDrawerOpen(true);
      toast.info(`已定位到关联项目：${matchedProject.projectName}`);
      return;
    }

    toast.info(`${item.label || '实时风险预警'}：${item.text}`);
  };

  const handleTaskListTaskClick = (task: any) => {
    console.log(`📋 打开任务详情: ${task['任务名称']}`);
    setSelectedTaskForDrawer(task);
    setTaskDrawerOpen(true);
  };

  const handlePersonTaskClick = async (taskId: number) => {
    console.log(`📋 从个人效能面板跳转到任务详情: taskId=${taskId}`);
    setAiPanelOpen(false);
    try {
      const resp = await fetch(`/api/tasks/${taskId}`);
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 任务详情加载成功: ${result.data['任务名称']}`);
        setSelectedTaskForDrawer(result.data);
        setTaskDrawerOpen(true);
      } else {
        console.error(`⚠️ 任务详情加载失败: ${result.error}`);
      }
    } catch (err) {
      console.error('❌ 加载任务详情失败:', err);
    }
  };

  const triggerHighRiskAIAnalysis = async (highRiskProjects: Project[]) => {
    setHighRiskAnalysisLoading(true);
    setHighRiskAIAnalysis(null);
    try {
      const payload = highRiskProjects.map(p => {
        const ai = (p as any).aiAnalysisResult ?? (p as any).ai_analysis_result;
        return {
          id: p.id,
          name: p.projectName,
          contractNumber: p.contractNumber,
          riskLevel: ai?.riskLevel || '高风险',
          analysisSummary: ai?.analysisSummary || '',
          riskAlerts: ai?.riskAlerts || [],
        };
      });
      console.log(`📋 触发高风险项目综合诊断: ${payload.length} 个项目`);
      const resp = await fetch('/api/ai/high-risk-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projects: payload }),
      });
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 高风险项目综合诊断完成: ${result.data.summary?.slice(0, 50)}...`);
        setHighRiskAIAnalysis(result.data);
      } else {
        console.warn('⚠️ 高风险项目综合诊断失败:', result.error);
      }
    } catch (err: any) {
      console.error('❌ 高风险项目综合分析失败:', err?.message || err);
    } finally {
      setHighRiskAnalysisLoading(false);
    }
  };

  const formatDateTime = (date: Date) => {
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };

  const getRankingNumClass = (index: number) => {
    if (index === 0) return 'bg-gradient-to-br from-yellow-400 to-amber-600 text-white';
    if (index === 1) return 'bg-gradient-to-br from-slate-300 to-slate-500 text-white';
    if (index === 2) return 'bg-gradient-to-br from-amber-700 to-amber-900 text-white';
    return 'bg-blue-900/60 text-cyan-400';
  };

  // ============================================================
  // 会议管理（连线现场）处理函数
  // ============================================================

  // flv.js 播放器初始化/销毁（现场视频流模式）
  useEffect(() => {
    if (liveMode === 'stream' && !flvPlayerRef.current && videoRef.current) {
      console.log('📋 初始化 flv.js 播放器...');
      import('flv.js').then(flvjs => {
        if (flvjs.default.isSupported()) {
          console.log('✅ flv.js 已支持，创建播放器');
          const player = flvjs.default.createPlayer({
            type: 'flv',
            url: 'https://play.senyuzixun.com/live/site.flv?auth_key=1786065914-0-0-703a9996907763ab722bbe8fcf7a5a52',
            isLive: true,
            enableWorker: true,
            enableStashBuffer: true,
            stashInitialSize: 32,
            lazyLoad: true,
            lazyLoadMaxDuration: 0.5,
            deferLoadAfterSourceOpen: false,
            autoCleanupSourceBuffer: true,
          });
          player.attachMediaElement(videoRef.current!);
          player.load();
          player.play(); // 确保自动播放
          flvPlayerRef.current = player;
          setStreamStatus('loading');
          setIsPlaying(true); // 默认自动播放
          console.log('📋 flv.js 播放器开始加载...');
          player.on('statistics_info', () => {
            console.log('✅ 视频流数据到达');
            setStreamStatus('playing');
            // 仅在用户未手动暂停时才更新为播放状态
            if (!userPausedRef.current) {
              setIsPlaying(true);
            }
            // 延长超时时间至 10 秒，避免短时波动误判断流
            if (disconnectTimerRef.current) {
              clearTimeout(disconnectTimerRef.current);
            }
            disconnectTimerRef.current = setTimeout(() => {
              console.warn('⚠️ 10秒未收到流数据，判定为断流');
              setStreamStatus('disconnected');
              setIsPlaying(false);
              userPausedRef.current = false; // 断流后重置标志
              // 注意：不主动 pause()，只标记状态，让用户通过 UI 控制
            }, 10000);
          });
          player.on('error', () => {
            console.error('❌ flv.js 播放器错误');
            if (disconnectTimerRef.current) {
              clearTimeout(disconnectTimerRef.current);
              disconnectTimerRef.current = null;
            }
            setStreamStatus('disconnected');
            setIsPlaying(false);
            userPausedRef.current = false; // 错误后重置标志
            // 注意：不主动 pause()，只标记状态，让用户通过 UI 控制
          });
        } else {
          console.warn('⚠️ flv.js 不被当前浏览器支持');
        }
      }).catch(err => {
        console.error('❌ flv.js 动态导入失败:', err.message);
      });
    }

    return () => {
      if (disconnectTimerRef.current) {
        clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = null;
      }
      if (flvPlayerRef.current) {
        console.log('📋 销毁 flv.js 播放器');
        flvPlayerRef.current.pause();
        flvPlayerRef.current.destroy();
        flvPlayerRef.current = null;
        setStreamStatus('idle');
        setIsPlaying(false);
      }
    };
  }, [liveMode]);

  // 打开会议模态框
  const handleOpenMeetingModal = () => {
    setMeetingModalOpen(true);
    setMeetingInfo(null);
    setMeetingLoading(false);
    setStreamStatus('idle');
    setIsPlaying(false);
    userPausedRef.current = false;
    if (selectedProjectId) {
      const project = projects.find(p => p.id === selectedProjectId);
      setMeetingTitle(project ? `${project.projectName} - 现场连线` : '');
    } else {
      setMeetingTitle('');
    }
  };

  // 创建会议
  const handleCreateMeeting = async () => {
    if (!selectedProjectId) {
      toast.error('请选择项目');
      return;
    }
    if (!meetingTitle.trim()) {
      toast.error('请输入会议标题');
      return;
    }

    setMeetingLoading(true);
    console.log(`📋 创建视频会议: projectId=${selectedProjectId}, meetingTitle="${meetingTitle}", duration=${meetingDuration}`);
    try {
      const resp = await fetch('/api/meeting/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProjectId,
          meetingTitle: meetingTitle.trim(),
          duration: meetingDuration,
          inviteeUnionIds: [],
        }),
      });
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 会议创建成功: meetingId=${result.data.meetingId}`);
        setMeetingInfo(result.data);
        toast.success('会议创建成功');
        // 自动跳转入会链接
        if (result.data.joinUrl) {
          window.open(result.data.joinUrl, '_blank');
        }
        startMeetingPolling(result.data.meetingId);
      } else {
        console.error(`❌ 创建会议失败: ${result.error}`);
        toast.error(result.error || '创建会议失败');
      }
    } catch (err: any) {
      console.error(`❌ 创建会议失败: ${err.message}`);
      toast.error('创建会议失败，请稍后重试');
    } finally {
      setMeetingLoading(false);
    }
  };

  // 关闭会议
  const handleCloseMeeting = async () => {
    if (!meetingInfo?.meetingId) return;
    setMeetingLoading(true);
    console.log(`📋 关闭会议: meetingId=${meetingInfo.meetingId}`);
    try {
      const resp = await fetch(`/api/meeting/close/${meetingInfo.meetingId}`, { method: 'POST' });
      const result = await resp.json();
      if (result.success) {
        console.log(`✅ 会议已关闭: meetingId=${meetingInfo.meetingId}`);
        setMeetingInfo(prev => prev ? { ...prev, status: 'closed' } : null);
        toast.success('会议已关闭');
        // 清除定时器
        if (meetingStatusTimer) {
          clearInterval(meetingStatusTimer);
          setMeetingStatusTimer(null);
        }
      } else {
        console.error(`❌ 关闭会议失败: ${result.error}`);
        toast.error(result.error || '关闭会议失败');
      }
    } catch (err: any) {
      console.error(`❌ 关闭会议失败: ${err.message}`);
      toast.error('关闭会议失败，请稍后重试');
    } finally {
      setMeetingLoading(false);
    }
  };

  // 启动会议状态轮询（每 10 秒）
  const startMeetingPolling = (meetingId: string) => {
    // 清除旧定时器
    if (meetingStatusTimer) {
      clearInterval(meetingStatusTimer);
    }
    console.log(`📋 启动会议状态轮询: meetingId=${meetingId}, 间隔=10s`);
    const timer = setInterval(async () => {
      try {
        const resp = await fetch(`/api/meeting/status/${meetingId}`);
        const result = await resp.json();
        if (result.success) {
          console.log(`📋 会议状态轮询: meetingId=${meetingId}, status=${result.data.status}, participants=${result.data.participantCount}`);
          setMeetingInfo(prev => {
            if (!prev) return result.data;
            return { ...prev, ...result.data };
          });
          // 如果会议已关闭，停止轮询
          if (result.data.status === 'closed') {
            console.log(`📋 会议已关闭，停止轮询: meetingId=${meetingId}`);
            if (meetingStatusTimer) {
              clearInterval(meetingStatusTimer);
              setMeetingStatusTimer(null);
            }
          }
        }
      } catch (err: any) {
        console.warn(`⚠️ 会议状态轮询失败: ${err.message}`);
      }
    }, 10000);
    setMeetingStatusTimer(timer);
  };

  // 组件卸载时清理定时器
  useEffect(() => {
    return () => {
      if (meetingStatusTimer) {
        console.log('📋 组件卸载，清理会议状态轮询定时器');
        clearInterval(meetingStatusTimer);
      }
    };
  }, [meetingStatusTimer]);

  return (
    <div
      className={
        isKioskMode
          ? 'screen-surface fixed inset-0 z-[100] h-screen w-full max-w-full overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 text-slate-200 flex flex-col'
          : 'screen-surface h-screen w-full max-w-full overflow-hidden bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 text-slate-200 flex flex-col'
      }
    >
      <DashboardHeader
        isKioskMode={isKioskMode}
        mode={centerMode}
        onModeChange={setCenterMode}
        timeText={formatDateTime(currentTime)}
        employeeCount={employeeCount}
        userName={user?.name}
        onEnterKiosk={enterKiosk}
        onExitKiosk={exitKiosk}
        onOpenOverview={() => setOverviewModalOpen(true)}
        onLogout={handleLogout}
      />

      {isMobileDashboard ? (
        /* v20.9.0：移动端总裁极简看板（无地图 / 雷达 / 跑马灯） */
        <MobileDashboard
          monthlyNewTasks={monthlyNewTasks}
          ongoingProjects={Number(kpis.find((kpi) => kpi.key === 'ongoing')?.value) || 0}
          ceoMetrics={ceoMetrics}
          workloadData={workloadData}
          riskAlerts={riskAlerts}
          projects={projects}
          overallRisk={overallRisk}
          onRiskClick={handleAlertClick}
          onProjectClick={(project) => handleViewProjectDetail(project as Project)}
        />
      ) : (
        <DashboardCommandLayout
          mode={centerMode}
          kpis={kpis}
          ceoMetrics={ceoMetrics}
          projects={projects}
          projectsLoading={projectsLoading}
          projectsError={projectsError}
          projectPagination={projectPagination}
          analysisWarnings={analysisWarnings}
          analysisWarningProjectCount={analysisWarningProjectCount}
          riskAlerts={riskAlerts}
          overallRisk={overallRisk}
          onProjectClick={(project) => handleViewProjectDetail(project as Project)}
          onRefreshProjects={handleRefreshProjects}
          onProjectPageChange={handleProjectPageChange}
          onAlertClick={handleAlertClick}
          onRiskClick={handleRiskClick}
          onOpenMeeting={handleOpenMeetingModal}
          onTaskClick={handleTaskListTaskClick}
          onTickerEntityClick={handleTickerEntityClick}
        />
      )}

      {/* ============================================================ */}
      {/* AI Diagnostic Panel Overlay */}
      {/* ============================================================ */}
      {aiPanelOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 transition-opacity duration-300"
          onClick={() => {
            setAiPanelOpen(false);
            if (wasAiTriggered.current) {
              setChatOpen(true);
              wasAiTriggered.current = false;
            }
          }}
        />
      )}

      {/* AI Diagnostic Panel */}
      <div
        className={`fixed top-0 right-0 w-[600px] max-w-[100vw] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-cyan-400 z-50 transition-all duration-500 ease-out overflow-y-auto shadow-2xl shadow-blue-900/50 ${
          aiPanelOpen ? 'right-0' : 'right-[-600px]'
        }`}
      >
        <div className="flex justify-between items-center p-6 border-b border-cyan-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
          <h2 className="text-2xl font-bold bg-gradient-to-r from-cyan-400 to-blue-700 bg-clip-text text-transparent">
            AI 深度诊断面板
          </h2>
          <button
            onClick={() => {
              setAiPanelOpen(false);
              if (wasAiTriggered.current) {
                setChatOpen(true);
                wasAiTriggered.current = false;
              }
            }}
            className="w-10 h-10 rounded-full border-2 border-cyan-400/50 text-cyan-400 hover:bg-cyan-500/20 hover:border-cyan-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center"
          >
            <X size={22} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <AIAnalysisContent target={selectedTarget} workloadData={workloadData} onTaskClick={handlePersonTaskClick} organization={rankingOrganization} />
        </div>
      </div>

      {/* ============================================================ */}
      {/* 任务 A：简化版项目详情抽屉 */}
      {/* ============================================================ */}
      <ProjectDetailDrawerSimple
        open={projectDrawerOpen}
        project={selectedProject}
        onClose={() => {
          setProjectDrawerOpen(false);
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
      />

      {/* ============================================================ */}
      {/* 任务详情抽屉（任务总表 + 个人效能面板共用） */}
      {/* ============================================================ */}
      <TaskDetailDrawer
        open={taskDrawerOpen}
        onClose={() => {
          setTaskDrawerOpen(false);
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
        task={selectedTaskForDrawer}
      />

      {/* ============================================================ */}
      {/* 高风险项目诊断抽屉 */}
      {/* ============================================================ */}
      {highRiskDrawerOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={() => setHighRiskDrawerOpen(false)} />

          {/* Drawer */}
          <div className="fixed top-0 right-0 w-[600px] max-w-[90vw] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-red-500 z-50 shadow-2xl shadow-red-900/50 overflow-y-auto">
            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-red-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-red-400">
                  高风险项目诊断报告
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  共 {highRiskProjectsData.length} 个高风险项目
                </p>
              </div>
              <button onClick={() => setHighRiskDrawerOpen(false)}
                className="w-10 h-10 rounded-full border-2 border-red-500/50 text-red-400 hover:bg-red-500/20 hover:border-red-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center shrink-0 ml-4">
                <X size={22} />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 space-y-4">
              {/* 项目列表 */}
              <h3 className="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2">
                <span className="w-1 h-4 bg-red-500 rounded-sm"></span>
                高风险项目列表
              </h3>
              {highRiskProjectsData.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <Loader2 className="size-8 text-cyan-400 animate-spin mb-3" />
                  <p className="text-slate-400 text-sm">AI 分析正在生成中，请稍后刷新</p>
                  <p className="text-slate-500 text-xs mt-1">
                    系统正在后台分析 {overallRisk?.highRiskProjects ?? 0} 个高风险项目
                  </p>
                </div>
              ) : (
                highRiskProjectsData.map((proj) => {
                const ai = (proj as any).aiAnalysisResult ?? (proj as any).ai_analysis_result;
                const riskAlerts = ai?.riskAlerts && Array.isArray(ai.riskAlerts) ? ai.riskAlerts : [];
                return (
                  <div
                    key={proj.id}
                    onClick={() => {
                      console.log(`📋 从高风险诊断跳转到项目详情: ${proj.projectName}`);
                      // 先关闭高风险诊断抽屉
                      setHighRiskDrawerOpen(false);
                      // 再打开项目详情抽屉
                      setSelectedProject(proj);
                      setProjectDrawerOpen(true);
                    }}
                    className="bg-slate-800/40 border border-red-900/30 rounded-xl p-4 cursor-pointer hover:bg-red-900/10 hover:border-red-500/40 transition-all duration-300"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-cyan-400 font-semibold text-sm truncate flex-1 mr-2">
                        {proj.projectName || '未知项目'}
                      </h4>
                      <span className={`px-2 py-0.5 rounded text-xs border ${getRiskColor(ai?.riskLevel || '高风险')}`}>
                        {ai?.riskLevel || '高风险'}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500 mb-2">
                      <span>合同编号: {proj.contractNumber || '-'}</span>
                      <span>负责人: {proj.projectLeader || '-'}</span>
                    </div>
                    {ai?.analysisSummary && (
                      <div className="mb-2">
                        <span className="text-red-400 text-xs">高风险理由：</span>
                        <p className="text-slate-400 text-xs mt-0.5 line-clamp-2">{ai.analysisSummary}</p>
                      </div>
                    )}
                    {riskAlerts.length > 0 && (
                      <div>
                        <span className="text-amber-400 text-xs">主要预警：</span>
                        <ul className="mt-1 space-y-0.5">
                          {riskAlerts.slice(0, 2).map((alert: string, i: number) => (
                            <li key={i} className="text-amber-300/80 text-xs flex items-start gap-1">
                              <span className="text-amber-400 mt-0.5 shrink-0">⚠️</span>
                              <span className="line-clamp-1">{alert}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })
              )}

              {/* AI 综合分析区域 */}
              <div className="border-t border-slate-700/50 pt-4">
                <h3 className="text-sm font-semibold text-cyan-300 mb-3 flex items-center gap-2">
                  <span className="w-1 h-4 bg-cyan-500 rounded-sm"></span>
                  AI 综合诊断
                </h3>
                {highRiskAnalysisLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="size-8 text-cyan-400 animate-spin" />
                    <span className="ml-3 text-slate-400 text-sm">AI 正在分析高风险项目...</span>
                  </div>
                ) : highRiskAIAnalysis ? (
                  <div className="space-y-4">
                    {highRiskAIAnalysis.summary && (
                      <div className="bg-gradient-to-br from-red-900/30 to-red-800/20 border-l-4 border-red-400 rounded-r-xl p-5">
                        <p className="text-slate-200 text-sm leading-relaxed">💡 {highRiskAIAnalysis.summary}</p>
                      </div>
                    )}
                    {highRiskAIAnalysis.keyFindings && highRiskAIAnalysis.keyFindings.length > 0 && (
                      <div className="bg-slate-800/40 border border-blue-900/30 rounded-xl p-5">
                        <h4 className="text-cyan-400 text-sm font-semibold mb-3">关键发现</h4>
                        <ul className="space-y-2">
                          {highRiskAIAnalysis.keyFindings.map((f, i) => (
                            <li key={i} className="text-slate-300 text-sm flex items-start gap-2">
                              <span className="text-cyan-400 mt-0.5">🔍</span> {f}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {highRiskAIAnalysis.suggestions && highRiskAIAnalysis.suggestions.length > 0 && (
                      <div className="bg-slate-800/40 border border-green-900/30 rounded-xl p-5">
                        <h4 className="text-emerald-400 text-sm font-semibold mb-3">处理建议</h4>
                        <ul className="space-y-2">
                          {highRiskAIAnalysis.suggestions.map((s, i) => (
                            <li key={i} className="text-slate-300 text-sm flex items-start gap-2">
                              <span className="text-emerald-400 mt-0.5">💡</span> {s}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-8 text-slate-500 text-sm">
                    AI 诊断尚未开始，请稍候...
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 高风险任务列表抽屉 */}
      {/* ============================================================ */}
      {highRiskTaskDrawerOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40" onClick={() => setHighRiskTaskDrawerOpen(false)} />

          {/* Drawer */}
          <div className="fixed top-0 right-0 w-[600px] max-w-[90vw] h-full bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-l-2 border-red-500 z-50 shadow-2xl shadow-red-900/50 overflow-y-auto">
            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-red-500/30 bg-slate-800/50 sticky top-0 backdrop-blur-md z-10">
              <div className="flex-1 min-w-0">
                <h2 className="text-xl font-bold text-red-400">
                  高风险任务列表
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  共 {highRiskTasks.length} 个高风险任务
                </p>
              </div>
              <button onClick={() => setHighRiskTaskDrawerOpen(false)}
                className="w-10 h-10 rounded-full border-2 border-red-500/50 text-red-400 hover:bg-red-500/20 hover:border-red-300 transition-all duration-300 hover:rotate-90 flex items-center justify-center shrink-0 ml-4">
                <X size={22} />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 space-y-4">
              {highRiskTasksLoading ? (
                <div className="flex items-center justify-center py-20">
                  <Loader2 className="size-8 text-cyan-400 animate-spin" />
                  <span className="ml-3 text-slate-400 text-sm">加载高风险任务...</span>
                </div>
              ) : highRiskTasks.length === 0 ? (
                <div className="text-center py-20">
                  <Bot className="size-12 mx-auto mb-3 text-slate-600" />
                  <p className="text-slate-400 text-sm">暂无高风险任务</p>
                </div>
              ) : (
                highRiskTasks.map((task) => (
                  <div
                    key={task.id}
                    className="bg-slate-800/40 border border-red-900/30 rounded-xl p-4 hover:bg-red-900/10 hover:border-red-500/40 transition-all duration-300"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-cyan-400 font-semibold text-sm truncate flex-1 mr-2">
                        {task.taskName}
                      </h4>
                      <span className={`px-2 py-0.5 rounded text-xs border ${getRiskColor(task.riskLevel)}`}>
                        {task.riskLevel}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500 mb-2">
                      <span>所属项目: {task.project || '-'}</span>
                      <span>负责人: {task.responsible || '-'}</span>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500">
                      <span className={`px-2 py-0.5 rounded border ${getStatusColor(task.status)}`}>
                        {task.status}
                      </span>
                      <span>当前进度: {task.progress}%</span>
                    </div>
                    <div className="w-full bg-slate-600/50 rounded-full h-1.5 mt-2">
                      <div
                        className="bg-gradient-to-r from-red-500 to-red-400 h-1.5 rounded-full transition-all"
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 连线现场 — 会议模态框 */}
      {/* ============================================================ */}
      {meetingModalOpen && (
        <>
          {/* Overlay */}
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50" onClick={() => {
            setMeetingModalOpen(false);
            // 关闭模态框时清除轮询和暂停视频流
            if (meetingStatusTimer) {
              clearInterval(meetingStatusTimer);
              setMeetingStatusTimer(null);
            }
            if (disconnectTimerRef.current) {
              clearTimeout(disconnectTimerRef.current);
              disconnectTimerRef.current = null;
            }
            userPausedRef.current = false;
            if (flvPlayerRef.current) {
              flvPlayerRef.current.pause();
              setIsPlaying(false);
              setStreamStatus('idle');
            }
          }} />

          {/* Modal */}
          <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] max-w-[90vw] bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border-2 border-red-500/40 rounded-2xl z-50 shadow-2xl shadow-red-900/30">
            {/* Header */}
            <div className="flex justify-between items-center p-5 border-b border-red-500/30 bg-slate-800/50 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <Video size={20} className="text-red-400" />
                <h2 className="text-lg font-bold text-red-400">连线现场</h2>
              </div>
              <button
                onClick={() => {
                  setMeetingModalOpen(false);
                  if (meetingStatusTimer) {
                    clearInterval(meetingStatusTimer);
                    setMeetingStatusTimer(null);
                  }
                  if (disconnectTimerRef.current) {
                    clearTimeout(disconnectTimerRef.current);
                    disconnectTimerRef.current = null;
                  }
                  userPausedRef.current = false;
                  if (flvPlayerRef.current) {
                    flvPlayerRef.current.pause();
                    setIsPlaying(false);
                    setStreamStatus('idle');
                  }
                }}
                className="w-8 h-8 rounded-full border border-red-400/50 text-red-400 hover:bg-red-500/20 hover:border-red-300 transition-all duration-300 flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* 模式切换 Tab */}
              <div className="flex gap-2 mb-4 border-b border-slate-700/50">
                <button
                  onClick={() => setLiveMode('meeting')}
                  className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 ${
                    liveMode === 'meeting'
                      ? 'border-red-500 text-red-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  📹 钉钉视频会议
                </button>
                <button
                  onClick={() => setLiveMode('stream')}
                  className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 ${
                    liveMode === 'stream'
                      ? 'border-red-500 text-red-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  📡 现场视频流
                </button>
              </div>

              {/* 钉钉视频会议模式 */}
              {liveMode === 'meeting' && (
                <>
              {/* 未创建会议时显示表单 */}
              {!meetingInfo && (
                <>
                  {/* 项目下拉选择 */}
                  <div>
                    <label className="block text-slate-400 text-sm mb-1.5">选择项目</label>
                    <select
                      value={selectedProjectId ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedProjectId(val ? parseInt(val) : null);
                        const project = projects.find(p => p.id === parseInt(val));
                        setMeetingTitle(project ? `${project.projectName} - 现场连线` : '');
                      }}
                      className="w-full bg-slate-700/80 border border-slate-600 rounded-lg px-3 py-2.5 text-slate-200 text-sm focus:outline-none focus:border-red-500/50 transition-colors"
                    >
                      <option value="">-- 请选择项目 --</option>
                      {projects.map(p => (
                        <option key={p.id} value={p.id}>{p.projectName || `项目 #${p.id}`}</option>
                      ))}
                    </select>
                  </div>

                  {/* 会议标题输入 */}
                  <div>
                    <label className="block text-slate-400 text-sm mb-1.5">会议标题</label>
                    <input
                      type="text"
                      value={meetingTitle}
                      onChange={(e) => setMeetingTitle(e.target.value)}
                      placeholder="请输入会议标题"
                      className="w-full bg-slate-700/80 border border-slate-600 rounded-lg px-3 py-2.5 text-slate-200 text-sm focus:outline-none focus:border-red-500/50 transition-colors"
                    />
                  </div>

                  {/* 会议时长选择 */}
                  <div>
                    <label className="block text-slate-400 text-sm mb-1.5">会议时长</label>
                    <div className="grid grid-cols-4 gap-2">
                      {[30, 60, 90, 120].map(d => (
                        <button
                          key={d}
                          onClick={() => setMeetingDuration(d)}
                          className={`px-3 py-2 rounded-lg text-sm font-medium transition-all duration-300 border ${
                            meetingDuration === d
                              ? 'bg-red-500/20 border-red-400/50 text-red-400'
                              : 'bg-slate-700/50 border-slate-600 text-slate-400 hover:border-slate-500'
                          }`}
                        >
                          {d} 分钟
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 创建按钮 */}
                  <button
                    onClick={handleCreateMeeting}
                    disabled={meetingLoading}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-gradient-to-r from-red-600 to-red-500 text-white font-semibold text-sm hover:from-red-500 hover:to-red-400 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-red-500/30"
                  >
                    {meetingLoading ? (
                      <Loader2 size={18} className="animate-spin" />
                    ) : (
                      <Video size={18} />
                    )}
                    {meetingLoading ? '创建中...' : '创建并连线'}
                  </button>
                </>
              )}

              {/* 创建成功后显示会议信息 */}
              {meetingInfo && (
                <div className="space-y-4">
                  {/* 会议状态卡片 */}
                  <div className="bg-slate-800/60 border border-red-500/30 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 text-sm">会议状态</span>
                      <span className={`px-2 py-0.5 rounded text-xs font-medium border ${
                        meetingInfo.status === 'active'
                          ? 'bg-emerald-900/20 border-emerald-500/30 text-emerald-400'
                          : 'bg-slate-700/50 border-slate-500/30 text-slate-400'
                      }`}>
                        {meetingInfo.status === 'active' ? '进行中' : '已关闭'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 text-sm">会议 ID</span>
                      <span className="text-slate-200 text-sm font-mono">{meetingInfo.meetingId}</span>
                    </div>

                    {meetingInfo.meetingCode && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 text-sm">会议号</span>
                        <span className="text-slate-200 text-sm font-mono">{meetingInfo.meetingCode}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 text-sm">参会人数</span>
                      <span className="text-slate-200 text-sm flex items-center gap-1">
                        <Users size={14} className="text-cyan-400" />
                        {meetingInfo.participantCount ?? 0}
                      </span>
                    </div>

                    {meetingInfo.joinUrl && (
                      <div className="pt-2 border-t border-slate-700/50">
                        <span className="text-slate-400 text-sm block mb-1.5">入会链接</span>
                        <div className="bg-slate-900/80 rounded-lg p-2 break-all text-xs text-cyan-400 font-mono border border-slate-700/50">
                          {meetingInfo.joinUrl}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 复制入会链接按钮 */}
                  {meetingInfo.joinUrl && meetingInfo.status === 'active' && (
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(meetingInfo.joinUrl!);
                        toast.success('入会链接已复制，请通过钉钉发送给现场人员');
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium transition-colors"
                    >
                      📋 复制入会链接
                    </button>
                  )}

                  {/* 操作按钮 */}
                  <div className="flex gap-3">
                    {meetingInfo.joinUrl && meetingInfo.status === 'active' && (
                      <a
                        href={meetingInfo.joinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 text-white font-semibold text-sm hover:from-cyan-500 hover:to-blue-500 transition-all duration-300 shadow-lg shadow-blue-500/30"
                      >
                        <Phone size={16} />
                        加入会议
                      </a>
                    )}
                    {meetingInfo.status === 'active' && (
                      <button
                        onClick={() => {
                          setMeetingModalOpen(false);
                          setMeetingInfo(null);
                          if (meetingStatusTimer) {
                            clearInterval(meetingStatusTimer);
                            setMeetingStatusTimer(null);
                          }
                          if (disconnectTimerRef.current) {
                            clearTimeout(disconnectTimerRef.current);
                            disconnectTimerRef.current = null;
                          }
                          userPausedRef.current = false;
                          if (flvPlayerRef.current) {
                            flvPlayerRef.current.pause();
                            setIsPlaying(false);
                            setStreamStatus('idle');
                          }
                        }}
                        className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-gradient-to-r from-red-600 to-red-500 text-white font-semibold text-sm hover:from-red-500 hover:to-red-400 transition-all duration-300 shadow-lg shadow-red-500/30"
                      >
                        <X size={16} />
                        结束会议
                      </button>
                    )}
                  </div>
                </div>
              )}
                </>
              )}

              {/* 现场视频流模式 */}
              {liveMode === 'stream' && (
                <div className="space-y-3">
                  {/* 播放器 */}
                  <div className="relative bg-black rounded-lg overflow-hidden aspect-video">
                    <video
                      ref={videoRef}
                      className="w-full h-full"
                      playsInline
                      muted={isMuted}
                    />
                    {/* 状态覆盖层 */}
                    {streamStatus === 'loading' && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                        <Loader2 className="size-10 text-cyan-400 animate-spin" />
                        <span className="ml-3 text-slate-300">加载直播流...</span>
                      </div>
                    )}
                    {streamStatus === 'disconnected' && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                        <div className="text-center">
                          <div className="text-red-400 text-4xl mb-2">📡</div>
                          <p className="text-slate-300">现场信号已断开</p>
                          <p className="text-slate-500 text-xs mt-1">请确认现场推流是否正常</p>
                          <button
                            onClick={() => {
                              if (flvPlayerRef.current) {
                                console.log('📋 手动重连视频流...');
                                flvPlayerRef.current.load();
                                setStreamStatus('loading');
                                setIsPlaying(true);
                              }
                            }}
                            className="mt-3 px-4 py-1.5 rounded-lg bg-cyan-600 text-white text-sm hover:bg-cyan-500 transition-colors"
                          >
                            🔄 重新连接
                          </button>
                        </div>
                      </div>
                    )}
                    {streamStatus === 'idle' && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                        <div className="text-center">
                          <div className="text-slate-500 text-4xl mb-2">📺</div>
                          <p className="text-slate-400">等待直播流</p>
                          <p className="text-slate-500 text-xs mt-1">请现场人员启动推流</p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 控制栏 */}
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => {
                        if (flvPlayerRef.current) {
                          // 无论播放/暂停，先清除断流计时器，避免覆盖用户操作
                          if (disconnectTimerRef.current) {
                            clearTimeout(disconnectTimerRef.current);
                            disconnectTimerRef.current = null;
                          }
                          if (isPlaying) {
                            flvPlayerRef.current.pause();
                            userPausedRef.current = true;
                          } else {
                            flvPlayerRef.current.play();
                            userPausedRef.current = false;
                          }
                          setIsPlaying(!isPlaying);
                        }
                      }}
                      className="px-4 py-1.5 rounded-lg bg-slate-700 text-slate-200 text-sm hover:bg-slate-600 transition-colors"
                    >
                      {isPlaying ? '⏸ 暂停' : '▶ 播放'}
                    </button>
                    <button
                      onClick={() => setIsMuted(!isMuted)}
                      className="px-4 py-1.5 rounded-lg bg-slate-700 text-slate-200 text-sm hover:bg-slate-600 transition-colors"
                    >
                      {isMuted ? '🔇 取消静音' : '🔊 静音'}
                    </button>
                    <button
                      onClick={() => {
                        if (videoRef.current) {
                          if (document.fullscreenElement) {
                            document.exitFullscreen();
                          } else {
                            videoRef.current.requestFullscreen();
                          }
                        }
                      }}
                      className="px-4 py-1.5 rounded-lg bg-slate-700 text-slate-200 text-sm hover:bg-slate-600 transition-colors"
                    >
                      ⛶ 全屏
                    </button>
                    <span className="text-xs text-slate-500 ml-auto">
                      状态: {streamStatus === 'playing' ? '🟢 播放中' : streamStatus === 'loading' ? '🟡 加载中' : streamStatus === 'disconnected' ? '🔴 已断开' : '⚪ 待连接'}
                    </span>
                  </div>

                  {/* 推流提示 */}
                  <div className="bg-slate-700/30 border border-slate-600/30 rounded-lg p-3">
                    <p className="text-xs text-slate-400">
                      📋 如需切换现场画面，请现场人员使用 Larix Broadcaster 或钉钉三方推流功能，
                      推流地址：<span className="text-cyan-400 font-mono">rtmp://push.senyuzixun.com/live/site?auth_key=1785913086-0-0-6e2068f233e268cf3fcb7a625477af22</span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ============================================================ */}
      {/* 经营总看板弹窗 */}
      {/* ============================================================ */}
      <OverviewModalComponent
        open={overviewModalOpen}
        onClose={() => {
          console.log('📋 关闭经营总看板');
          setOverviewModalOpen(false);
          if (wasAiTriggered.current) {
            setChatOpen(true);
            wasAiTriggered.current = false;
          }
        }}
      />

      {/* ============================================================ */}
      {/* AI 智能问答助手 —— 悬浮球 + 聊天面板 */}
      {/* ============================================================ */}

      {/* Floating Ball（Kiosk 投屏模式下隐藏，避免遮挡大屏） */}
      {!isKioskMode && (
      <button
        onClick={() => setChatOpen(true)}
        className={`fixed bottom-8 right-8 z-[9999] w-14 h-14 rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 shadow-lg shadow-blue-500/40 flex items-center justify-center transition-all duration-300 hover:scale-110 hover:shadow-blue-500/60 group ${
          chatOpen ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        title="AI 智能助手"
      >
        <span className="absolute inset-0 rounded-full bg-cyan-400/30 animate-ping [animation-duration:3s]" />
        <Bot className="size-7 text-white relative z-10" />
        <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-slate-900 animate-pulse" />
      </button>
      )}

      {/* Chat Panel */}
      {chatOpen && (
        <>
          {/* Overlay */}
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40"
            onClick={() => setChatOpen(false)}
          />

          {/* Panel */}
          <div className="fixed bottom-24 right-8 w-[420px] max-w-[90vw] h-[600px] max-h-[70vh] bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border border-cyan-500/30 rounded-2xl z-50 shadow-2xl shadow-blue-900/50 flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-cyan-500/30 bg-slate-800/50 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center">
                  <Bot className="size-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-cyan-400 leading-tight">
                    🤖 森宇专属智能助手
                  </h3>
                  <p className="text-[10px] text-slate-500">Powered by 通义千问</p>
                </div>
              </div>
              <button
                onClick={() => setChatOpen(false)}
                className="w-7 h-7 rounded-full border border-slate-600/50 text-slate-500 hover:text-cyan-400 hover:border-cyan-400/50 transition-all duration-200 flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent">
              {chatMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
                  <Bot className="size-10 text-slate-600 mb-2" />
                  <p className="text-slate-500 text-sm">我是你的专属智能助手</p>
                  <p className="text-slate-600 text-xs mt-1">可以问我关于公司、项目或系统的问题</p>
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'ai' && (
                      <div className="w-7 h-7 rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center shrink-0 mr-2 mt-1">
                        <Bot className="size-3.5 text-white" />
                      </div>
                    )}
                    <div
                      className={`max-w-[80%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        msg.role === 'user'
                          ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white rounded-br-md'
                          : 'bg-slate-700/60 text-slate-200 rounded-bl-md border border-slate-600/30'
                      }`}
                    >
                      {msg.content}
                    </div>
                    {msg.role === 'user' && (
                      <div className="w-7 h-7 rounded-full bg-slate-600 flex items-center justify-center shrink-0 ml-2 mt-1">
                        <Users className="size-3.5 text-slate-300" />
                      </div>
                    )}
                  </div>
                ))
              )}
              {chatLoading && (
                <div className="flex items-center gap-2 text-slate-400 text-xs pl-9 animate-pulse">
                  <Loader2 className="size-3 animate-spin" />
                  <span>{loadingText}</span>
                </div>
              )}
              <div ref={chatMessagesEndRef} />
            </div>

            {/* 免责声明 */}
            <div className="text-[10px] text-slate-500 text-center pb-2">
              本回答基于系统检索生成，以现行规范原文与公司正式制度为准，关键决策须人工复核。
            </div>

            {/* Input */}
            <div className="px-4 py-3 border-t border-slate-700/50 bg-slate-800/60 shrink-0">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendChat();
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (historyIndex < chatHistory.length - 1) {
                        const nextIdx = historyIndex + 1;
                        setHistoryIndex(nextIdx);
                        setChatInput(chatHistory[nextIdx]);
                      }
                      return;
                    }
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      if (historyIndex > 0) {
                        const nextIdx = historyIndex - 1;
                        setHistoryIndex(nextIdx);
                        setChatInput(chatHistory[nextIdx]);
                      } else if (historyIndex === 0) {
                        setHistoryIndex(-1);
                        setChatInput('');
                      }
                      return;
                    }
                  }}
                  placeholder="输入你的问题..."
                  disabled={chatLoading}
                  className="flex-1 px-3.5 py-2 bg-slate-700/50 border border-slate-600/50 rounded-xl text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 transition-all disabled:opacity-50"
                />
                <button
                  onClick={handleSendChat}
                  disabled={!chatInput.trim() || chatLoading}
                  className="w-9 h-9 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 text-white flex items-center justify-center shrink-0 hover:from-cyan-500 hover:to-blue-500 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {chatLoading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    <div className="text-[10px] text-slate-600 text-center py-2">森宇集团 · 项目指挥大屏 · System v20.31.1</div>
    </div>
  );
}

// ============================================================
// Person Analysis Component (real API data)
// ============================================================
function PersonAnalysis({ target, onTaskClick, organization }: { target: string; onTaskClick?: (taskId: number) => void; organization?: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    stats: { totalTasks: number; completedTasks: number; avgProgress: number; categoryDistribution: Record<string, number>; delayedTasks: number; onTimeDeliveryRate: number };
    aiAnalysis: { summary: string; strengths: string[]; weaknesses: string[]; suggestions: string[] };
    tasks: { id: number; taskName: string; project: string; progress: number; status: string; riskLevel: string }[];
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const org = organization || '森宇';
    console.log(`📋 用户效能分析: userName=${target}, organization=${org}`);
    fetch('/api/ai/user-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName: target, organization: org })
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          console.log(`✅ 用户效能分析成功: ${target}`);
          setData(result.data);
        } else {
          console.error(`❌ 用户效能分析失败: ${result.error}`);
          setError(result.error || '分析失败');
        }
      })
      .catch(err => {
        console.error(`❌ 用户效能分析网络错误: ${err.message}`);
        setError(err.message || '网络错误');
      })
      .finally(() => setLoading(false));
  }, [target, organization]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析效能数据...</div>
        <div className="text-slate-500 text-sm">正在为 {target} 生成分析报告</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
        <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
        <div className="text-slate-400 text-sm">{error}</div>
      </div>
    );
  }

  if (!data) return null;

  const { stats, aiAnalysis, tasks } = data;

  return (
    <>
      {/* 统计卡片 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> {target} - 效能统计
        </h3>
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.totalTasks}</div>
            <div className="text-xs text-slate-400 mt-1">总任务数</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-emerald-400">{stats.completedTasks}</div>
            <div className="text-xs text-slate-400 mt-1">已完成</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.avgProgress}%</div>
            <div className="text-xs text-slate-400 mt-1">平均进度</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-emerald-400">{stats.onTimeDeliveryRate}%</div>
            <div className="text-xs text-slate-400 mt-1">准时交付率</div>
          </div>
        </div>
      </div>

      {/* 任务列表 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 任务列表
        </h3>
        {tasks && tasks.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-600/50 text-slate-400 text-xs">
                  <th className="py-2 px-3 font-medium">任务名称</th>
                  <th className="py-2 px-3 font-medium">所属项目</th>
                  <th className="py-2 px-3 font-medium">当前进度</th>
                  <th className="py-2 px-3 font-medium">状态</th>
                  <th className="py-2 px-3 font-medium">风险等级</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr
                    key={task.id}
                    className="border-b border-slate-700/30 hover:bg-slate-700/30 cursor-pointer transition-colors"
                    onClick={() => onTaskClick?.(task.id)}
                  >
                    <td className="py-2 px-3 text-cyan-300 font-medium max-w-[200px] truncate">
                      {task.taskName}
                    </td>
                    <td className="py-2 px-3 text-slate-300">{task.project || '-'}</td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-300 text-xs">{task.progress}%</span>
                        <div className="w-16 bg-slate-600/50 rounded-full h-1.5">
                          <div
                            className="bg-gradient-to-r from-cyan-500 to-cyan-400 h-1.5 rounded-full"
                            style={{ width: `${Math.min(task.progress, 100)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded text-xs border ${getStatusColor(task.status)}`}>
                        {task.status}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded text-xs border ${getRiskColor(task.riskLevel)}`}>
                        {task.riskLevel || '-'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="bg-slate-700/30 border border-slate-600/30 rounded-xl p-8 text-center">
            <p className="text-slate-400 text-sm">该用户暂无任务</p>
          </div>
        )}
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* 优势分析 */}
      {aiAnalysis.strengths.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-emerald-400 mb-4 flex items-center gap-2">
            <span className="text-emerald-500">◆</span> 优势分析
          </h3>
          <div className="bg-emerald-900/20 border border-emerald-500/30 rounded-xl p-5">
            <ul className="space-y-2">
              {aiAnalysis.strengths.map((s, i) => (
                <li key={i} className="text-sm text-emerald-300 flex items-start gap-2">
                  <span className="text-emerald-400 mt-0.5">✅</span> {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 待改进 */}
      {aiAnalysis.weaknesses.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-amber-400 mb-4 flex items-center gap-2">
            <span className="text-amber-500">◆</span> 待改进
          </h3>
          <div className="bg-amber-900/20 border border-amber-500/30 rounded-xl p-5">
            <ul className="space-y-2">
              {aiAnalysis.weaknesses.map((w, i) => (
                <li key={i} className="text-sm text-amber-300 flex items-start gap-2">
                  <span className="text-amber-400 mt-0.5">⚠️</span> {w}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-blue-400 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-blue-900/20 border border-blue-500/30 rounded-xl p-5">
            <ul className="space-y-2">
              {aiAnalysis.suggestions.map((s, i) => (
                <li key={i} className="text-sm text-blue-300 flex items-start gap-2">
                  <span className="text-blue-400 mt-0.5">💡</span> {s}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// Overall Risk Analysis Component (real API data)
// ============================================================
function OverallRiskAnalysis() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    riskComposition: { progressRisk: number; qualityRisk: number; costRisk: number; personnelRisk: number };
    aiAnalysis: { summary: string; suggestions: string[] };
  } | null>(null);

  useEffect(() => {
    fetch('/api/ai/overall-risk-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          setData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析整体风险...</div>
        <div className="text-slate-500 text-sm">正在汇总全量任务数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 风险构成
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!data) return null;

  const { riskComposition, aiAnalysis } = data;

  const riskItems = [
    { label: '进度风险', value: riskComposition.progressRisk, color: 'amber' },
    { label: '成本风险', value: riskComposition.costRisk, color: 'cyan' },
    { label: '质量风险', value: riskComposition.qualityRisk, color: 'cyan' },
    { label: '人员风险', value: riskComposition.personnelRisk, color: 'red' },
  ];

  const getBarColor = (color: string) => {
    switch (color) {
      case 'amber': return 'bg-amber-500';
      case 'red': return 'bg-red-500';
      case 'cyan': return 'bg-cyan-500';
      default: return 'bg-cyan-500';
    }
  };

  const getTextColor = (color: string) => {
    switch (color) {
      case 'amber': return 'text-amber-400';
      case 'red': return 'text-red-400';
      case 'cyan': return 'text-cyan-300';
      default: return 'text-cyan-300';
    }
  };

  return (
    <>
      {/* 风险构成 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 风险构成
        </h3>
        <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 space-y-4">
          {riskItems.map(item => (
            <div key={item.label}>
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-slate-300 text-sm">{item.label}</span>
                <span className={`${getTextColor(item.color)} font-bold text-sm`}>{item.value}%</span>
              </div>
              <div className="w-full bg-slate-600/50 rounded-full h-2.5">
                <div
                  className={`${getBarColor(item.color)} h-2.5 rounded-full transition-all duration-700`}
                  style={{ width: `${item.value}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiAnalysis.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// Monthly Tasks Analysis Component (real API data)
// ============================================================
function MonthlyTasksAnalysis() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    total: number;
    lastMonthTotal: number;
    growthRate: number;
    categoryDistribution: Record<string, number>;
    aiAnalysis: { summary: string; suggestions: string[] };
  } | null>(null);

  useEffect(() => {
    fetch('/api/ai/monthly-tasks-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          setData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析本月新增任务...</div>
        <div className="text-slate-500 text-sm">正在统计任务数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 任务分布分析
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!data) return null;

  const { total, lastMonthTotal, growthRate, categoryDistribution, aiAnalysis } = data;
  const isGrowthPositive = growthRate >= 0;
  const categoryEntries = Object.entries(categoryDistribution);

  return (
    <>
      {/* 本月新增任务统计 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 任务分布分析
        </h3>
        <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 mb-4">
          <div className="flex items-center justify-between mb-4">
            <div className="text-center flex-1">
              <div className="text-3xl font-bold text-cyan-300">{total}</div>
              <div className="text-xs text-slate-400 mt-1">本月新增</div>
            </div>
            <div className="text-slate-600 text-2xl px-4">|</div>
            <div className="text-center flex-1">
              <div className="text-2xl font-bold text-slate-400">{lastMonthTotal}</div>
              <div className="text-xs text-slate-500 mt-1">上月新增</div>
            </div>
            <div className="text-slate-600 text-2xl px-4">|</div>
            <div className="text-center flex-1">
              <div className={`text-2xl font-bold flex items-center justify-center gap-1 ${isGrowthPositive ? 'text-emerald-400' : 'text-red-400'}`}>
                {isGrowthPositive ? '+' : ''}{growthRate}%
                <span className="text-sm">{isGrowthPositive ? '↑' : '↓'}</span>
              </div>
              <div className="text-xs text-slate-400 mt-1">增长率</div>
            </div>
          </div>

          {categoryEntries.length > 0 && (
            <div className="border-t border-slate-600/30 pt-3 mt-3">
              <div className="text-xs text-slate-400 mb-2">任务分类分布</div>
              <div className="space-y-1.5">
                {categoryEntries.map(([cat, count]) => (
                  <div key={cat} className="flex justify-between items-center">
                    <span className="text-sm text-slate-300">- {cat}</span>
                    <span className="text-sm text-cyan-300 font-medium">{count} 个</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiAnalysis.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// AI Analysis Content Component
// ============================================================
function AIAnalysisContent({ target, workloadData, onTaskClick, organization }: { target: string; workloadData: { loadRate: number; projectCount: number; taskCount: number; businessPersonnel: number } | null; onTaskClick?: (taskId: number) => void; organization?: string }) {
  const analyses: Record<string, JSX.Element> = {
    '进行中项目数': <ProjectsOverviewAnalysis />,
    '本月新增任务': <MonthlyTasksAnalysis />,
    '整体风险指数': <OverallRiskAnalysis />,
    '人员负荷率': <WorkloadAnalysis data={workloadData} />,
  };

  // Default analysis for person names — use real API data
  if (!analyses[target]) {
    return <PersonAnalysis target={target} onTaskClick={onTaskClick} organization={organization} />;
  }

  return analyses[target];
}

// ============================================================
// Workload Analysis Component (real API data)
// ============================================================
function WorkloadAnalysis({ data }: { data: { loadRate: number; projectCount: number; taskCount: number; businessPersonnel: number } | null }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiData, setAiData] = useState<{
    summary: string;
    findings: string[];
    suggestions: string[];
  } | null>(null);

  useEffect(() => {
    if (!data) {
      setLoading(false);
      setError('负荷数据暂未加载，请稍后重试');
      return;
    }

    console.log(`📋 人员负荷率AI分析: loadRate=${data.loadRate}%`);
    fetch('/api/ai/workload-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          console.log(`✅ 人员负荷率AI分析完成: ${result.data.summary?.slice(0, 50)}...`);
          setAiData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, [data]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析人员负荷...</div>
        <div className="text-slate-500 text-sm">正在汇总项目与任务数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 负荷分析
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!aiData) return null;

  return (
    <>
      {/* 关键指标 */}
      {data && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 负荷指标
          </h3>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.loadRate}%</div>
              <div className="text-xs text-slate-400 mt-1">人员负荷率</div>
            </div>
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.projectCount}</div>
              <div className="text-xs text-slate-400 mt-1">进行中项目</div>
            </div>
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.taskCount}</div>
              <div className="text-xs text-slate-400 mt-1">进行中任务</div>
            </div>
            <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-cyan-300">{data.businessPersonnel}</div>
              <div className="text-xs text-slate-400 mt-1">业务人数</div>
            </div>
          </div>
        </div>
      )}

      {/* AI 综合评估 */}
      {aiData.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 综合评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiData.summary}
          </div>
        </div>
      )}

      {/* AI 发现 */}
      {aiData.findings.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 发现
          </h3>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 space-y-2">
            {aiData.findings.map((f, i) => (
              <div key={i} className="text-sm text-slate-300 flex items-start gap-2">
                <span className="text-cyan-400 mt-0.5">🔍</span> {f}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiData.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiData.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// Projects Overview Analysis Component (real API data)
// ============================================================
function ProjectsOverviewAnalysis() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    stats: {
      total: number;
      inProgress: number;
      completed: number;
      paused: number;
      planning: number;
      totalContractAmount: number;
      avgProgress: number;
      categoryCounts: Record<string, number>;
      overdueProjects: number;
      paymentRate: number;
    };
    aiAnalysis: { summary: string; keyFindings: string[]; suggestions: string[] };
  } | null>(null);

  useEffect(() => {
    console.log('📋 进行中项目数AI分析...');
    fetch('/api/ai/projects-overview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
      .then(res => res.json())
      .then(result => {
        if (result.success) {
          console.log(`✅ 项目经营分析完成: ${result.data.aiAnalysis?.summary?.slice(0, 50)}...`);
          setData(result.data);
        } else {
          setError(result.error || '分析失败');
        }
      })
      .catch(err => setError(err.message || '网络错误'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16">
        <div className="text-cyan-400 text-lg animate-pulse mb-3">⏳ AI 正在分析项目经营状况...</div>
        <div className="text-slate-500 text-sm">正在汇总全量项目数据</div>
      </div>
    );
  }

  if (error) {
    return (
      <>
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> 项目概览
          </h3>
          <div className="bg-red-900/20 border border-red-500/30 rounded-xl p-6 text-center">
            <div className="text-red-400 text-lg mb-2">⚠️ 分析失败</div>
            <div className="text-slate-400 text-sm">{error}</div>
          </div>
        </div>
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 请稍后重试，或联系管理员检查服务状态。
          </div>
        </div>
      </>
    );
  }

  if (!data) return null;

  const { stats, aiAnalysis } = data;

  return (
    <>
      {/* 项目概览统计 */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
          <span className="text-blue-500">◆</span> 项目概览
        </h3>
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.total}</div>
            <div className="text-xs text-slate-400 mt-1">总项目数</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-emerald-400">{stats.inProgress}</div>
            <div className="text-xs text-slate-400 mt-1">进行中</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-cyan-300">{stats.avgProgress}%</div>
            <div className="text-xs text-slate-400 mt-1">平均进度</div>
          </div>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-4 text-center">
            <div className="text-2xl font-bold text-amber-400">{stats.overdueProjects}</div>
            <div className="text-xs text-slate-400 mt-1">超期项目</div>
          </div>
        </div>
        <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5">
          <div className="flex justify-between items-center py-3 border-b border-slate-600/50">
            <span className="text-slate-300 text-sm">已结项</span>
            <span className="text-blue-400 font-bold text-base">{stats.completed} 个</span>
          </div>
          <div className="flex justify-between items-center py-3 border-b border-slate-600/50">
            <span className="text-slate-300 text-sm">暂停</span>
            <span className="text-amber-400 font-bold text-base">{stats.paused} 个</span>
          </div>
          <div className="flex justify-between items-center py-3 border-b border-slate-600/50">
            <span className="text-slate-300 text-sm">规划中</span>
            <span className="text-slate-400 font-bold text-base">{stats.planning} 个</span>
          </div>
          <div className="flex justify-between items-center py-3">
            <span className="text-slate-300 text-sm">回款率</span>
            <span className="text-emerald-400 font-bold text-base">{stats.paymentRate}%</span>
          </div>
        </div>
      </div>

      {/* AI 综合评估 */}
      {aiAnalysis.summary && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 经营评估
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            💡 {aiAnalysis.summary}
          </div>
        </div>
      )}

      {/* AI 发现 */}
      {aiAnalysis.keyFindings && aiAnalysis.keyFindings.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 发现
          </h3>
          <div className="bg-slate-700/50 border border-blue-800/40 rounded-xl p-5 space-y-2">
            {aiAnalysis.keyFindings.map((f, i) => (
              <div key={i} className="text-sm text-slate-300 flex items-start gap-2">
                <span className="text-cyan-400 mt-0.5">🔍</span> {f}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI 建议 */}
      {aiAnalysis.suggestions && aiAnalysis.suggestions.length > 0 && (
        <div>
          <h3 className="text-lg font-bold text-cyan-300 mb-4 flex items-center gap-2">
            <span className="text-blue-500">◆</span> AI 建议
          </h3>
          <div className="bg-gradient-to-br from-cyan-900/30 to-blue-900/30 border-l-4 border-cyan-400 rounded-r-xl p-5 text-base text-slate-100 leading-relaxed shadow-lg">
            {aiAnalysis.suggestions.map((s, i) => (
              <div key={i} className={i > 0 ? 'mt-3' : ''}>
                💡 {s}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
// ======================================================================
// 内联组件：OverviewModalComponent（经营总看板弹窗）
// 从 OverviewModal.tsx 内联到此处，避免 Vite Tree Shaking / 模块导入问题
// ======================================================================

// ---- 类型定义 ----
interface OverviewKPI {
  contractAmount: number;
  targetCost: number;
  receivedAmount: number;
  paymentRate: number;
  completedValue: number;
  expenseContractAmount: number;
  paidAmount: number;
  expensePaymentRate: number;
}

interface CostComparisonItem {
  projectName: string;
  actualCost: number;
  targetCost: number;
  costProgress: number;
}

interface ExpenseCategoryItem {
  category: string;
  actualCost: number;
  targetCost: number;
  costProgress: number;
}

interface OverviewData {
  kpi: OverviewKPI;
  costComparison: CostComparisonItem[];
  expenseCategory: ExpenseCategoryItem[];
  yearlyNewContract: number;
  yearlyNewExpenseContract: number;
  yearlyNewCost: number;
  totalProjects: number;
  lastUpdated: string;
}

// ---- 常量 ----
const OVERVIEW_BUSINESS_TYPES = [
  '全过程咨询',
  '工程咨询',
  '项目管理',
  '工程监理',
  '综合咨询',
  '招标代理',
  '政府采购',
  '造价咨询',
  '造价鉴定',
];

const OVERVIEW_NAV_ITEMS = [
  { label: '项目档案', icon: '📁' },
  { label: '投标信息', icon: '📋' },
  { label: '项目立项', icon: '🚀' },
  { label: '项目进度看板', icon: '📊' },
  { label: '成本总看板', icon: '💰' },
  { label: '查看全部', icon: '🔍' },
];

// ---- 工具函数 ----
function formatOverviewWan(amount: number): string {
  const wan = amount / 10000;
  if (wan >= 10000) {
    return `${(wan / 10000).toFixed(2)}亿`;
  }
  return `${wan.toFixed(2)}万`;
}

function formatOverviewPercent(rate: number): string {
  return `${rate.toFixed(2)}%`;
}

// ---- KPI 卡片配置 ----
const OVERVIEW_KPI_CARDS: {
  key: keyof OverviewKPI;
  label: string;
  gradient: string;
  borderColor: string;
  isPercent?: boolean;
  isMoney?: boolean;
}[] = [
  { key: 'contractAmount', label: '合同金额', gradient: 'from-blue-600 to-blue-400', borderColor: 'border-blue-500/30', isMoney: true },
  { key: 'targetCost', label: '目标成本', gradient: 'from-cyan-600 to-cyan-400', borderColor: 'border-cyan-500/30', isMoney: true },
  { key: 'receivedAmount', label: '工程回款', gradient: 'from-emerald-600 to-emerald-400', borderColor: 'border-emerald-500/30', isMoney: true },
  { key: 'paymentRate', label: '回款进度', gradient: 'from-purple-600 to-purple-400', borderColor: 'border-purple-500/30', isPercent: true },
  { key: 'completedValue', label: '完成产值', gradient: 'from-orange-600 to-orange-400', borderColor: 'border-orange-500/30', isMoney: true },
  { key: 'expenseContractAmount', label: '支出合同总额', gradient: 'from-red-600 to-red-400', borderColor: 'border-red-500/30', isMoney: true },
  { key: 'paidAmount', label: '付款金额', gradient: 'from-pink-600 to-pink-400', borderColor: 'border-pink-500/30', isMoney: true },
  { key: 'expensePaymentRate', label: '支出支付率', gradient: 'from-slate-600 to-slate-400', borderColor: 'border-slate-500/30', isPercent: true },
];

// ---- 组件 ----
interface OverviewModalComponentProps {
  open?: boolean;
  onClose: () => void;
}

function OverviewModalComponent({ open = false, onClose }: OverviewModalComponentProps) {
  console.log('🔍 OverviewModalComponent 渲染中, open=', open);

  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overviewYear, setOverviewYear] = useState(new Date().getFullYear());
  const [overviewBusinessType, setOverviewBusinessType] = useState('');

  const costChartRef = useRef<HTMLDivElement>(null);
  const expenseChartRef = useRef<HTMLDivElement>(null);
  const costChartInstance = useRef<echarts.ECharts | null>(null);
  const expenseChartInstance = useRef<echarts.ECharts | null>(null);

  const fetchOverviewData = useCallback(async () => {
    console.log('🔍 fetchData 被调用, year=', overviewYear, 'businessType=', overviewBusinessType);
    setLoading(true);
    setError(null);
    console.log(`📋 GET /api/stats/overview - 年份: ${overviewYear}, 业务类型: ${overviewBusinessType || '全部'}`);

    try {
      const params = new URLSearchParams();
      params.set('year', String(overviewYear));
      if (overviewBusinessType) params.set('businessType', overviewBusinessType);

      const resp = await fetch(`/api/stats/overview?${params.toString()}`);
      const result = await resp.json();

      console.log('🔍 API 响应:', JSON.stringify(result).slice(0, 200));

      if (result.success && result.data) {
        console.log(`✅ 经营总看板数据获取成功: ${result.data.totalProjects} 个项目`);
        setData(result.data);
      } else {
        console.error(`❌ 经营总看板数据获取失败: ${result.error || '未知错误'}`);
        setError(result.error || '获取数据失败');
      }
    } catch (err: any) {
      console.error(`❌ 经营总看板请求异常: ${err.message}`);
      setError(err.message || '网络请求失败');
    } finally {
      setLoading(false);
    }
  }, [overviewYear, overviewBusinessType]);

  useEffect(() => {
    console.log('🔍 useEffect[open,fetchData] 触发, open=', open);
    if (open) {
      console.log('🔍 open=true，开始调用 fetchData');
      fetchOverviewData();
    } else {
      console.log('🔍 open=false，跳过数据获取');
    }
  }, [open, fetchOverviewData]);

  useEffect(() => {
    console.log('🔍 useEffect[data,open] 图表渲染触发, data=', !!data, 'open=', open);
    if (!data || !open) return;

    if (costChartRef.current) {
      if (costChartInstance.current) costChartInstance.current.dispose();
      const chart = echarts.init(costChartRef.current);
      costChartInstance.current = chart;

      const projectNames = data.costComparison.map(item => item.projectName);
      const actualCosts = data.costComparison.map(item => item.actualCost);
      const targetCosts = data.costComparison.map(item => item.targetCost);
      const costProgresses = data.costComparison.map(item => item.costProgress);

      chart.setOption({
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          borderColor: 'rgba(56, 189, 248, 0.3)',
          textStyle: { color: '#e2e8f0' },
          formatter: (params: any) => {
            let html = `<div style="font-weight:bold;margin-bottom:4px">${params[0].name}</div>`;
            params.forEach((p: any) => {
              const val = p.seriesName === '成本进度'
                ? `${p.value.toFixed(1)}%`
                : `¥${formatOverviewWan(p.value)}`;
              html += `<div>${p.marker} ${p.seriesName}: ${val}</div>`;
            });
            return html;
          },
        },
        legend: {
          data: ['实际成本', '目标成本', '成本进度'],
          textStyle: { color: '#94a3b8' },
          top: 0,
        },
        grid: { left: '3%', right: '5%', bottom: '8%', top: '40px', containLabel: true },
        xAxis: {
          type: 'category',
          data: projectNames,
          axisLabel: {
            color: '#94a3b8',
            rotate: projectNames.length > 6 ? 30 : 0,
            fontSize: 11,
            formatter: (value: string) => value.length > 6 ? value.slice(0, 6) + '...' : value,
          },
          axisLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.3)' } },
          axisTick: { show: false },
        },
        yAxis: [
          {
            type: 'value', name: '金额（万元）',
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: (value: number) => formatOverviewWan(value) },
            splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
          },
          {
            type: 'value', name: '百分比', max: 100,
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: '{value}%' },
            splitLine: { show: false },
          },
        ],
        series: [
          {
            name: '实际成本', type: 'bar', data: actualCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#f97316' }, { offset: 1, color: '#ea580c' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 40,
          },
          {
            name: '目标成本', type: 'bar', data: targetCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#06b6d4' }, { offset: 1, color: '#0891b2' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 40,
          },
          {
            name: '成本进度', type: 'line', yAxisIndex: 1, data: costProgresses,
            lineStyle: { color: '#fbbf24', width: 2.5 },
            itemStyle: { color: '#fbbf24' },
            symbol: 'circle', symbolSize: 6,
            label: { show: true, color: '#fbbf24', fontSize: 10, formatter: '{c}%', position: 'top' },
          },
        ],
      });
      chart.resize();
    }

    if (expenseChartRef.current) {
      if (expenseChartInstance.current) expenseChartInstance.current.dispose();
      const chart = echarts.init(expenseChartRef.current);
      expenseChartInstance.current = chart;

      const categories = data.expenseCategory.map(item => item.category);
      const actualCosts = data.expenseCategory.map(item => item.actualCost);
      const targetCosts = data.expenseCategory.map(item => item.targetCost);
      const costProgresses = data.expenseCategory.map(item => item.costProgress);

      chart.setOption({
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          borderColor: 'rgba(56, 189, 248, 0.3)',
          textStyle: { color: '#e2e8f0' },
          formatter: (params: any) => {
            let html = `<div style="font-weight:bold;margin-bottom:4px">${params[0].name}</div>`;
            params.forEach((p: any) => {
              const val = p.seriesName === '成本进度'
                ? `${p.value.toFixed(1)}%`
                : `¥${formatOverviewWan(p.value)}`;
              html += `<div>${p.marker} ${p.seriesName}: ${val}</div>`;
            });
            return html;
          },
        },
        legend: {
          data: ['实际成本', '目标成本', '成本进度'],
          textStyle: { color: '#94a3b8' },
          top: 0,
        },
        grid: { left: '3%', right: '5%', bottom: '8%', top: '40px', containLabel: true },
        xAxis: {
          type: 'category', data: categories,
          axisLabel: { color: '#94a3b8', fontSize: 11 },
          axisLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.3)' } },
          axisTick: { show: false },
        },
        yAxis: [
          {
            type: 'value', name: '金额（万元）',
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: (value: number) => formatOverviewWan(value) },
            splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
          },
          {
            type: 'value', name: '百分比', max: 100,
            nameTextStyle: { color: '#94a3b8', fontSize: 11 },
            axisLabel: { color: '#94a3b8', formatter: '{value}%' },
            splitLine: { show: false },
          },
        ],
        series: [
          {
            name: '实际成本', type: 'bar', data: actualCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#ef4444' }, { offset: 1, color: '#dc2626' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 50,
          },
          {
            name: '目标成本', type: 'bar', data: targetCosts,
            itemStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#8b5cf6' }, { offset: 1, color: '#7c3aed' },
              ]),
              borderRadius: [4, 4, 0, 0],
            },
            barMaxWidth: 50,
          },
          {
            name: '成本进度', type: 'line', yAxisIndex: 1, data: costProgresses,
            lineStyle: { color: '#34d399', width: 2.5 },
            itemStyle: { color: '#34d399' },
            symbol: 'circle', symbolSize: 8,
            label: { show: true, color: '#34d399', fontSize: 11, formatter: '{c}%', position: 'top' },
          },
        ],
      });
      chart.resize();
    }

    const handleResize = () => {
      costChartInstance.current?.resize();
      expenseChartInstance.current?.resize();
    };
    window.addEventListener('resize', handleResize);
    return () => { window.removeEventListener('resize', handleResize); };
  }, [data, open]);

  useEffect(() => {
    return () => {
      costChartInstance.current?.dispose();
      expenseChartInstance.current?.dispose();
    };
  }, []);

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 4 }, (_, i) => currentYear - i);

  if (!open) {
    console.log('🔍 OverviewModalComponent 因 open=false 提前返回 null');
    return null;
  }

  console.log('🔍 OverviewModalComponent open=true，开始渲染弹窗 DOM');

  return (
    <>
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <div className="pointer-events-auto w-[90vw] h-[90vh] bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 border border-slate-700/50 rounded-2xl shadow-2xl shadow-blue-900/30 flex flex-col overflow-hidden">
          {/* 顶部标题栏 */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700/50 bg-slate-900/80 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 bg-gradient-to-b from-cyan-400 to-blue-600 rounded-full" />
              <h2 className="text-lg font-bold text-white tracking-wide">森宇集团 · 项目经营总看板</h2>
            </div>
            <div className="flex items-center gap-3">
              <select value={overviewYear} onChange={(e) => setOverviewYear(Number(e.target.value))}
                className="bg-slate-800 border border-slate-600 text-slate-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:border-cyan-500/50 transition-colors">
                {yearOptions.map(y => (<option key={y} value={y}>{y} 年</option>))}
              </select>
              <select value={overviewBusinessType} onChange={(e) => setOverviewBusinessType(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-slate-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:border-cyan-500/50 transition-colors">
                <option value="">全部业务类型</option>
                {OVERVIEW_BUSINESS_TYPES.map(bt => (<option key={bt} value={bt}>{bt}</option>))}
              </select>
              <button onClick={fetchOverviewData} disabled={loading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-400 transition-all duration-200 disabled:opacity-50"
                title="刷新数据">
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              </button>
              <button onClick={onClose}
                className="w-9 h-9 rounded-full border border-slate-600 text-slate-400 hover:border-red-500/50 hover:text-red-400 hover:bg-red-500/10 transition-all duration-200 flex items-center justify-center">
                <X size={18} />
              </button>
            </div>
          </div>

          {/* 内容区域 */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {loading && (
              <div className="flex items-center justify-center h-64">
                <Loader2 className="size-10 text-cyan-400 animate-spin" />
              </div>
            )}
            {error && !loading && (
              <div className="flex flex-col items-center justify-center h-64 gap-3">
                <p className="text-red-400 text-lg">❌ {error}</p>
                <button onClick={fetchOverviewData} className="px-4 py-2 rounded-lg bg-cyan-600 text-white hover:bg-cyan-500 transition-colors">重试</button>
              </div>
            )}
            {!loading && !error && data && (
              <>
                <div className="grid grid-cols-4 gap-3">
                  {OVERVIEW_KPI_CARDS.slice(0, 4).map(card => {
                    const value = data.kpi[card.key];
                    const displayValue = card.isPercent ? formatOverviewPercent(value as number) : card.isMoney ? `¥${formatOverviewWan(value as number)}` : String(value);
                    return (
                      <div key={card.key} className={`relative overflow-hidden rounded-xl border ${card.borderColor} bg-slate-800/60 p-4 group hover:scale-[1.02] transition-transform duration-300`}>
                        <div className={`absolute top-0 left-0 w-full h-0.5 bg-gradient-to-r ${card.gradient}`} />
                        <div className="text-2xl font-bold text-white tracking-tight truncate">{displayValue}</div>
                        <div className="text-xs text-slate-400 mt-1">{card.label}</div>
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-4 gap-3">
                  {OVERVIEW_KPI_CARDS.slice(4).map(card => {
                    const value = data.kpi[card.key];
                    const displayValue = card.isPercent ? formatOverviewPercent(value as number) : card.isMoney ? `¥${formatOverviewWan(value as number)}` : String(value);
                    return (
                      <div key={card.key} className={`relative overflow-hidden rounded-xl border ${card.borderColor} bg-slate-800/60 p-4 group hover:scale-[1.02] transition-transform duration-300`}>
                        <div className={`absolute top-0 left-0 w-full h-0.5 bg-gradient-to-r ${card.gradient}`} />
                        <div className="text-2xl font-bold text-white tracking-tight truncate">{displayValue}</div>
                        <div className="text-xs text-slate-400 mt-1">{card.label}</div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-4" style={{ minHeight: '380px' }}>
                  <div className="w-44 shrink-0 rounded-xl border border-slate-700/50 bg-slate-800/60 p-3 flex flex-col">
                    <div className="text-xs text-slate-500 font-medium mb-3 px-2">📋 项目导航</div>
                    <nav className="flex-1 flex flex-col gap-0.5">
                      {OVERVIEW_NAV_ITEMS.map(item => (
                        <button key={item.label} onClick={() => toast.info('功能开发中')}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-slate-400 hover:text-cyan-400 hover:bg-slate-700/50 transition-all duration-200 text-left">
                          <span className="text-xs">{item.icon}</span><span>{item.label}</span>
                        </button>
                      ))}
                    </nav>
                  </div>
                  <div className="flex-1 flex flex-col gap-4">
                    <div className="flex-1 rounded-xl border border-slate-700/50 bg-slate-800/60 p-4 flex flex-col">
                      <div className="text-sm text-slate-300 font-medium mb-2 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />成本对比分析
                      </div>
                      <div ref={costChartRef} className="flex-1 min-h-0" />
                    </div>
                    <div className="flex-1 rounded-xl border border-slate-700/50 bg-slate-800/60 p-4 flex flex-col">
                      <div className="text-sm text-slate-300 font-medium mb-2 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />支出分类分析
                      </div>
                      <div ref={expenseChartRef} className="flex-1 min-h-0" />
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 p-4">
                  <div className="grid grid-cols-3 gap-4">
                    <div className="text-center">
                      <div className="text-xs text-slate-500 mb-1">本年新签合同额</div>
                      <div className="text-lg font-bold text-cyan-400">¥{formatOverviewWan(data.yearlyNewContract)}</div>
                    </div>
                    <div className="text-center border-x border-slate-700/50">
                      <div className="text-xs text-slate-500 mb-1">本年新签支出合同额</div>
                      <div className="text-lg font-bold text-red-400">¥{formatOverviewWan(data.yearlyNewExpenseContract)}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-slate-500 mb-1">本年新签成本</div>
                      <div className="text-lg font-bold text-amber-400">¥{formatOverviewWan(data.yearlyNewCost)}</div>
                    </div>
                  </div>
                </div>
              </>
            )}
            {!loading && !error && !data && (
              <div className="flex items-center justify-center h-64"><p className="text-slate-500">暂无数据</p></div>
            )}
          </div>

          {/* 底部信息栏 */}
          <div className="flex items-center justify-between px-6 py-2.5 border-t border-slate-700/50 bg-slate-900/60 shrink-0">
            <div className="flex items-center gap-4 text-xs text-slate-500">
              {data && (<><span>数据更新时间: {new Date(data.lastUpdated).toLocaleString('zh-CN')}</span><span className="text-slate-600">|</span><span>共 {data.totalProjects} 个项目</span></>)}
              {!data && (<span>等待数据加载...</span>)}
            </div>
            <div className="text-xs text-slate-600">森宇集团 · 项目经营总看板</div>
          </div>
        </div>
      </div>
    </>
  );
}
````

=== src/pages/OAApproval.tsx 完整 ===
````
import { useState, useEffect, useCallback, useMemo, type ReactNode, type Dispatch, type SetStateAction, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import {
  FileText, Send, CheckCircle, Ban, Loader2, Plus,
  Clock, UserCheck, ClipboardList, Upload, File, Download, X,
  Trash2, RotateCcw, Undo2, Bell, ChevronLeft, ChevronRight, Search,
} from 'lucide-react';
import { matchesPersonKeyword } from '../utils/pinyin';
import { evaluateConditions } from '../utils/approvalConditions';
import { useAuthUser } from '../components/AuthGate';

// ============================================================
// 类型
// ============================================================
interface OAAttachment {
  id: number;
  file_name: string;
  oss_key?: string;
  file_size: number;
  created_at?: string;
}

interface ApprovalStep {
  id: number;
  request_id: number;
  step_index: number;
  approver_id: string;
  approver_name: string;
  action: string | null;
  acted_at: string | null;
  comment: string | null;
  status: string;
}

interface ApprovalCc {
  id: number;
  request_id: number;
  cc_user_id: string;
  cc_user_name?: string;
  read_at: string | null;
}

type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'returned' | 'cancelled';

interface OAApproval {
  id: number;
  source?: 'engine' | 'legacy';
  flow_id?: number | null;
  title: string;
  type: string;
  business_type?: string;
  applicant_id: string;
  applicant_name: string;
  status: ApprovalStatus;
  current_step_index?: number;
  current_approver_id: string | null;
  currentApproverName?: string;
  currentApprover?: { id: string; name: string } | null;
  content: string;
  reject_reason?: string | null;
  payload?: Record<string, any>;
  created_at: string;
  updated_at?: string;
  attachments?: OAAttachment[];
  oa_attachments?: OAAttachment[];
  steps?: ApprovalStep[];
  totalSteps?: number;
  ccId?: number;
  ccReadAt?: string | null;
}

interface ApprovalDetailData {
  request: OAApproval;
  steps: ApprovalStep[];
  cc: ApprovalCc[];
}

type FormFieldType =
  | 'text' | 'textarea' | 'number' | 'date' | 'select' | 'attachment'
  | 'radio' | 'checkbox' | 'dateRange' | 'user' | 'department' | 'description'
  | 'table';

interface TableColumnDef {
  key: string;
  type: 'text' | 'number' | 'date' | 'select';
  title: string;
  required?: boolean;
  options?: string[];
}

interface FlowFormField {
  key: string;
  type: FormFieldType;
  title: string;
  required?: boolean;
  colSpan?: number;
  placeholder?: string;
  options?: string[];
  columns?: TableColumnDef[];
  default?: any;
}

interface FlowBranchLite {
  key?: string;
  name?: string;
  isDefault?: boolean;
  conditions?: any[];
  steps?: FlowStepLite[];
}

interface FlowStepLite {
  key?: string;
  kind?: string;
  name?: string;
  conditions?: any[];
  branches?: FlowBranchLite[];
  approver?: {
    type?: string;
    id?: string;
    name?: string;
    roleId?: number | string;
    roleName?: string;
    selectionMode?: string;
    label?: string;
  };
}

interface FlowDefLite {
  id: number;
  name: string;
  description?: string;
  category?: string;
  business_type: string;
  steps?: FlowStepLite[];
  form_schema?: FlowFormField[];
  is_active?: boolean;
}

interface DynamicApproverNeed {
  stepIndex: number;
  stepKey: string;
  stepName: string;
  kind: 'role' | 'self_select';
  roleId?: number;
  roleName?: string;
  label?: string;
}

/**
 * v20.23.0：递归展开分支节点（kind='branch'），与后端 resolveFlowStepsForSubmission
 * 的展开规则保持一致：按顺序取第一个满足条件的非默认分支，否则取默认分支；都不满足跳过节点。
 * approverSelections 使用 stepKey 作为 key（老模板无 key 时回退展开顺序索引字符串）。
 */
function getDynamicApproverNeeds(
  flow: FlowDefLite | null,
  formData?: Record<string, any> | null,
  ignoreConditions = false,
): DynamicApproverNeed[] {
  if (!flow || !Array.isArray(flow.steps)) return [];
  const needs: DynamicApproverNeed[] = [];
  const safeFormData = formData || {};
  let expandedIndex = 0;

  const visitSteps = (steps: FlowStepLite[]) => {
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const kind = String(step.kind || 'approval').trim();
      if (kind === 'branch') {
        const branches = Array.isArray(step.branches) ? step.branches : [];
        if (ignoreConditions) {
          // 选项加载阶段：展开所有分支，避免切换条件后缺少可选项
          for (const branch of branches) {
            if (!branch || typeof branch !== 'object') continue;
            visitSteps(Array.isArray(branch.steps) ? branch.steps : []);
          }
        } else {
          let matchedBranch: FlowBranchLite | null = null;
          for (const branch of branches) {
            if (!branch || typeof branch !== 'object' || branch.isDefault) continue;
            if (evaluateConditions(branch.conditions, safeFormData)) {
              matchedBranch = branch;
              break;
            }
          }
          if (!matchedBranch) {
            matchedBranch = branches.find((branch) => branch && typeof branch === 'object' && branch.isDefault) || null;
          }
          if (matchedBranch) {
            visitSteps(Array.isArray(matchedBranch.steps) ? matchedBranch.steps : []);
          }
        }
        continue;
      }

      const currentIndex = expandedIndex;
      expandedIndex += 1;

      if (kind !== 'approval') continue;
      // v20.22.0：前端乐观预判步骤条件，不满足条件的步骤不展示审批人选择器
      if (!ignoreConditions && !evaluateConditions(step.conditions, safeFormData)) continue;
      const approver = step.approver;
      if (!approver || typeof approver !== 'object') continue;
      const stepName = String(step.name || '').trim() || `第 ${currentIndex + 1} 步`;
      const stepKey = String(step.key ?? '').trim() || String(currentIndex);
      if (approver.type === 'role' && (approver.selectionMode || 'auto') === 'manual') {
        const roleId = Number(approver.roleId);
        if (Number.isInteger(roleId) && roleId > 0) {
          needs.push({
            stepIndex: currentIndex,
            stepKey,
            stepName,
            kind: 'role',
            roleId,
            roleName: approver.roleName || '',
          });
        }
      } else if (approver.type === 'self_select') {
        needs.push({
          stepIndex: currentIndex,
          stepKey,
          stepName,
          kind: 'self_select',
          label: approver.label || '',
        });
      }
    }
  };

  visitSteps(flow.steps);
  return needs;
}

// ============================================================
// v20.24.0：发起页/重提页步骤执行预览（乐观预判，与后端展开规则一致）
// ============================================================
function flowHasConditionalSteps(flow: FlowDefLite | null): boolean {
  if (!flow || !Array.isArray(flow.steps)) return false;
  return flow.steps.some((step) => {
    if (!step || typeof step !== 'object') return false;
    if (String(step.kind || 'approval').trim() === 'branch') return true;
    return Array.isArray(step.conditions) && step.conditions.length > 0;
  });
}

export interface PreviewStepItem {
  key?: string;
  kind: string;
  name: string;
}

function previewResolvedSteps(
  flow: FlowDefLite | null,
  formData?: Record<string, any> | null,
): PreviewStepItem[] {
  if (!flow || !Array.isArray(flow.steps)) return [];
  const safeFormData = formData || {};
  const previewSteps: PreviewStepItem[] = [];

  const visitSteps = (steps: FlowStepLite[]) => {
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const kind = String(step.kind || 'approval').trim();
      if (kind === 'branch') {
        const branches = Array.isArray(step.branches) ? step.branches : [];
        let matchedBranch: FlowBranchLite | null = null;
        for (const branch of branches) {
          if (!branch || typeof branch !== 'object' || branch.isDefault) continue;
          if (evaluateConditions(branch.conditions, safeFormData)) {
            matchedBranch = branch;
            break;
          }
        }
        if (!matchedBranch) {
          matchedBranch = branches.find((branch) => branch && typeof branch === 'object' && branch.isDefault) || null;
        }
        if (matchedBranch) {
          visitSteps(Array.isArray(matchedBranch.steps) ? matchedBranch.steps : []);
        }
        continue;
      }
      if (!evaluateConditions(step.conditions, safeFormData)) continue;
      const name = String(step.name || '').trim() || (kind === 'cc' ? '抄送步骤' : '审批步骤');
      previewSteps.push({ key: step.key, kind, name });
    }
  };

  visitSteps(flow.steps);
  return previewSteps;
}

function StepPreviewBanner({ steps }: { steps: PreviewStepItem[] }) {
  return (
    <div
      data-testid="oa-preview-steps"
      className="mb-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600"
    >
      {steps.length > 0 ? (
        <span>
          📋 根据当前表单，将执行以下步骤：
          {steps.map((step, index) => `${index + 1}. ${step.name}`).join(' → ')}
        </span>
      ) : (
        <span className="text-amber-700">⚠️ 当前表单所有审批步骤条件不满足，无法发起</span>
      )}
    </div>
  );
}

interface OaUserOption {
  id: number;
  name: string;
  department?: string;
  position?: string;
}

const BUSINESS_TO_TYPE_LABEL: Record<string, string> = {
  reimbursement: '报销',
  contract: '合同',
  seal: '用印',
  leave: '请假',
  other: '其他',
};

const BUSINESS_TYPE_EMOJI: Record<string, string> = {
  reimbursement: '💰',
  contract: '📄',
  seal: '🔏',
  leave: '🏖️',
  other: '📋',
};

// v20.18.0：卡片按 category 分组（白名单顺序）
const FLOW_CATEGORY_ORDER = ['行政管理', '人力资源', '项目管理', '采购管理', '财务管理', '其他'];
const FLOW_CATEGORY_EMOJI: Record<string, string> = {
  行政管理: '🏛️',
  人力资源: '👥',
  项目管理: '📊',
  采购管理: '🛒',
  财务管理: '💰',
  其他: '📁',
};

const FORM_FIELD_COLSPANS = [1, 2, 3, 6];

function normalizeColSpan(value: any): number {
  const num = Number(value);
  return FORM_FIELD_COLSPANS.includes(num) ? num : 6;
}

function resolveFlowCategory(flow: { category?: string }): string {
  return flow.category && FLOW_CATEGORY_ORDER.includes(flow.category) ? flow.category : '其他';
}

function businessTypeLabel(type: string): string {
  if (BUSINESS_TO_TYPE_LABEL[type]) return BUSINESS_TO_TYPE_LABEL[type];
  if (type.startsWith('custom_')) return `自定义(${type})`;
  return type;
}

function flowEmoji(businessType: string): string {
  return BUSINESS_TYPE_EMOJI[businessType] || '✨';
}

// v20.19.0：明细表格 required 时预填 1 行空行，其余默认 0 行
function buildInitialFormData(schema: FlowFormField[]): Record<string, any> {
  const data: Record<string, any> = {};
  for (const field of schema) {
    if (field.type === 'table' && field.required) {
      data[field.key] = [{}];
    }
  }
  return data;
}

/** v20.17.1：审批步数摘要，如「2 级审批 · 1 级抄送」 */
function flowStepSummary(flow: FlowDefLite): string {
  const steps = Array.isArray(flow.steps) ? flow.steps : [];
  const approvalCount = steps.filter((step) => (step?.kind || 'approval') !== 'cc').length;
  const ccCount = steps.filter((step) => step?.kind === 'cc').length;
  const parts: string[] = [];
  if (approvalCount > 0) parts.push(`${approvalCount} 级审批`);
  if (ccCount > 0) parts.push(`${ccCount} 级抄送`);
  return parts.length > 0 ? parts.join(' · ') : '默认审批流程';
}

interface PaginationState {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const APPROVAL_TYPES = ['报销', '合同', '用印', '请假', '其他'] as const;

// ============================================================
// 样式常量
// ============================================================
const inputClass = 'bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400/20 transition-colors';
const textareaClass = 'bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-700 text-sm focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400/20 transition-colors resize-none';

function formatSize(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN');
}

function statusBadge(status: string) {
  switch (status) {
    case 'pending':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
        <span className="size-1.5 rounded-full bg-amber-400" />待审批</span>;
    case 'approved':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700 border border-green-200">
        <span className="size-1.5 rounded-full bg-green-500" />已通过</span>;
    case 'rejected':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
        <span className="size-1.5 rounded-full bg-red-500" />已驳回</span>;
    case 'returned':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-orange-50 text-orange-700 border border-orange-200">
        <span className="size-1.5 rounded-full bg-orange-400" />已退回</span>;
    case 'cancelled':
      return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
        <span className="size-1.5 rounded-full bg-slate-400" />已撤回</span>;
    default:
      return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">{status}</span>;
  }
}

function stepStatusLabel(status: string): string {
  switch (status) {
    case 'pending': return '待审批';
    case 'approved': return '已通过';
    case 'rejected': return '已驳回';
    case 'returned': return '已退回';
    case 'skipped': return '已跳过';
    case 'cancelled': return '已取消';
    default: return status;
  }
}

function stepStatusClass(status: string): string {
  switch (status) {
    case 'approved': return 'bg-green-50 text-green-700 border-green-200';
    case 'rejected': return 'bg-red-50 text-red-700 border-red-200';
    case 'returned': return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'cancelled': return 'bg-slate-100 text-slate-500 border-slate-200';
    case 'pending': return 'bg-amber-50 text-amber-700 border-amber-200';
    default: return 'bg-slate-100 text-slate-500 border-slate-200';
  }
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneFormValue<T>(value: T): T {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'object') return value;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function validateDynamicFormFields(
  schema: FlowFormField[],
  formData: Record<string, any>,
  fieldAttachments: Record<string, OAAttachment[]>,
): string[] {
  const missing: string[] = [];
  for (const field of schema) {
    if (field.type === 'description') continue;
    if (field.type === 'table') {
      const rows = Array.isArray(formData[field.key]) ? formData[field.key] : [];
      const cols = Array.isArray(field.columns) ? field.columns : [];
      if (field.required && rows.length === 0) {
        missing.push(`${field.title || field.key}（至少填写 1 行）`);
        continue;
      }
      rows.forEach((row: any, rowIndex: number) => {
        cols.forEach((col) => {
          const raw = row?.[col.key];
          const empty = raw === undefined || raw === null || String(raw).trim() === '';
          if (empty) {
            if (col.required) missing.push(`第 ${rowIndex + 1} 行 · ${col.title || col.key}`);
          } else if (col.type === 'select' && Array.isArray(col.options) && !col.options.includes(String(raw))) {
            missing.push(`第 ${rowIndex + 1} 行 · ${col.title || col.key}（选项无效）`);
          }
        });
      });
      continue;
    }
    if (!field.required) continue;
    if (field.type === 'attachment') {
      if ((fieldAttachments[field.key] || []).length === 0) {
        missing.push(field.title || field.key);
      }
    } else if (field.type === 'checkbox') {
      const value = formData[field.key];
      if (!Array.isArray(value) || value.length === 0) {
        missing.push(field.title || field.key);
      }
    } else if (field.type === 'dateRange') {
      const value = formData[field.key];
      if (!value || !String(value.start || '').trim() || !String(value.end || '').trim()) {
        missing.push(field.title || field.key);
      }
    } else {
      const value = formData[field.key];
      if (value === undefined || value === null || String(value).trim() === '') {
        missing.push(field.title || field.key);
      }
    }
  }
  return missing;
}

function buildDynamicFormSubmission(
  schema: FlowFormField[],
  formData: Record<string, any>,
  fieldAttachments: Record<string, OAAttachment[]>,
): { formData: Record<string, any>; attachmentIds: number[]; derivedTitle: string } {
  const payloadFormData: Record<string, any> = {};
  const allAttachmentIds = new Set<number>();
  for (const field of schema) {
    if (field.type === 'description') continue; // 说明文字不提交到 form_data
    if (field.type === 'attachment') {
      const list = fieldAttachments[field.key] || [];
      const ids = list.map((att) => att.id);
      payloadFormData[field.key] = ids;
      ids.forEach((id) => allAttachmentIds.add(id));
    } else if (formData[field.key] !== undefined) {
      payloadFormData[field.key] = formData[field.key];
    }
  }
  const firstTextField = schema.find((field) => field.type === 'text');
  const derivedTitle = firstTextField
    ? String(formData[firstTextField.key] || '').trim()
    : '';
  return {
    formData: payloadFormData,
    attachmentIds: [...allAttachmentIds],
    derivedTitle,
  };
}

type FormTestIdPrefix = 'oa' | 'oa-resubmit';

interface DynamicFormFieldsProps {
  testIdPrefix: FormTestIdPrefix;
  schema: FlowFormField[];
  formData: Record<string, any>;
  setFormData: Dispatch<SetStateAction<Record<string, any>>>;
  fieldAttachments: Record<string, OAAttachment[]>;
  setFieldAttachments: Dispatch<SetStateAction<Record<string, OAAttachment[]>>>;
  oaUsers: OaUserOption[];
  departments: string[];
  userFieldKeywords: Record<string, string>;
  onUserFieldKeywordChange: (fieldKey: string, value: string) => void;
  uploading: boolean;
  uploadProgress: number;
  uploadFileName: string;
  onAttachmentUpload: (e: ChangeEvent<HTMLInputElement>, targetFieldKey?: string) => void;
}

/** v20.21.0：发起页与退回重提共用的动态表单渲染组件 */
function DynamicFormFields({
  testIdPrefix,
  schema,
  formData,
  setFormData,
  fieldAttachments,
  setFieldAttachments,
  oaUsers,
  departments,
  userFieldKeywords,
  onUserFieldKeywordChange,
  uploading,
  uploadProgress,
  uploadFileName,
  onAttachmentUpload,
}: DynamicFormFieldsProps) {
  const tid = (suffix: string) => `${testIdPrefix}-${suffix}`;
  const radioGroupPrefix = testIdPrefix === 'oa' ? 'oa-radio' : `${testIdPrefix}-radio`;

  return (
    <>
      {/* v20.18.0：栅格布局（桌面端 6 列按 colSpan，移动端强制整行） */}
      <style>{`@media (max-width: 767px) { .oa-dynamic-form-grid > [data-col-span] { grid-column: span 6 / span 6 !important; } }`}</style>
      <div className="mb-5 grid grid-cols-6 gap-4 oa-dynamic-form-grid">
        {schema.map((field) => {
          const colSpan = normalizeColSpan(field.colSpan);
          const isDescription = field.type === 'description';
          return (
            <div
              key={field.key}
              data-testid={tid(`form-field-${field.key}`)}
              data-col-span={colSpan}
              style={{ gridColumn: `span ${colSpan} / span ${colSpan}` }}
              className="min-w-0"
            >
              {isDescription ? (
                <div
                  data-testid={tid(`form-description-${field.key}`)}
                  className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5 text-xs text-slate-500 whitespace-pre-wrap"
                >
                  {field.placeholder || field.title}
                </div>
              ) : (
                <>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    {field.title}
                    {field.required && <span className="text-red-400"> *</span>}
                  </label>

                  {field.type === 'text' && (
                    <input
                      type="text"
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${inputClass} w-full`}
                      placeholder={field.placeholder || `请输入${field.title}`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'textarea' && (
                    <textarea
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${textareaClass} w-full h-20`}
                      placeholder={field.placeholder || `请输入${field.title}`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'number' && (
                    <input
                      type="number"
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${inputClass} w-full`}
                      placeholder={field.placeholder || `请输入${field.title}`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'date' && (
                    <input
                      type="date"
                      data-testid={tid(`form-input-${field.key}`)}
                      className={`${inputClass} w-full`}
                      value={formData[field.key] ?? field.default ?? ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    />
                  )}

                  {field.type === 'select' && (
                    <div className="flex gap-2 flex-wrap">
                      {(field.options || []).map(option => (
                        <button
                          key={option}
                          type="button"
                          data-testid={tid(`form-option-${field.key}-${option}`)}
                          onClick={() => setFormData(prev => ({ ...prev, [field.key]: option }))}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                            formData[field.key] === option
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                              : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  )}

                  {field.type === 'radio' && (
                    <div className="flex gap-4 flex-wrap py-1.5">
                      {(field.options || []).map(option => (
                        <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                          <input
                            type="radio"
                            name={`${radioGroupPrefix}-${field.key}`}
                            data-testid={tid(`form-radio-${field.key}-${option}`)}
                            checked={formData[field.key] === option}
                            onChange={() => setFormData(prev => ({ ...prev, [field.key]: option }))}
                            className="accent-emerald-600"
                          />
                          {option}
                        </label>
                      ))}
                    </div>
                  )}

                  {field.type === 'checkbox' && (
                    <div className="flex gap-4 flex-wrap py-1.5">
                      {(field.options || []).map(option => {
                        const selected: string[] = Array.isArray(formData[field.key]) ? formData[field.key] : [];
                        return (
                          <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              data-testid={tid(`form-checkbox-${field.key}-${option}`)}
                              checked={selected.includes(option)}
                              onChange={e => {
                                const next = e.target.checked
                                  ? [...selected, option]
                                  : selected.filter(item => item !== option);
                                setFormData(prev => ({ ...prev, [field.key]: next }));
                              }}
                              className="accent-emerald-600"
                            />
                            {option}
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {field.type === 'dateRange' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        data-testid={tid(`form-daterange-start-${field.key}`)}
                        className={`${inputClass} flex-1 min-w-0`}
                        value={formData[field.key]?.start || ''}
                        onChange={e => setFormData(prev => ({
                          ...prev,
                          [field.key]: { start: e.target.value, end: prev[field.key]?.end || '' },
                        }))}
                      />
                      <span className="text-xs text-slate-400 shrink-0">~</span>
                      <input
                        type="date"
                        data-testid={tid(`form-daterange-end-${field.key}`)}
                        className={`${inputClass} flex-1 min-w-0`}
                        value={formData[field.key]?.end || ''}
                        onChange={e => setFormData(prev => ({
                          ...prev,
                          [field.key]: { start: prev[field.key]?.start || '', end: e.target.value },
                        }))}
                      />
                    </div>
                  )}

                  {field.type === 'user' && (() => {
                    const keyword = userFieldKeywords[field.key] || '';
                    const selectedUserId = String(formData[field.key] ?? '');
                    const filteredUsers = oaUsers.filter(
                      (user) => matchesPersonKeyword(user, keyword) || String(user.id) === selectedUserId,
                    );
                    return (
                      <div className="space-y-1.5">
                        <div className="relative">
                          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            data-testid={tid(`form-user-search-${field.key}`)}
                            className={`${inputClass} w-full pl-8 py-1.5 text-xs`}
                            placeholder="搜索姓名 / 拼音全拼 / 首字母（如 zs）"
                            value={keyword}
                            onChange={e => onUserFieldKeywordChange(field.key, e.target.value)}
                          />
                        </div>
                        <select
                          data-testid={tid(`form-user-${field.key}`)}
                          className={`${inputClass} w-full`}
                          value={formData[field.key] || ''}
                          onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                        >
                          <option value="">请选择人员</option>
                          {filteredUsers.map(user => (
                            <option key={user.id} value={String(user.id)}>
                              {user.name}{user.department ? `（${user.department}）` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}

                  {field.type === 'department' && (
                    <select
                      data-testid={tid(`form-department-${field.key}`)}
                      className={`${inputClass} w-full`}
                      value={formData[field.key] || ''}
                      onChange={e => setFormData(prev => ({ ...prev, [field.key]: e.target.value }))}
                    >
                      <option value="">请选择部门</option>
                      {departments.map(dept => (
                        <option key={dept} value={dept}>{dept}</option>
                      ))}
                    </select>
                  )}

                  {field.type === 'table' && (() => {
                    const columns = Array.isArray(field.columns) ? field.columns : [];
                    const rows: Record<string, any>[] = Array.isArray(formData[field.key]) ? formData[field.key] : [];
                    const updateRows = (nextRows: Record<string, any>[]) => {
                      setFormData(prev => ({ ...prev, [field.key]: nextRows }));
                    };
                    const updateCell = (rowIndex: number, colKey: string, value: string) => {
                      updateRows(rows.map((row, i) => (i === rowIndex ? { ...row, [colKey]: value } : row)));
                    };
                    return (
                      <div
                        data-testid={tid(`form-table-${field.key}`)}
                        className="overflow-x-auto rounded-lg border border-slate-200"
                      >
                        <table className="min-w-full text-xs">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              {columns.map(col => (
                                <th key={col.key} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                                  {col.title || col.key}
                                  {col.required && <span className="text-red-400"> *</span>}
                                </th>
                              ))}
                              <th className="px-2 py-2 w-10" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {rows.length === 0 ? (
                              <tr>
                                <td colSpan={columns.length + 1} className="px-3 py-4 text-center text-slate-400">
                                  暂无明细，请点击下方「添加一行」
                                </td>
                              </tr>
                            ) : rows.map((row, rowIndex) => (
                              <tr key={rowIndex} data-testid={tid(`form-table-row-${field.key}-${rowIndex}`)}>
                                {columns.map(col => (
                                  <td key={col.key} className="px-2 py-2 align-top">
                                    {col.type === 'select' ? (
                                      <select
                                        data-testid={tid(`form-table-cell-${field.key}-${rowIndex}-${col.key}`)}
                                        className={`${inputClass} w-full min-w-[100px]`}
                                        value={row[col.key] ?? ''}
                                        onChange={e => updateCell(rowIndex, col.key, e.target.value)}
                                      >
                                        <option value="">请选择</option>
                                        {(col.options || []).map(option => (
                                          <option key={option} value={option}>{option}</option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
                                        data-testid={tid(`form-table-cell-${field.key}-${rowIndex}-${col.key}`)}
                                        className={`${inputClass} w-full min-w-[90px]`}
                                        placeholder={col.title || col.key}
                                        value={row[col.key] ?? ''}
                                        onChange={e => updateCell(rowIndex, col.key, e.target.value)}
                                      />
                                    )}
                                  </td>
                                ))}
                                <td className="px-2 py-2 align-top">
                                  <button
                                    type="button"
                                    data-testid={tid(`form-table-remove-${field.key}-${rowIndex}`)}
                                    onClick={() => updateRows(rows.filter((_, i) => i !== rowIndex))}
                                    title="删除行"
                                    className="p-1.5 rounded-lg text-red-400 hover:bg-red-50"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="border-t border-slate-100 p-2">
                          <button
                            type="button"
                            data-testid={tid(`form-table-add-${field.key}`)}
                            onClick={() => updateRows([...rows, {}])}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                          >
                            <Plus size={13} /> 添加一行
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {field.type === 'attachment' && (
                    <div>
                      {(fieldAttachments[field.key] || []).length > 0 && (
                        <div className="mb-2 space-y-1">
                          {(fieldAttachments[field.key] || []).map(att => (
                            <div key={att.id} className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                              <span className="text-slate-600 truncate max-w-[300px]">{att.file_name}</span>
                              <button
                                type="button"
                                onClick={() => setFieldAttachments(prev => ({
                                  ...prev,
                                  [field.key]: (prev[field.key] || []).filter(a => a.id !== att.id),
                                }))}
                                className="text-red-400 hover:text-red-600 ml-2 shrink-0"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {uploading && uploadFileName ? (
                        <div className="w-full">
                          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                            <span className="truncate max-w-[70%]">{uploadFileName}</span>
                            <span className="font-mono text-emerald-600 font-medium">{uploadProgress}%</span>
                          </div>
                          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                            <div
                              className="bg-emerald-500 h-2 rounded-full transition-all duration-300 ease-out"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed
                          text-xs font-medium cursor-pointer transition-all
                          border-slate-300 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50/30">
                          <Upload size={14} /> 上传附件
                          <input
                            type="file"
                            className="hidden"
                            onChange={e => onAttachmentUpload(e, field.key)}
                          />
                        </label>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

interface ApproverSelectionBlockProps {
  testIdPrefix: FormTestIdPrefix;
  needs: DynamicApproverNeed[];
  selections: Record<string, string>;
  onSelectionChange: (stepKey: string, value: string) => void;
  searchKeywords: Record<string, string>;
  onSearchKeywordChange: (stepKey: string, value: string) => void;
  roleMemberOptions: Record<string, OaUserOption[]>;
  oaUsers: OaUserOption[];
}

/** v20.20.0：动态审批人选择区（v20.21.0 供发起页与退回重提复用） */
function ApproverSelectionBlock({
  testIdPrefix,
  needs,
  selections,
  onSelectionChange,
  searchKeywords,
  onSearchKeywordChange,
  roleMemberOptions,
  oaUsers,
}: ApproverSelectionBlockProps) {
  const tid = (suffix: string) => `${testIdPrefix}-${suffix}`;
  return (
    <div
      data-testid={tid('approver-selection-block')}
      className="mb-5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4"
    >
      <h4 className="text-xs font-semibold text-slate-700 mb-3">审批人选择</h4>
      <div className="space-y-3">
        {needs.map((need) => {
          const options = need.kind === 'role'
            ? (roleMemberOptions[String(need.roleId)] || [])
            : oaUsers;
          const selectId = `${testIdPrefix}-approver-select-${need.stepIndex}`;
          // v20.23.0：approverSelections / 搜索关键词统一用 stepKey 作为 key
          const selectionKey = need.stepKey || String(need.stepIndex);
          const keyword = searchKeywords[selectionKey] || '';
          const selectedUserId = String(selections[selectionKey] || '');
          const filteredOptions = options.filter(
            (user) => matchesPersonKeyword(user, keyword) || String(user.id) === selectedUserId,
          );
          return (
            <div key={selectionKey} data-testid={tid(`approver-need-${need.stepIndex}`)}>
              <label htmlFor={selectId} className="block text-xs font-medium text-slate-600 mb-1.5">
                第 {need.stepIndex + 1} 步 · {need.stepName}
                {need.kind === 'role' && need.roleName ? (
                  <span className="text-slate-400">（角色：{need.roleName}）</span>
                ) : null}
              </label>
              <div className="relative max-w-md mb-1.5">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  data-testid={tid(`approver-search-${need.stepIndex}`)}
                  className={`${inputClass} w-full pl-8 py-1.5 text-xs`}
                  placeholder="搜索姓名 / 拼音全拼 / 首字母（如 zs）"
                  value={keyword}
                  onChange={(e) => onSearchKeywordChange(selectionKey, e.target.value)}
                />
              </div>
              <select
                id={selectId}
                data-testid={selectId}
                className={`${inputClass} w-full max-w-md`}
                value={selections[selectionKey] || ''}
                onChange={(e) => onSelectionChange(selectionKey, e.target.value)}
              >
                <option value="">{need.kind === 'role' ? '请选择角色成员' : '请选择审批人'}</option>
                {filteredOptions.map((user) => (
                  <option key={String(user.id)} value={String(user.id)}>
                    {user.name}{user.department ? `（${user.department}）` : ''}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function buildLegacySteps(item: OAApproval): ApprovalStep[] {
  const stepStatus = item.status === 'approved'
    ? 'approved'
    : item.status === 'rejected'
      ? 'rejected'
      : item.status === 'pending'
        ? 'pending'
        : 'cancelled';
  return [{
    id: -Math.abs(Number(item.id) || 1),
    request_id: item.id,
    step_index: 0,
    approver_id: item.current_approver_id || '',
    approver_name: item.currentApproverName || item.current_approver_id || '历史审批人',
    action: item.status === 'approved' ? 'approve' : item.status === 'rejected' ? 'reject' : null,
    acted_at: null,
    comment: null,
    status: stepStatus,
  }];
}

// ============================================================
// 组件
// ============================================================
export default function OAApproval() {
  const authUser = useAuthUser();
  // 列表
  const [tab, setTab] = useState<'mine' | 'pending' | 'cc'>('mine');
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [approvals, setApprovals] = useState<OAApproval[]>([]);
  const [pagination, setPagination] = useState<PaginationState>({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  // 发起审批（v20.17.1：页内流程卡片选择 → 表单视图，不再弹窗）
  const [createView, setCreateView] = useState<'closed' | 'cards' | 'form'>('closed');
  const [flowSearch, setFlowSearch] = useState('');
  const [createTitle, setCreateTitle] = useState('');
  const [createType, setCreateType] = useState('');
  const [createContent, setCreateContent] = useState('');
  const [creating, setCreating] = useState(false);

  // v20.17.0：审批模板选择 + 动态表单
  const [flowDefs, setFlowDefs] = useState<FlowDefLite[]>([]);
  const [flowsLoading, setFlowsLoading] = useState(false);
  const [selectedFlowId, setSelectedFlowId] = useState('');
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [fieldAttachments, setFieldAttachments] = useState<Record<string, OAAttachment[]>>({});

  // 修改重提弹窗
  const [resubmitItem, setResubmitItem] = useState<OAApproval | null>(null);
  const [resubmitTitle, setResubmitTitle] = useState('');
  const [resubmitContent, setResubmitContent] = useState('');
  const [resubmitting, setResubmitting] = useState(false);
  // v20.21.0：退回重提支持动态表单 + 动态审批人选择
  const [resubmitFlow, setResubmitFlow] = useState<FlowDefLite | null>(null);
  const [resubmitFormData, setResubmitFormData] = useState<Record<string, any>>({});
  const [resubmitFieldAttachments, setResubmitFieldAttachments] = useState<Record<string, OAAttachment[]>>({});
  const [resubmitApproverSelections, setResubmitApproverSelections] = useState<Record<string, string>>({});
  const [resubmitApproverSearchKeywords, setResubmitApproverSearchKeywords] = useState<Record<string, string>>({});
  const [resubmitUserFieldKeywords, setResubmitUserFieldKeywords] = useState<Record<string, string>>({});
  const [resubmitLoading, setResubmitLoading] = useState(false);

  // 附件上传（v16.0：前端直传 OSS，上传链路保持不变）
  const [attachments, setAttachments] = useState<OAAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFileName, setUploadFileName] = useState('');

  // 通过 / 驳回 / 退回修改 弹窗
  const [actionDialog, setActionDialog] = useState<{ mode: 'approve' | 'reject' | 'return'; item: OAApproval } | null>(null);
  const [actionComment, setActionComment] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);

  // 详情抽屉
  const [detailItem, setDetailItem] = useState<OAApproval | null>(null);
  const [detailData, setDetailData] = useState<ApprovalDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // 处理中（撤回/删除）
  const [processing, setProcessing] = useState(false);

  const selectedFlow = flowDefs.find((flow) => String(flow.id) === selectedFlowId) || null;
  const selectedSchema: FlowFormField[] = selectedFlow && Array.isArray(selectedFlow.form_schema)
    ? selectedFlow.form_schema
    : [];
  // v20.20.0：需要发起人选择的动态审批人步骤
  // v20.22.0：按当前 formData 乐观过滤条件步骤
  const dynamicApproverNeeds = getDynamicApproverNeeds(selectedFlow, formData);
  // v20.24.0：步骤执行预览（仅当流程含 conditions 或 branch 节点时显示/计算）
  const selectedFlowHasConditional = useMemo(
    () => flowHasConditionalSteps(selectedFlow),
    [selectedFlow],
  );
  const selectedPreviewSteps = useMemo(
    () => (selectedFlowHasConditional ? previewResolvedSteps(selectedFlow, formData) : []),
    [selectedFlow, selectedFlowHasConditional, formData],
  );

  // v20.21.0：重提弹窗对应的动态表单与动态审批人
  const resubmitSchema: FlowFormField[] = resubmitFlow && Array.isArray(resubmitFlow.form_schema)
    ? resubmitFlow.form_schema
    : [];
  const resubmitApproverNeeds = getDynamicApproverNeeds(resubmitFlow, resubmitFormData);
  const resubmitFlowHasConditional = useMemo(
    () => flowHasConditionalSteps(resubmitFlow),
    [resubmitFlow],
  );
  const resubmitPreviewSteps = useMemo(
    () => (resubmitFlowHasConditional ? previewResolvedSteps(resubmitFlow, resubmitFormData) : []),
    [resubmitFlow, resubmitFlowHasConditional, resubmitFormData],
  );

  // v20.18.0：按流程名模糊搜索 + 按 category 分组（与设计器列表一致的白名单顺序）
  const searchedFlows = flowSearch.trim()
    ? flowDefs.filter((flow) =>
        flow.name.toLowerCase().includes(flowSearch.trim().toLowerCase())
      )
    : flowDefs;
  const groupedFlows = FLOW_CATEGORY_ORDER
    .map((category) => ({
      groupKey: category,
      title: category,
      emoji: FLOW_CATEGORY_EMOJI[category] || '📁',
      flows: searchedFlows.filter((flow) => resolveFlowCategory(flow) === category),
    }))
    .filter((group) => group.flows.length > 0);

  // v20.18.0：user / department 字段选项数据
  const [oaUsers, setOaUsers] = useState<OaUserOption[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  // v20.20.0：动态审批人选择
  const [approverSelections, setApproverSelections] = useState<Record<string, string>>({});
  const [roleMemberOptions, setRoleMemberOptions] = useState<Record<string, OaUserOption[]>>({});
  // v20.20.1：本地拼音搜索关键词（user 字段 / self_select 审批人）
  const [userFieldKeywords, setUserFieldKeywords] = useState<Record<string, string>>({});
  const [approverSearchKeywords, setApproverSearchKeywords] = useState<Record<string, string>>({});

  /** v20.21.0：按流程所需加载 user/department/role 选项（发起页与重提弹窗共用） */
  const loadOptionsForFlow = useCallback(async (flow: FlowDefLite | null) => {
    const schema = flow && Array.isArray(flow.form_schema) ? flow.form_schema : [];
    // 选项加载不按条件过滤，避免表单值变化后缺少可选项
    const needs = getDynamicApproverNeeds(flow, null, true);
    const tasks: Promise<void>[] = [];

    const needsUserOptions = schema.some(field => field.type === 'user')
      || needs.some(need => need.kind === 'self_select');
    if (needsUserOptions) {
      tasks.push(
        fetch('/api/oa/users?limit=200')
          .then(resp => resp.json())
          .then(json => { if (json?.success && Array.isArray(json.data)) setOaUsers(json.data); })
          .catch(() => { /* ignore */ }),
      );
    }
    if (schema.some(field => field.type === 'department')) {
      tasks.push(
        fetch('/api/oa/departments')
          .then(resp => resp.json())
          .then(json => { if (json?.success && Array.isArray(json.data)) setDepartments(json.data); })
          .catch(() => { /* ignore */ }),
      );
    }
    const roleIds = [...new Set(
      needs
        .filter(need => need.kind === 'role' && need.roleId)
        .map(need => String(need.roleId)),
    )];
    for (const roleId of roleIds) {
      tasks.push(
        fetch(`/api/oa/approval-roles/${roleId}/members?forSelect=true`)
          .then(resp => resp.json())
          .then(json => {
            if (json?.success && Array.isArray(json.data)) {
              const options: OaUserOption[] = json.data.map((user: any) => ({
                id: Number(user.id ?? user.user_id),
                name: user.name || String(user.user_id || user.id || ''),
                department: user.department,
                position: user.position,
              }));
              setRoleMemberOptions(prev => ({ ...prev, [roleId]: options }));
            }
          })
          .catch(() => { /* ignore */ }),
      );
    }
    await Promise.all(tasks);
  }, []);

  useEffect(() => {
    if (createView !== 'form') return;
    void loadOptionsForFlow(selectedFlow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createView, selectedFlowId, flowDefs]);

  // ════════════════════════════════════════════════════════
  // 加载启用中的审批流模板（发起审批时选择）
  // ════════════════════════════════════════════════════════
  const loadFlowDefs = useCallback(async () => {
    setFlowsLoading(true);
    try {
      const resp = await fetch('/api/oa/approval-flows');
      const json = await resp.json();
      if (resp.ok && json.success && Array.isArray(json.data)) {
        const list = json.data as FlowDefLite[];
        setFlowDefs(list);
        return list;
      }
    } catch {
      // 模板加载失败时保留旧版表单可用
    } finally {
      setFlowsLoading(false);
    }
    return [] as FlowDefLite[];
  }, []);

  useEffect(() => {
    const pendingLaunchFlowId = sessionStorage.getItem('oa_launch_flow_id');
    if (!pendingLaunchFlowId) return;
    sessionStorage.removeItem('oa_launch_flow_id');
    void loadFlowDefs().then((list) => {
      const flow = list.find((item) => String(item.id) === pendingLaunchFlowId);
      if (!flow) {
        toast.error('未找到指定审批模板，请手动选择');
        return;
      }
      const schema = Array.isArray(flow.form_schema) ? flow.form_schema : [];
      setCreateTitle('');
      setCreateType('');
      setCreateContent('');
      setAttachments([]);
      setFormData(buildInitialFormData(schema));
      setFieldAttachments({});
      setFlowSearch('');
      setApproverSelections({});
      setRoleMemberOptions({});
      setUserFieldKeywords({});
      setApproverSearchKeywords({});
      setSelectedFlowId(String(flow.id));
      if (schema.length === 0) {
        setCreateType(BUSINESS_TO_TYPE_LABEL[flow.business_type] || flow.business_type);
      }
      setCreateView('form');
    });
  }, [loadFlowDefs]);

  // ════════════════════════════════════════════════════════
  // 加载列表：新引擎 API；若引擎 SQL 尚未初始化则回退旧接口
  // ════════════════════════════════════════════════════════
  const loadLegacyFallback = useCallback(async () => {
    if (tab === 'cc') {
      setApprovals([]);
      return;
    }
    try {
      const resp = await fetch(`/api/oa/approvals?tab=${tab}`);
      const json = await resp.json();
      if (resp.ok && json.success) {
        const items: OAApproval[] = (json.data || []).map((row: any) => ({
          ...row,
          source: 'legacy',
          title: row.title || '',
          type: row.type || '',
          content: row.content || '',
          attachments: row.oa_attachments || [],
          totalSteps: 1,
        }));
        setApprovals(items);
        setPagination({ page: 1, limit, total: items.length, totalPages: 1 });
      } else {
        setApprovals([]);
      }
    } catch {
      setApprovals([]);
    }
  }, [tab, limit]);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch(`/api/oa/approval-requests?tab=${tab}&page=${page}&limit=${limit}`);
      const json = await resp.json();
      if (resp.ok && json.success) {
        setApprovals(json.data || []);
        setPagination(json.pagination || {
          page,
          limit,
          total: (json.data || []).length,
          totalPages: 1,
        });
      } else if (json.code === 'ENGINE_NOT_INITIALIZED') {
        await loadLegacyFallback();
      } else {
        toast.error('加载失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('网络错误: ' + (err.message || '无法连接服务器'));
    } finally {
      setLoading(false);
    }
  }, [tab, page, limit, loadLegacyFallback]);

  useEffect(() => { loadApprovals(); }, [loadApprovals]);

  // WebSocket：接收审批抄送事件后刷新列表
  useEffect(() => {
    let socket: WebSocket | null = null;
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'approval_cc' || String(msg.type || '').startsWith('approval_')) {
            loadApprovals();
          }
        } catch {
          // ignore non-json messages
        }
      };
    } catch {
      // WebSocket 不可用时不影响主流程
    }
    return () => {
      try { socket?.close(); } catch { /* ignore */ }
    };
  }, [loadApprovals]);

  // ════════════════════════════════════════════════════════
  // v16.3: 前端直传 OSS — STS 凭证 + 分片上传 + 进度条（保持不变）
  // v20.17.0：支持动态表单 attachment 字段指定 targetFieldKey
  // v20.21.0：支持发起页与退回重提弹窗分别写入各自的字段附件状态
  // ════════════════════════════════════════════════════════
  const handleAttachmentUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetFieldKey?: string,
    context: 'create' | 'resubmit' = 'create',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setUploadProgress(0);
    setUploadFileName(file.name);
    const inputEl = e.target;

    try {
      const tokenResp = await fetch('/api/oa/oss-token');
      const tokenJson = await tokenResp.json();
      if (!tokenJson.success) {
        toast.error('获取上传凭证失败: ' + (tokenJson.error || '未知错误'));
        return;
      }
      const { credentials, region, bucket } = tokenJson;

      const OSS = (await import('ali-oss')).default;
      const client = new OSS({
        region,
        accessKeyId: credentials.accessKeyId,
        accessKeySecret: credentials.accessKeySecret,
        stsToken: credentials.securityToken,
        bucket,
        secure: true,
      });

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const ossKey = `oa_attachments/${year}/${month}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${file.name}`;

      const startTime = Date.now();
      await client.multipartUpload(ossKey, file, {
        progress: (p: number) => {
          setUploadProgress(Math.floor(p * 100));
        },
      });
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      const saveResp = await fetch('/api/oa/attachments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          file_name: file.name,
          oss_key: ossKey,
          file_size: file.size,
        }),
      });
      const saveJson = await saveResp.json();
      if (saveJson.success) {
        if (targetFieldKey) {
          if (context === 'resubmit') {
            setResubmitFieldAttachments(prev => ({
              ...prev,
              [targetFieldKey]: [...(prev[targetFieldKey] || []), saveJson.data],
            }));
          } else {
            setFieldAttachments(prev => ({
              ...prev,
              [targetFieldKey]: [...(prev[targetFieldKey] || []), saveJson.data],
            }));
          }
        } else {
          setAttachments(prev => [...prev, saveJson.data]);
        }
        toast.success('附件上传成功 (' + formatSize(file.size) + ', 耗时 ' + elapsed + 's)');
      } else {
        toast.error('文件已上传但记录失败: ' + (saveJson.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('上传失败: ' + (err.message || '网络错误'));
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadFileName('');
      if (inputEl) inputEl.value = '';
    }
  };

  // ════════════════════════════════════════════════════════
  // 附件下载
  // ════════════════════════════════════════════════════════
  const handleDownload = async (attachment: OAAttachment) => {
    try {
      const resp = await fetch(`/api/oa/attachments/${attachment.id}/download`);
      const json = await resp.json();
      if (json.success && json.signedUrl) {
        const a = document.createElement('a');
        a.href = json.signedUrl;
        a.download = attachment.file_name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        toast.error('下载失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('下载异常: ' + (err.message || '无法连接服务器'));
    }
  };

  // ════════════════════════════════════════════════════════
  // 发起审批（新引擎，v20.17.0 支持模板选择 + 动态表单）
  // ════════════════════════════════════════════════════════
  const resetCreateFormState = () => {
    setCreateTitle('');
    setCreateType('');
    setCreateContent('');
    setAttachments([]);
    setSelectedFlowId('');
    setFlowSearch('');
    setFormData({});
    setFieldAttachments({});
    setApproverSelections({});
    setRoleMemberOptions({});
    setUserFieldKeywords({});
    setApproverSearchKeywords({});
  };

  /** 进入「流程选择」卡片视图 */
  const openCreateModal = () => {
    resetCreateFormState();
    setCreateView('cards');
    void loadFlowDefs();
  };

  const closeCreateView = () => {
    setCreateView('closed');
    resetCreateFormState();
  };

  const handleSelectFlow = (flowIdValue: string) => {
    setSelectedFlowId(flowIdValue);
    setCreateTitle('');
    setCreateType('');
    setCreateContent('');
    setFieldAttachments({});
    setAttachments([]);
    setApproverSelections({});
    setRoleMemberOptions({});
    setUserFieldKeywords({});
    setApproverSearchKeywords({});
    const flow = flowDefs.find((item) => String(item.id) === flowIdValue);
    if (!flow) {
      setFormData({});
      return;
    }
    const schema = Array.isArray(flow.form_schema) ? flow.form_schema : [];
    setFormData(buildInitialFormData(schema));
    if (schema.length === 0) {
      const mappedType = BUSINESS_TO_TYPE_LABEL[flow.business_type];
      if (mappedType) setCreateType(mappedType);
      else if (flow.business_type.startsWith('custom_')) setCreateType(flow.business_type);
    }
  };

  /** 点击流程卡片：直接进入该流程的表单视图（页内切换，不弹窗） */
  const handlePickFlowCard = (flow: FlowDefLite) => {
    handleSelectFlow(String(flow.id));
    setCreateView('form');
  };

  /** 旧版快速发起（不使用模板） */
  const handlePickLegacyQuick = () => {
    handleSelectFlow('');
    setCreateView('form');
  };

  const validateDynamicForm = (): string[] => (
    validateDynamicFormFields(selectedSchema, formData, fieldAttachments)
  );

  const handleCreate = async () => {
    if (uploading) {
      toast.error('请等待附件上传完成后再提交');
      return;
    }

    const usingDynamicForm = Boolean(selectedFlow && selectedSchema.length > 0);

    // v20.20.0：动态审批人选择校验（v20.23.0 用 stepKey 作为 key）
    if (dynamicApproverNeeds.length > 0) {
      const missingNeed = dynamicApproverNeeds.find(
        need => !String(approverSelections[need.stepKey] || '').trim(),
      );
      if (missingNeed) {
        toast.error(`请选择第 ${missingNeed.stepIndex + 1} 步审批人：${missingNeed.stepName}`);
        return;
      }
    }

    if (usingDynamicForm) {
      const missing = validateDynamicForm();
      if (missing.length > 0) {
        toast.error(`缺少必填字段：${missing.join('、')}`);
        return;
      }
    } else {
      if (!createTitle.trim()) { toast.error('请填写审批标题'); return; }
      if (!createType) { toast.error('请选择审批类型'); return; }
    }

    setCreating(true);
    try {
      let requestBody: Record<string, any>;
      if (usingDynamicForm && selectedFlow) {
        const submission = buildDynamicFormSubmission(selectedSchema, formData, fieldAttachments);
        requestBody = {
          flow_id: selectedFlow.id,
          business_type: selectedFlow.business_type,
          title: submission.derivedTitle || selectedFlow.name,
          content: '',
          form_data: submission.formData,
          attachmentIds: submission.attachmentIds,
        };
      } else {
        requestBody = {
          title: createTitle.trim(),
          type: createType,
          content: createContent.trim(),
          attachmentIds: attachments.map(a => a.id),
        };
        if (selectedFlow) requestBody.flow_id = selectedFlow.id;
      }

      if (dynamicApproverNeeds.length > 0) {
        // v20.23.0：approverSelections 的 key 使用 stepKey（老模板无 key 时为展开索引）
        requestBody.approverSelections = Object.fromEntries(
          dynamicApproverNeeds.map(need => [
            need.stepKey,
            String(approverSelections[need.stepKey] || '').trim(),
          ]),
        );
      }

      const resp = await fetch('/api/oa/approval-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success('审批已提交');
        setCreateView('closed');
        resetCreateFormState();
        setTab('mine');
        setPage(1);
        loadApprovals();
      } else {
        toast.error('提交失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('提交异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setCreating(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 修改重提（v20.21.0：支持动态表单 + 动态审批人重新解析）
  // ════════════════════════════════════════════════════════
  const resetResubmitState = () => {
    setResubmitItem(null);
    setResubmitFlow(null);
    setResubmitTitle('');
    setResubmitContent('');
    setResubmitFormData({});
    setResubmitFieldAttachments({});
    setResubmitApproverSelections({});
    setResubmitApproverSearchKeywords({});
    setResubmitUserFieldKeywords({});
    setResubmitLoading(false);
    setAttachments([]);
  };

  const closeResubmitModal = () => {
    resetResubmitState();
  };

  const openResubmitModal = async (item: OAApproval) => {
    const payload: Record<string, any> = isRecord(item.payload) ? item.payload : {};
    setResubmitItem(item);
    setResubmitTitle(String(payload.title || item.title || ''));
    setResubmitContent(String(payload.content ?? item.content ?? ''));
    setAttachments(
      Array.isArray(item.attachments)
        ? item.attachments
        : Array.isArray(payload.attachments)
          ? payload.attachments as OAAttachment[]
          : [],
    );
    setResubmitFlow(null);
    setResubmitFormData({});
    setResubmitFieldAttachments({});
    setResubmitApproverSelections({});
    setResubmitApproverSearchKeywords({});
    setResubmitUserFieldKeywords({});
    setResubmitLoading(true);

    try {
      const rawFlowId = item.flow_id ?? payload.flow_id;
      const flowId = rawFlowId !== undefined && rawFlowId !== null && String(rawFlowId).trim() !== ''
        ? String(rawFlowId).trim()
        : '';
      let flow: FlowDefLite | null = null;

      if (flowId) {
        let list = flowDefs;
        if (list.length === 0) {
          list = await loadFlowDefs();
        }
        flow = list.find((candidate) => String(candidate.id) === flowId) || null;
        if (!flow) {
          try {
            const resp = await fetch(`/api/oa/approval-flow-defs/${flowId}`);
            const json = await resp.json();
            if (resp.ok && json.success && json.data) {
              flow = json.data as FlowDefLite;
            }
          } catch {
            // 模板详情加载失败时走 payload 快照兜底
          }
        }
      }

      if (!flow && (Array.isArray(payload.form_schema) || Array.isArray(payload.resolved_steps))) {
        flow = {
          id: Number(flowId) || 0,
          name: String(payload.flow_name || item.title || ''),
          business_type: String(item.business_type || 'other'),
          steps: [],
          form_schema: Array.isArray(payload.form_schema)
            ? payload.form_schema as FlowFormField[]
            : [],
        };
      }

      setResubmitFlow(flow);

      const schema = flow && Array.isArray(flow.form_schema) ? flow.form_schema : [];
      let initializedFormData: Record<string, any> = isRecord(payload.form_data) ? payload.form_data : {};
      if (schema.length > 0) {
        const saved = isRecord(payload.form_data) ? payload.form_data : {};
        const payloadAttachments: OAAttachment[] = Array.isArray(payload.attachments)
          ? payload.attachments as OAAttachment[]
          : [];
        const nextData: Record<string, any> = buildInitialFormData(schema);
        const nextFieldAttachments: Record<string, OAAttachment[]> = {};
        for (const field of schema) {
          if (field.type === 'description') continue;
          if (Object.prototype.hasOwnProperty.call(saved, field.key)) {
            nextData[field.key] = cloneFormValue(saved[field.key]);
          }
          if (field.type === 'attachment') {
            const rawIds = saved[field.key];
            const ids = (Array.isArray(rawIds) ? rawIds : rawIds !== undefined && rawIds !== null ? [rawIds] : [])
              .map(Number)
              .filter((id) => Number.isInteger(id) && id > 0);
            nextData[field.key] = ids;
            nextFieldAttachments[field.key] = ids
              .map((id) => payloadAttachments.find((att) => Number(att.id) === id))
              .filter((att): att is OAAttachment => Boolean(att));
          }
        }
        initializedFormData = nextData;
        setResubmitFormData(nextData);
        setResubmitFieldAttachments(nextFieldAttachments);
      }

      // v20.22.0：按重提表单值过滤当前需要选择的动态审批人步骤
      // v20.23.0：支持分支节点展开 + 按 stepKey 回填（老模板回退索引位置）
      const needs = getDynamicApproverNeeds(flow, initializedFormData);
      if (needs.length > 0) {
        const resolved = Array.isArray(payload.resolved_steps) ? payload.resolved_steps : [];
        const selections: Record<string, string> = {};
        for (const need of needs) {
          const matchedByKey = resolved.find(
            (candidate: any) => isRecord(candidate) && String(candidate.key ?? '').trim() === need.stepKey,
          );
          const resolvedStep = isRecord(matchedByKey)
            ? matchedByKey
            : (isRecord(resolved[need.stepIndex]) ? resolved[need.stepIndex] : null);
          const approverObj = isRecord(resolvedStep?.approver) ? resolvedStep.approver : null;
          const rawUserId = approverObj?.id
            ?? resolvedStep?.approver_id
            ?? (typeof resolvedStep?.approver === 'string' ? resolvedStep.approver : '');
          if (rawUserId !== undefined && rawUserId !== null && String(rawUserId).trim() !== '') {
            selections[need.stepKey] = String(rawUserId).trim();
          }
        }
        setResubmitApproverSelections(selections);
      }

      void loadOptionsForFlow(flow);
    } finally {
      setResubmitLoading(false);
    }
  };

  const handleResubmit = async () => {
    if (!resubmitItem) return;
    if (uploading) {
      toast.error('请等待附件上传完成后再提交');
      return;
    }

    const usingDynamicForm = Boolean(resubmitFlow && resubmitSchema.length > 0);

    if (resubmitApproverNeeds.length > 0) {
      const missingNeed = resubmitApproverNeeds.find(
        need => !String(resubmitApproverSelections[need.stepKey] || '').trim(),
      );
      if (missingNeed) {
        toast.error(`请选择第 ${missingNeed.stepIndex + 1} 步审批人：${missingNeed.stepName}`);
        return;
      }
    }

    if (usingDynamicForm) {
      const missing = validateDynamicFormFields(resubmitSchema, resubmitFormData, resubmitFieldAttachments);
      if (missing.length > 0) {
        toast.error(`缺少必填字段：${missing.join('、')}`);
        return;
      }
    } else if (!resubmitTitle.trim()) {
      toast.error('请填写审批标题');
      return;
    }

    setResubmitting(true);
    try {
      let requestBody: Record<string, any>;
      if (usingDynamicForm && resubmitFlow) {
        const submission = buildDynamicFormSubmission(
          resubmitSchema,
          resubmitFormData,
          resubmitFieldAttachments,
        );
        requestBody = {
          flow_id: resubmitFlow.id,
          business_type: resubmitFlow.business_type || resubmitItem.business_type,
          title: submission.derivedTitle || resubmitFlow.name || resubmitItem.title,
          form_data: submission.formData,
          attachmentIds: submission.attachmentIds,
        };
      } else {
        requestBody = {
          title: resubmitTitle.trim(),
          content: resubmitContent.trim(),
          attachmentIds: attachments.map(a => a.id),
        };
        if (resubmitFlow) {
          requestBody.flow_id = resubmitFlow.id;
          requestBody.business_type = resubmitFlow.business_type;
        }
      }

      if (resubmitApproverNeeds.length > 0) {
        // v20.23.0：重提时同样以 stepKey 作为 approverSelections key
        requestBody.approverSelections = Object.fromEntries(
          resubmitApproverNeeds.map(need => [
            need.stepKey,
            String(resubmitApproverSelections[need.stepKey] || '').trim(),
          ]),
        );
      }

      const resp = await fetch(`/api/oa/approval-requests/${resubmitItem.id}/resubmit`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.data?.message || '已重新提交');
        closeResubmitModal();
        loadApprovals();
      } else {
        toast.error('重提失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('重提异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setResubmitting(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 通过 / 驳回 / 退回修改（弹窗确认）
  // ════════════════════════════════════════════════════════
  const openActionDialog = (mode: 'approve' | 'reject' | 'return', item: OAApproval) => {
    setActionComment('');
    setActionDialog({ mode, item });
  };

  const submitAction = async () => {
    if (!actionDialog) return;
    const { mode, item } = actionDialog;
    const comment = actionComment.trim();
    const isLegacy = item.source === 'legacy';
    const requiresReason = mode !== 'approve' && !isLegacy;
    if (requiresReason && !comment) {
      toast.error(mode === 'reject' ? '驳回必须填写原因' : '退回修改必须填写原因');
      return;
    }

    setActionSubmitting(true);
    try {
      let resp: Response;
      if (isLegacy) {
        const legacyPath = mode === 'approve' ? 'approve' : 'reject';
        resp = await fetch(`/api/oa/approvals/${item.id}/${legacyPath}`, { method: 'PUT' });
      } else {
        resp = await fetch(`/api/oa/approval-requests/${item.id}/${mode}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ comment, reason: comment }),
        });
      }
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.data?.message || (mode === 'approve' ? '已通过' : mode === 'reject' ? '已驳回' : '已退回修改'));
        setActionDialog(null);
        setActionComment('');
        loadApprovals();
      } else {
        toast.error('操作失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('操作异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setActionSubmitting(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 撤回（新引擎）/ 删除（旧版接口）
  // ════════════════════════════════════════════════════════
  const handleCancel = async (item: OAApproval) => {
    if (processing) return;
    if (!window.confirm('确定要撤回该审批吗？撤回后不可恢复。')) return;
    setProcessing(true);
    try {
      const resp = await fetch(`/api/oa/approval-requests/${item.id}/cancel`, { method: 'POST' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success(json.data?.message || '审批已撤回');
        loadApprovals();
      } else {
        toast.error('撤回失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('撤回异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteLegacy = async (item: OAApproval) => {
    if (processing) return;
    if (!window.confirm('确定要删除该历史审批记录吗？该操作不可逆。')) return;
    setProcessing(true);
    try {
      const resp = await fetch(`/api/oa/approvals/${item.id}`, { method: 'DELETE' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        toast.success('审批记录已删除');
        loadApprovals();
      } else {
        toast.error('删除失败: ' + (json.error || '未知错误'));
      }
    } catch (err: any) {
      toast.error('删除异常: ' + (err.message || '无法连接服务器'));
    } finally {
      setProcessing(false);
    }
  };

  // ════════════════════════════════════════════════════════
  // 抄送已读
  // ════════════════════════════════════════════════════════
  const markCcRead = async (item: OAApproval) => {
    if (!item.ccId || item.ccReadAt) return;
    try {
      const resp = await fetch(`/api/oa/approval-requests/${item.id}/cc/${item.ccId}/read`, { method: 'POST' });
      const json = await resp.json();
      if (resp.ok && json.success) {
        setApprovals(prev => prev.map(a => (
          a.id === item.id && a.source === item.source
            ? { ...a, ccReadAt: json.data?.read_at || new Date().toISOString() }
            : a
        )));
        if (detailItem && detailItem.id === item.id && detailItem.source === item.source) {
          setDetailItem(prev => (prev ? { ...prev, ccReadAt: json.data?.read_at || new Date().toISOString() } : prev));
        }
      }
    } catch {
      // ignore
    }
  };

  // ════════════════════════════════════════════════════════
  // 审批详情抽屉
  // ════════════════════════════════════════════════════════
  const openDetail = async (item: OAApproval) => {
    setDetailItem(item);
    setDetailData(null);
    setDetailLoading(true);
    try {
      if (item.source === 'legacy') {
        setDetailData({
          request: item,
          steps: buildLegacySteps(item),
          cc: [],
        });
      } else {
        const resp = await fetch(`/api/oa/approval-requests/${item.id}`);
        const json = await resp.json();
        if (!resp.ok || !json.success) {
          throw new Error(json.error || '加载详情失败');
        }
        setDetailData(json.data);
        if (tab === 'cc' && item.ccId && !item.ccReadAt) {
          await markCcRead(item);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || '加载审批详情失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setDetailItem(null);
    setDetailData(null);
    setDetailLoading(false);
  };

  const currentPage = pagination.page || page;
  const totalPages = pagination.totalPages || 1;

  // ============================================================
  // 渲染
  // ============================================================
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {/* ── 标题 ── */}
      <div className="px-4 md:px-6 py-4 md:py-5 border-b border-slate-200 bg-white">
        <div className="flex items-center gap-3">
          <div className="size-9 rounded-xl bg-emerald-50 flex items-center justify-center">
            <ClipboardList size={20} className="text-emerald-600" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">📋 OA 审批</h1>
            <p className="text-xs text-slate-500 mt-0.5">通用审批流引擎 · 多级审批 · 附件存阿里云 OSS</p>
          </div>
          <div className="ml-auto">
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 font-mono font-medium border border-emerald-100">v20.31.1</span>
          </div>
        </div>
      </div>

      <div className="px-4 md:px-6 py-5 max-w-[1200px]">
        {/* Tab + 发起按钮 */}
        <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
          <div className="flex items-center gap-1 bg-white rounded-xl border border-slate-200 p-1">
            <button
              data-testid="oa-tab-mine"
              onClick={() => { setTab('mine'); setPage(1); setCreateView('closed'); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                tab === 'mine' ? 'bg-emerald-50 text-emerald-700' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <FileText size={15} />
              我发起的
            </button>
            <button
              data-testid="oa-tab-pending"
              onClick={() => { setTab('pending'); setPage(1); setCreateView('closed'); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                tab === 'pending' ? 'bg-amber-50 text-amber-700' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Clock size={15} />
              待我审批
              {tab === 'pending' && approvals.filter(a => a.status === 'pending').length > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-200 text-amber-800 font-bold">
                  {approvals.filter(a => a.status === 'pending').length}
                </span>
              )}
            </button>
            <button
              data-testid="oa-tab-cc"
              onClick={() => { setTab('cc'); setPage(1); setCreateView('closed'); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                tab === 'cc' ? 'bg-sky-50 text-sky-700' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Bell size={15} />
              抄送我的
              {tab === 'cc' && approvals.filter(a => !a.ccReadAt).length > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-200 text-sky-800 font-bold">
                  {approvals.filter(a => !a.ccReadAt).length}
                </span>
              )}
            </button>
          </div>

          <button
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-medium
                       hover:bg-emerald-500 transition-all flex items-center gap-2 shadow-sm shadow-emerald-200"
          >
            <Plus size={16} />
            发起审批
          </button>
        </div>

        {/* v20.17.1：流程选择卡片网格（点击卡片直接进入动态表单，不再弹窗） */}
        {createView === 'cards' && (
          <div
            data-testid="oa-flow-picker"
            className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 md:p-6"
          >
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Send size={16} className="text-emerald-600" />
                  选择审批流程
                </h2>
                <p className="text-xs text-slate-500 mt-1">点击流程卡片，直接进入对应表单发起审批</p>
              </div>
              <button
                type="button"
                onClick={closeCreateView}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors"
              >
                <ChevronLeft size={14} />
                返回列表
              </button>
            </div>

            {/* 流程名模糊搜索 */}
            <div className="relative max-w-md mb-5">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                data-testid="oa-flow-search"
                value={flowSearch}
                onChange={e => setFlowSearch(e.target.value)}
                placeholder="搜索流程名称…"
                className={`${inputClass} w-full pl-9`}
              />
            </div>

            {flowsLoading ? (
              <div className="flex items-center justify-center py-16 text-slate-400 gap-2 text-sm">
                <Loader2 size={20} className="animate-spin" />
                正在加载审批流程…
              </div>
            ) : (
              <>
                {groupedFlows.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
                    <ClipboardList size={36} className="text-slate-200" />
                    <p className="text-sm">
                      {flowSearch.trim() ? '未找到匹配的审批流程' : '暂无启用中的审批流程'}
                    </p>
                  </div>
                )}
                {groupedFlows.map(group => (
                  <section
                    key={group.groupKey}
                    data-testid={`oa-flow-group-${group.groupKey}`}
                    className="mb-5 last:mb-2"
                  >
                    <h3 className="text-xs font-medium text-slate-400 mb-2.5 px-0.5 flex items-center gap-1.5">
                      <span>{group.emoji}</span>
                      <span>{group.title}</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {group.flows.map(flow => {
                        const isEmptySchema = !Array.isArray(flow.form_schema) || flow.form_schema.length === 0;
                        return (
                          <button
                            key={flow.id}
                            type="button"
                            data-testid={`oa-flow-card-${flow.id}`}
                            onClick={() => handlePickFlowCard(flow)}
                            className="group text-left p-4 rounded-xl border border-slate-200 bg-white
                                       hover:border-emerald-300 hover:shadow-md hover:bg-emerald-50/20
                                       transition-all flex items-start gap-3"
                          >
                            <div className="size-10 shrink-0 rounded-xl bg-slate-50 group-hover:bg-emerald-50 flex items-center justify-center text-xl">
                              {FLOW_CATEGORY_EMOJI[resolveFlowCategory(flow)] || '📁'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-slate-800 truncate">{flow.name}</span>
                                {isEmptySchema && (
                                  <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                                    旧版表单
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 mt-1 truncate">
                                {flow.description || '暂无流程说明'}
                              </p>
                              <p className="text-[11px] text-slate-400 mt-1.5">
                                {flowStepSummary(flow)}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}

                {/* 旧版快速发起入口（不使用模板） */}
                <button
                  type="button"
                  data-testid="oa-flow-card-legacy-quick"
                  onClick={handlePickLegacyQuick}
                  className="w-full mt-2 text-left p-4 rounded-xl border border-dashed border-slate-300
                             hover:border-emerald-300 hover:bg-emerald-50/20 transition-all flex items-center gap-3"
                >
                  <div className="size-10 shrink-0 rounded-xl bg-slate-50 flex items-center justify-center text-xl">📝</div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-700">旧版快速发起</div>
                    <p className="text-xs text-slate-400 mt-1">不使用审批流模板，直接填写标题 / 类型 / 说明 / 附件</p>
                  </div>
                </button>
              </>
            )}
          </div>
        )}

        {/* 审批列表 */}
        {createView === 'closed' && (
          <>
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={32} className="animate-spin text-slate-300" />
            </div>
          ) : approvals.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-400 gap-3">
              <ClipboardList size={48} className="text-slate-200" />
              <p className="text-sm">
                {tab === 'mine' ? '你还没有发起过审批' : tab === 'pending' ? '没有待审批的事项' : '暂无抄送给你的审批'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {approvals.map(item => {
                const itemAttachments = item.attachments || item.oa_attachments || [];
                const isLegacy = item.source === 'legacy';
                const rowKey = `${item.source || 'engine'}-${item.id}`;
                return (
                  <div key={rowKey} data-testid={`oa-item-${rowKey}`} className="p-5 hover:bg-slate-50/50 transition-colors">
                    <div className="flex items-start justify-between gap-4">
                      {/* 左侧信息 */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openDetail(item)}
                            className="text-sm font-semibold text-slate-800 hover:text-emerald-700 text-left"
                          >
                            {item.title}
                          </button>
                          {isLegacy && (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
                              旧版
                            </span>
                          )}
                          <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                            {item.type}
                          </span>
                          {statusBadge(item.status)}
                          {tab === 'cc' && item.ccId && (
                            item.ccReadAt
                              ? <span className="text-[11px] text-slate-400">已读</span>
                              : <span className="text-[11px] text-sky-600 font-medium">未读</span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-400 mt-1.5 flex-wrap">
                          <span className="flex items-center gap-1">
                            <UserCheck size={12} />
                            {item.applicant_name || item.applicant_id}
                          </span>
                          <span>{formatTime(item.created_at)}</span>
                          {item.current_approver_id && item.status === 'pending' && (
                            <span className="text-amber-600">
                              当前审批人：{item.currentApproverName || item.currentApprover?.name || item.current_approver_id}
                            </span>
                          )}
                          {typeof item.totalSteps === 'number' && item.totalSteps > 0 && !isLegacy && (
                            <span>第 {(item.current_step_index ?? 0) + 1} / {item.totalSteps} 级</span>
                          )}
                        </div>

                        {item.content && (
                          <p className="text-xs text-slate-500 mt-2 bg-slate-50 rounded-lg p-2.5 border border-slate-100 whitespace-pre-wrap">
                            {item.content}
                          </p>
                        )}

                        {item.reject_reason && (
                          <p className="text-xs text-orange-700 mt-2 bg-orange-50 rounded-lg p-2.5 border border-orange-100">
                            {item.status === 'rejected' ? '驳回原因' : '退回原因'}：{item.reject_reason}
                          </p>
                        )}

                        {itemAttachments.length > 0 && (
                          <div className="mt-2 flex items-center gap-2 flex-wrap">
                            {itemAttachments.map(att => (
                              <button
                                key={att.id}
                                onClick={() => handleDownload(att)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs
                                           bg-blue-50 text-blue-600 border border-blue-100
                                           hover:bg-blue-100 transition-colors"
                                title={`下载 ${att.file_name}`}
                              >
                                <File size={12} />
                                <span className="max-w-[120px] truncate">{att.file_name}</span>
                                <Download size={12} />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 右侧操作按钮 */}
                      <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => openDetail(item)}
                          className="px-3 py-1.5 rounded-lg bg-slate-50 text-slate-600 text-xs font-medium hover:bg-slate-100 border border-slate-200 transition-colors"
                        >
                          详情
                        </button>

                        {/* 待我审批：通过 / 驳回 / 退回修改 */}
                        {tab === 'pending' && item.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openActionDialog('approve', item)}
                              disabled={processing}
                              className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-600 text-xs font-medium
                                         hover:bg-emerald-100 border border-emerald-200 transition-colors
                                         flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <CheckCircle size={13} />
                              通过
                            </button>
                            <button
                              type="button"
                              onClick={() => openActionDialog('reject', item)}
                              disabled={processing}
                              className="px-3 py-1.5 rounded-lg bg-red-50 text-red-500 text-xs font-medium
                                         hover:bg-red-100 border border-red-200 transition-colors
                                         flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <Ban size={13} />
                              驳回
                            </button>
                            {!isLegacy && (
                              <button
                                type="button"
                                onClick={() => openActionDialog('return', item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-orange-50 text-orange-600 text-xs font-medium
                                           hover:bg-orange-100 border border-orange-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Undo2 size={13} />
                                退回修改
                              </button>
                            )}
                          </>
                        )}

                        {/* 我发起的 */}
                        {tab === 'mine' && (
                          <>
                            {isLegacy ? (
                              <button
                                type="button"
                                onClick={() => handleDeleteLegacy(item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-red-50 text-red-500 text-xs font-medium
                                           hover:bg-red-100 border border-red-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Trash2 size={13} />
                                删除
                              </button>
                            ) : item.status === 'pending' ? (
                              <button
                                type="button"
                                data-testid="oa-action-cancel"
                                onClick={() => handleCancel(item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-slate-50 text-slate-600 text-xs font-medium
                                           hover:bg-slate-100 border border-slate-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Undo2 size={13} />
                                撤回
                              </button>
                            ) : item.status === 'returned' ? (
                              <button
                                type="button"
                                data-testid="oa-action-resubmit"
                                onClick={() => openResubmitModal(item)}
                                disabled={processing}
                                className="px-3 py-1.5 rounded-lg bg-orange-50 text-orange-600 text-xs font-medium
                                           hover:bg-orange-100 border border-orange-200 transition-colors
                                           flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <RotateCcw size={13} />
                                修改重提
                              </button>
                            ) : null}
                          </>
                        )}

                        {/* 抄送我的 */}
                        {tab === 'cc' && item.ccId && !item.ccReadAt && (
                          <button
                            type="button"
                            onClick={() => markCcRead(item)}
                            className="px-3 py-1.5 rounded-lg bg-sky-50 text-sky-600 text-xs font-medium
                                       hover:bg-sky-100 border border-sky-200 transition-colors"
                          >
                            标记已读
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 分页 */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 mt-4 text-xs text-slate-500">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
            >
              <ChevronLeft size={14} /> 上一页
            </button>
            <span>第 {currentPage} / {totalPages} 页（共 {pagination.total} 条）</span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
            >
              下一页 <ChevronRight size={14} />
            </button>
          </div>
        )}
          </>
        )}
      </div>

      {/* ════════════════════════════════════════════════════════ */}
      {/* 发起审批表单视图（v20.17.1：页内视图，非弹窗） */}
      {/* ════════════════════════════════════════════════════════ */}
      {createView === 'form' && (
        <div className="px-4 md:px-6 pb-6 max-w-[1200px]">
          <div
            data-testid="oa-create-form-view"
            className="bg-white rounded-2xl border border-slate-200 shadow-sm max-w-5xl p-6"
          >
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-10 shrink-0 rounded-xl bg-emerald-50 flex items-center justify-center text-xl">
                  {selectedFlow ? (FLOW_CATEGORY_EMOJI[resolveFlowCategory(selectedFlow)] || '📁') : '📝'}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <span className="truncate">{selectedFlow ? selectedFlow.name : '快速发起审批'}</span>
                    {selectedFlow && (
                      <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                        {resolveFlowCategory(selectedFlow)}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {selectedFlow
                      ? (selectedFlow.description || flowStepSummary(selectedFlow))
                      : '旧版默认表单（标题 / 类型 / 说明 / 附件）'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="oa-create-back"
                  onClick={() => setCreateView('cards')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 border border-slate-200 transition-colors"
                >
                  <ChevronLeft size={14} />
                  重选流程
                </button>
                <button
                  type="button"
                  onClick={closeCreateView}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                  aria-label="关闭发起审批"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {selectedFlow && selectedSchema.length === 0 && (
              <p className="mb-4 text-[11px] text-amber-600 rounded-lg bg-amber-50 border border-amber-100 px-3 py-2">
                当前模板使用旧版默认表单（标题 / 类型 / 说明 / 附件）
              </p>
            )}

            {selectedFlow && selectedSchema.length > 0 ? (
              <DynamicFormFields
                testIdPrefix="oa"
                schema={selectedSchema}
                formData={formData}
                setFormData={setFormData}
                fieldAttachments={fieldAttachments}
                setFieldAttachments={setFieldAttachments}
                oaUsers={oaUsers}
                departments={departments}
                userFieldKeywords={userFieldKeywords}
                onUserFieldKeywordChange={(fieldKey, value) => setUserFieldKeywords(prev => ({ ...prev, [fieldKey]: value }))}
                uploading={uploading}
                uploadProgress={uploadProgress}
                uploadFileName={uploadFileName}
                onAttachmentUpload={(e, targetFieldKey) => handleAttachmentUpload(e, targetFieldKey, 'create')}
              />
            ) : (
              <>
                <div className="mb-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    审批标题 <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    data-testid="oa-create-title"
                    className={`${inputClass} w-full`}
                    placeholder="请输入审批标题…"
                    value={createTitle}
                    onChange={e => setCreateTitle(e.target.value)}
                    autoFocus
                  />
                </div>

                <div className="mb-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    审批类型 <span className="text-red-400">*</span>
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {APPROVAL_TYPES.map(t => (
                      <button
                        key={t}
                        type="button"
                        data-testid={`oa-create-type-${t}`}
                        onClick={() => setCreateType(t)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                          createType === t
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                            : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mb-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    审批说明
                  </label>
                  <textarea
                    data-testid="oa-create-content"
                    className={`${textareaClass} w-full h-20`}
                    placeholder="可选，补充说明审批内容…"
                    value={createContent}
                    onChange={e => setCreateContent(e.target.value)}
                    maxLength={2000}
                  />
                </div>

                <div className="mb-5">
                  <label className="block text-xs font-medium text-slate-600 mb-2">
                    📎 附件（存阿里云 OSS）
                  </label>
                  {attachments.length > 0 && (
                    <div className="mb-2 space-y-1">
                      {attachments.map(att => (
                        <div key={att.id} className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                          <span className="text-slate-600 truncate max-w-[300px]">{att.file_name}</span>
                          <button
                            onClick={() => setAttachments(prev => prev.filter(a => a.id !== att.id))}
                            className="text-red-400 hover:text-red-600 ml-2 shrink-0"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {uploading && uploadFileName ? (
                    <div className="w-full">
                      <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                        <span className="truncate max-w-[70%]">{uploadFileName}</span>
                        <span className="font-mono text-emerald-600 font-medium">{uploadProgress}%</span>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-emerald-500 h-2 rounded-full transition-all duration-300 ease-out"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed
                      text-xs font-medium cursor-pointer transition-all
                      border-slate-300 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50/30">
                      <Upload size={14} /> 选择文件
                      <input type="file" className="hidden" onChange={handleAttachmentUpload} />
                    </label>
                  )}
                  {!uploading && (
                    <span className="ml-2 text-[11px] text-slate-400">不限大小 · 分片直传 OSS</span>
                  )}
                </div>
              </>
            )}

            {/* v20.24.0：步骤执行预览（表单底部、审批人选择区块上方） */}
            {selectedFlow && selectedFlowHasConditional && (
              <StepPreviewBanner steps={selectedPreviewSteps} />
            )}

            {/* v20.20.0：动态审批人选择区（v20.21.0 移到表单下方，对齐钉钉顺序） */}
            {selectedFlow && dynamicApproverNeeds.length > 0 && (
              <ApproverSelectionBlock
                testIdPrefix="oa"
                needs={dynamicApproverNeeds}
                selections={approverSelections}
                onSelectionChange={(stepKey, value) => setApproverSelections(prev => ({ ...prev, [stepKey]: value }))}
                searchKeywords={approverSearchKeywords}
                onSearchKeywordChange={(stepKey, value) => setApproverSearchKeywords(prev => ({ ...prev, [stepKey]: value }))}
                roleMemberOptions={roleMemberOptions}
                oaUsers={oaUsers}
              />
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={closeCreateView}
                className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100 transition-colors"
              >
                取消
              </button>
              <button
                data-testid="oa-create-submit"
                onClick={handleCreate}
                disabled={creating || uploading || (selectedSchema.length > 0 ? false : (!createTitle.trim() || !createType))}
                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium
                           hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed
                           transition-all flex items-center gap-1.5 shadow-sm shadow-emerald-200"
              >
                {creating ? <Loader2 size={14} className="animate-spin" /> : uploading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                {creating ? '提交中…' : uploading ? '⏳ 附件上传中，请稍候…' : '提交审批'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════ */}
      {/* 修改重提弹窗 */}
      {/* ════════════════════════════════════════════════════════ */}
      {resubmitItem && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeResubmitModal}
        >
          <div
            className={`bg-white rounded-2xl shadow-2xl w-full p-6 max-h-[92vh] overflow-y-auto ${
              resubmitSchema.length > 0 ? 'max-w-3xl' : 'max-w-lg'
            }`}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <RotateCcw size={16} className="text-orange-500" />
                修改并重新提交
              </h3>
              <button
                type="button"
                onClick={closeResubmitModal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                aria-label="关闭修改重提"
              >
                <X size={16} />
              </button>
            </div>

            {resubmitItem.reject_reason && (
              <p className="mb-4 text-xs text-orange-700 bg-orange-50 rounded-lg p-2.5 border border-orange-100">
                退回原因：{resubmitItem.reject_reason}
              </p>
            )}

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                审批类型
              </label>
              <div className="text-sm text-slate-700">{resubmitItem.type}</div>
            </div>

            {resubmitLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 size={22} className="animate-spin text-slate-300" />
              </div>
            ) : (
              <>
                {resubmitSchema.length > 0 ? (
                  <DynamicFormFields
                    testIdPrefix="oa-resubmit"
                    schema={resubmitSchema}
                    formData={resubmitFormData}
                    setFormData={setResubmitFormData}
                    fieldAttachments={resubmitFieldAttachments}
                    setFieldAttachments={setResubmitFieldAttachments}
                    oaUsers={oaUsers}
                    departments={departments}
                    userFieldKeywords={resubmitUserFieldKeywords}
                    onUserFieldKeywordChange={(fieldKey, value) => setResubmitUserFieldKeywords(prev => ({ ...prev, [fieldKey]: value }))}
                    uploading={uploading}
                    uploadProgress={uploadProgress}
                    uploadFileName={uploadFileName}
                    onAttachmentUpload={(e, targetFieldKey) => handleAttachmentUpload(e, targetFieldKey, 'resubmit')}
                  />
                ) : (
                  <>
                    <div className="mb-4">
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        审批标题 <span className="text-red-400">*</span>
                      </label>
                      <input
                        type="text"
                        data-testid="oa-resubmit-title"
                        className={`${inputClass} w-full`}
                        value={resubmitTitle}
                        onChange={e => setResubmitTitle(e.target.value)}
                      />
                    </div>

                    <div className="mb-4">
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        审批说明
                      </label>
                      <textarea
                        data-testid="oa-resubmit-content"
                        className={`${textareaClass} w-full h-20`}
                        value={resubmitContent}
                        onChange={e => setResubmitContent(e.target.value)}
                        maxLength={2000}
                      />
                    </div>

                    <div className="mb-5">
                      <label className="block text-xs font-medium text-slate-600 mb-2">
                        📎 附件（存阿里云 OSS）
                      </label>
                      {attachments.length > 0 && (
                        <div className="mb-2 space-y-1">
                          {attachments.map(att => (
                            <div key={att.id} className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                              <span className="text-slate-600 truncate max-w-[300px]">{att.file_name}</span>
                              <button
                                onClick={() => setAttachments(prev => prev.filter(a => a.id !== att.id))}
                                className="text-red-400 hover:text-red-600 ml-2 shrink-0"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {uploading && uploadFileName ? (
                        <div className="w-full">
                          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                            <span className="truncate max-w-[70%]">{uploadFileName}</span>
                            <span className="font-mono text-emerald-600 font-medium">{uploadProgress}%</span>
                          </div>
                          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                            <div
                              className="bg-emerald-500 h-2 rounded-full transition-all duration-300 ease-out"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed
                          text-xs font-medium cursor-pointer transition-all
                          border-slate-300 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50/30">
                          <Upload size={14} /> 添加附件
                          <input type="file" className="hidden" onChange={e => handleAttachmentUpload(e, undefined, 'resubmit')} />
                        </label>
                      )}
                    </div>
                  </>
                )}

                {resubmitFlow && resubmitFlowHasConditional && (
                  <StepPreviewBanner steps={resubmitPreviewSteps} />
                )}

                {resubmitFlow && resubmitApproverNeeds.length > 0 && (
                  <ApproverSelectionBlock
                    testIdPrefix="oa-resubmit"
                    needs={resubmitApproverNeeds}
                    selections={resubmitApproverSelections}
                    onSelectionChange={(stepKey, value) => setResubmitApproverSelections(prev => ({ ...prev, [stepKey]: value }))}
                    searchKeywords={resubmitApproverSearchKeywords}
                    onSearchKeywordChange={(stepKey, value) => setResubmitApproverSearchKeywords(prev => ({ ...prev, [stepKey]: value }))}
                    roleMemberOptions={roleMemberOptions}
                    oaUsers={oaUsers}
                  />
                )}
              </>
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={closeResubmitModal}
                className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100 transition-colors"
              >
                取消
              </button>
              <button
                data-testid="oa-resubmit-submit"
                onClick={handleResubmit}
                disabled={resubmitting || uploading || resubmitLoading || (resubmitSchema.length > 0 ? false : !resubmitTitle.trim())}
                className="px-5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium
                           hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed
                           transition-all flex items-center gap-1.5 shadow-sm shadow-emerald-200"
              >
                {resubmitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                {resubmitting ? '提交中…' : '重新提交'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════ */}
      {/* 通过 / 驳回 / 退回修改 确认弹窗 */}
      {/* ════════════════════════════════════════════════════════ */}
      {actionDialog && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActionDialog(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-slate-800 mb-3">
              {actionDialog.mode === 'approve' ? '通过审批' : actionDialog.mode === 'reject' ? '驳回审批' : '退回修改'}
              <span className="ml-2 font-normal text-slate-500">「{actionDialog.item.title}」</span>
            </h3>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              {actionDialog.mode === 'approve' ? '审批意见（可选）' : actionDialog.mode === 'reject' ? '驳回原因（必填）' : '退回原因（必填）'}
            </label>
            <textarea
              data-testid="oa-action-comment"
              className={`${textareaClass} w-full h-24`}
              placeholder={actionDialog.mode === 'approve' ? '可填写审批意见…' : '请填写原因…'}
              value={actionComment}
              onChange={e => setActionComment(e.target.value)}
              maxLength={2000}
              autoFocus
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setActionDialog(null)}
                className="px-4 py-2 rounded-lg text-slate-600 text-sm hover:bg-slate-100 transition-colors"
              >
                取消
              </button>
              <button
                data-testid="oa-action-submit"
                onClick={submitAction}
                disabled={actionSubmitting}
                className={`px-5 py-2 rounded-lg text-white text-sm font-medium transition-all flex items-center gap-1.5 disabled:opacity-50 ${
                  actionDialog.mode === 'approve'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : actionDialog.mode === 'reject'
                      ? 'bg-red-500 hover:bg-red-400'
                      : 'bg-orange-500 hover:bg-orange-400'
                }`}
              >
                {actionSubmitting && <Loader2 size={14} className="animate-spin" />}
                确认{actionDialog.mode === 'approve' ? '通过' : actionDialog.mode === 'reject' ? '驳回' : '退回'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════ */}
      {/* 审批详情抽屉 */}
      {/* ════════════════════════════════════════════════════════ */}
      {detailItem && (
        <div
          data-testid="oa-detail-drawer"
          className="fixed inset-0 z-[80] flex justify-end"
        >
          <div className="absolute inset-0 bg-black/40" onClick={closeDetail} />
          <div className="relative h-full w-full max-w-xl bg-white shadow-2xl overflow-y-auto">
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-200 px-5 py-4 flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-400">审批详情</p>
                <h3 className="text-base font-bold text-slate-800 truncate">{detailItem.title}</h3>
              </div>
              <button
                onClick={closeDetail}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
                aria-label="关闭详情"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {detailLoading ? (
                <div className="flex items-center justify-center py-16">
                  <Loader2 size={28} className="animate-spin text-slate-300" />
                </div>
              ) : detailData ? (
                <>
                  {/* 基本信息 */}
                  <section className="rounded-xl border border-slate-200 p-4 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                        {detailData.request.type}
                      </span>
                      {statusBadge(detailData.request.status)}
                      {detailData.request.source === 'legacy' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-500 border border-slate-200">旧版</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 space-y-1">
                      <p>发起人：{detailData.request.applicant_name || detailData.request.applicant_id}</p>
                      <p>发起时间：{formatTime(detailData.request.created_at)}</p>
                      {detailData.request.currentApproverName && detailData.request.status === 'pending' && (
                        <p>当前审批人：{detailData.request.currentApproverName}</p>
                      )}
                      {detailData.request.reject_reason && (
                        <p className="text-orange-700">
                          {detailData.request.status === 'rejected' ? '驳回原因' : '退回原因'}：{detailData.request.reject_reason}
                        </p>
                      )}
                    </div>
                    {detailData.request.content && (
                      <p className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3 border border-slate-100 whitespace-pre-wrap">
                        {detailData.request.content}
                      </p>
                    )}
                  </section>

                  {/* v20.17.0：动态表单字段值（使用 form_schema 的 title 作为 label） */}
                  {(() => {
                    const payload = detailData.request.payload && typeof detailData.request.payload === 'object'
                      ? detailData.request.payload as Record<string, any>
                      : {};
                    const rawFormData = payload.form_data;
                    if (!rawFormData || typeof rawFormData !== 'object' || Array.isArray(rawFormData)) {
                      return null;
                    }
                    const entries = Object.entries(rawFormData);
                    if (entries.length === 0) return null;
                    const schema = Array.isArray(payload.form_schema) ? payload.form_schema : [];
                    const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
                    const userLabels = payload.user_labels && typeof payload.user_labels === 'object'
                      ? payload.user_labels as Record<string, string>
                      : {};
                    const visibleEntries = entries.filter(([key]) => {
                      const fieldDef = schema.find((field: any) => field?.key === key);
                      return fieldDef?.type !== 'description';
                    });
                    if (visibleEntries.length === 0) return null;

                    return (
                      <section>
                        <h4 className="text-xs font-semibold text-slate-600 mb-2">表单信息</h4>
                        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                          {visibleEntries.map(([key, value]) => {
                            const fieldDef = schema.find((field: any) => field?.key === key);
                            const label = fieldDef?.title || key;
                            const fieldType = fieldDef?.type;
                            const isAttachment = fieldType === 'attachment' || (
                              Array.isArray(value) &&
                              value.length > 0 &&
                              value.every((item: any) => typeof item === 'number')
                            );
                            let valueNode: ReactNode;
                            if (isAttachment) {
                              const ids = (Array.isArray(value) ? value : [value])
                                .map(Number)
                                .filter(Number.isFinite);
                              const atts = attachments.filter((att: any) => ids.includes(Number(att?.id)));
                              valueNode = atts.length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                  {atts.map((att: any) => (
                                    <button
                                      key={att.id}
                                      type="button"
                                      onClick={() => handleDownload(att)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-blue-50 text-blue-600 border border-blue-100 hover:bg-blue-100 transition-colors"
                                    >
                                      <File size={12} />
                                      <span className="max-w-[180px] truncate">{att.file_name}</span>
                                      <Download size={12} />
                                    </button>
                                  ))}
                                </div>
                              ) : <span className="text-slate-400">无附件</span>;
                            } else if (fieldType === 'table') {
                              const columns: TableColumnDef[] = Array.isArray(fieldDef?.columns) ? fieldDef.columns : [];
                              const rows: Record<string, any>[] = Array.isArray(value) ? value : [];
                              valueNode = rows.length === 0 ? (
                                <span className="text-slate-400">无明细</span>
                              ) : (
                                <div
                                  data-testid={`oa-detail-table-${key}`}
                                  className="overflow-x-auto rounded-lg border border-slate-200"
                                >
                                  <table className="min-w-full text-xs">
                                    <thead className="bg-slate-50 text-slate-500">
                                      <tr>
                                        {columns.map(col => (
                                          <th key={col.key} className="px-2.5 py-1.5 text-left font-medium whitespace-nowrap">
                                            {col.title || col.key}
                                          </th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {rows.map((row, rowIndex) => (
                                        <tr key={rowIndex} data-testid={`oa-detail-table-row-${key}-${rowIndex}`}>
                                          {columns.map(col => {
                                            const cell = row?.[col.key];
                                            return (
                                              <td key={col.key} className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap">
                                                {cell === undefined || cell === null || cell === '' ? '-' : String(cell)}
                                              </td>
                                            );
                                          })}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              );
                            } else if (
                              fieldType === 'dateRange' ||
                              (value && typeof value === 'object' && !Array.isArray(value) && ('start' in (value as any) || 'end' in (value as any)))
                            ) {
                              const range = value as { start?: string; end?: string };
                              valueNode = range?.start || range?.end
                                ? <span>{range.start || '-'} ~ {range.end || '-'}</span>
                                : <span className="text-slate-400">-</span>;
                            } else if (fieldType === 'user') {
                              const uid = value === undefined || value === null ? '' : String(value);
                              valueNode = uid
                                ? <span>{userLabels[uid] || uid}</span>
                                : <span className="text-slate-400">-</span>;
                            } else if (fieldType === 'checkbox' || Array.isArray(value)) {
                              const list = Array.isArray(value) ? value : [value];
                              valueNode = list.length > 0
                                ? <span>{list.join('、')}</span>
                                : <span className="text-slate-400">-</span>;
                            } else if (value === undefined || value === null || value === '') {
                              valueNode = <span className="text-slate-400">-</span>;
                            } else {
                              valueNode = <span className="whitespace-pre-wrap break-words">{String(value)}</span>;
                            }
                            return (
                              <div key={key} data-testid={`oa-detail-form-${key}`} className="flex gap-3 px-3 py-2 text-xs">
                                <span className="w-24 shrink-0 text-slate-400">{label}</span>
                                <div className="min-w-0 flex-1 text-slate-700">{valueNode}</div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })()}

                  {/* 审批链时间线 */}
                  <section>
                    <h4 className="text-xs font-semibold text-slate-600 mb-2">审批链</h4>
                    {detailData.steps.length === 0 ? (
                      <p className="text-xs text-slate-400">暂无审批步骤</p>
                    ) : (
                      <ol className="space-y-2">
                        {detailData.steps.map(step => (
                          <li key={step.id} className="flex gap-3 rounded-xl border border-slate-200 p-3">
                            <div className="size-6 shrink-0 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold flex items-center justify-center">
                              {step.step_index + 1}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-slate-800">
                                  {step.approver_name || step.approver_id || '审批人'}
                                </span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${stepStatusClass(step.status)}`}>
                                  {stepStatusLabel(step.status)}
                                </span>
                              </div>
                              {step.acted_at && (
                                <p className="text-[11px] text-slate-400 mt-1">处理时间：{formatTime(step.acted_at)}</p>
                              )}
                              {step.comment && (
                                <p className="text-xs text-slate-600 mt-1.5 bg-slate-50 rounded-lg p-2 border border-slate-100 whitespace-pre-wrap">
                                  {step.action === 'return' ? '退回意见：' : step.action === 'reject' ? '驳回原因：' : '审批意见：'}
                                  {step.comment}
                                </p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>

                  {/* 抄送 */}
                  {detailData.cc.length > 0 && (
                    <section>
                      <h4 className="text-xs font-semibold text-slate-600 mb-2">抄送人</h4>
                      <div className="flex flex-wrap gap-2">
                        {detailData.cc.map(cc => (
                          <span key={cc.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-sky-50 text-sky-700 border border-sky-100">
                            <Bell size={12} />
                            {cc.cc_user_name || cc.cc_user_id}
                            <span className="text-[10px] text-slate-400">{cc.read_at ? '已读' : '未读'}</span>
                          </span>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* 附件 */}
                  <section>
                    <h4 className="text-xs font-semibold text-slate-600 mb-2">附件</h4>
                    {(detailData.request.attachments || []).length === 0 ? (
                      <p className="text-xs text-slate-400">无附件</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {(detailData.request.attachments || []).map(att => (
                          <button
                            key={att.id}
                            onClick={() => handleDownload(att)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-blue-50 text-blue-600 border border-blue-100 hover:bg-blue-100 transition-colors"
                          >
                            <File size={12} />
                            <span className="max-w-[200px] truncate">{att.file_name}</span>
                            <span className="text-[10px] text-blue-400">{formatSize(att.file_size)}</span>
                            <Download size={12} />
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* v20.21.0：退回态详情抽屉提供修改重提入口（支持动态表单与审批人） */}
                  {detailData.request.status === 'returned'
                    && detailData.request.source !== 'legacy'
                    && (
                      String(authUser?.id ?? '') === String(detailData.request.applicant_id || '')
                      || tab === 'mine'
                    ) && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          data-testid="oa-detail-resubmit"
                          onClick={() => {
                            const request = detailData.request;
                            closeDetail();
                            void openResubmitModal(request);
                          }}
                          className="px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-medium
                                     hover:bg-orange-400 transition-all flex items-center gap-1.5"
                        >
                          <RotateCcw size={14} />
                          修改重提
                        </button>
                      </div>
                    )}
                </>
              ) : (
                <p className="text-xs text-slate-400">暂无详情</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
````

=== tests/smoke.spec.ts 完整 ===
````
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

    // v20.31.1 版本号
    await expect(page.getByText('System v20.31.1')).toBeVisible();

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
});
````


已写入 D:\集团系统开发\senyu-dashboard\.cc-reports\senyu-v20.31.1-20261224.md
