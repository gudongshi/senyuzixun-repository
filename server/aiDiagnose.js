/**
 * AI 项目智能诊断路由 —— v20.10.0
 *
 * 挂载方式（server/index.js）：
 *   const { createAiDiagnoseRouter } = require('./aiDiagnose');
 *   app.use('/api', createAiDiagnoseRouter({
 *     supabase, supabaseAdmin, authMiddleware, callAIText,
 *   }));
 *
 * 提供：
 *   POST /api/ai/diagnose-project  { projectId }
 *
 * 数据来源：
 *   - projects（项目基本信息 + 已有 ai_analysis_result 快照）
 *   - project_wbs_nodes（WBS 节点进度）
 *   - weekly_reports / project_weekly_reports（最近一次周报）
 *
 * 结果写入：
 *   projects.ai_analysis_result.executiveDiagnosis
 *   （合并写入，保留既有 riskLevel / riskAlerts / suggestions 等字段，
 *    避免覆盖大屏风险预警与健康度所使用的数据）
 */

const express = require('express');
const { requireNonGuest } = require('./permissions');

const WBS_TABLE = 'project_wbs_nodes';
const NEW_REPORT_TABLE = 'weekly_reports';
const LEGACY_REPORT_TABLE = 'project_weekly_reports';

function parsePositiveId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function isMissingRelationError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|Could not find the table|schema cache/i.test(message)
  );
}

function numberValue(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function textValue(value, fallback = '未填写') {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  return text && text !== 'null' && text !== 'undefined' ? text : fallback;
}

function clip(value, maxLength) {
  const text = textValue(value, '');
  if (!text) return '无';
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

function parseJsonObject(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function formatMoney(value) {
  const num = numberValue(value);
  if (!num) return '未填写';
  return `${num.toLocaleString('zh-CN')} 元`;
}

function formatDateOnly(value) {
  const text = textValue(value, '');
  if (!text) return '未设置';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : text;
}

/** 项目基本信息 → Prompt 段落 */
function buildProjectSection(project) {
  const contractAmount = numberValue(project['合同金额']);
  const receivedAmount = numberValue(project['已收款']);
  const paymentRate =
    contractAmount > 0 ? Math.round((receivedAmount / contractAmount) * 100) : 0;

  return [
    `项目名称：${textValue(project['项目名称'], '未命名项目')}`,
    `合同编号：${textValue(project['合同编号'])}`,
    `项目状态：${textValue(project['项目状态'])}`,
    `服务类别：${textValue(project['服务类别'])}`,
    `项目负责人：${textValue(project['项目负责人'])}`,
    `所属部门：${textValue(project['所属部门'])}`,
    `合同金额：${formatMoney(project['合同金额'])}`,
    `已收款：${formatMoney(project['已收款'])}（回款率 ${paymentRate}%）`,
    `当前进度：${numberValue(project['当前进度'])}%`,
    `计划周期：${formatDateOnly(project['计划开始时间'])} ~ ${formatDateOnly(
      project['计划结束时间'],
    )}`,
    `最近周报日期：${formatDateOnly(project['最近周报日期'])}`,
  ].join('\n');
}

/** WBS 节点 → Prompt 段落（最多 40 个节点，避免 Prompt 过长） */
function buildWbsSection(nodes) {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return '暂无 WBS 节点数据（无法评估分解任务的执行偏差）。';
  }

  const parentIds = new Set(
    nodes
      .filter((node) => node.parent_id !== null && node.parent_id !== undefined)
      .map((node) => Number(node.parent_id)),
  );
  const leaves = nodes.filter((node) => !parentIds.has(Number(node.id)));

  let weightSum = 0;
  let weightedProgress = 0;
  for (const node of leaves) {
    const weight = numberValue(node.planned_weight) || 1;
    weightSum += weight;
    weightedProgress += weight * numberValue(node.actual_progress);
  }
  const wbsProgress =
    weightSum > 0 ? Math.round((weightedProgress / weightSum) * 10) / 10 : 0;

  const statusCounts = nodes.reduce((acc, node) => {
    const key = textValue(node.status, '未开始');
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const lines = nodes.slice(0, 40).map((node) => {
    const level = Math.max(1, numberValue(node.level) || 1);
    const indent = '　'.repeat(Math.min(level - 1, 4));
    const plannedRange =
      node.planned_start_date || node.planned_end_date
        ? `${formatDateOnly(node.planned_start_date)}~${formatDateOnly(node.planned_end_date)}`
        : '未排期';
    return `${indent}${textValue(node.node_name, '未命名节点')}｜权重 ${numberValue(
      node.planned_weight,
    )}｜进度 ${numberValue(node.actual_progress)}%｜${textValue(
      node.status,
      '未开始',
    )}｜计划 ${plannedRange}`;
  });

  const statusText = Object.entries(statusCounts)
    .map(([status, count]) => `${status} ${count}`)
    .join(' / ');

  return [
    `节点总数：${nodes.length}；状态分布：${statusText || '未知'}`,
    `叶子节点加权进度：${wbsProgress}%`,
    '节点明细：',
    ...lines,
  ].join('\n');
}

/** 最近一次周报 → Prompt 段落 */
function buildWeeklyReportSection(report) {
  if (!report) return '暂无周报/月报记录。';

  const reportType = report.report_type === 'monthly' ? '月报' : '周报';
  return [
    `报告日期：${formatDateOnly(report.report_date)}（${reportType}）`,
    `当期进度：${numberValue(report.current_progress)}%`,
    `风险自评：${textValue(report.risk_self_assessment, '未填写')}`,
    `本周/本月总结：${clip(report.weekly_summary, 200)}`,
    `遇到的问题：${clip(report.issues_encountered, 160)}`,
    `下周/下月计划：${clip(report.next_week_plan, 160)}`,
  ].join('\n');
}

/** 已有 AI 分析快照 → Prompt 段落（防止模型忽略历史风险） */
function buildSnapshotSection(snapshot) {
  const ai = parseJsonObject(snapshot);
  if (!ai) return '暂无既有 AI 分析快照。';

  const alerts = Array.isArray(ai.riskAlerts) ? ai.riskAlerts.slice(0, 5) : [];
  const suggestions = Array.isArray(ai.suggestions) ? ai.suggestions.slice(0, 5) : [];

  return [
    `风险等级：${textValue(ai.riskLevel, '未评级')}`,
    `风险评分：${ai.riskScore === undefined || ai.riskScore === null ? '—' : ai.riskScore}`,
    `风险预警：${alerts.length ? alerts.map((item) => clip(item, 80)).join('；') : '无'}`,
    `既有摘要：${clip(ai.analysisSummary, 200)}`,
    `既有建议：${suggestions.length ? suggestions.map((item) => clip(item, 80)).join('；') : '无'}`,
  ].join('\n');
}

function buildDiagnosisPrompt({ project, wbsNodes, latestReport, snapshot }) {
  return `你是一名顶级项目管理专家。请基于以下项目数据，输出一份100字左右的高管诊断简报。
格式严格包含：【项目健康度评级】、【核心风险点】、【下一步执行建议】。
语言精炼、犀利，直接面向CEO汇报。
绝对禁止凭空捏造：数据不足时必须明确说明“数据不足”，不得编造任何数据或事实。
只输出简报正文，不要输出分析过程，不要使用 Markdown 代码块。

【项目基本信息】
${buildProjectSection(project)}

【WBS 执行现状】
${buildWbsSection(wbsNodes)}

【最近一次周报/月报】
${buildWeeklyReportSection(latestReport)}

【既有 AI 风险快照】
${buildSnapshotSection(snapshot)}

请严格按照以下三行格式输出，总字数控制在 100~160 字：
【项目健康度评级】……
【核心风险点】……
【下一步执行建议】……`;
}

function sanitizeReport(raw) {
  return String(raw || '')
    .replace(/^```[a-zA-Z]*\s*/g, '')
    .replace(/```$/g, '')
    .trim();
}

/** 拉取最近一次周报：优先新表，其次旧表 */
async function loadLatestWeeklyReport(db, projectId) {
  const query = (table) =>
    db
      .from(table)
      .select('*')
      .eq('project_id', projectId)
      .order('report_date', { ascending: false })
      .limit(1);

  const safeQuery = async (table) => {
    try {
      return await query(table);
    } catch (error) {
      return { data: null, error };
    }
  };

  const [newRes, legacyRes] = await Promise.all([
    safeQuery(NEW_REPORT_TABLE),
    safeQuery(LEGACY_REPORT_TABLE),
  ]);

  const candidates = [];
  if (!newRes?.error && Array.isArray(newRes?.data) && newRes.data[0]) {
    candidates.push(newRes.data[0]);
  }
  if (!legacyRes?.error && Array.isArray(legacyRes?.data) && legacyRes.data[0]) {
    candidates.push(legacyRes.data[0]);
  }

  candidates.sort((a, b) =>
    String(b.report_date || '').localeCompare(String(a.report_date || '')),
  );
  return candidates[0] || null;
}

/** 拉取 WBS 节点；表未初始化时返回空数组，不阻断诊断 */
async function loadWbsNodes(db, projectId) {
  const { data, error } = await db
    .from(WBS_TABLE)
    .select(
      'id, parent_id, level, node_name, sort_order, planned_weight, actual_progress, status, planned_start_date, planned_end_date',
    )
    .eq('project_id', projectId)
    .order('level', { ascending: true })
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });

  if (error) {
    if (!isMissingRelationError(error)) {
      console.warn('⚠️ [AIDiagnose] 查询 WBS 失败:', error.message);
    }
    return [];
  }
  return Array.isArray(data) ? data : [];
}

function createAiDiagnoseRouter({
  supabase,
  supabaseAdmin,
  authMiddleware,
  callAIText,
}) {
  if (typeof callAIText !== 'function') {
    throw new Error('createAiDiagnoseRouter 需要注入 callAIText');
  }

  const router = express.Router();
  const db = supabaseAdmin || supabase;

  router.post('/ai/diagnose-project', authMiddleware, requireNonGuest, async (req, res) => {
    const projectId = parsePositiveId(req.body?.projectId ?? req.query?.projectId);

    if (!projectId) {
      return res.status(400).json({
        success: false,
        error: 'projectId 必须为正整数',
      });
    }

    try {
      // 1. 项目基本信息 + 既有 AI 快照
      const { data: project, error: projectError } = await db
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .single();

      if (projectError || !project) {
        console.error(
          `❌ [AIDiagnose] 项目不存在 projectId=${projectId}:`,
          projectError?.message,
        );
        return res.status(404).json({
          success: false,
          error: '项目不存在',
        });
      }

      // 2. WBS + 最近周报
      const [wbsNodes, latestReport] = await Promise.all([
        loadWbsNodes(db, projectId),
        loadLatestWeeklyReport(db, projectId),
      ]);

      // 3. 组装 Prompt 并调用现有 AI 文本能力
      const prompt = buildDiagnosisPrompt({
        project,
        wbsNodes,
        latestReport,
        snapshot: project.ai_analysis_result,
      });

      let rawReport = '';
      try {
        rawReport = await callAIText(prompt);
      } catch (aiError) {
        console.error('❌ [AIDiagnose] AI 调用失败:', aiError?.message || aiError);
        return res.status(502).json({
          success: false,
          error: 'AI 诊断服务暂时不可用，请稍后重试',
        });
      }

      const report = sanitizeReport(rawReport);
      if (!report) {
        return res.status(502).json({
          success: false,
          error: 'AI 未返回有效诊断内容，请稍后重试',
        });
      }

      // 4. 合并写入 ai_analysis_result，保留既有风险分析字段
      const generatedAt = new Date().toISOString();
      const existingSnapshot = parseJsonObject(project.ai_analysis_result) || {};
      const nextSnapshot = {
        ...existingSnapshot,
        executiveDiagnosis: {
          report,
          generatedAt,
          model: 'qwen-plus',
        },
      };

      let persisted = true;
      try {
        const { error: saveError } = await db
          .from('projects')
          .update({ ai_analysis_result: nextSnapshot })
          .eq('id', projectId);

        if (saveError) {
          persisted = false;
          console.error(
            `⚠️ [AIDiagnose] 保存诊断结果失败 projectId=${projectId}:`,
            saveError.message,
          );
        }
      } catch (saveError) {
        persisted = false;
        console.error(
          `⚠️ [AIDiagnose] 保存诊断结果异常 projectId=${projectId}:`,
          saveError?.message || saveError,
        );
      }

      console.log(
        `✅ [AIDiagnose] 诊断完成 projectId=${projectId}, ` +
          `wbs=${wbsNodes.length}, 周报=${latestReport ? latestReport.report_date : '无'}, ` +
          `persisted=${persisted}`,
      );

      return res.json({
        success: true,
        data: {
          projectId,
          report,
          generatedAt,
          persisted,
        },
      });
    } catch (error) {
      console.error('❌ [AIDiagnose] 诊断异常:', error?.stack || error);
      return res.status(500).json({
        success: false,
        error: error?.message || 'AI 诊断失败，请稍后重试',
      });
    }
  });

  return router;
}

module.exports = {
  createAiDiagnoseRouter,
  // 导出纯函数，便于后续单测
  buildDiagnosisPrompt,
  buildWbsSection,
};
