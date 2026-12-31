// ============================================================
// 强制加载 .env 并打印调试信息
// ============================================================
const dotenv = require('dotenv');
const path = require('path');
const result = dotenv.config({ path: path.join(__dirname, '.env') });
if (result.error) {
  console.error('❌ 加载 .env 失败:', result.error);
} else {
  console.log('✅ .env 加载成功，变量数量:', Object.keys(result.parsed || {}).length);
}
console.log('SUPABASE_URL:', process.env.SUPABASE_URL);

const express = require('express');
const http = require('http');
const axios = require('axios');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { getDocument } = require('pdfjs-dist/legacy/build/pdf.mjs');
const { createClient } = require('@supabase/supabase-js');
const ws = require('ws');
const cron = require('node-cron');
const { requirePermission, requireNonGuest, requireSuperAdmin } = require('./permissions');
const { normalizeDingTalkMeetingInfo } = require('./meetingInfo');

// ============================================================
// AI 表格配置（钉钉 AI 表格同步）
// ============================================================
const AI_TABLE_APP_KEY = 'dingxkgcyynzesxyewt0';
const AI_TABLE_APP_SECRET = process.env.AI_TABLE_APP_SECRET;
if (!AI_TABLE_APP_SECRET) {
  console.warn('⚠️ 未配置 AI_TABLE_APP_SECRET 环境变量，钉钉 AI 表格同步功能不可用');
}
const AI_TABLE_BASE_ID = 'kDnRL6jAJMDLnZGLtXPEkd39VyMoPYe1';
const AI_TABLE_SHEET_ID = 'CASi0xM';
// ⚠️ 这里必须是 unionId，不能是 userId
const AI_TABLE_OPERATOR_ID = process.env.AI_TABLE_OPERATOR_ID || 'wpiiEHH567gzWIYyVs0VxfAiEiE'; // 赵莘的 unionId

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================================
// v20.15.0：上传大小限制（图片 10MB / PDF 及其他文档 20MB）
// ============================================================
const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_DOCUMENT_UPLOAD_BYTES = 20 * 1024 * 1024;

function isImageUpload(file) {
  const mime = String(file?.mimetype || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const ext = path.extname(String(file?.originalname || '')).toLowerCase();
  return ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.heif'].includes(ext);
}

function enforceUploadSizeLimit(req, res, next) {
  if (req.file && isImageUpload(req.file) && req.file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return res.status(413).json({ success: false, error: '图片大小不能超过 10MB' });
  }
  next();
}

// ============================================================
// v20.13.0：WebSocket 实时审批通知（与 Express 共用端口 /ws）
// ============================================================
const httpServer = http.createServer(app);
const wss = new ws.WebSocketServer({ server: httpServer, path: '/ws' });

function broadcastRealtimeEvent(payload) {
  const message = JSON.stringify({
    ...payload,
    timestamp: new Date().toISOString(),
  });

  let delivered = 0;
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(message);
      delivered += 1;
    }
  });

  return delivered;
}

function broadcastWeeklyReportEvent(payload) {
  return broadcastRealtimeEvent(payload);
}

// v20.16.0：通用审批流 WebSocket 广播（抄送等）
function broadcastApprovalEvent(payload) {
  return broadcastRealtimeEvent(payload);
}

wss.on('connection', (socket) => {
  socket.send(
    JSON.stringify({
      type: 'connected',
      message: '实时通知已连接',
      timestamp: new Date().toISOString(),
    }),
  );
});

// ============================================================
// AI 风险分析（通义千问）
// ============================================================
const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY;
const DASHSCOPE_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation';
// v20.27.0：qwen-turbo 已下线（Model not exist），callAI 默认改用 qwen-plus，可用环境变量覆盖
const DASHSCOPE_AI_MODEL = process.env.DASHSCOPE_AI_MODEL || 'qwen-plus';

// ============================================================
// 429 限流自动重试辅助函数
// ============================================================
async function retryRequest(fn, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (err) {
      // 如果是 429 限流错误，且还没到最后一次
      if (err.response && err.response.status === 429 && i < maxRetries - 1) {
        const waitTime = Math.pow(2, i) * 2000; // 第1次等2秒，第2次等4秒
        console.warn(`⚠️ 触发 429 限流，${waitTime / 1000}秒后自动重试 (${i + 1}/${maxRetries})...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
        continue;
      }
      throw err; // 其他错误或重试耗尽，直接抛出
    }
  }
}

async function callRiskAnalysis(taskData) {
  const prompt = `
你是一个项目风险分析专家。请根据以下任务信息，分析该任务的风险等级和潜在风险点，并以 JSON 格式返回结果。

任务信息：
- 任务名称：${taskData['任务名称'] || taskData.taskName || '未知'}
- 当前进度：${taskData['当前进度(%)'] || taskData.progress || 0}%
- 状态：${taskData['状态'] || taskData.status || '未开始'}
- 当前风险等级：${taskData['风险等级'] || taskData.riskLevel || '未设置'}
- 任务分类：${taskData['任务分类'] || taskData.taskCategory || ''}
- 所属项目：${taskData['所属项目'] || taskData.project || ''}
- 计划开始时间：${taskData['计划开始时间'] || taskData.planStart || ''}
- 计划结束时间：${taskData['计划结束时间'] || taskData.planEnd || ''}
- 里程碑完成情况：${JSON.stringify(taskData.milestones || [])}
- 责任人：${taskData['责任人'] || taskData.responsible || ''}

请返回以下 JSON 格式的分析结果：
{
  "riskScore": 0-100 的数字,
  "riskLevel": "低风险" | "中风险" | "高风险" | "极高风险",
  "riskAlerts": ["预警1", "预警2", ...],
  "suggestions": ["建议1", "建议2", ...],
  "analysisSummary": "简要的风险分析说明"
}

风险评分参考规则：
- 进度严重滞后（<30%）且无实际进展 → 高风险
- 进度略有滞后（30%-60%）→ 中风险
- 进度正常（>60%）→ 低风险
- 存在未完成的里程碑且已超期 → 高风险
- 任务分类为"外部依赖"且进度滞后 → 高风险
- 其他情况适当调整。
请务必只返回纯 JSON，不要包含其他解释文字。
`;

  try {
    console.log('⏳ 正在调用通义千问 API...');
    const response = await retryRequest(() => axios.post(
      DASHSCOPE_URL,
      {
        // v20.27.1：qwen-turbo 已下线（Model not exist），统一使用 DASHSCOPE_AI_MODEL（默认 qwen-plus）
        model: DASHSCOPE_AI_MODEL,
        input: { messages: [{ role: 'user', content: prompt }] },
        parameters: { result_format: 'message' }
      },
      {
        headers: {
          'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
          'Content-Type': 'application/json'
        },
        timeout: 30000
      }
    ));

    console.log('✅ 通义千问 API 响应成功');
    const resultText = response.data.output.choices[0].message.content;
    console.log('📝 AI 原始响应:', resultText.slice(0, 200));
    let jsonStr = resultText;
    const match = resultText.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (match) {
      jsonStr = match[1];
      console.log('🔧 从 markdown 代码块中提取 JSON');
    }
    const parsed = JSON.parse(jsonStr);
    console.log('✅ AI 分析结果解析成功，风险等级:', parsed.riskLevel, '评分:', parsed.riskScore);
    return parsed;
  } catch (error) {
    console.error('❌ 通义千问 API 调用失败');
    console.error('   错误消息:', error.message);
    console.error('   响应状态:', error.response?.status);
    console.error('   响应数据:', JSON.stringify(error.response?.data || '无响应数据').slice(0, 500));
    if (error.code) console.error('   错误代码:', error.code);
    // v20.11.3：不再伪造“未评估”结果，交由调用方计入失败并保留上一次真实风险数据
    throw new Error(`任务风险 AI 分析失败: ${error.message}`);
  }
}

// ============================================================
// 通用 AI 调用函数（复用通义千问）
// ============================================================
async function callAI(prompt) {
  console.log('⏳ 正在调用通义千问 API...');
  const response = await retryRequest(() => axios.post(
    DASHSCOPE_URL,
    {
      model: DASHSCOPE_AI_MODEL,
      input: { messages: [{ role: 'user', content: prompt }] },
      parameters: { result_format: 'message' }
    },
    {
      headers: {
        'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
        'Content-Type': 'application/json'
      },
      timeout: 30000
    }
  ));
  console.log('✅ 通义千问 API 响应成功');
  const resultText = response.data.output.choices[0].message.content;
  console.log('📝 AI 原始响应:', resultText.slice(0, 200));
  let jsonStr = resultText;
  const match = resultText.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (match) {
    jsonStr = match[1];
    console.log('🔧 从 markdown 代码块中提取 JSON');
  }
  const parsed = JSON.parse(jsonStr);
  console.log('✅ AI 解析成功');
  return parsed;
}

// 纯文本模式 AI 调用（不解析 JSON，直接返回文本）
async function callAIText(prompt) {
  console.log('⏳ 正在调用通义千问 API（文本模式）...');
  const response = await retryRequest(() => axios.post(
    DASHSCOPE_URL,
    {
      model: 'qwen-plus',
      input: { messages: [{ role: 'user', content: prompt }] },
      parameters: { result_format: 'message' }
    },
    {
      headers: {
        'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
        'Content-Type': 'application/json'
      },
      timeout: 30000
    }
  ));
  console.log('✅ 通义千问 API 响应成功（文本模式）');
  const resultText = response.data.output.choices[0].message.content;
  return resultText;
}

// -------------------------------------------------------
// 清洗 AI 返回的关键词：去标点 / 去 SQL 通配符 / 截长
// -------------------------------------------------------
function sanitizeKeyword(raw) {
  let cleaned = (raw || '').trim();
  // 去掉中英文标点
  cleaned = cleaned.replace(/[，。！？、；：""''（）【】《》…·,\.!\?;:'"\(\)\[\]\{\}]/g, ' ');
  // 去掉 SQL LIKE 通配符（防止注入式乱匹配）
  cleaned = cleaned.replace(/[%_]/g, ' ');
  // 合并多余空格
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  // 限制 20 字符，避免 AI 返回超长文本
  if (cleaned.length > 20) cleaned = cleaned.slice(0, 20);
  return cleaned;
}

async function updateOverallRiskIndex() {
  try {
    const { data: tasks, error } = await supabase
      .from('tasks')
      .select('risk_score, 风险等级');

    if (error) throw error;

    const total = tasks.length;
    if (total === 0) {
      const value = { score: 0, level: '低风险', lastUpdated: new Date().toISOString(), totalTasks: 0, highRiskCount: 0 };
      await supabase
        .from('system_config')
        .update({ value, updated_at: new Date().toISOString() })
        .eq('key', 'overall_risk_index');
      return;
    }

    let sumScore = 0;
    let highRiskCount = 0;
    for (const task of tasks) {
      const score = task.risk_score || 0;
      sumScore += score;
      if (task['风险等级'] === '高风险' || task['风险等级'] === '极高风险') {
        highRiskCount++;
      }
    }
    const avgScore = Math.round(sumScore / total);
    let level = '低风险';
    if (avgScore > 70) level = '高风险';
    else if (avgScore > 40) level = '中风险';

    const value = {
      score: avgScore,
      level: level,
      lastUpdated: new Date().toISOString(),
      totalTasks: total,
      highRiskCount: highRiskCount
    };

    await supabase
      .from('system_config')
      .update({ value, updated_at: new Date().toISOString() })
      .eq('key', 'overall_risk_index');

    console.log('✅ 整体风险指数已更新:', value);
  } catch (err) {
    console.error('❌ 更新整体风险指数失败:', err);
  }
}

// ============================================================
// 计算并存储整体项目健康度
// ============================================================
async function updateOverallProjectHealth() {
  try {
    console.log('📊 开始计算整体项目健康度...');

    const { data: projects, error } = await supabase
      .from('projects')
      .select('*')
      .neq('项目状态', '已删除');

    if (error) throw error;

    const list = projects || [];
    const total = list.length;

    if (total === 0) {
      const value = {
        total: 0,
        inProgress: 0,
        completed: 0,
        avgProgress: 0,
        totalContractAmount: 0,
        paymentRate: 0,
        overdueProjects: 0,
        highRiskProjects: 0,
        lastUpdated: new Date().toISOString()
      };
      await supabase
        .from('system_config')
        .upsert({ key: 'overall_project_health', value, updated_at: new Date().toISOString() });
      console.log('✅ 整体项目健康度已更新（无项目数据）');
      return;
    }

    let inProgress = 0;
    let completed = 0;
    let totalContractAmount = 0;
    let totalReceivedAmount = 0;
    let progressSum = 0;
    let progressCount = 0;
    let overdueProjects = 0;
    let highRiskProjects = 0;
    const today = new Date().toISOString().split('T')[0];

    list.forEach(project => {
      const status = project[FIELD_MAP_TO_DB.projectStatus] || '';
      if (status === '进行中') inProgress++;
      else if (status === '已结项') completed++;

      // 合同金额
      const amount = parseFloat(project[FIELD_MAP_TO_DB.contractAmount]);
      if (!isNaN(amount)) totalContractAmount += amount;

      // 已收款
      const received = parseFloat(project[FIELD_MAP_TO_DB.receivedAmount]);
      if (!isNaN(received)) totalReceivedAmount += received;

      // 进度
      const progress = parseFloat(project[FIELD_MAP_TO_DB.currentProgress]);
      if (!isNaN(progress)) {
        progressSum += progress;
        progressCount++;
      }

      // 超期项目：计划结束日期 < 今天 且 状态不是已结项
      const plannedEndRaw = project[FIELD_MAP_TO_DB.plannedEndDate];
      const plannedEndDate = parseDate(plannedEndRaw);
      if (plannedEndDate && plannedEndDate < today && status !== '已结项') {
        overdueProjects++;
      }

      // 高风险项目：AI 分析结果中风险等级为高风险或极高风险
      const aiResult = project.ai_analysis_result;
      if (aiResult && typeof aiResult === 'object') {
        const riskLevel = aiResult.riskLevel || '';
        if (riskLevel === '高风险' || riskLevel === '极高风险') {
          highRiskProjects++;
        }
      }
    });

    const avgProgress = progressCount > 0
      ? Math.round((progressSum / progressCount) * 10) / 10
      : 0;

    const paymentRate = totalContractAmount > 0
      ? Math.round((totalReceivedAmount / totalContractAmount) * 100)
      : 0;

    const value = {
      total,
      inProgress,
      completed,
      avgProgress,
      totalContractAmount,
      paymentRate,
      overdueProjects,
      highRiskProjects,
      lastUpdated: new Date().toISOString()
    };

    await supabase
      .from('system_config')
      .upsert({ key: 'overall_project_health', value, updated_at: new Date().toISOString() });

    console.log(`📊 整体项目健康度已更新: total=${total}, avgProgress=${avgProgress}%, highRisk=${highRiskProjects}`);
  } catch (err) {
    console.error('❌ 更新整体项目健康度失败:', err);
  }
}

// ============================================================
// 中间件（先不加载 express.json()）
// ============================================================
app.use(cookieParser());
app.use(cors({ origin: true, credentials: true }));

// ============================================================
// Supabase 配置
// ============================================================
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_ANON_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.error('❌ 缺少 Supabase 配置');
  process.exit(1);
}
const supabase = createClient(supabaseUrl, supabaseKey, {
  realtime: { transport: ws }
});
console.log('✅ Supabase 配置已加载');

// Service Role 客户端（绕过 RLS，仅供后端 API 写入使用）
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAdmin = supabaseServiceKey
  ? createClient(supabaseUrl, supabaseServiceKey)
  : null;
if (supabaseAdmin) {
  console.log('✅ Supabase Service Role 客户端已初始化');
} else {
  console.warn('⚠️  SUPABASE_SERVICE_ROLE_KEY 未设置，写入接口可能受 RLS 限制');
}

// ============================================================
// v16.0 阿里云 OSS 客户端（OA 附件存储）— 纯非空校验，不做格式误判
// ============================================================
let ossClient = null;

try {
  const OSS = require('ali-oss');
  const region    = process.env.OSS_REGION;
  const keyId     = process.env.OSS_ACCESS_KEY_ID;
  const keySecret = process.env.OSS_ACCESS_KEY_SECRET;
  const bucket    = process.env.OSS_BUCKET;

  if (region && keyId && keySecret && bucket) {
    // v21.0.3：secure: true 使所有 OSS 签名 URL 使用 https://（原默认 http://）
    ossClient = new OSS({ region, accessKeyId: keyId, accessKeySecret: keySecret, bucket, secure: true });
    console.log('✅ [OSS] 客户端已初始化, Bucket:', bucket, 'Region:', region);
  } else {
    console.warn('⚠️ [OSS] 未配置 OSS 凭证，附件上传功能不可用');
    console.warn('   已配置: region=' + !!region + ' keyId=' + !!keyId + ' keySecret=' + !!keySecret + ' bucket=' + !!bucket);
  }
} catch (err) {
  console.warn('⚠️ [OSS] ali-oss 加载失败，附件上传功能不可用:', err.message);
}

// ============================================================
// 钉钉配置
// ============================================================
const DINGTALK_APP_KEY = process.env.DINGTALK_APP_KEY;
const DINGTALK_APP_SECRET = process.env.DINGTALK_APP_SECRET;
if (!DINGTALK_APP_KEY || !DINGTALK_APP_SECRET) {
  console.error('❌ 缺少 DINGTALK_APP_KEY 或 DINGTALK_APP_SECRET 环境变量');
  process.exit(1);
}
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('❌ 缺少必填环境变量 JWT_SECRET，请先在 server/.env 中配置');
}

// ============================================================
// 权限控制：不再使用硬编码白名单。
// 用户权限完全由 sys_users 表驱动，通过 JWT payload 传递。
// 迁移数据: node server/migrate-rbac-data.js
// ============================================================

// ============================================================
// 钉钉 Token 缓存
// ============================================================
let dingtalkAccessToken = null;
let tokenExpireTime = 0;

async function getDingTalkAccessToken() {
  if (dingtalkAccessToken && Date.now() < tokenExpireTime) {
    return dingtalkAccessToken;
  }
  try {
    const url = 'https://oapi.dingtalk.com/gettoken';
    const response = await axios.get(url, {
      params: { appkey: DINGTALK_APP_KEY, appsecret: DINGTALK_APP_SECRET }
    });
    if (response.data.errcode === 0) {
      dingtalkAccessToken = response.data.access_token;
      tokenExpireTime = Date.now() + (response.data.expires_in - 300) * 1000;
      console.log('✅ 钉钉 Access Token 获取成功');
      return dingtalkAccessToken;
    } else {
      console.error('❌ 获取钉钉 Token 失败:', response.data);
      return null;
    }
  } catch (err) {
    console.error('❌ 获取钉钉 Token 异常:', err);
    return null;
  }
}

// ============================================================
// AI 表格专属 Token
// ============================================================
async function getAITableToken() {
  if (!AI_TABLE_APP_SECRET) {
    console.error('❌ 未配置环境变量 AI_TABLE_APP_SECRET，无法获取钉钉 AI 表格 Token，同步终止');
    return null;
  }
  try {
    const res = await axios.post('https://api.dingtalk.com/v1.0/oauth2/accessToken', {
      appKey: AI_TABLE_APP_KEY,
      appSecret: AI_TABLE_APP_SECRET
    }, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 10000
    });

    if (res.data && res.data.accessToken) {
      return res.data.accessToken;
    }
    console.error('❌ 获取 AI 表格 Token 失败:', res.data);
    return null;
  } catch (err) {
    console.error('❌ 请求 AI 表格 Token 异常:', err.response?.data || err.message);
    return null;
  }
}

// ============================================================
// 全量同步项目数据到钉钉 AI 表格
// ============================================================
async function syncAllProjectsToAITable() {
  console.log('\n========================================');
  console.log('📋 开始全量同步项目数据到钉钉 AI 表格');
  console.log('========================================\n');

  // Step 1: 获取 Token
  console.log('📋 Step 1: 获取 AI 表格 Token...');
  const token = await getAITableToken();
  if (!token) {
    console.error('❌ 无法获取 AI 表格 Token，同步终止');
    return;
  }
  console.log('✅ AI 表格 Token 获取成功');

  // Step 2: 从 Supabase 拉取所有未删除的项目
  console.log('📋 Step 2: 从 Supabase 拉取项目数据...');
  const { data: projects, error } = await supabase
    .from('projects')
    .select('*')
    .neq('项目状态', '已删除');

  if (error) {
    console.error('❌ 拉取项目数据失败:', error.message);
    return;
  }
  console.log(`✅ 拉取项目数据成功，共 ${projects.length} 条`);

  if (projects.length === 0) {
    console.log('⚠️ 没有项目数据，跳过同步');
    return;
  }

  // Step 3: 清空原有数据
  console.log('📋 Step 3: 清空 AI 表格原有数据...');
  const baseUrl = `https://api.dingtalk.com/v1.0/notable/bases/${AI_TABLE_BASE_ID}/sheets/${AI_TABLE_SHEET_ID}`;
  const aiTableHeaders = {
    'x-acs-dingtalk-access-token': token,
    'Content-Type': 'application/json',
  };
  const operatorParams = { operatorId: AI_TABLE_OPERATOR_ID };

  try {
    // 3a. 查询所有现有记录
    const existingRecordIds = [];
    let hasMore = true;
    let nextToken = null;

    while (hasMore) {
      const queryBody = { maxResults: 100 }; // 钉钉该接口单页最大100条
      if (nextToken) queryBody.nextToken = nextToken;

      const queryRes = await axios.post(
        `${baseUrl}/records/list`,
        queryBody,
        { headers: aiTableHeaders, params: operatorParams, timeout: 30000 }
      );

      const records = queryRes.data?.records || [];
      records.forEach(r => { if (r.recordId) existingRecordIds.push(r.recordId); });
      console.log(`  📍 查询到 ${records.length} 条记录，累计 ${existingRecordIds.length} 条`);

      if (queryRes.data?.hasMore && queryRes.data?.nextToken) {
        nextToken = queryRes.data.nextToken;
      } else {
        hasMore = false;
      }
    }

    // 3b. 分批删除所有现有记录
    if (existingRecordIds.length === 0) {
      console.log('✅ 表格为空，无需清空');
    } else {
      const batchSize = 100;
      for (let i = 0; i < existingRecordIds.length; i += batchSize) {
        const batch = existingRecordIds.slice(i, i + batchSize);
        await axios.post(
          `${baseUrl}/records/delete`,
          { recordIds: batch },
          { headers: aiTableHeaders, params: operatorParams, timeout: 30000 }
        );
        console.log(`  ✅ 已删除第 ${Math.floor(i / batchSize) + 1} 批，共 ${batch.length} 条`);
      }
      console.log(`✅ 原有数据已全部清空，共删除 ${existingRecordIds.length} 条`);
    }
  } catch (err) {
    console.error('❌ 清空数据失败:', err.message);
    if (err.response) {
      console.error('   状态码:', err.response.status);
      console.error('   响应体:', JSON.stringify(err.response.data).slice(0, 500));
    }
    return;
  }

  // Step 4: 格式化并分批插入
  console.log('📋 Step 4: 格式化数据并分批插入...');
  const insertRecords = projects.map(p => {
    const fields = {
      '项目名称': p['项目名称'] || null,
      '合同编号': p['合同编号'] || null,
      '服务类型': p['服务类别'] || null,
      '业务类型': p['业务类型'] || null,
      '所属部门': p['所属部门'] || null,
      '合作单位': p['合作单位'] || null,
      '客户ID': p['客户ID'] ? Number(p['客户ID']) : null,
      '项目负责人': p['项目负责人'] || null,
      '实际项目负责人': p['实际项目负责人'] || null,
      '项目状态': p['项目状态'] || '进行中',
      '项目实施状态': p['项目实施状态'] || '未开始',
      '当前进度': p['当前进度'] ? Number(p['当前进度']) : 0,
      '合同金额': p['合同金额'] ? Number(p['合同金额']) : 0,
      '目标成本': p['目标成本'] ? Number(p['目标成本']) : 0,
      '已收款': p['已收款'] ? Number(p['已收款']) : 0,
      '已开票': p['已开票'] ? Number(p['已开票']) : 0,
      '签订日期': p['签订日期'] ? new Date(p['签订日期']).getTime() : null,
      '计划开始时间': p['计划开始时间'] ? new Date(p['计划开始时间']).getTime() : null,
      '计划结束时间': p['计划结束日期'] ? new Date(p['计划结束日期']).getTime() : null,
      '备注': p['备注'] || null
    };
    return { fields };
  });

  const insertBatchSize = 100;
  let insertCount = 0;

  try {
    for (let i = 0; i < insertRecords.length; i += insertBatchSize) {
      const batch = insertRecords.slice(i, i + insertBatchSize);
      const insertRes = await axios.post(
        `${baseUrl}/records`,
        { records: batch },
        { headers: aiTableHeaders, params: operatorParams, timeout: 60000 }
      );
      insertCount += (insertRes.data?.records || batch).length;
      console.log(`  ✅ 已插入第 ${Math.floor(i / insertBatchSize) + 1} 批，共 ${batch.length} 条`);
    }
    console.log(`✅ 数据插入完成，共 ${insertCount} 条`);
  } catch (err) {
    console.error('❌ 插入数据失败:', err.message);
    if (err.response) {
      console.error('   状态码:', err.response.status);
      console.error('   响应体:', JSON.stringify(err.response.data).slice(0, 500));
    }
    return;
  }

  console.log('\n========================================');
  console.log('✅ 全量同步项目数据到钉钉 AI 表格完成');
  console.log('========================================\n');
}

// ============================================================
// 钉钉视频会议辅助函数
// ============================================================

// 创建钉钉视频会议
async function createDingTalkMeeting(accessToken, userId, meetingData) {
  const { meetingTitle, startTime, endTime, inviteUserIds } = meetingData;
  console.log(`📋 创建钉钉视频会议: userId=${userId}, title="${meetingTitle}", startTime=${startTime}, endTime=${endTime}, inviteeCount=${inviteUserIds?.length || 0}`);

  // 参数验证
  if (!userId) {
    console.error(`❌ 创建会议参数无效: userId=${userId || '(空)'}`);
    throw new Error('userId 不能为空');
  }
  if (!meetingTitle) {
    console.error(`❌ 创建会议参数无效: meetingTitle=${meetingTitle || '(空)'}`);
    throw new Error('meetingTitle 不能为空');
  }

  const url = 'https://api.dingtalk.com/v1.0/conference/videoConferences';
  const body = {
    confTitle: meetingTitle,
    startTime: startTime || new Date().toISOString(),
    endTime: endTime || new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    userId: userId,
    // v20.31.11：钉钉官方字段为 inviteUserIds（不是 inviteeUnionIdList）
    inviteUserIds: inviteUserIds || [],
  };
  const headers = {
    'x-acs-dingtalk-access-token': accessToken,
    'Content-Type': 'application/json',
  };

  console.log(`📤 创建会议请求: URL=${url}, method=POST, headers=${JSON.stringify(headers)}, body=${JSON.stringify(body)}`);

  try {
    const response = await axios.post(url, body, { headers, timeout: 30000 });
    console.log(`📥 创建会议响应: status=${response.status}, data=${JSON.stringify(response.data)}`);
    console.log(`✅ 钉钉会议创建成功: userId=${userId}, conferenceId=${response.data.conferenceId}`);
    return response.data;
  } catch (err) {
    console.error(`❌ 钉钉创建会议 API 调用失败: ${err.message}`);
    if (err.response) {
      console.error(`  状态码: ${err.response.status}`);
      console.error(`  响应头: ${JSON.stringify(err.response.headers)}`);
      console.error(`  响应体: ${JSON.stringify(err.response.data)}`);
    } else if (err.request) {
      console.error(`  无响应: ${err.request}`);
    } else {
      console.error(`  错误详情: ${err.stack}`);
    }
    throw err;
  }
}

// v20.31.12：邀请用户入会（创建会议后补调，钉钉才会向被邀请人发送入会通知）
async function inviteDingTalkMeetingUsers(accessToken, conferenceId, operatorUnionId, inviteeList) {
  const url = `https://api.dingtalk.com/v1.0/conference/videoConferences/${conferenceId}/users/invite`;
  const body = {
    // 操作用户 unionId（不填时呼叫条无法显示邀请者姓名，但仍会发送通知）
    unionId: operatorUnionId || '',
    // inviteeList[].nick 为钉钉官方必填字段（被邀请人姓名）
    inviteeList: inviteeList || [],
  };
  const headers = {
    'x-acs-dingtalk-access-token': accessToken,
    'Content-Type': 'application/json',
  };

  console.log(`📤 邀请用户入会请求: URL=${url}, method=POST, body=${JSON.stringify(body)}`);

  try {
    const response = await axios.post(url, body, { headers, timeout: 30000 });
    console.log(`📥 邀请用户入会响应: status=${response.status}, data=${JSON.stringify(response.data)}`);
    return response.data;
  } catch (err) {
    console.error(`❌ 钉钉邀请用户入会 API 调用失败: ${err.message}`);
    if (err.response) {
      console.error(`  状态码: ${err.response.status}`);
      console.error(`  响应体: ${JSON.stringify(err.response.data)}`);
    }
    throw err;
  }
}

// 查询钉钉会议信息
async function getDingTalkMeetingInfo(accessToken, meetingId) {
  console.log(`📋 查询钉钉会议信息: meetingId=${meetingId}`);
  const response = await axios.get(
    `https://api.dingtalk.com/v1.0/conference/videoConferences/${meetingId}`,
    {
      headers: {
        'x-acs-dingtalk-access-token': accessToken,
        'Content-Type': 'application/json',
      },
      timeout: 30000,
    }
  );
  // v20.31.9：钉钉实际返回 { confInfo: { status: 0|1|2, activeNum, externalLinkUrl, roomCode, ... } }
  const info = normalizeDingTalkMeetingInfo(response.data);
  console.log(
    `✅ 会议信息查询成功: meetingId=${meetingId}, rawStatus=${info.rawStatus}, status=${info.status}, participantCount=${info.participantCount}, hasConfInfo=${info.hasConfInfo}`
  );
  return info;
}

// 关闭钉钉会议
async function closeDingTalkMeeting(accessToken, meetingId, userId) {
  console.log(`📋 关闭钉钉会议: meetingId=${meetingId}, userId=${userId}`);

  // 验证参数
  if (!meetingId) {
    console.error(`❌ 关闭会议参数无效: meetingId=${meetingId || '(空)'}`);
    throw new Error('meetingId 不能为空');
  }
  if (!accessToken) {
    console.error(`❌ 关闭会议参数无效: accessToken=${accessToken ? '(已提供)' : '(空)'}`);
    throw new Error('accessToken 不能为空');
  }
  if (!userId) {
    console.error(`❌ 关闭会议参数无效: userId=${userId || '(空)'}`);
    throw new Error('userId 不能为空');
  }

  const url = `https://api.dingtalk.com/v1.0/conference/videoConferences/${meetingId}/cancel`;
  const body = { userId: userId };
  const headers = {
    'x-acs-dingtalk-access-token': accessToken,
    'Content-Type': 'application/json',
  };

  console.log(`📤 关闭会议请求: URL=${url}, method=POST, headers=${JSON.stringify(headers)}, body=${JSON.stringify(body)}`);

  try {
    const response = await axios.post(url, body, { headers, timeout: 30000 });
    console.log(`📥 关闭会议响应: status=${response.status}, data=${JSON.stringify(response.data)}`);
    console.log(`✅ 会议已关闭: meetingId=${meetingId}`);
    return response.data;
  } catch (err) {
    console.error(`❌ 钉钉关闭会议 API 失败: ${err.message}`);
    if (err.response) {
      console.error(`  状态码: ${err.response.status}`);
      console.error(`  响应头: ${JSON.stringify(err.response.headers)}`);
      console.error(`  响应体: ${JSON.stringify(err.response.data)}`);
    } else if (err.request) {
      console.error(`  无响应: ${err.request}`);
    } else {
      console.error(`  错误详情: ${err.stack}`);
    }
    throw err;
  }
}

// ============================================================
// 用户姓名缓存
// ============================================================
const userNameCache = new Map();

async function getUserNameByUserId(userId) {
  if (userNameCache.has(userId)) {
    const cached = userNameCache.get(userId);
    if (cached) return cached;
  }
  const accessToken = await getDingTalkAccessToken();
  if (!accessToken) {
    console.warn(`⚠️ 无法获取 Access Token，返回 UserId: ${userId}`);
    return userId;
  }
  try {
    const url = 'https://oapi.dingtalk.com/topapi/v2/user/get';
    const response = await retryRequest(() => axios.post(
      url,
      { userid: userId },
      { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
    ));
    if (response.data.errcode === 0 && response.data.result) {
      const userName = response.data.result.name;
      if (userName) {
        userNameCache.set(userId, userName);
        if (userNameCache.size > 1000) {
          const firstKey = userNameCache.keys().next().value;
          if (firstKey) userNameCache.delete(firstKey);
        }
        console.log(`✅ 用户 ID ${userId} -> 姓名: ${userName}`);
        return userName;
      }
    }
    console.warn(`⚠️ 获取用户姓名失败: ${response.data.errmsg}`);
    return userId;
  } catch (err) {
    console.error(`❌ 调用钉钉 API 异常:`, err);
    return userId;
  }
}

// ============================================================
// JWT 验证中间件
// ============================================================
// v18.0: RBAC 权限校验辅助函数（依赖 req.user 已挂载）
function canViewContract(req) { return req.user && (req.user.can_view_contract === true || req.user.role === 'super_admin'); }
function canEditContract(req) { return req.user && (req.user.can_edit_contract === true || req.user.role === 'super_admin'); }
function isSuperAdmin(req)  { return req.user && req.user.role === 'super_admin'; }
// v18.5: 人员与权限管理入口 — 超级管理员、合同模块管理员、知识库模块管理员
// （打印/发票没有管理员概念，由超级管理员直接赋权）
function canManageUsers(req) {
  if (!req.user) return false;
  return req.user.role === 'super_admin'
    || req.user.can_admin_contract === true
    || req.user.can_admin_kb === true;
}

// v18.5: 当前登录人允许修改的权限字段（防越权：模块管理员不得改 role/status）
function getAllowedUpdateFields(req) {
  if (!req.user) return [];
  if (req.user.role === 'super_admin') {
    return [
      'role', 'status',
      'can_view_contract', 'can_edit_contract',
      'can_view_kb', 'can_edit_kb',
      'can_access_print', 'can_access_invoice',
      'can_admin_contract', 'can_admin_kb',
      'can_admin_basic_data',
      'department', 'position',
    ];
  }
  const fields = [];
  if (req.user.can_admin_contract === true) fields.push('can_view_contract', 'can_edit_contract');
  if (req.user.can_admin_kb === true) fields.push('can_view_kb', 'can_edit_kb');
  return fields;
}

function authMiddleware(req, res, next) {
  console.log('📦 [Auth] 收到请求:', req.method, req.url);
  const token = req.cookies?.token || req.headers.authorization?.replace('Bearer ', '');

  // DEV mock token — 仅限非生产环境的本地请求
  if (token === 'dev-mock-token') {
    console.log('🍪 [Auth] Cookies 原文:', req.headers.cookie);
    console.log('🌐 [Auth] IP:', req.ip, '| X-Forwarded-For:', req.headers['x-forwarded-for'], '| socket:', req.socket?.remoteAddress);

    const isProduction = process.env.NODE_ENV === 'production';
    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '';
    const host = req.headers.host || '';

    const isLocalRequest =
      String(clientIp).includes('127.0.0.1') || String(clientIp).includes('::1') ||
      String(host).includes('localhost') || String(host).includes('127.0.0.1');

    if (!isProduction && isLocalRequest) {
      console.log('🔧 [DEV] Mock token 鉴权通过 → 赵莘(本地测试/超级管理员)');
      req.user = {
        id: 0, user_id: 'dev', userId: 'dev', openId: 'dev',
        name: '赵莘(本地测试)', department: null,
        role: 'super_admin', status: 'active',
        // v18.7: 超级管理员默认拥有大屏全量数据视图（否则列表接口会按负责人过滤 → 表格空白）
        roles: { dashboard: true, manager: true },
        can_view_contract: true, can_edit_contract: true,
        can_view_kb: true, can_edit_kb: true,
        can_access_print: true, can_access_invoice: true,
        can_admin_contract: true, can_admin_print: true,
        can_admin_kb: true, can_admin_invoice: true,
        can_admin_basic_data: true,
      };
      return next();
    }

    console.warn(`⚠️ [Auth] 拒绝 dev-mock-token: isProduction=${isProduction}, isLocal=${isLocalRequest}, ip=${clientIp}, host=${host}`);
    return res.status(401).json({ success: false, error: '非法调试凭证' });
  }

  if (!token) {
    return res.status(401).json({ success: false, error: '未登录' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    // v18.0: 检测旧版 token（JWT 中无 role 字段 → 旧白名单时代残留）
    // 旧 token 结构: { userId, openId, name, roles: { dashboard, manager } }
    if (decoded.role === undefined) {
      console.warn('🗑️ [Auth] 旧版 token（无 role 字段），清除 Cookie →', decoded.name);
      res.clearCookie('token', { path: '/', sameSite: 'none', secure: true });
      return res.status(401).json({ success: false, error: '登录凭证已升级，请重新扫码登录' });
    }

    // v18.0: 白名单校验已移除，权限完全由 sys_users 表驱动
    console.log('✅ JWT 校验通过:', decoded.name, 'role:', decoded.role);
    req.user = decoded;
    next();
  } catch {
    // JWT 过期或签名无效 → 清除客户端残留 Cookie
    console.warn('🗑️ [Auth] JWT 无效/过期，清除 Cookie');
    res.clearCookie('token', { path: '/', sameSite: 'none', secure: true });
    return res.status(401).json({ success: false, error: '登录已过期' });
  }
}

// ============================================================
// 工具函数
// ============================================================
function cleanField(value) {
  if (!value) return '';
  if (typeof value === 'string' && value.startsWith('[')) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        if (typeof parsed[0] === 'object' && parsed[0].label) return parsed[0].label;
        return String(parsed[0]);
      }
    } catch (e) {}
  }
  if (typeof value === 'object' && value !== null) {
    if (Array.isArray(value) && value.length > 0) {
      if (typeof value[0] === 'object' && value[0].label) return value[0].label;
      return String(value[0]);
    }
    return value.label || value.value || String(value);
  }
  return String(value).trim();
}

// 使用本地时区解析日期
function parseDate(value) {
  if (!value) return null;
  if (typeof value === 'number') {
    const date = new Date(value);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const timestamp = parseInt(value);
    if (timestamp > 1e12) {
      const date = new Date(timestamp);
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  return null;
}

// ============================================================
// 钉钉 OAuth 登录
// ============================================================
app.get('/api/dingtalk/login', async (req, res) => {
  try {
    const { code } = req.query;
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ success: false, error: '缺少 code 参数' });
    }

    const tokenResp = await axios.post(
      'https://api.dingtalk.com/v1.0/oauth2/userAccessToken',
      {
        clientId: DINGTALK_APP_KEY,
        clientSecret: DINGTALK_APP_SECRET,
        code,
        grantType: 'authorization_code',
      },
      { headers: { 'Content-Type': 'application/json' } }
    );

    const { accessToken } = tokenResp.data;
    if (!accessToken) {
      console.error('❌ 换取 userAccessToken 失败:', tokenResp.data);
      return res.status(401).json({ success: false, error: '钉钉认证失败' });
    }

    const userResp = await axios.get('https://api.dingtalk.com/v1.0/contact/users/me', {
      headers: { 'x-acs-dingtalk-access-token': accessToken },
    });

    const user = userResp.data;
    console.log('🔍 钉钉用户完整信息:', JSON.stringify(user, null, 2));
    // 注意：钉钉 /v1.0/contact/users/me 返回的 openId 字段实际上是 userId，
    // 真正的 openId 是 unionId 字段。会议 API 需要 unionId。
    const userId = user.userId || user.openId || '';
    let openId = user.unionId || user.union_id || user.openId || user.open_id || user.openid || '';
    console.log(`📋 使用的 openId(unionId): ${openId || '(空)'}`);

    // 如果 openId 为空或等于 userId（无效值），通过 userId 查询用户详情获取真正的 openId
    if ((!openId || openId === userId) && userId) {
      try {
        console.log(`📋 openId 无效（当前值: "${openId || '(空)'}"），尝试通过 userId 查询: userId=${userId}`);
        const userInfoResp = await axios.get(
          `https://api.dingtalk.com/v1.0/contact/users/${userId}`,
          {
            headers: {
              'x-acs-dingtalk-access-token': accessToken,
              'Content-Type': 'application/json',
            },
            timeout: 10000,
          }
        );
        console.log('🔍 用户详情完整信息:', JSON.stringify(userInfoResp.data, null, 2));
        openId = userInfoResp.data.unionId || userInfoResp.data.union_id || userInfoResp.data.openId || userInfoResp.data.open_id || userInfoResp.data.openid || '';
        console.log(`✅ 通过 userId 查询获取 openId(unionId): ${openId || '(空)'}`);
      } catch (err) {
        console.warn(`⚠️ 通过 userId 查询 openId 失败: ${err.message}`);
      }
    }

    if (!openId) {
      console.warn(`⚠️ 未能获取用户 openId(unionId)，会议创建将失败`);
    }

    const userName = user.nick || user.name || userId || '未知用户';

    // ═══ v18.0 RBAC 鉴权：从 sys_users 表查询权限 ═══
    // 策略: 优先用钉钉字母码匹配 (user_id / union_id)，码对不上再用名字兜底
    const dtUserId = user.userId || '';           // 钉钉 userId (字母码, 如 wpiiEHH56...)
    const dtUnionId = user.unionId || '';          // 钉钉 unionId (字母码, 与 userId 不同)
    console.log(`🔑 钉钉码: userId=${dtUserId}, unionId=${dtUnionId}, name=${userName}`);

    let sysUser = null;
    try {
      // ═══ 第 1 轮: user_id 精确匹配（最高优先级，双号场景绝不串号）═══
      if (dtUserId) {
        const { data: byUserId, error: userIdErr } = await supabase
          .from('sys_users')
          .select('*')
          .eq('user_id', dtUserId)
          .limit(1);
        if (userIdErr) {
          console.warn('⚠️ user_id 查询失败:', userIdErr.message);
        } else if (byUserId && byUserId.length > 0) {
          sysUser = byUserId[0];
          console.log(`   ✅ user_id 精确命中: ${sysUser.name} (id=${sysUser.id})`);
        }
      }

      // ═══ 第 2 轮: union_id 匹配（同一人可能有普通号/企业号，优先同名行）═══
      if (!sysUser && dtUnionId) {
        const { data: byUnion, error: unionErr } = await supabase
          .from('sys_users')
          .select('*')
          .eq('union_id', dtUnionId)
          .limit(5);
        if (unionErr) {
          console.warn('⚠️ union_id 查询失败:', unionErr.message);
        } else if (byUnion && byUnion.length > 0) {
          sysUser = byUnion.find((row) => row.name === userName) || byUnion[0];
          console.log(`   ✅ union_id 命中: ${sysUser.name}（候选 ${byUnion.length} 行，优先同名）`);
        }
      }

      // ═══ 第 3 轮: 历史数据 user_id / union_id 互换兜底 ═══
      if (!sysUser && dtUserId) {
        const { data } = await supabase
          .from('sys_users')
          .select('*')
          .eq('union_id', dtUserId)
          .limit(1);
        if (data && data.length > 0) {
          sysUser = data[0];
          console.log(`   ✅ union_id(userId) 命中: ${sysUser.name}`);
        }
      }
      if (!sysUser && dtUnionId) {
        const { data } = await supabase
          .from('sys_users')
          .select('*')
          .eq('user_id', dtUnionId)
          .limit(1);
        if (data && data.length > 0) {
          sysUser = data[0];
          console.log(`   ✅ user_id(unionId) 命中: ${sysUser.name}`);
        }
      }

      // ═══ 第 4 轮: 字母码未命中 → 用名字兜底（优先级低，但确保不锁死）═══
      if (!sysUser && userName && userName !== '未知用户') {
        console.log(`   🔍 字母码未命中，尝试按名字匹配: "${userName}"`);
        const { data: byName, error: nameErr } = await supabase
          .from('sys_users')
          .select('*')
          .eq('name', userName)
          .limit(1);
        if (nameErr) {
          console.warn('⚠️ 名字查询失败:', nameErr.message);
        } else if (byName && byName.length > 0) {
          sysUser = byName[0];
          console.log(`   ✅ 名字命中: ${sysUser.name} (role=${sysUser.role})`);
          // ⚠️ 名字匹配成功但码没对上 → 说明 user_id 还是旧数字码，后台静默修复
          if (dtUserId && sysUser.user_id !== dtUserId) {
            console.log(`   🔧 自动修复 user_id: "${sysUser.user_id}" → "${dtUserId}"`);
            supabase.from('sys_users').update({ user_id: dtUserId }).eq('id', sysUser.id).then(
              () => console.log(`   ✅ 自动修复完成: ${sysUser.name}`),
              (e) => console.warn(`   ⚠️ 自动修复失败: ${e.message}`)
            );
          }
        }
      }

      if (!sysUser) {
        console.warn(`   ❌ 四轮查询均未命中`);
      }
    } catch (dbErr) {
      console.error('❌ 查询 sys_users 异常:', dbErr.message);
      return res.status(500).json({ success: false, error: '鉴权服务异常' });
    }

    if (!sysUser) {
      console.warn(`⛔ 拒绝登录: ${userName} (userId=${userId}, openId=${openId}) 不在 sys_users 表中`);
      return res.status(403).json({ success: false, error: '您暂无访问权限，请联系管理员' });
    }

    if (sysUser.status === 'inactive') {
      console.warn(`⛔ 拒绝登录: ${userName} 账号已禁用 (status=inactive)`);
      return res.status(403).json({ success: false, error: '您的账号已被禁用，请联系管理员' });
    }

    console.log(`✅ RBAC 鉴权通过: ${userName} → role=${sysUser.role} can_view=${sysUser.can_view_contract} can_edit=${sysUser.can_edit_contract}`);

    // ═══ v18.0: JWT payload 包含完整 RBAC 字段 ═══
    const payload = {
      id: sysUser.id,
      userId,
      openId,
      user_id: sysUser.user_id,
      name: sysUser.name || userName,
      department: sysUser.department || null,
      position: sysUser.position || null,
      role: sysUser.role,
      status: sysUser.status,
      can_view_contract: sysUser.can_view_contract,
      can_edit_contract: sysUser.can_edit_contract,
      can_view_kb: sysUser.can_view_kb === true,
      can_edit_kb: sysUser.can_edit_kb === true,
      can_access_print: sysUser.can_access_print === true,
      can_access_invoice: sysUser.can_access_invoice === true,
      can_admin_contract: sysUser.can_admin_contract === true,
      can_admin_print: sysUser.can_admin_print === true,
      can_admin_kb: sysUser.can_admin_kb === true,
      can_admin_invoice: sysUser.can_admin_invoice === true,
      can_admin_basic_data: sysUser.can_admin_basic_data === true,
      loginTime: Date.now(),
    };

    const sessionToken = jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });

    res.cookie('token', sessionToken, {
      httpOnly: true,
      secure: true,
      maxAge: 7 * 24 * 3600 * 1000,
      sameSite: 'none',
      path: '/',
    });
    console.log('✅ 登录 Cookie 已设置 (SameSite=None, Secure) — userId:', userId);

    res.json({
      success: true,
      token: sessionToken,
      user: {
        userId,
        name: sysUser.name || userName,
        role: sysUser.role,
        can_view_contract: sysUser.can_view_contract,
        can_edit_contract: sysUser.can_edit_contract,
        can_view_kb: sysUser.can_view_kb === true,
        can_edit_kb: sysUser.can_edit_kb === true,
        can_access_print: sysUser.can_access_print === true,
        can_access_invoice: sysUser.can_access_invoice === true,
        can_admin_contract: sysUser.can_admin_contract === true,
        can_admin_print: sysUser.can_admin_print === true,
        can_admin_kb: sysUser.can_admin_kb === true,
        can_admin_invoice: sysUser.can_admin_invoice === true,
        can_admin_basic_data: sysUser.can_admin_basic_data === true,
      },
    });
  } catch (err) {
    const detail = err.response?.data || err.message;
    console.error('❌ 钉钉登录异常:', JSON.stringify(detail).slice(0, 300));
    res.status(500).json({ success: false, error: '登录服务异常，请稍后重试' });
  }
});

app.get('/api/dingtalk/me', authMiddleware, async (req, res) => {
  try {
    let u = req.user;

    // v19.4: 每次 /me 都以数据库为准刷新权限，并重签 JWT。
    // 解决「超管刚授权，但用户仍拿着 7 天旧 token → 菜单/接口回退」的问题。
    if (u?.id) {
      const { data: fresh, error } = await supabase
        .from('sys_users')
        .select('*')
        .eq('id', u.id)
        .single();

      if (error && error.code !== 'PGRST116') {
        console.warn('⚠️ [ME] 刷新用户权限失败（继续使用 JWT 权限）:', error.message);
      } else if (!fresh) {
        res.clearCookie('token', { path: '/' });
        return res.status(403).json({ success: false, error: '账号不存在，请联系管理员' });
      } else if (fresh.status === 'inactive') {
        res.clearCookie('token', { path: '/' });
        return res.status(403).json({ success: false, error: '您的账号已被禁用，请联系管理员' });
      } else {
        const permissionFields = [
          'can_view_contract', 'can_edit_contract',
          'can_view_kb', 'can_edit_kb',
          'can_access_print', 'can_access_invoice',
          'can_admin_contract', 'can_admin_print',
          'can_admin_kb', 'can_admin_invoice',
          'can_admin_basic_data',
        ];
        const refreshed = {
          id: fresh.id,
          userId: u.userId,
          openId: u.openId,
          user_id: fresh.user_id || u.user_id,
          name: fresh.name || u.name,
          department: fresh.department || null,
          position: fresh.position || null,
          role: fresh.role || 'user',
          status: fresh.status || 'active',
          ...Object.fromEntries(permissionFields.map((f) => [f, fresh[f] === true])),
          loginTime: Date.now(),
        };

        const changed = ['role', 'status', ...permissionFields].some(
          (f) => (refreshed[f] === true) !== (u[f] === true) || refreshed[f] !== u[f]
        );
        if (changed) {
          console.log(`🔄 [ME] 检测到权限变更，重签 JWT: ${refreshed.name} role=${refreshed.role}`);
          const token = jwt.sign(refreshed, JWT_SECRET, { expiresIn: '7d' });
          res.cookie('token', token, {
            httpOnly: true,
            secure: true,
            maxAge: 7 * 24 * 3600 * 1000,
            sameSite: 'none',
            path: '/',
          });
        }
        u = refreshed;
      }
    }

    res.json({
      success: true,
      user: {
        id: u.id,
        userId: u.userId,
        user_id: u.user_id,
        name: u.name,
        department: u.department || null,
        position: u.position || null,
        role: u.role || 'guest',
        can_view_contract: u.can_view_contract === true,
        can_edit_contract: u.can_edit_contract === true,
        can_view_kb: u.can_view_kb === true,
        can_edit_kb: u.can_edit_kb === true,
        can_access_print: u.can_access_print === true,
        can_access_invoice: u.can_access_invoice === true,
        can_admin_contract: u.can_admin_contract === true,
        can_admin_print: u.can_admin_print === true,
        can_admin_kb: u.can_admin_kb === true,
        can_admin_invoice: u.can_admin_invoice === true,
        can_admin_basic_data: u.can_admin_basic_data === true,
      },
    });
  } catch (err) {
    console.error('❌ [ME] 获取用户信息异常:', err.message);
    res.status(500).json({ success: false, error: '获取用户信息失败' });
  }
});

app.post('/api/dingtalk/logout', (req, res) => {
  res.clearCookie('token', { path: '/' });
  res.json({ success: true, message: '已登出' });
});

// ============================================================
// 钉钉企业公告
// ============================================================
app.get('/api/dingtalk/announcements', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log(`📋 获取企业公告: userId=${req.user.userId}, name=${req.user.name}`);

    const { data: configData, error: configError } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'global_announcement')
      .maybeSingle();

    if (configError) {
      console.error('❌ 查询公告配置失败:', configError.message);
      return res.json({ success: true, announcements: [] });
    }

    if (configData && configData.value) {
      const announcements = Array.isArray(configData.value)
        ? configData.value
        : [{ id: 1, title: configData.value, date: new Date().toISOString() }];
      console.log(`✅ 获取公告成功: 共 ${announcements.length} 条`);
      return res.json({ success: true, announcements });
    }

    console.log('📋 公告配置为空');
    res.json({ success: true, announcements: [] });
  } catch (err) {
    console.error('❌ 获取公告异常:', err.message);
    res.json({ success: true, announcements: [] });
  }
});

// ============================================================
// 钉钉 AI 表格 Webhook（自定义中间件 + 完整字段提取）
// ============================================================
app.post('/api/ai-table-webhook', (req, res, next) => {
  let rawBody = '';
  req.on('data', chunk => rawBody += chunk);
  req.on('end', () => {
    console.log('📦 原始请求体（中间件）:', rawBody);
    console.log('📦 原始请求体长度:', rawBody.length);

    let data = null;

    // 1. 尝试标准 JSON 解析
    try {
      data = JSON.parse(rawBody);
      console.log('✅ 中间件 JSON 解析成功');
    } catch (e) {
      console.error('❌ 中间件 JSON 解析失败:', e.message);
      // 2. 手动提取所有字段
      try {
        const extract = (key) => {
          // 针对数组字段，提取完整的数组字符串（如 ["内部研发"]）
          if (['任务分类', '所属项目', '责任人'].includes(key)) {
            const regex = new RegExp(`"${key}":\\s*"(\\[.*?\\])"`);
            const match = rawBody.match(regex);
            if (match) {
              return match[1];
            }
            return '';
          }
          // 针对当前进度(%) 字段，因为字段名含特殊字符，使用更精确的正则
          if (key === '当前进度(%)') {
            const match = rawBody.match(/"当前进度\(%\)":\s*"\s*(\d+)\s*"/);
            if (match) {
              return match[1];
            }
            return '';
          }
          // 普通字段（非数组，非进度）
          const regex = new RegExp(`"${key}":\\s*"([^"]*)"`);
          const match = rawBody.match(regex);
          return match ? match[1] : '';
        };
        const extractArray = (key) => {
          console.log(`🔍 extractArray 开始: key=${key}`);

          // 方法1：直接查找 key 的完整值（含外层引号，支持转义字符）
          const regex1 = new RegExp(`"${key}":\\s*"((?:[^"\\\\]|\\\\.)*)"`);
          const match1 = rawBody.match(regex1);
          if (match1) {
            console.log(`✅ 方法1匹配到原始字符串: ${match1[1]}`);
            const str = match1[1];
            console.log(`📌 原始字符串长度: ${str.length}`);

            // 如果匹配到的字符串很短，说明正则提前截断了，改用字符串查找方式
            if (str.length < 10) {
              console.log(`📌 匹配到的字符串太短 (${str.length})，改用字符串查找方式`);
              // 在 rawBody 中查找 key 的完整值
              const startIndex = rawBody.indexOf(`"${key}"`);
              if (startIndex !== -1) {
                const valueStart = rawBody.indexOf(':', startIndex) + 1;
                // 从 valueStart 开始，查找匹配的 } 或后面的字段结束
                // 简单方式：查找最近的一个 }（假设里程碑是数组）
                const braceStart = rawBody.indexOf('[', valueStart);
                if (braceStart !== -1) {
                  // 从 braceStart 开始，匹配到最后一个 ]
                  let depth = 0;
                  let braceEnd = -1;
                  for (let i = braceStart; i < rawBody.length; i++) {
                    if (rawBody[i] === '[') depth++;
                    else if (rawBody[i] === ']') {
                      depth--;
                      if (depth === 0) { braceEnd = i; break; }
                    }
                  }
                  if (braceEnd !== -1) {
                    const arrayStr = rawBody.substring(braceStart, braceEnd + 1);
                    console.log(`📌 字符串查找提取到: ${arrayStr}`);
                    try {
                      const parsed = JSON.parse(arrayStr);
                      if (Array.isArray(parsed)) {
                        console.log(`✅ 字符串查找解析成功: ${parsed.length} 条`);
                        return parsed;
                      }
                    } catch (e) {
                      console.log(`❌ 字符串查找解析失败: ${e.message}`);
                    }
                  }
                }
              }
            }

            // 清洗步骤
            let cleanStr = str.trim();
            console.log(`📌 trim后: ${cleanStr}`);
            if (cleanStr.startsWith('"')) {
              cleanStr = cleanStr.slice(1, -1);
              console.log(`📌 去掉外层引号后: ${cleanStr}`);
            }
            cleanStr = cleanStr.replace(/\\/g, '');
            console.log(`📌 去掉转义符后: ${cleanStr}`);

            // 提取数组内容
            const arrayMatch = cleanStr.match(/^(\[[\s\S]*\])/);
            if (arrayMatch) {
              console.log(`📌 提取的数组内容: ${arrayMatch[1]}`);
              try {
                const parsed = JSON.parse(arrayMatch[1]);
                if (Array.isArray(parsed)) {
                  console.log(`✅ 清洗后解析成功: ${parsed.length} 条`);
                  return parsed;
                } else {
                  console.log(`⚠️ 解析结果不是数组: ${typeof parsed}`);
                }
              } catch (e) {
                console.log(`❌ 清洗后解析失败: ${e.message}`);
              }
            } else {
              console.log(`❌ 未提取到数组内容`);
            }
          } else {
            console.log(`❌ 方法1未匹配`);
          }

          // 方法2：查找 key 后面的内容，直到下一个字段
          const regex2 = new RegExp(`"${key}":\\s*"([^"]+)"`);
          const match2 = rawBody.match(regex2);
          if (match2) {
            console.log(`✅ 方法2匹配到: ${match2[1].slice(0, 100)}`);
            const str = match2[1];
            // 提取数组部分
            const arrayMatch = str.match(/^(\[[\s\S]*\])/);
            if (arrayMatch) {
              try {
                const parsed = JSON.parse(arrayMatch[1]);
                if (Array.isArray(parsed)) {
                  console.log(`✅ 方法2数组解析成功: ${parsed.length} 条`);
                  return parsed;
                }
              } catch (e) {
                console.log(`❌ 方法2数组解析失败: ${e.message}`);
              }
            } else {
              console.log(`❌ 方法2未提取到数组`);
            }
          } else {
            console.log(`❌ 方法2未匹配`);
          }

          // 方法3：尝试直接提取 rawBody 中 key 后面的所有内容（直到字段结束）
          const start = rawBody.indexOf(`"${key}"`);
          if (start !== -1) {
            const valueStart = rawBody.indexOf(':', start) + 1;
            const end = rawBody.indexOf('}', valueStart);
            const substr = rawBody.substring(valueStart, end).trim();
            console.log(`✅ 方法3提取: ${substr.slice(0, 100)}`);
            if (substr.startsWith('"')) {
              // 去掉外层引号
              const inner = substr.slice(1, -1);
              const arrayMatch = inner.match(/^(\[[\s\S]*\])/);
              if (arrayMatch) {
                try {
                  const parsed = JSON.parse(arrayMatch[1]);
                  if (Array.isArray(parsed)) {
                    console.log(`✅ 方法3数组解析成功: ${parsed.length} 条`);
                    return parsed;
                  }
                } catch (e) {
                  console.log(`❌ 方法3数组解析失败: ${e.message}`);
                }
              }
            }
          } else {
            console.log(`❌ 方法3未找到 key`);
          }

          console.log(`❌ extractArray 最终返回空数组`);
          return [];
        };

        data = {
          '任务名称': extract('任务名称'),
          '任务分类': extract('任务分类'),
          '所属项目': extract('所属项目'),
          '计划开始时间': extract('计划开始时间'),
          '计划结束时间': extract('计划结束时间'),
          '当前进度(%)': extract('当前进度(%)'),
          '本次完成的里程碑': extract('本次完成的里程碑'),
          '本次完成里程碑时间': extract('本次完成里程碑时间'),
          '状态': extract('状态'),
          '责任人': extract('责任人'),
          '风险等级': extract('风险等级'),
          '所属组织': extract('所属组织'),
          '备注': extract('备注'),
          '里程碑明细': extractArray('里程碑明细'),
          source: extract('source'),
          '周报详情': extract('本周任务完成情况详情') || extract('周报详情'),
          '新问题': extract('本周任务出现新问题及解决方案') || extract('新问题'),
          '之前问题解决': extract('之前问题解决情况') || extract('之前问题解决'),
          '跨部门协调': extract('需要跨部门协调的问题') || extract('跨部门协调'),
        };
        console.log('✅ 手动提取所有字段成功');
        console.log('📦 提取的数据:', JSON.stringify(data, null, 2));
      } catch (e2) {
        console.error('❌ 手动提取失败:', e2.message);
        return res.status(400).json({ success: false, error: 'Invalid JSON' });
      }
    }

    if (!data) {
      return res.status(400).json({ success: false, error: 'Invalid JSON' });
    }

    // 将解析结果挂载到 req.body
    req.body = data;
    next();
  });
}, async (req, res) => {
  // ============================================================
  // 实际的 Webhook 处理逻辑
  // ============================================================
  try {
    console.log('\n----------------------------------------');
    console.log('📩 收到 AI 表格 Webhook 推送');
    console.log('📦 解析后的请求体:', JSON.stringify(req.body, null, 2));

    const data = req.body;

    // ============================================================
    // 周报处理分支
    // ============================================================
    if (data.source === 'weekly_report') {
      console.log('📋 检测到周报推送，进入周报处理分支');

      // 读取所属组织，决定操作哪个任务表
      const organization = cleanField(data['所属组织']) || '森宇';
      const tasksTableName = organization === '风控中心' ? 'tasks_center' : 'tasks';
      console.log(`📋 接收到任务数据，所属组织: ${organization}，目标表: ${tasksTableName}`);

      const taskName = cleanField(data['任务名称'] || data.taskName);
      if (!taskName) {
        console.warn('⚠️ 周报未找到任务名称字段，跳过处理');
        return res.status(200).json({ success: true, message: 'Weekly report ignored: no task name' });
      }

      // 查找任务表获取任务 id
      const { data: taskRecord, error: taskLookupError } = await supabase
        .from(tasksTableName)
        .select('id')
        .eq('任务名称', taskName)
        .maybeSingle();

      if (taskLookupError) {
        console.error('❌ 周报查询任务失败:', taskLookupError);
        return res.status(500).json({ success: false, error: taskLookupError.message });
      }

      if (!taskRecord) {
        console.warn(`⚠️ 周报未找到任务 "${taskName}"，跳过处理`);
        return res.status(200).json({ success: true, message: 'Weekly report ignored: task not found' });
      }

      const taskId = taskRecord.id;
      console.log(`✅ 周报任务匹配: "${taskName}" -> task_id=${taskId}`);

      // 提取当前进度(%)
      let progressValue = null;
      const progressRaw = data['当前进度(%)'] || data.progress;
      if (progressRaw !== undefined && progressRaw !== null && progressRaw !== '') {
        const progressStr = String(progressRaw).replace('%', '');
        const parsed = parseFloat(progressStr);
        if (!isNaN(parsed)) progressValue = parsed;
      }

      // 如果 progressValue 为 null 或 undefined，设置为 0
      if (progressValue === null || progressValue === undefined) {
        progressValue = 0;
      }

      // 提取周报专有字段
      const weeklyDetail = cleanField(data['周报详情'] || data.weeklyDetail || data['weekly_detail']) || '';
      const newIssues = cleanField(data['新问题'] || data.newIssues || data['new_issues']) || '';
      const previousIssuesResolved = cleanField(data['之前问题解决'] || data.previousIssuesResolved || data['previous_issues_resolved']) || '';
      const crossDeptCoordination = cleanField(data['跨部门协调'] || data.crossDeptCoordination || data['cross_department_coordination']) || '';

      console.log(`📋 周报字段: 进度=${progressValue}%, 周报详情="${weeklyDetail.slice(0, 50)}...", 新问题="${newIssues.slice(0, 50)}...", 之前问题解决="${previousIssuesResolved.slice(0, 50)}...", 跨部门协调="${crossDeptCoordination.slice(0, 50)}..."`);

      // 插入 task_progress_history 表
      const progressRecord = {
        task_id: taskId,
        actual_progress: progressValue,
        weekly_detail: weeklyDetail,
        new_issues: newIssues,
        previous_issues_resolved: previousIssuesResolved,
        cross_department_coordination: crossDeptCoordination,
        record_date: new Date().toISOString().split('T')[0],
      };

      const { error: progressInsertError } = await supabase
        .from('task_progress_history')
        .insert(progressRecord);

      if (progressInsertError) {
        console.error('❌ 插入 task_progress_history 失败:', progressInsertError);
        return res.status(500).json({ success: false, error: progressInsertError.message });
      }

      console.log(`✅ 周报进度记录已插入: ${taskName}`);

      // 可选：同步更新任务表的当前进度(%)
      if (progressValue !== null) {
        const { error: progressUpdateError } = await supabase
          .from(tasksTableName)
          .update({ '当前进度(%)': progressValue })
          .eq('id', taskId);

        if (progressUpdateError) {
          console.error('⚠️ 更新 tasks 表当前进度失败:', progressUpdateError);
        } else {
          console.log(`✅ 已同步更新任务 "${taskName}" 当前进度为 ${progressValue}%`);
        }
      }

      // --- 处理里程碑完成（兼容新旧字段名） ---
      const completedMilestone = cleanField(data['本次完成的里程碑']) || cleanField(data['当前进行中里程碑']);
      const completedDate = data['本次完成里程碑时间'] || data['里程碑完成时间（如完成请填写）'];

      if (taskId && completedMilestone && completedDate) {
        console.log(`🔍 更新里程碑完成: 任务=${taskName}, 里程碑="${completedMilestone}", 完成日期=${completedDate}`);

        // 解析日期（兼容钉钉时间戳格式及带空格的数字字符串）
        let actualDate = completedDate;
        if (typeof completedDate === 'number') {
          const date = new Date(completedDate);
          actualDate = date.toISOString().split('T')[0];
        } else if (typeof completedDate === 'string') {
          // 去除前后空格
          const trimmed = completedDate.trim();
          // 如果是数字字符串，转为数字再处理
          if (/^\d+$/.test(trimmed)) {
            const date = new Date(parseInt(trimmed));
            if (!isNaN(date.getTime())) {
              actualDate = date.toISOString().split('T')[0];
            }
          } else {
            // 尝试解析为日期字符串
            const parsed = new Date(trimmed);
            if (!isNaN(parsed.getTime())) {
              actualDate = parsed.toISOString().split('T')[0];
            }
          }
        }

        console.log(`📌 解析后的完成日期: ${actualDate}`);

        // 更新里程碑的 actual_date
        const { error: milestoneUpdateError } = await supabase
          .from('task_milestones')
          .update({ actual_date: actualDate })
          .eq('task_id', taskId)
          .eq('milestone_name', completedMilestone);

        if (milestoneUpdateError) {
          console.error(`❌ 更新里程碑完成时间失败: ${milestoneUpdateError.message}`);
        } else {
          console.log(`✅ 里程碑 "${completedMilestone}" 完成时间已更新为 ${actualDate}`);
        }
      }

      // 同步触发 AI 风险分析（await 等待完成，确保数据库风险信息已更新）
      console.log(`🤖 开始任务 AI 分析: taskId=${taskId}, 目标表=${tasksTableName}`);
      try {
        const { data: task } = await supabase
          .from(tasksTableName)
          .select('*')
          .eq('id', taskId)
          .single();
        if (task) {
          const { data: milestones } = await supabase
            .from('task_milestones')
            .select('*')
            .eq('task_id', taskId);
          task.milestones = milestones;
          const result = await callRiskAnalysis(task);
          await supabase
            .from(tasksTableName)
            .update({
              risk_score: result.riskScore,
              '风险等级': result.riskLevel,
              risk_alerts: result.riskAlerts,
              risk_analysis_updated_at: new Date().toISOString()
            })
            .eq('id', taskId);
          console.log(`✅ 任务 AI 分析完成: taskId=${taskId}, 风险等级=${result.riskLevel}`);
          await updateOverallRiskIndex();
        }
      } catch (err) {
        console.error(`❌ 任务 AI 分析失败 (task ${taskId}):`, err.message);
      }

      return res.status(200).json({ success: true, message: 'Weekly report synced' });
    }

    // --- 提取任务名称 ---
    const taskName = cleanField(data['任务名称'] || data.taskName);
    if (!taskName) {
      console.warn('⚠️ 未找到任务名称字段，跳过更新');
      return res.status(200).json({ success: true, message: 'Ignored' });
    }

    // --- 提取所有字段 ---
    const taskCategory = cleanField(data['任务分类']) || '';
    const project = cleanField(data['所属项目']) || '';
    const status = cleanField(data['状态']) || '未开始';
    let responsible = cleanField(data['责任人']) || '';
    const riskLevel = cleanField(data['风险等级']) || '';
    const remark = cleanField(data['备注']) || '';

    // 读取所属组织，决定操作哪个任务表
    const organization = cleanField(data['所属组织']) || '森宇';
    const tasksTableName = organization === '风控中心' ? 'tasks_center' : 'tasks';
    console.log(`📋 接收到任务数据，所属组织: ${organization}，目标表: ${tasksTableName}`);

    const planStart = parseDate(data['计划开始时间']);
    const planEnd = parseDate(data['计划结束时间']);
    const actualStart = data['实际开始时间'] ? parseDate(data['实际开始时间']) : null;
    const actualEnd = data['实际结束时间'] ? parseDate(data['实际结束时间']) : null;

    let progressValue = null;
    const progressRaw = data['当前进度(%)'] || data.progress;
    if (progressRaw !== undefined && progressRaw !== null && progressRaw !== '') {
      const progressStr = String(progressRaw).replace('%', '');
      const parsed = parseFloat(progressStr);
      if (!isNaN(parsed)) progressValue = parsed;
    }

    // --- 转换责任人 ID 为姓名 ---
    if (responsible && /^\d+$/.test(responsible)) {
      console.log(`🔄 正在转换责任人 ID: ${responsible} -> 姓名...`);
      const userName = await getUserNameByUserId(responsible);
      if (userName !== responsible) {
        console.log(`✅ 责任人 ID 转换成功: ${responsible} -> ${userName}`);
        responsible = userName;
      }
    }

    // --- 构建记录 ---
    const record = {
      '任务名称': taskName,
      title: taskName,
      '状态': status,
      status: status,
      '任务分类': taskCategory,
      '所属项目': project,
      '责任人': responsible,
      assignee: responsible,
      '风险等级': riskLevel,
      '备注': remark,
    };
    if (progressValue !== null) record['当前进度(%)'] = progressValue;
    if (planStart) record['计划开始时间'] = planStart;
    if (planEnd) { record['计划结束时间'] = planEnd; record.due_date = planEnd; }
    if (actualStart) record['实际开始时间'] = actualStart;
    if (actualEnd) record['实际结束时间'] = actualEnd;

    console.log(`🔄 处理任务 "${taskName}":`, record);

    // --- 查询或插入任务 ---
    const { data: existing, error: selectError } = await supabase
      .from(tasksTableName)
      .select('id')
      .eq('任务名称', taskName)
      .maybeSingle();

    if (selectError) {
      console.error('❌ 查询失败:', selectError);
      return res.status(500).json({ success: false, error: selectError.message });
    }

    let taskId = null;
    let error;
    if (existing) {
      const { error: updateError } = await supabase
        .from(tasksTableName)
        .update(record)
        .eq('任务名称', taskName);
      error = updateError;
      taskId = existing.id;
      console.log(`📝 更新现有任务: ${taskName}`);
    } else {
      const { data: inserted, error: insertError } = await supabase
        .from(tasksTableName)
        .insert(record)
        .select('id');
      error = insertError;
      if (inserted && inserted.length > 0) taskId = inserted[0].id;
      console.log(`✨ 插入新任务: ${taskName}`);
    }

    if (error) {
      console.error('❌ Supabase 操作失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`🔍 任务操作完成: taskId=${taskId}, tasksTableName=${tasksTableName}`);

    // --- 里程碑处理（兼容森宇和风控中心格式） ---
    let milestones = data['里程碑明细'];

    // 如果里程碑是字符串，尝试手动解析（风控中心格式）
    if (typeof milestones === 'string') {
      console.log(`🔍 里程碑是字符串，尝试解析: ${milestones.slice(0, 100)}...`);
      // 去掉外层引号和转义，提取数组内容
      let cleanStr = milestones.replace(/^"|"$/g, '').replace(/\\/g, '');
      const arrayMatch = cleanStr.match(/^(\[[\s\S]*\])/);
      if (arrayMatch) {
        try {
          const parsed = JSON.parse(arrayMatch[1]);
          if (Array.isArray(parsed)) {
            milestones = parsed;
            console.log(`✅ 手动解析里程碑成功: ${milestones.length} 条`);
          }
        } catch (e) {
          console.log(`❌ 手动解析里程碑失败: ${e.message}`);
        }
      } else {
        console.log(`❌ 未找到数组格式`);
      }
    } else {
      console.log(`📋 里程碑类型: ${typeof milestones}，长度: ${milestones?.length || 0}`);
    }

    if (milestones && Array.isArray(milestones)) {
      console.log(`📋 里程碑内容: ${JSON.stringify(milestones)}`);
    }
    if (milestones && Array.isArray(milestones) && taskId) {
      await supabase.from('task_milestones').delete().eq('task_id', taskId);

      const toInsert = milestones.map(m => {
        const name = m.TextField_1ET9FKVXORGG0 || m['里程碑名称'] || m['里程碑'] || '';
        if (!name) return null;

        // 计划日期（本地时区）
        let planned = m.DDDateField_1ALJFR1YYQWW0 || m['计划完成日期'] || '';
        if (planned && typeof planned === 'number') {
          const date = new Date(planned);
          const year = date.getFullYear();
          const month = String(date.getMonth() + 1).padStart(2, '0');
          const day = String(date.getDate()).padStart(2, '0');
          planned = `${year}-${month}-${day}`;
        }

        // 实际日期（本地时区）
        let actual = m.DDDateField_115E25X500740 || m['实际完成日期'] || '';
        console.log(`🔍 里程碑 "${name}" 实际日期原始值: ${m.DDDateField_115E25X500740}, 字段名: ${m['实际完成日期']}`);
        if (actual && typeof actual === 'number') {
          const date = new Date(actual);
          const year = date.getFullYear();
          const month = String(date.getMonth() + 1).padStart(2, '0');
          const day = String(date.getDate()).padStart(2, '0');
          actual = `${year}-${month}-${day}`;
          console.log(`✅ 里程碑 "${name}" 实际日期转换: ${actual}`);
        }

        // 计划进度
        let progress = 
          m.NumberField_1ZGO1PPMJ76O0 ||
          m['计划里程碑完成时，整体任务完成度%'] ||
          m['计划进度(%)'] ||
          m['计划进度'] ||
          m['planned_progress'] ||
          0;
        if (typeof progress === 'string') {
          progress = parseFloat(progress.replace('%', '').trim());
        }
        if (isNaN(progress)) progress = 0;
        progress = Math.min(100, Math.max(0, progress));

        console.log(`📌 里程碑 "${name}" 计划进度: ${progress}%, 计划日期: ${planned}, 实际日期: ${actual}`);

        return {
          task_id: taskId,
          milestone_name: name,
          planned_date: planned || null,
          actual_date: actual || null,
          planned_progress: progress,
        };
      }).filter(m => m !== null && m.milestone_name);

      if (toInsert.length > 0) {
        const { error: insError } = await supabase
          .from('task_milestones')
          .insert(toInsert);
        if (insError) {
          console.error('❌ 插入里程碑失败:', insError);
        } else {
          console.log(`✅ 插入 ${toInsert.length} 条里程碑（含计划进度和实际日期）`);
        }
      }
    }

    // 同步触发风险分析（await 等待完成，确保数据库中风险信息已更新）
    if (taskId) {
      try {
        console.log(`🤖 开始任务 AI 分析: taskId=${taskId}, 目标表=${tasksTableName}`);
        const { data: task } = await supabase
          .from(tasksTableName)
          .select('*')
          .eq('id', taskId)
          .single();
        if (task) {
          const { data: milestones } = await supabase
            .from('task_milestones')
            .select('*')
            .eq('task_id', taskId);
          task.milestones = milestones;
          const result = await callRiskAnalysis(task);
          await supabase
            .from(tasksTableName)
            .update({
              risk_score: result.riskScore,
              '风险等级': result.riskLevel,
              risk_alerts: result.riskAlerts,
              risk_analysis_updated_at: new Date().toISOString()
            })
            .eq('id', taskId);
          console.log(`✅ 任务 AI 分析完成: taskId=${taskId}, 风险等级=${result.riskLevel}`);
          // 更新整体风险指数
          await updateOverallRiskIndex();
        }
      } catch (err) {
        console.error(`❌ 任务 AI 分析失败 (task ${taskId}):`, err.message);
      }
    }

    console.log(`✅ 任务已写入 ${tasksTableName}`);
    res.status(200).json({ success: true, message: 'Synced' });
  } catch (err) {
    console.error('❌ 处理异常:', err.stack || err);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
});

// ============================================================
// 其他路由（使用 express.json()）
// ============================================================
app.use(express.json({ limit: '50mb' })); // v16.7: 放宽至 50MB 支持 Base64 发票

// ============================================================
// WBS 路由（树形节点 CRUD + 进度汇总由数据库触发器负责）
// 挂载后提供：
//   GET    /api/projects/:projectId/wbs
//   POST   /api/projects/:projectId/wbs
//   PUT    /api/wbs/:id
//   DELETE /api/wbs/:id
// ============================================================
const { createWbsRouter } = require('./wbs');
app.use('/api', createWbsRouter({ supabase, supabaseAdmin, authMiddleware }));

// ============================================================
// v21.0.0：监理业务系统一期 A 路由（项目团队/权限 + 项目资料中心）
// 挂载后提供 /api/supervision/*，详见 server/supervision.js
// ============================================================
const { createSupervisionRouter } = require('./supervision');
app.use(
  '/api/supervision',
  createSupervisionRouter({
    supabase,
    supabaseAdmin,
    authMiddleware,
    ossClient,
  }),
);

// ============================================================
// AI 项目智能诊断（v20.10.0）
//   POST /api/ai/diagnose-project  { projectId }
//   复用现有 callAIText（DashScope / qwen-plus）配置
// ============================================================
const { createAiDiagnoseRouter } = require('./aiDiagnose');
app.use(
  '/api',
  createAiDiagnoseRouter({
    supabase,
    supabaseAdmin,
    authMiddleware,
    callAIText,
  }),
);

// ============================================================
// v20.16.0：通用审批流引擎 Phase 1 路由
// ============================================================
const { createOaApprovalRouter } = require('./oaApproval');
app.use(
  '/api',
  createOaApprovalRouter({
    supabaseAdmin,
    authMiddleware,
    broadcastApprovalEvent,
  }),
);

// 手动触发风险分析
app.post('/api/risk-analysis', authMiddleware, requireNonGuest, async (req, res) => {
  const { taskId } = req.body;
  if (!taskId) {
    return res.status(400).json({ success: false, error: '缺少 taskId' });
  }

  try {
    const { data: task, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('id', taskId)
      .single();

    if (error || !task) {
      return res.status(404).json({ success: false, error: '任务不存在' });
    }

    const { data: milestones } = await supabase
      .from('task_milestones')
      .select('*')
      .eq('task_id', taskId);

    task.milestones = milestones;

    const result = await callRiskAnalysis(task);

    const { error: updateError } = await supabase
      .from('tasks')
      .update({
        risk_score: result.riskScore,
        '风险等级': result.riskLevel,
        risk_alerts: result.riskAlerts,
        risk_analysis_updated_at: new Date().toISOString()
      })
      .eq('id', taskId);

    if (updateError) {
      return res.status(500).json({ success: false, error: updateError.message });
    }

    // 异步更新整体风险指数
    updateOverallRiskIndex();

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 风险分析失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 获取整体风险指数（含项目统计）
app.get('/api/overall-risk', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/overall-risk - 获取整体风险指数及项目统计');

    const { data: configData, error: configError } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'overall_risk_index')
      .single();

    if (configError) {
      console.error('❌ 获取整体风险指数失败:', configError.message);
      return res.status(500).json({ success: false, error: configError.message });
    }

    // 查询项目统计
    const { data: projects, error: projectError } = await supabase
      .from('projects')
      .select('项目状态, ai_analysis_result')
      .neq('项目状态', '已删除');

    if (projectError) {
      console.error('❌ 查询项目统计失败:', projectError.message);
      return res.status(500).json({ success: false, error: projectError.message });
    }

    const totalProjects = (projects || []).length;
    const highRiskProjects = (projects || []).filter(p => {
      const aiResult = p.ai_analysis_result;
      if (!aiResult || typeof aiResult !== 'object') return false;
      const riskLevel = aiResult.riskLevel || '';
      return riskLevel === '高风险' || riskLevel === '极高风险';
    }).length;

    const result = {
      ...configData.value,
      totalProjects,
      highRiskProjects,
    };

    console.log(`✅ 整体风险指数: 评分=${configData.value?.score || 0}, 等级=${configData.value?.level || '未知'}, 总任务=${configData.value?.totalTasks || 0}, 高风险任务=${configData.value?.highRiskCount || 0}, 总项目=${totalProjects}, 高风险项目=${highRiskProjects}`);

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取整体风险指数异常:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.14.0：AI 今日核心态势简报
// ============================================================
app.get('/api/dashboard/daily-brief', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('system_config')
      .select('value, updated_at')
      .eq('key', 'daily_brief')
      .maybeSingle();

    if (error) throw error;

    let value = data?.value;
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        value = null;
      }
    }

    const content =
      typeof value?.content === 'string' ? value.content.trim() : '';
    if (!content) {
      return res.json({ success: true, data: null });
    }

    res.json({
      success: true,
      data: {
        content,
        generatedAt: value?.generatedAt || data?.updated_at || null,
      },
    });
  } catch (err) {
    console.error('❌ 获取每日简报失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/dashboard/generate-brief-now', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const result = await nodeGenerateDailyBrief();
    if (!result.success) {
      const status = /正在生成/.test(result.error || '') ? 409 : 500;
      return res.status(status).json({
        success: false,
        error: result.error || '简报生成失败',
      });
    }
    res.json({
      success: true,
      data: {
        content: result.content,
        generatedAt: result.generatedAt,
      },
    });
  } catch (err) {
    console.error('❌ 手动生成每日简报失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// ============================================================
// 手动触发：全量同步项目数据到钉钉 AI 表格（测试接口）
// ============================================================
app.get('/api/sync/ai-table', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    // 异步执行同步，避免请求超时
    console.log('🔧 手动触发 AI 表格全量同步...');
    res.json({ success: true, message: '同步任务已触发，请查看服务端日志' });
    await syncAllProjectsToAITable();
  } catch (err) {
    console.error('❌ 手动同步 AI 表格失败:', err);
  }
});

// ============================================================
// 任务进度历史查询
// ============================================================
app.get('/api/task-progress', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { taskId } = req.query;
    if (!taskId) {
      return res.status(400).json({ success: false, error: '缺少 taskId 参数' });
    }

    const { data, error } = await supabase
      .from('task_progress_history')
      .select('*')
      .eq('task_id', taskId)
      .order('record_date', { ascending: false });

    if (error) {
      console.error('❌ 查询 task_progress_history 失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`📋 查询任务 ${taskId} 的进度历史，共 ${(data || []).length} 条`);
    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 查询任务进度历史异常:', err);
    res.status(500).json({ success: false, error: 'Internal Server Error' });
  }
});

// 获取所有任务和项目的风险预警（用于实时风险滚动条）
app.get('/api/risk-alerts', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/risk-alerts - 获取风险预警（含任务+项目）');

    // 查询任务预警
    const { data: tasks, error: taskError } = await supabase
      .from('tasks')
      .select('id, risk_alerts, 任务名称')
      .not('risk_alerts', 'eq', '{}')
      .not('risk_alerts', 'is', null);

    if (taskError) throw taskError;

    // 查询项目预警
    const { data: projects, error: projectError } = await supabase
      .from('projects')
      .select('id, 项目名称, ai_analysis_result')
      .neq('项目状态', '已删除');

    if (projectError) throw projectError;

    const allAlerts = [];

    // 处理任务预警
    (tasks || []).forEach(task => {
      if (task.risk_alerts && Array.isArray(task.risk_alerts)) {
        task.risk_alerts.forEach(alert => {
          allAlerts.push({
            type: 'task',
            id: task.id,
            name: task['任务名称'] || '未知任务',
            issue: alert,
            level: 'high',
          });
        });
      }
    });

    // 处理项目预警
    (projects || []).forEach(project => {
      const aiResult = project.ai_analysis_result;
      if (aiResult && typeof aiResult === 'object') {
        const riskAlerts = aiResult.riskAlerts;
        if (riskAlerts && Array.isArray(riskAlerts)) {
          riskAlerts.forEach(alert => {
            allAlerts.push({
              type: 'project',
              id: project.id,
              name: project['项目名称'] || '未知项目',
              issue: alert,
              level: 'high',
            });
          });
        }
      }
    });

    const taskAlertCount = (tasks || []).reduce((sum, t) =>
      sum + (Array.isArray(t.risk_alerts) ? t.risk_alerts.length : 0), 0);
    const projectAlertCount = (projects || []).reduce((sum, p) => {
      const ai = p.ai_analysis_result;
      return sum + (ai && Array.isArray(ai.riskAlerts) ? ai.riskAlerts.length : 0);
    }, 0);

    console.log(`✅ 风险预警返回 ${taskAlertCount} 条任务预警 + ${projectAlertCount} 条项目预警`);

    res.json({ success: true, data: allAlerts });
  } catch (err) {
    console.error('❌ 获取风险预警失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：本月新增任务数
// ============================================================
app.get('/api/stats/monthly-new-tasks', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfMonthStr = startOfMonth.toISOString().split('T')[0];

    const { count, error } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', startOfMonthStr);

    if (error) throw error;
    res.json({ success: true, data: count || 0 });
  } catch (err) {
    console.error('❌ 获取本月新增任务数失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：按任务分类统计数量
// ============================================================
app.get('/api/stats/task-categories', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('tasks')
      .select('任务分类');

    if (error) throw error;

    const categoryMap = {};
    (data || []).forEach(task => {
      const cat = task['任务分类'] || '未分类';
      categoryMap[cat] = (categoryMap[cat] || 0) + 1;
    });

    const result = Object.entries(categoryMap).map(([name, value]) => ({ name, value }));
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取任务分类统计失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：按责任人统计任务数（TOP 5 + 效能分）
// ============================================================
app.get('/api/stats/user-ranking', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const organization = req.query.organization || '森宇';
    const tableName = organization === '风控中心' ? 'tasks_center' : 'tasks';
    console.log(`📋 GET /api/stats/user-ranking - 组织: ${organization}, 表: ${tableName}`);

    const { data, error } = await supabase
      .from(tableName)
      .select('责任人, 状态, "当前进度(%)"');

    if (error) throw error;

    const userMap = {};
    (data || []).forEach(task => {
      const user = task['责任人'] || '未分配';
      if (!userMap[user]) {
        userMap[user] = { total: 0, completed: 0, progressSum: 0, progressCount: 0 };
      }
      userMap[user].total++;
      if (task['状态'] === '已完成' || task['状态'] === '完成') {
        userMap[user].completed++;
      }
      const progress = parseFloat(task['当前进度(%)']);
      if (!isNaN(progress)) {
        userMap[user].progressSum += progress;
        userMap[user].progressCount++;
      }
    });

    // 计算效能分：完成任务数 × 2 + 平均进度 × 0.5
    const ranking = Object.entries(userMap)
      .map(([name, stats]) => {
        const avgProgress = stats.progressCount > 0 ? stats.progressSum / stats.progressCount : 0;
        const score = Math.round(stats.completed * 2 + avgProgress * 0.5);
        return { name, score, completed: stats.completed };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    console.log(`✅ 用户排名获取成功: ${ranking.length} 人`);
    res.json({ success: true, data: ranking });
  } catch (err) {
    console.error('❌ 获取用户排名失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// AI 用户效能分析接口
// ============================================================
app.post('/api/ai/user-analysis', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { userName, organization } = req.body;
    if (!userName) {
      return res.status(400).json({ success: false, error: '缺少 userName 参数' });
    }

    const org = organization || '森宇';
    const tableName = org === '风控中心' ? 'tasks_center' : 'tasks';
    console.log(`📋 用户效能分析: userName=${userName}, organization=${org}, 表: ${tableName}`);

    // 查询该用户的所有任务
    const { data: tasks, error } = await supabase
      .from(tableName)
      .select('*')
      .eq('责任人', userName);

    if (error) throw error;

    if (!tasks || tasks.length === 0) {
      return res.json({
        success: true,
        data: {
          stats: {
            totalTasks: 0,
            completedTasks: 0,
            avgProgress: 0,
            categoryDistribution: {},
            delayedTasks: 0,
            onTimeDeliveryRate: 0
          },
          aiAnalysis: {
            summary: '该用户暂无任务数据',
            strengths: [],
            weaknesses: [],
            suggestions: []
          },
          tasks: []
        }
      });
    }

    // 计算统计指标
    const totalTasks = tasks.length;
    let completedTasks = 0;
    let progressSum = 0;
    let progressCount = 0;
    const categoryMap = {};
    let delayedTasks = 0;
    const today = new Date().toISOString().split('T')[0];

    tasks.forEach(task => {
      // 已完成任务
      if (task['状态'] === '已完成' || task['状态'] === '完成') {
        completedTasks++;
      }
      // 进度统计
      const progress = parseFloat(task['当前进度(%)']);
      if (!isNaN(progress)) {
        progressSum += progress;
        progressCount++;
      }
      // 任务分类分布
      const cat = task['任务分类'] || '未分类';
      categoryMap[cat] = (categoryMap[cat] || 0) + 1;
      // 延迟任务：计划结束时间 < 今天且未完成
      if (task['计划结束时间'] && task['计划结束时间'] < today) {
        if (task['状态'] !== '已完成' && task['状态'] !== '完成') {
          delayedTasks++;
        }
      }
    });

    const avgProgress = progressCount > 0 ? Math.round(progressSum / progressCount) : 0;
    const onTimeDeliveryRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const stats = {
      totalTasks,
      completedTasks,
      avgProgress,
      categoryDistribution: categoryMap,
      delayedTasks,
      onTimeDeliveryRate
    };

    console.log(`📊 统计完成: 总任务=${totalTasks}, 已完成=${completedTasks}, 平均进度=${avgProgress}%, 延迟=${delayedTasks}, 准时率=${onTimeDeliveryRate}%`);

    // 构造任务明细列表
    const taskList = tasks.map(task => ({
      id: task.id,
      taskName: task['任务名称'] || '',
      project: task['所属项目'] || '',
      progress: parseFloat(task['当前进度(%)']) || 0,
      status: task['状态'] || '未开始',
      riskLevel: task['风险等级'] || ''
    }));
    console.log(`📋 用户 ${userName} 共有 ${taskList.length} 个任务`);

    // 构造 Prompt 并调用 AI
    const prompt = `你是一位项目效能分析专家。请根据以下数据，分析该员工的效能表现：
- 总任务数：${totalTasks}
- 已完成：${completedTasks}
- 平均进度：${avgProgress}%
- 任务分类分布：${JSON.stringify(categoryMap)}
- 延迟任务：${delayedTasks}个
- 准时交付率：${onTimeDeliveryRate}%

请以 JSON 格式返回：
{
  "summary": "整体评价（一句话）",
  "strengths": ["优势1", "优势2"],
  "weaknesses": ["待改进1", "待改进2"],
  "suggestions": ["建议1", "建议2"]
}
请务必只返回纯 JSON，不要包含其他解释文字。`;

    let aiAnalysis;
    try {
      aiAnalysis = await callAI(prompt);
    } catch (aiErr) {
      console.error('❌ AI 分析失败:', aiErr.message);
      aiAnalysis = {
        summary: 'AI 分析暂时不可用，请稍后重试',
        strengths: [],
        weaknesses: [],
        suggestions: []
      };
    }

    res.json({ success: true, data: { stats, aiAnalysis, tasks: taskList } });
  } catch (err) {
    console.error('❌ 用户效能分析失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// AI 整体风险分析接口
// ============================================================
app.post('/api/ai/overall-risk-analysis', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('🔍 开始整体风险分析...');

    // 查询所有任务
    const { data: tasks, error } = await supabase
      .from('tasks')
      .select('*');

    if (error) throw error;

    if (!tasks || tasks.length === 0) {
      return res.json({
        success: true,
        data: {
          riskComposition: { progressRisk: 0, qualityRisk: 0, costRisk: 0, personnelRisk: 0 },
          aiAnalysis: { summary: '暂无任务数据', suggestions: [] }
        }
      });
    }

    const totalTasks = tasks.length;
    const today = new Date().toISOString().split('T')[0];

    let progressRiskCount = 0;
    let completedCount = 0;
    let overdueCompletedCount = 0;
    let externalDependencyCount = 0;
    let externalDependencySlowCount = 0;
    let unassignedCount = 0;

    tasks.forEach(task => {
      const progress = parseFloat(task['当前进度(%)']) || 0;

      // 进度风险：进度 < 30% 的任务数
      if (progress < 30) progressRiskCount++;

      // 质量风险：已完成任务中，实际结束时间 > 计划结束时间
      if (task['状态'] === '已完成' || task['状态'] === '完成') {
        completedCount++;
        if (task['实际结束时间'] && task['计划结束时间'] && task['实际结束时间'] > task['计划结束时间']) {
          overdueCompletedCount++;
        }
      }

      // 成本风险：任务分类为"外部依赖"且进度 < 50%
      const category = task['任务分类'] || '';
      if (category === '外部依赖') {
        externalDependencyCount++;
        if (progress < 50) externalDependencySlowCount++;
      }

      // 人员风险：责任人未分配
      const responsible = task['责任人'] || '';
      if (!responsible || responsible.trim() === '') {
        unassignedCount++;
      }
    });

    const progressRisk = Math.round((progressRiskCount / totalTasks) * 100);
    const qualityRisk = completedCount > 0 ? Math.round((overdueCompletedCount / completedCount) * 100) : 0;
    const costRisk = externalDependencyCount > 0
      ? Math.round((externalDependencySlowCount / totalTasks) * 100)
      : 0;
    const personnelRisk = Math.round((unassignedCount / totalTasks) * 100);

    const riskComposition = { progressRisk, qualityRisk, costRisk, personnelRisk };

    console.log(`📊 风险构成: 进度=${progressRisk}%, 质量=${qualityRisk}%, 成本=${costRisk}%, 人员=${personnelRisk}%`);

    // 获取整体风险指数
    const { data: configData } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'overall_risk_index')
      .single();

    const overallRisk = configData?.value || { score: 0, level: '低风险' };

    // 构造 Prompt 并调用 AI
    const prompt = `你是一位项目风险管理专家。请根据以下整体项目数据，分析整体风险状况：
- 总任务数：${totalTasks}
- 进度风险（进度<30%的任务占比）：${progressRisk}%
- 质量风险（实际超期完成占比）：${qualityRisk}%
- 成本风险（外部依赖任务占比）：${costRisk}%
- 人员风险（责任人未分配占比）：${personnelRisk}%
- 整体风险指数：${overallRisk.score}
- 整体风险等级：${overallRisk.level}

请以 JSON 格式返回：
{
  "summary": "整体风险状况总结（一句话）",
  "suggestions": ["建议1", "建议2", "建议3"]
}
请务必只返回纯 JSON，不要包含其他解释文字。`;

    let aiAnalysis;
    try {
      aiAnalysis = await callAI(prompt);
    } catch (aiErr) {
      console.error('❌ AI 分析失败:', aiErr.message);
      aiAnalysis = {
        summary: 'AI 分析暂时不可用，请稍后重试',
        suggestions: []
      };
    }

    res.json({ success: true, data: { riskComposition, aiAnalysis } });
  } catch (err) {
    console.error('❌ 整体风险分析失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// AI 本月新增任务分析接口
// ============================================================
app.post('/api/ai/monthly-tasks-analysis', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('🔍 开始本月新增任务分析...');

    const now = new Date();
    const thisMonthFirst = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthFirst = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const thisMonthStr = thisMonthFirst.toISOString().split('T')[0];
    const lastMonthStr = lastMonthFirst.toISOString().split('T')[0];

    // 查询本月新增任务
    const { data: thisMonthTasks, error: thisMonthError } = await supabase
      .from('tasks')
      .select('*')
      .gte('created_at', thisMonthStr);

    if (thisMonthError) throw thisMonthError;

    // 查询上月新增任务数（仅计数）
    const { count: lastMonthCount, error: lastMonthError } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', lastMonthStr)
      .lt('created_at', thisMonthStr);

    if (lastMonthError) throw lastMonthError;

    const total = (thisMonthTasks || []).length;
    const lastMonthTotal = lastMonthCount || 0;

    // 计算增长率
    const growthRate = lastMonthTotal > 0
      ? Math.round(((total - lastMonthTotal) / lastMonthTotal) * 100)
      : (total > 0 ? 100 : 0);

    // 统计任务分类分布
    const categoryMap = {};
    (thisMonthTasks || []).forEach(task => {
      const cat = task['任务分类'] || '未分类';
      categoryMap[cat] = (categoryMap[cat] || 0) + 1;
    });

    console.log(`📊 本月新增: ${total}, 上月: ${lastMonthTotal}, 增长率: ${growthRate}%`);

    // 构造 Prompt 并调用 AI
    const prompt = `你是一位项目管理专家。请根据以下本月新增任务数据，分析任务结构和趋势：
- 本月新增任务总数：${total}
- 上月新增任务总数：${lastMonthTotal}
- 增长率：${growthRate}%
- 任务分类分布：${JSON.stringify(categoryMap)}

请以 JSON 格式返回：
{
  "summary": "本月新增任务情况总结（一句话）",
  "suggestions": ["建议1", "建议2", "建议3"]
}
请务必只返回纯 JSON，不要包含其他解释文字。`;

    let aiAnalysis;
    try {
      aiAnalysis = await callAI(prompt);
    } catch (aiErr) {
      console.error('❌ AI 分析失败:', aiErr.message);
      aiAnalysis = {
        summary: 'AI 分析暂时不可用，请稍后重试',
        suggestions: []
      };
    }

    res.json({
      success: true,
      data: {
        total,
        lastMonthTotal,
        growthRate,
        categoryDistribution: categoryMap,
        aiAnalysis
      }
    });
  } catch (err) {
    console.error('❌ 本月新增任务分析失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 项目管理接口
// ============================================================

// 钉钉同步占位函数（后续任务 2.5 完善）
async function syncProjectToDingTalk(projectData) {
  console.log('📤 准备同步到钉钉AI表格:', projectData.contract_number || projectData['合同编号']);
  return { success: true, message: '模拟同步成功' };
}

// 字段映射：英文请求 → 中文数据库字段
const FIELD_MAP_TO_DB = {
  contractNumber: '合同编号',
  projectName: '项目名称',
  serviceCategory: '服务类别',
  projectStatus: '项目状态',
  contractAmount: '合同金额',
  finalContractAmount: '最终合同金额',
  receivedAmount: '已收款',
  invoicedAmount: '已开票',
  projectLeader: '项目负责人',
  department: '所属部门',
  partnerUnit: '合作单位',
  signedDate: '签订日期',
  plannedEndDate: '计划结束日期',
  currentProgress: '当前进度',
  lastWeeklyReportAt: '最近周报日期',
  remark: '备注',
  serviceScope: '服务范围',
  serviceContent: '服务内容',
  paymentTerms: '付款条款',
  plannedStartDate: '计划开始时间',
  targetCost: '目标成本',
  targetProfitRate: '目标利润率',
  actualProjectLeader: '实际项目负责人',
  projectAddress: '项目地址',
  projectTeam: '项目人员组成',
  clientId: '客户ID',
  businessType: '业务类型',
  implementationStatus: '项目实施状态',
  projectDuration: '项目工期',
  expenseType: '支出类型',
  contract_id: 'contract_id',
};

// 字段映射：中文数据库字段 → 英文响应
const FIELD_MAP_FROM_DB = {
  '合同编号': 'contractNumber',
  '项目名称': 'projectName',
  '服务类别': 'serviceCategory',
  '项目状态': 'projectStatus',
  '合同金额': 'contractAmount',
  '最终合同金额': 'finalContractAmount',
  '已收款': 'receivedAmount',
  '已开票': 'invoicedAmount',
  '项目负责人': 'projectLeader',
  '所属部门': 'department',
  '合作单位': 'partnerUnit',
  '签订日期': 'signedDate',
  '计划结束日期': 'plannedEndDate',
  '当前进度': 'currentProgress',
  '最近周报日期': 'lastWeeklyReportAt',
  '备注': 'remark',
  '服务范围': 'serviceScope',
  '服务内容': 'serviceContent',
  '付款条款': 'paymentTerms',
  '计划开始时间': 'plannedStartDate',
  '目标成本': 'targetCost',
  '目标利润率': 'targetProfitRate',
  '实际项目负责人': 'actualProjectLeader',
  '项目地址': 'projectAddress',
  '项目人员组成': 'projectTeam',
  '客户ID': 'clientId',
  '业务类型': 'businessType',
  '项目实施状态': 'implementationStatus',
  '项目工期': 'projectDuration',
  '支出类型': 'expenseType',
  'ai_analysis_result': 'aiAnalysisResult',
};

// 将请求体英文字段映射为中文字段（写入 DB）
function mapRequestToDb(body) {
  const record = {};
  for (const [enKey, cnKey] of Object.entries(FIELD_MAP_TO_DB)) {
    if (body[enKey] !== undefined) {
      record[cnKey] = body[enKey];
    }
  }
  return record;
}

// 将数据库记录中文字段映射为英文字段（返回响应）
function mapDbToResponse(dbRecord) {
  if (!dbRecord) return null;
  const result = { id: dbRecord.id };
  for (const [cnKey, enKey] of Object.entries(FIELD_MAP_FROM_DB)) {
    result[enKey] = dbRecord[cnKey] !== undefined ? dbRecord[cnKey] : null;
  }
  result.aiAnalysisResult = dbRecord.ai_analysis_result;
  result.contractId = dbRecord.contract_id;
  result.createdAt = dbRecord.created_at;
  result.updatedAt = dbRecord.updated_at;
  return result;
}

// ============================================================
// 周报字段映射：英文请求 → 数据库字段（project_weekly_reports 表）
// 注意：WEEKLY_REPORT_FIELD_MAP_TO_DB / WEEKLY_REPORT_FIELD_MAP_FROM_DB
// 已在下方"周报/财务接口"区块中统一定义（35 字段完整版），此处不再重复声明。
// ============================================================

// 将周报请求体英文字段映射为数据库字段（写入 project_weekly_reports）
function mapWeeklyReportRequestToDb(body) {
  const record = {};
  for (const [enKey, dbKey] of Object.entries(WEEKLY_REPORT_FIELD_MAP_TO_DB)) {
    if (body[enKey] !== undefined) {
      record[dbKey] = body[enKey];
    }
  }
  return record;
}

// 将周报数据库记录映射为英文响应
function mapWeeklyReportDbToResponse(dbRecord) {
  if (!dbRecord) return null;
  const result = {};
  for (const [dbKey, enKey] of Object.entries(WEEKLY_REPORT_FIELD_MAP_FROM_DB)) {
    result[enKey] = dbRecord[dbKey] !== undefined ? dbRecord[dbKey] : null;
  }
  result.id = dbRecord.id;
  result.projectId = dbRecord.project_id;
  result.createdAt = dbRecord.created_at;
  return result;
}

// ============================================================
// 项目分析快照计算引擎（project_analysis_data）
// 只 SUM weekly_reports 的 monthly_* 字段，避免与 cumulative_* 重复计算
// ============================================================
const PROJECT_ANALYSIS_TYPE = 'monthly';
const ANALYSIS_IN_FLIGHT = new Map();
// 同一项目 AI 风险分析 in-flight 去重（避免定时任务/手动触发并发重复调用 AI）
const PROJECT_AI_ANALYSIS_IN_FLIGHT = new Map();

function analysisNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function safePercent(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  return Math.round((numerator / denominator) * 10000) / 100;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

// 使用服务器本地日期，避免 toISOString() 的 UTC 时区导致“今天”变成昨天
function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// 时间线性计划进度：计划开始 → 计划结束，按今天计算 0-100%
function calculateLinearScheduleRatio(plannedStart, plannedEnd, todayStr) {
  if (!plannedStart || !plannedEnd) return 0;
  const start = new Date(`${String(plannedStart).slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${String(plannedEnd).slice(0, 10)}T00:00:00Z`).getTime();
  const today = new Date(`${todayStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  if (today <= start) return 0;
  if (today >= end) return 100;
  return round2(((today - start) / (end - start)) * 100);
}

/**
 * 计算并写入单个项目的分析快照。
 * 实际总成本口径：直接成本 + 部门管理成本 + 公司分摊成本 + 外部委托付款 + 税金。
 */
async function recalculateProjectAnalysis(projectId, projectOverride = null) {
  let project = projectOverride;

  if (!project) {
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .single();
    if (error) throw error;
    project = data;
  }

  if (!project || project['项目状态'] === '已删除') {
    return { success: false, error: '项目不存在或已删除' };
  }

  const { data: reports, error: reportsError } = await supabase
    .from('weekly_reports')
    .select('monthly_completed_value, monthly_direct_cost, monthly_dept_cost, monthly_company_cost, monthly_external_payment, monthly_tax, monthly_received_amount')
    .eq('project_id', projectId)
    .eq('report_type', 'monthly')
    // v20.12.0：只有审批通过（历史数据为 null）的月报才计入分析快照
    .or('approval_status.eq.approved,approval_status.is.null');

  if (reportsError) throw reportsError;

  const totals = (reports || []).reduce((acc, report) => {
    acc.output += analysisNumber(report.monthly_completed_value);
    // TODO: 实际总成本口径待财务确认（当前包含：直接成本 + 部门管理成本 + 公司分摊成本 + 外部委托付款 + 税金）
    acc.actualCost +=
      analysisNumber(report.monthly_direct_cost) +
      analysisNumber(report.monthly_dept_cost) +
      analysisNumber(report.monthly_company_cost) +
      analysisNumber(report.monthly_external_payment) +
      analysisNumber(report.monthly_tax);
    acc.received += analysisNumber(report.monthly_received_amount);
    return acc;
  }, { output: 0, actualCost: 0, received: 0 });

  const contractAmount = analysisNumber(project['合同金额']);
  const targetCost = analysisNumber(project['目标成本']);
  const actualProgress = analysisNumber(project['当前进度']);
  const todayStr = getLocalDateString();
  const plannedProgress = calculateLinearScheduleRatio(
    project['计划开始时间'],
    project['计划结束日期'],
    todayStr
  );

  const valueCompletionRatio = safePercent(totals.output, contractAmount);
  const costTargetRatio = safePercent(totals.actualCost, targetCost);
  const costValueRatio = safePercent(totals.actualCost, totals.output);
  const paymentCostRatio = safePercent(totals.received, totals.actualCost);

  // 有产值但成本未录入时，不能按 0 成本算出 100% 毛利润率
  const costNotEntered = totals.output > 0 && totals.actualCost === 0;
  const grossProfitRate = costNotEntered
    ? null
    : safePercent(totals.output - totals.actualCost, totals.output);

  const valueVariance =
    valueCompletionRatio === null ? null : round2(valueCompletionRatio - plannedProgress);
  const costVariance =
    costTargetRatio === null || valueCompletionRatio === null
      ? null
      : round2(costTargetRatio - valueCompletionRatio);
  const scheduleVariance = round2(actualProgress - plannedProgress);

  const deviations = [valueVariance, costVariance, scheduleVariance]
    .filter(v => v !== null && Number.isFinite(v));
  const maxAbsDeviation = deviations.length
    ? Math.max(...deviations.map(v => Math.abs(v)))
    : 0;
  const status = maxAbsDeviation > 10 ? 'red' : maxAbsDeviation > 5 ? 'yellow' : 'green';

  const payload = {
    project_id: projectId,
    analysis_date: todayStr,
    analysis_type: PROJECT_ANALYSIS_TYPE,
    value_completion_ratio: valueCompletionRatio,
    cost_target_ratio: costTargetRatio,
    cost_value_ratio: costValueRatio,
    schedule_ratio: plannedProgress,
    payment_cost_ratio: paymentCostRatio,
    gross_profit_rate: grossProfitRate,
    status_indicators: {
      status,
      maxAbsDeviation,
      thresholds: { yellow: 5, red: 10 },
      valueVariance,
      costVariance,
      scheduleVariance,
      plannedProgress,
      actualProgress,
      totals,
      ...(costNotEntered ? { warning: '成本未录入，无法计算真实利润率' } : {}),
    },
  };

  const { data: existing, error: findError } = await supabase
    .from('project_analysis_data')
    .select('id')
    .eq('project_id', projectId)
    .eq('analysis_type', PROJECT_ANALYSIS_TYPE)
    .eq('analysis_date', todayStr)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (findError) throw findError;

  if (existing) {
    const { error: updateError } = await supabase
      .from('project_analysis_data')
      .update(payload)
      .eq('id', existing.id);
    if (updateError) throw updateError;
  } else {
    const { error: insertError } = await supabase
      .from('project_analysis_data')
      .insert(payload);
    if (insertError) throw insertError;
  }

  return { success: true, data: payload };
}

// 同一项目并发去重：避免列表刷新 + 周报提交同时触发重复计算
function scheduleProjectAnalysis(projectId, projectOverride = null) {
  if (ANALYSIS_IN_FLIGHT.has(projectId)) {
    return ANALYSIS_IN_FLIGHT.get(projectId);
  }

  const task = recalculateProjectAnalysis(projectId, projectOverride)
    .catch(err => {
      console.error(`❌ 项目分析快照计算失败 (projectId=${projectId}):`, err.message);
      return { success: false, error: err.message };
    })
    .finally(() => {
      ANALYSIS_IN_FLIGHT.delete(projectId);
    });

  ANALYSIS_IN_FLIGHT.set(projectId, task);
  return task;
}

async function recalculateAllProjectAnalysis() {
  const { data: projects, error } = await supabase
    .from('projects')
    .select('*')
    .neq('项目状态', '已删除');
  if (error) throw error;

  for (const project of projects || []) {
    await scheduleProjectAnalysis(project.id, project);
  }
}

// AI 项目分析函数（完整实现）
async function triggerProjectAIAnalysis(projectId) {
  console.log(`🤖 开始项目 AI 分析: projectId=${projectId}`);

  // v20.27.0：按 projectId 做 in-flight 去重（路由传入字符串、定时任务传入数字，统一转字符串作为 key）
  const analysisKey = String(projectId);
  if (PROJECT_AI_ANALYSIS_IN_FLIGHT.has(analysisKey)) {
    console.warn(`[project-analysis] projectId=${projectId} 已有分析进行中，跳过`);
    return { skipped: true, reason: 'in-flight' };
  }
  PROJECT_AI_ANALYSIS_IN_FLIGHT.set(analysisKey, Date.now());

  try {
    // 1. 查询项目完整信息
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .single();

    if (projectError) {
      console.error(`❌ AI 分析失败 - 项目不存在: projectId=${projectId}`, projectError.message);
      const notFound = projectError.code === 'PGRST116';
      return {
        success: false,
        code: notFound ? 'PROJECT_NOT_FOUND' : 'INTERNAL_ERROR',
        error: notFound ? '项目不存在' : `查询项目失败: ${projectError.message}`,
      };
    }

    if (!project) {
      return { success: false, code: 'PROJECT_NOT_FOUND', error: '项目不存在' };
    }

    const projectName = project[FIELD_MAP_TO_DB.projectName] || '未知项目';
    console.log(`📋 AI 分析项目: ${projectName}`);

    // 2. 查询最近 3 条周报
    const { data: weeklyReports, error: reportsError } = await supabase
      .from('project_weekly_reports')
      .select('*')
      .eq('project_id', projectId)
      .order('report_date', { ascending: false })
      .limit(3);

    if (reportsError) {
      console.warn(`⚠️ 查询周报失败: ${reportsError.message}`);
    }

    // 3. 查询关联任务（通过 project_id 或 所属项目 匹配）
    let tasks = [];
    const { data: tasksByProjectId, error: tasksError1 } = await supabase
      .from('tasks')
      .select('*')
      .eq('project_id', projectId);

    if (tasksError1) {
      console.warn(`⚠️ 通过 project_id 查询任务失败，尝试通过项目名称匹配: ${tasksError1.message}`);
      const { data: tasksByName, error: tasksError2 } = await supabase
        .from('tasks')
        .select('*')
        .eq('所属项目', projectName);

      if (!tasksError2) {
        tasks = tasksByName || [];
      } else {
        console.warn(`⚠️ 通过项目名称查询任务也失败: ${tasksError2.message}`);
      }
    } else {
      tasks = tasksByProjectId || [];
    }

    // 4. 构造 Prompt
    const serviceCategory = cleanField(project[FIELD_MAP_TO_DB.serviceCategory]) || '未分类';
    const projectStatus = project[FIELD_MAP_TO_DB.projectStatus] || '未知';
    const contractAmount = parseFloat(project[FIELD_MAP_TO_DB.contractAmount]) || 0;
    const receivedAmount = parseFloat(project[FIELD_MAP_TO_DB.receivedAmount]) || 0;
    const paymentRate = contractAmount > 0 ? Math.round((receivedAmount / contractAmount) * 100) : 0;
    const currentProgress = parseFloat(project[FIELD_MAP_TO_DB.currentProgress]) || 0;
    const plannedEndDate = project[FIELD_MAP_TO_DB.plannedEndDate] || '未设置';

    // 汇总最近周报内容
    let weeklyReportsSummary = '无近期周报';
    if (weeklyReports && weeklyReports.length > 0) {
      const summaries = weeklyReports.map((r, i) => {
        const date = r.report_date || '未知日期';
        const summary = r.weekly_summary || '';
        const issues = r.issues_encountered || '';
        const plan = r.next_week_plan || '';
        return `[第${i + 1}条 - ${date}] 本周完成: ${summary.slice(0, 100)}; 问题: ${issues.slice(0, 80)}; 下周计划: ${plan.slice(0, 80)}`;
      });
      weeklyReportsSummary = summaries.join('\n');
    }

    // 任务统计
    const taskCount = tasks.length;
    let taskProgressSum = 0;
    let taskProgressCount = 0;
    tasks.forEach(t => {
      const p = parseFloat(t['当前进度(%)']);
      if (!isNaN(p)) {
        taskProgressSum += p;
        taskProgressCount++;
      }
    });
    const avgTaskProgress = taskProgressCount > 0 ? Math.round(taskProgressSum / taskProgressCount) : 0;

    const prompt = `你是一位项目风险分析专家。请根据以下项目信息，分析该项目的风险状况，并以 JSON 格式返回结果。

项目信息：
- 项目名称：${projectName}
- 服务类别：${serviceCategory}
- 项目状态：${projectStatus}
- 合同金额：${contractAmount} 元
- 已收款：${receivedAmount} 元（回款率：${paymentRate}%）
- 当前进度：${currentProgress}%
- 计划结束日期：${plannedEndDate}
- 最近周报：${weeklyReportsSummary}
- 关联任务：${taskCount} 个，平均进度 ${avgTaskProgress}%

请返回以下 JSON 格式的分析结果：
{
  "riskScore": 0-100 的数字,
  "riskLevel": "低风险" | "中风险" | "高风险" | "极高风险",
  "riskAlerts": ["预警1", "预警2", ...],
  "suggestions": ["建议1", "建议2", ...],
  "analysisSummary": "简要的风险分析说明"
}

风险评分参考规则：
- 进度滞后（<50%）且无近期周报 → 高风险
- 回款率低于 50% → 中高风险
- 已超计划结束日期且未结项 → 高风险
- 其他情况适当调整。
请务必只返回纯 JSON，不要包含其他解释文字。`;

    // 5. 调用 AI 分析（v20.11.3：失败直接抛出，不再伪造“未评估”结果）
    let aiResult;
    try {
      aiResult = await callAI(prompt);
      console.log(`✅ AI 分析完成: ${projectName}, 风险等级=${aiResult.riskLevel}, 评分=${aiResult.riskScore}`);
    } catch (aiErr) {
      console.error(`❌ AI 调用失败 (${projectName}):`, aiErr.message);
      return {
        success: false,
        code: 'AI_ANALYSIS_FAILED',
        error: `AI 分析失败 (${projectName}): ${aiErr.message}`,
      };
    }

    // 6. 仅在 AI 分析成功后才存储结果（失败时保留上一次 ai_analyzed_at）
    // v20.27.1：写回前重读最新快照再合并，避免 AI 调用期间 diagnose-project 写入的
    // executiveDiagnosis 被本函数开头的旧快照覆盖丢失。
    const analyzedAt = new Date().toISOString();
    const { data: freshProject, error: freshError } = await supabase
      .from('projects')
      .select('ai_analysis_result')
      .eq('id', projectId)
      .single();
    if (freshError) {
      console.warn(`⚠️ 写回前重读项目快照失败，回退使用初始快照: ${freshError.message}`);
    }
    const latestSnapshot = parseProjectAiResult(freshProject?.ai_analysis_result)
      || parseProjectAiResult(project.ai_analysis_result)
      || {};
    const newResult = {
      ...latestSnapshot,
      riskScore: aiResult.riskScore,
      riskLevel: aiResult.riskLevel,
      riskAlerts: aiResult.riskAlerts,
      suggestions: aiResult.suggestions,
      analysisSummary: aiResult.analysisSummary,
      analyzedAt,
      ...(latestSnapshot.executiveDiagnosis
        ? { executiveDiagnosis: latestSnapshot.executiveDiagnosis }
        : {}),
    };
    const { error: updateError } = await supabase
      .from('projects')
      .update({
        ai_analysis_result: newResult,
        ai_analyzed_at: analyzedAt
      })
      .eq('id', projectId);

    if (updateError) {
      console.error(`❌ 存储 AI 分析结果失败 (${projectName}):`, updateError.message);
      return {
        success: false,
        code: 'INTERNAL_ERROR',
        error: `存储 AI 分析结果失败 (${projectName}): ${updateError.message}`,
      };
    }

    console.log(`✅ AI 分析结果已存储: ${projectName}, ai_analyzed_at=${analyzedAt}`);
    return { success: true, data: newResult };
  } catch (err) {
    console.error(`❌ AI 项目分析异常 (projectId=${projectId}):`, err.message);
    return { success: false, code: 'INTERNAL_ERROR', error: err.message };
  } finally {
    PROJECT_AI_ANALYSIS_IN_FLIGHT.delete(analysisKey);
  }
}

// ============================================================
// GET /api/projects - 获取项目列表
// ============================================================
app.get('/api/projects', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const { status, category, leader, search } = req.query;

    console.log(`📋 GET /api/projects - page=${page}, limit=${limit}, status=${status || '-'}, category=${category || '-'}, leader=${leader || '-'}, search=${search || '-'}`);

    // 软删除过滤：所有项目列表统一排除“已删除”，避免删除后仍出现在工作台/大屏
    let query = supabase
      .from('projects')
      .select('*', { count: 'exact' })
      .neq('项目状态', '已删除');

    // 数据隔离：超级管理员 / 大屏角色看全量，普通员工仅查询自己负责的项目
    const isExecutive = req.user?.roles?.dashboard === true || req.user?.role === 'super_admin';
    if (!isExecutive && req.user?.name) {
      // 去掉"（企业）"后缀进行模糊匹配
      const cleanName = req.user.name.replace(/（企业）|\(企业\)/g, '').trim();
      query = query.ilike('项目负责人', `%${cleanName}%`);
      console.log(`🛡️ 数据隔离：普通员工 ${req.user.name} 仅查询自己的项目`);
    }

    // 筛选条件
    if (status) {
      query = query.eq('项目状态', status);
    }
    if (category) {
      query = query.eq('服务类别', category);
    }
    if (leader) {
      query = query.eq('项目负责人', leader);
    }
    if (search) {
      // 模糊匹配项目名称或合同编号
      query = query.or(`项目名称.ilike.%${search}%,合同编号.ilike.%${search}%`);
    }

    // 分页 + 排序
    query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    const { data, error, count } = await query;

    if (error) throw error;

    // 为每个项目统计关联任务数（通过 tasks.所属项目 匹配）
    const projectsWithTaskCount = await Promise.all(
      (data || []).map(async (project) => {
        const projectName = project['项目名称'];
        let taskCount = 0;

        if (projectName) {
          const { count: tc, error: taskError } = await supabase
            .from('tasks')
            .select('*', { count: 'exact', head: true })
            .eq('所属项目', projectName);

          if (taskError) {
            console.warn(`⚠️ 统计项目 "${projectName}" 任务数失败:`, taskError.message);
          } else {
            taskCount = tc || 0;
          }
        }

        const mapped = mapDbToResponse(project);
        mapped.taskCount = taskCount;
        return mapped;
      })
    );

    console.log(`✅ 返回 ${projectsWithTaskCount.length} 条项目记录，总数: ${count}`);

    // 只刷新当前页返回的项目，禁止在列表接口里全量遍历；全量回填走 recalculateAllProjectAnalysis
    const pageProjects = (data || []).slice(0, limit);
    pageProjects.forEach(project => {
      void scheduleProjectAnalysis(project.id, project);
    });

    res.json({
      success: true,
      data: projectsWithTaskCount,
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    });
  } catch (err) {
    console.error('❌ 获取项目列表失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// GET /api/projects/high-risk - 获取高风险项目列表
// ============================================================
app.get('/api/projects/high-risk', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/projects/high-risk - 查询高风险项目');
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .neq('项目状态', '已删除')
      .order('项目名称');

    if (error) throw error;

    // 筛选高风险项目
    const highRisk = (data || []).filter(p => {
      const ai = p.ai_analysis_result;
      if (!ai || typeof ai !== 'object') return false;
      const level = ai.riskLevel || '';
      return level === '高风险' || level === '极高风险';
    });

    // 映射为英文响应
    const mapped = highRisk.map(p => mapDbToResponse(p));
    console.log(`✅ 高风险项目: ${mapped.length} 个`);
    res.json({ success: true, data: mapped });
  } catch (err) {
    console.error('❌ 获取高风险项目失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// GET /api/projects/:id - 获取项目详情
// ============================================================
app.get('/api/projects/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 GET /api/projects/${id}`);

    // 查询项目
    const { data: project, error } = await supabase
      .from('projects')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '项目不存在' });
      }
      throw error;
    }

    const projectName = project['项目名称'];

    // 查询关联任务（通过 tasks.project_id 或 所属项目 匹配）
    let tasks = [];
    const { data: tasksByProjectId, error: tasksError1 } = await supabase
      .from('tasks')
      .select('*')
      .eq('project_id', id);

    if (tasksError1) {
      // project_id 列可能不存在，尝试通过项目名称匹配
      console.warn('⚠️ 通过 project_id 查询任务失败，尝试通过项目名称匹配:', tasksError1.message);
      const { data: tasksByName, error: tasksError2 } = await supabase
        .from('tasks')
        .select('*')
        .eq('所属项目', projectName);

      if (!tasksError2) {
        tasks = tasksByName || [];
      } else {
        console.warn('⚠️ 通过项目名称查询任务也失败:', tasksError2.message);
      }
    } else {
      tasks = tasksByProjectId || [];
    }

    // 查询关联周报（通过任务关联，按 record_date 倒序）
    let weeklyReports = [];
    if (tasks.length > 0) {
      const taskIds = tasks.map(t => t.id);
      const { data: reports, error: reportsError } = await supabase
        .from('task_progress_history')
        .select('*')
        .in('task_id', taskIds)
        .order('record_date', { ascending: false });

      if (reportsError) {
        console.warn('⚠️ 查询周报失败:', reportsError.message);
      } else {
        weeklyReports = reports || [];
      }
    }

    const result = mapDbToResponse(project);
    result.tasks = tasks;
    result.weeklyReports = weeklyReports;

    console.log(`✅ 项目详情: ${projectName}, 关联任务: ${tasks.length}, 周报: ${weeklyReports.length}`);

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取项目详情失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 投标信息接口（bidding_info）
// ============================================================
const BIDDING_FIELD_MAP_TO_DB = {
  contractId: 'contract_id',
  biddingDepartment: 'bidding_department',
  projectName: 'project_name',
  projectType: 'project_type',
  servicePeriod: 'service_period',
  biddingControlPrice: 'bidding_control_price',
  projectCost: 'project_cost',
  targetProfit: 'target_profit',
  biddingPrice: 'bidding_price',
  winningPrice: 'winning_price',
  biddingCost: 'bidding_cost',
  biddingCostDetail: 'bidding_cost_detail',
};

const BIDDING_NUMERIC_FIELDS = new Set([
  'biddingControlPrice',
  'projectCost',
  'targetProfit',
  'biddingPrice',
  'winningPrice',
  'biddingCost',
]);

const BIDDING_FIELD_MAP_FROM_DB = {
  contract_id: 'contractId',
  bidding_department: 'biddingDepartment',
  project_name: 'projectName',
  project_type: 'projectType',
  service_period: 'servicePeriod',
  bidding_control_price: 'biddingControlPrice',
  project_cost: 'projectCost',
  target_profit: 'targetProfit',
  bidding_price: 'biddingPrice',
  winning_price: 'winningPrice',
  bidding_cost: 'biddingCost',
  bidding_cost_detail: 'biddingCostDetail',
};

function mapBiddingDbToResponse(record) {
  if (!record) return null;
  const result = {
    id: record.id,
    projectId: record.project_id,
  };
  for (const [dbKey, enKey] of Object.entries(BIDDING_FIELD_MAP_FROM_DB)) {
    result[enKey] = record[dbKey] !== undefined ? record[dbKey] : null;
  }
  result.createdAt = record.created_at;
  result.updatedAt = record.updated_at;
  return result;
}

// GET /api/projects/:id/bidding-info - 读取项目投标信息
app.get('/api/projects/:id/bidding-info', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 GET /api/projects/${id}/bidding-info`);

    const { data, error } = await supabase
      .from('bidding_info')
      .select('*')
      .eq('project_id', id)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;

    res.json({ success: true, data: data ? mapBiddingDbToResponse(data) : null });
  } catch (err) {
    console.error('❌ 获取投标信息失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/projects/:id/bidding-info - 保存项目投标信息（有则更新，无则新增）
app.post('/api/projects/:id/bidding-info', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 POST /api/projects/${id}/bidding-info`);

    const providedKeys = Object.keys(BIDDING_FIELD_MAP_TO_DB)
      .filter(key => req.body[key] !== undefined);
    if (providedKeys.length === 0) {
      return res.status(400).json({ success: false, error: '没有需要保存的投标信息字段' });
    }

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('id, 项目名称, 业务类型, contract_id, 项目状态')
      .eq('id', id)
      .single();

    if (projectError) {
      if (projectError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '项目不存在' });
      }
      throw projectError;
    }

    if (project['项目状态'] === '已删除') {
      return res.status(400).json({ success: false, error: '项目已删除，无法保存投标信息' });
    }

    const record = {};
    for (const [enKey, dbKey] of Object.entries(BIDDING_FIELD_MAP_TO_DB)) {
      if (req.body[enKey] === undefined) continue;

      let value = req.body[enKey];
      if (BIDDING_NUMERIC_FIELDS.has(enKey)) {
        if (value === '' || value === null) {
          value = null;
        } else {
          value = Number(value);
          if (!Number.isFinite(value)) {
            return res.status(400).json({ success: false, error: `${enKey} 必须为数字` });
          }
        }
      }

      if (enKey === 'biddingCostDetail' && typeof value === 'string') {
        if (!value.trim()) {
          value = null;
        } else {
          try {
            value = JSON.parse(value);
          } catch {
            return res.status(400).json({ success: false, error: 'biddingCostDetail 必须为合法 JSON' });
          }
        }
      }

      record[dbKey] = value;
    }

    record.project_id = project.id;
    if (record.project_name === undefined) record.project_name = project['项目名称'] || null;
    if (record.project_type === undefined) record.project_type = project['业务类型'] || null;
    if (record.contract_id === undefined) record.contract_id = project.contract_id ?? null;

    const { data: existing, error: findError } = await supabase
      .from('bidding_info')
      .select('id')
      .eq('project_id', project.id)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (findError) throw findError;

    let saved;
    if (existing) {
      const { data, error } = await supabase
        .from('bidding_info')
        .update(record)
        .eq('id', existing.id)
        .select()
        .single();
      if (error) throw error;
      saved = data;
    } else {
      const { data, error } = await supabase
        .from('bidding_info')
        .insert(record)
        .select()
        .single();
      if (error) throw error;
      saved = data;
    }

    console.log(`✅ 投标信息已保存: projectId=${project.id}, biddingId=${saved.id}`);
    res.json({ success: true, data: mapBiddingDbToResponse(saved) });
  } catch (err) {
    console.error('❌ 保存投标信息失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// GET /api/tasks - 获取任务列表（支持多条件筛选 + 分页）
// ============================================================
app.get('/api/tasks', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const {
      search, status, riskLevel, responsible, category, project,
      startDate, endDate, organization, page, limit
    } = req.query;

    const filters = { search, status, riskLevel, responsible, category, project, startDate, endDate };
    const org = organization || '森宇';
    const tableName = org === '风控中心' ? 'tasks_center' : 'tasks';
    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 20));
    const offset = (pageNum - 1) * limitNum;

    console.log(`📋 GET /api/tasks - 组织: ${org}, 筛选条件: ${JSON.stringify(filters)}, 分页: page=${pageNum}, limit=${limitNum}`);

    // 构建查询
    let query = supabase.from(tableName).select('*', { count: 'exact' });

    // 数据隔离：超级管理员 / 大屏角色看全量，普通员工仅查询自己负责的任务
    const isExecutive = req.user?.roles?.dashboard === true || req.user?.role === 'super_admin';
    if (!isExecutive && req.user?.name) {
      const cleanName = req.user.name.replace(/（企业）|\(企业\)/g, '').trim();
      query = query.ilike('责任人', `%${cleanName}%`);
      console.log(`🛡️ 数据隔离：普通员工 ${req.user.name} 仅查询自己的任务`);
    }

    // 关键词搜索
    if (search) {
      query = query.ilike('任务名称', `%${search}%`);
    }

    // 状态（支持逗号分隔多个）
    if (status) {
      const statusArr = status.split(',').map(s => s.trim()).filter(Boolean);
      if (statusArr.length > 0) query = query.in('状态', statusArr);
    }

    // 风险等级（支持逗号分隔多个）
    if (riskLevel) {
      const riskArr = riskLevel.split(',').map(s => s.trim()).filter(Boolean);
      if (riskArr.length > 0) query = query.in('风险等级', riskArr);
    }

    // 责任人
    if (responsible) {
      query = query.eq('责任人', responsible);
    }

    // 任务分类
    if (category) {
      query = query.eq('任务分类', category);
    }

    // 所属项目
    if (project) {
      query = query.eq('所属项目', project);
    }

    // 计划结束时间范围
    if (startDate) {
      query = query.gte('计划结束时间', startDate);
    }
    if (endDate) {
      query = query.lte('计划结束时间', endDate);
    }

    // 排序 + 分页
    query = query.order('created_at', { ascending: false }).range(offset, offset + limitNum - 1);

    const { data, error, count } = await query;

    if (error) throw error;

    console.log(`✅ 任务列表返回 ${data.length} 条，共 ${count} 条`);
    res.json({
      success: true,
      data,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total: count,
        totalPages: Math.ceil(count / limitNum)
      }
    });
  } catch (err) {
    console.error('❌ 获取任务列表失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// GET /api/tasks/options - 动态提取下拉选项
// ============================================================
app.get('/api/tasks/options', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const organization = req.query.organization || '森宇';
    const tableName = organization === '风控中心' ? 'tasks_center' : 'tasks';

    console.log(`📋 GET /api/tasks/options - 组织: ${organization}，目标表: ${tableName}`);

    // 并行查询各字段的去重值
    const fields = ['责任人', '任务分类', '所属项目', '状态', '风险等级'];
    const results = await Promise.all(
      fields.map(field =>
        supabase.from(tableName).select(field).not(field, 'is', null)
      )
    );

    const extractValues = (result, field) => {
      if (result.error) {
        console.warn(`⚠️ 查询 ${field} 去重值失败:`, result.error.message);
        return [];
      }
      const values = [...new Set(result.data.map(row => row[field]).filter(Boolean))];
      return values.sort();
    };

    const options = {
      responsible: extractValues(results[0], '责任人'),
      category: extractValues(results[1], '任务分类'),
      project: extractValues(results[2], '所属项目'),
      status: extractValues(results[3], '状态'),
      riskLevel: extractValues(results[4], '风险等级'),
    };

    console.log(`✅ 下拉选项返回: 责任人 ${options.responsible.length} 个, 分类 ${options.category.length} 个, 项目 ${options.project.length} 个`);

    res.json({ success: true, data: options });
  } catch (err) {
    console.error('❌ 获取下拉选项失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// GET /api/tasks/:id - 获取单个任务详情
// ============================================================
app.get('/api/tasks/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 GET /api/tasks/${id}`);

    // 先查森宇表
    let { data: task, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;

    // 如果森宇表没找到，查风控中心表
    if (!task) {
      const { data: task2, error: error2 } = await supabase
        .from('tasks_center')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error2) throw error2;
      task = task2;
    }

    if (!task) {
      return res.status(404).json({ success: false, error: '任务不存在' });
    }

    // 获取里程碑（task_milestones 是公共表，通过 task_id 关联）
    const { data: milestones, error: milestonesError } = await supabase
      .from('task_milestones')
      .select('*')
      .eq('task_id', task.id)
      .order('planned_date', { ascending: true });

    if (milestonesError) {
      console.warn(`⚠️ 获取里程碑失败: ${milestonesError.message}`);
    } else {
      task.milestones = milestones || [];
      console.log(`✅ 里程碑 ${milestones?.length || 0} 条`);
    }

    console.log(`✅ 任务详情: ${task['任务名称']}`);
    res.json({ success: true, data: task });
  } catch (err) {
    console.error('❌ 获取任务详情失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// POST /api/projects - 创建项目
// ============================================================
app.post('/api/projects', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 POST /api/projects - 请求体:', JSON.stringify(req.body, null, 2));

    const { contractNumber, projectName, serviceCategory, contractAmount, projectLeader } = req.body;

    // 必填字段校验
    const missingFields = [];
    if (!contractNumber) missingFields.push('contractNumber');
    if (!projectName) missingFields.push('projectName');
    if (!serviceCategory) missingFields.push('serviceCategory');
    if (!contractAmount) missingFields.push('contractAmount');
    if (!projectLeader) missingFields.push('projectLeader');

    if (missingFields.length > 0) {
      console.warn('⚠️ 缺少必填字段:', missingFields.join(', '));
      return res.status(400).json({
        success: false,
        error: `缺少必填字段: ${missingFields.join(', ')}`,
      });
    }

    // 英文字段映射为中文字段
    const record = mapRequestToDb(req.body);

    console.log('📝 映射后的数据库记录:', JSON.stringify(record, null, 2));

    const { data, error } = await supabase
      .from('projects')
      .insert(record)
      .select()
      .single();

    if (error) {
      console.error('❌ 创建项目失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 项目创建成功:', data['合同编号']);

    // 新项目立即生成分析快照
    void scheduleProjectAnalysis(data.id, data);

    // 异步同步到钉钉AI表格（不阻塞响应）
    syncProjectToDingTalk(data).then(result => {
      console.log('📤 钉钉同步结果:', result.message);
    }).catch(err => {
      console.error('❌ 钉钉同步异常:', err.message);
    });

    const responseData = mapDbToResponse(data);
    res.status(201).json({ success: true, data: responseData });
  } catch (err) {
    console.error('❌ 创建项目异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// PUT /api/projects/:id - 更新项目
// ============================================================
app.put('/api/projects/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 PUT /api/projects/${id} - 请求体:`, JSON.stringify(req.body, null, 2));

    // 先检查项目是否存在
    const { data: existing, error: findError } = await supabase
      .from('projects')
      .select('id')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '项目不存在' });
      }
      throw findError;
    }

    // 英文字段映射为中文字段
    const record = mapRequestToDb(req.body);

    if (Object.keys(record).length === 0) {
      return res.status(400).json({ success: false, error: '没有需要更新的字段' });
    }

    console.log('📝 映射后的更新记录:', JSON.stringify(record, null, 2));

    const { data, error } = await supabase
      .from('projects')
      .update(record)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新项目失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 项目更新成功:', data['合同编号']);

    // 合同额/目标成本/计划日期变化后重算分析快照
    void scheduleProjectAnalysis(data.id, data);

    // 异步同步到钉钉AI表格（不阻塞响应）
    syncProjectToDingTalk(data).then(result => {
      console.log('📤 钉钉同步结果:', result.message);
    }).catch(err => {
      console.error('❌ 钉钉同步异常:', err.message);
    });

    const responseData = mapDbToResponse(data);
    res.json({ success: true, data: responseData });
  } catch (err) {
    console.error('❌ 更新项目异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// DELETE /api/projects/:id - 删除项目（软删除）
// ============================================================
app.delete('/api/projects/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 DELETE /api/projects/${id}`);

    // 先检查项目是否存在
    const { data: existing, error: findError } = await supabase
      .from('projects')
      .select('*')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '项目不存在' });
      }
      throw findError;
    }

    // 软删除：将项目状态更新为"已删除"
    const { data, error } = await supabase
      .from('projects')
      .update({
        '项目状态': '已删除',
        // 预留：删除时间和操作人字段（后续扩展）
        // deleted_at: new Date().toISOString(),
        // deleted_by: req.user?.name || req.user?.userId,
      })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 软删除项目失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 项目已软删除:', existing['合同编号'] || existing['项目名称']);

    res.json({ success: true, message: '项目已删除', data: mapDbToResponse(data) });
  } catch (err) {
    console.error('❌ 删除项目异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// GET /api/clients - 客户列表（完整版：分页 + 搜索）
// ============================================================
// 读取客户列表供新建项目弹窗（ProjectFormModal）拉取客户下拉，普通员工也需可读；写操作仍限制 can_admin_basic_data
app.get('/api/clients', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 15;
    const search = req.query.search || '';
    const offset = (page - 1) * limit;

    console.log(`📋 GET /api/clients - 查询客户列表 page=${page} limit=${limit} search="${search}"`);

    let query = supabase
      .from('clients')
      .select('id, client_name, contact_person, contact_phone, responsible_person, created_at', { count: 'exact' });

    if (search) {
      query = query.ilike('client_name', `%${search}%`);
    }

    const { data, error, count } = await query
      .order('client_name', { ascending: true })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('❌ 获取客户列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 客户列表返回 ${(data || []).length} 条记录，共 ${count || 0} 条`);
    res.json({
      success: true,
      data: data || [],
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    });
  } catch (err) {
    console.error('❌ 获取客户列表异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// POST /api/clients - 新增客户
// ============================================================
app.post('/api/clients', authMiddleware, requirePermission('can_admin_basic_data'), async (req, res) => {
  try {
    console.log('📋 POST /api/clients - 请求体:', JSON.stringify(req.body, null, 2));

    const { client_name, contact_person, contact_phone, responsible_person } = req.body;

    if (!client_name) {
      console.warn('⚠️ 缺少必填字段: client_name');
      return res.status(400).json({ success: false, error: '缺少必填字段: client_name' });
    }

    const record = {
      client_name,
      contact_person: contact_person || null,
      contact_phone: contact_phone || null,
      responsible_person: responsible_person || null,
    };

    const { data, error } = await supabase
      .from('clients')
      .insert(record)
      .select()
      .single();

    if (error) {
      console.error('❌ 创建客户失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 客户创建成功:', data.client_name);
    res.status(201).json({ success: true, data });
  } catch (err) {
    console.error('❌ 创建客户异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// PUT /api/clients/:id - 更新客户
// ============================================================
app.put('/api/clients/:id', authMiddleware, requirePermission('can_admin_basic_data'), async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 PUT /api/clients/${id} - 请求体:`, JSON.stringify(req.body, null, 2));

    // 先检查客户是否存在
    const { data: existing, error: findError } = await supabase
      .from('clients')
      .select('id')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '客户不存在' });
      }
      throw findError;
    }

    const { client_name, contact_person, contact_phone, responsible_person } = req.body;

    const record = {};
    if (client_name !== undefined) record.client_name = client_name;
    if (contact_person !== undefined) record.contact_person = contact_person;
    if (contact_phone !== undefined) record.contact_phone = contact_phone;
    if (responsible_person !== undefined) record.responsible_person = responsible_person;

    if (Object.keys(record).length === 0) {
      return res.status(400).json({ success: false, error: '没有需要更新的字段' });
    }

    const { data, error } = await supabase
      .from('clients')
      .update(record)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新客户失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 客户更新成功:', data.client_name);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 更新客户异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// DELETE /api/clients/:id - 删除客户
// ============================================================
app.delete('/api/clients/:id', authMiddleware, requirePermission('can_admin_basic_data'), async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 DELETE /api/clients/${id}`);

    // 先检查客户是否存在
    const { data: existing, error: findError } = await supabase
      .from('clients')
      .select('id, client_name')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '客户不存在' });
      }
      throw findError;
    }

    const { error } = await supabase
      .from('clients')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('❌ 删除客户失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 客户已删除:', existing.client_name);
    res.json({ success: true, message: '客户已删除' });
  } catch (err) {
    console.error('❌ 删除客户异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 周报/财务接口 — 字段映射
// ============================================================
const WEEKLY_REPORT_FIELD_MAP_TO_DB = {
  projectId: 'project_id',
  businessType: 'business_type',
  reportDate: 'report_date',
  weekNumber: 'week_number',
  reportType: 'report_type',
  createdBy: 'created_by',
  currentProgress: 'current_progress',
  weeklySummary: 'weekly_summary',
  issuesEncountered: 'issues_encountered',
  nextWeekPlan: 'next_week_plan',
  riskSelfAssessment: 'risk_self_assessment',
  monthlyCompletedValue: 'monthly_completed_value',
  cumulativeCompletedValue: 'cumulative_completed_value',
  monthlyInvoicedAmount: 'monthly_invoiced_amount',
  cumulativeInvoicedAmount: 'cumulative_invoiced_amount',
  monthlyReceivedAmount: 'monthly_received_amount',
  cumulativeReceivedAmount: 'cumulative_received_amount',
  contractAmount: 'contract_amount',
  supplementalAmount: 'supplemental_amount',
  monthlyDirectCost: 'monthly_direct_cost',
  monthlyDeptCost: 'monthly_dept_cost',
  monthlyCompanyCost: 'monthly_company_cost',
  cumulativeDirectCost: 'cumulative_direct_cost',
  cumulativeDeptCost: 'cumulative_dept_cost',
  cumulativeCompanyCost: 'cumulative_company_cost',
  monthlyExternalPayment: 'monthly_external_payment',
  cumulativeExternalPayment: 'cumulative_external_payment',
  monthlyTax: 'monthly_tax',
  cumulativeTax: 'cumulative_tax',
  contractSettlementAmount: 'contract_settlement_amount',
  documentFee: 'document_fee',
  depositReceived: 'deposit_received',
  depositReturned: 'deposit_returned',
  progressNodes: 'progress_nodes',
  externalPaymentRatio: 'external_payment_ratio',
  // v20.12.0：审批流
  approvalStatus: 'approval_status',
  approverId: 'approver_id',
  // v20.12.2：多级审批链 JSONB
  approvalChain: 'approval_chain',
  rejectReason: 'reject_reason',
  approvedAt: 'approved_at',
};

const WEEKLY_REPORT_FIELD_MAP_FROM_DB = {
  project_id: 'projectId',
  business_type: 'businessType',
  report_date: 'reportDate',
  week_number: 'weekNumber',
  report_type: 'reportType',
  created_by: 'createdBy',
  current_progress: 'currentProgress',
  weekly_summary: 'weeklySummary',
  issues_encountered: 'issuesEncountered',
  next_week_plan: 'nextWeekPlan',
  risk_self_assessment: 'riskSelfAssessment',
  monthly_completed_value: 'monthlyCompletedValue',
  cumulative_completed_value: 'cumulativeCompletedValue',
  monthly_invoiced_amount: 'monthlyInvoicedAmount',
  cumulative_invoiced_amount: 'cumulativeInvoicedAmount',
  monthly_received_amount: 'monthlyReceivedAmount',
  cumulative_received_amount: 'cumulativeReceivedAmount',
  contract_amount: 'contractAmount',
  supplemental_amount: 'supplementalAmount',
  monthly_direct_cost: 'monthlyDirectCost',
  monthly_dept_cost: 'monthlyDeptCost',
  monthly_company_cost: 'monthlyCompanyCost',
  cumulative_direct_cost: 'cumulativeDirectCost',
  cumulative_dept_cost: 'cumulativeDeptCost',
  cumulative_company_cost: 'cumulativeCompanyCost',
  monthly_external_payment: 'monthlyExternalPayment',
  cumulative_external_payment: 'cumulativeExternalPayment',
  monthly_tax: 'monthlyTax',
  cumulative_tax: 'cumulativeTax',
  contract_settlement_amount: 'contractSettlementAmount',
  document_fee: 'documentFee',
  deposit_received: 'depositReceived',
  deposit_returned: 'depositReturned',
  progress_nodes: 'progressNodes',
  external_payment_ratio: 'externalPaymentRatio',
  // v20.12.0：审批流
  approval_status: 'approvalStatus',
  approver_id: 'approverId',
  // v20.12.2：多级审批链 JSONB
  approval_chain: 'approvalChain',
  reject_reason: 'rejectReason',
  approved_at: 'approvedAt',
};

// 财务专用字段（仅财务接口可更新）
const FINANCIAL_FIELDS = [
  'monthlyDirectCost', 'monthlyDeptCost', 'monthlyCompanyCost',
  'cumulativeDirectCost', 'cumulativeDeptCost', 'cumulativeCompanyCost',
  'monthlyTax', 'cumulativeTax',
];

// 周报表单允许填报人维护“本月成本/税金”；累计财务字段仍只允许财务批量接口更新
const REPORT_FORM_READONLY_FINANCIAL_FIELDS = [
  'cumulativeDirectCost', 'cumulativeDeptCost', 'cumulativeCompanyCost', 'cumulativeTax',
];

// v20.12.0：审批字段只能由审批接口修改，普通编辑接口禁止写入
const REPORT_APPROVAL_PROTECTED_FIELDS = [
  'approvalStatus', 'approverId', 'approvalChain', 'rejectReason', 'approvedAt',
  // 填报人由服务端根据登录态写入，编辑接口不得覆盖（否则「我的周报」会丢失归属）
  'createdBy',
];

// 周报请求 → 数据库记录
function mapWeeklyReportToDb(body) {
  const record = {};
  for (const [enKey, dbKey] of Object.entries(WEEKLY_REPORT_FIELD_MAP_TO_DB)) {
    if (body[enKey] !== undefined) {
      record[dbKey] = body[enKey];
    }
  }
  return record;
}

// 数据库记录 → 周报响应
function mapWeeklyReportFromDb(dbRecord) {
  if (!dbRecord) return null;
  const result = { id: dbRecord.id };
  for (const [dbKey, enKey] of Object.entries(WEEKLY_REPORT_FIELD_MAP_FROM_DB)) {
    result[enKey] = dbRecord[dbKey] !== undefined ? dbRecord[dbKey] : null;
  }
  result.createdAt = dbRecord.created_at;
  result.updatedAt = dbRecord.updated_at;
  return result;
}

// ============================================================
// WBS 进度冲突保护：
// 项目一旦配置了 WBS 节点，项目主表「当前进度」只能由数据库触发器汇总，
// 周报接口不得再用前端传入的进度直接覆盖。
// ============================================================
async function projectHasWbsNodes(projectId) {
  try {
    const db = supabaseAdmin || supabase;
    const { count, error } = await db
      .from('project_wbs_nodes')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId);

    if (error) {
      // WBS 表尚未初始化时保持旧逻辑，不能阻断正常周报提交
      if (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /does not exist|Could not find the table|schema cache/i.test(error.message || '')
      ) {
        console.warn('⚠️ project_wbs_nodes 尚未初始化，周报按旧逻辑写入项目进度');
        return false;
      }

      console.warn('⚠️ 检查项目 WBS 节点失败，按无 WBS 处理:', error.message);
      return false;
    }

    return (count || 0) > 0;
  } catch (err) {
    console.warn('⚠️ 检查项目 WBS 节点异常，按无 WBS 处理:', err.message);
    return false;
  }
}

// ============================================================
// v20.12.0：周报审批流辅助函数
// ============================================================
function normalizePersonName(name) {
  return String(name || '').replace(/（企业）|\(企业\)/g, '').trim();
}

/** 超级管理员 / 系统管理员具备全局审批资格 */
function isAdminRole(role) {
  return role === 'super_admin' || role === 'sys_admin';
}

/** 姓名匹配（去掉“（企业）”后缀，兼容多人负责人字段） */
function namesMatch(a, b) {
  const left = normalizePersonName(a);
  const right = normalizePersonName(b);
  if (!left || !right) return false;
  return (
    left === right || left.includes(right) || right.includes(left)
  );
}

/** 指定姓名是否为项目负责人（含实际项目负责人） */
function isProjectLeaderName(name, project) {
  if (!normalizePersonName(name) || !project) return false;

  return ['项目负责人', '实际项目负责人'].some((field) =>
    namesMatch(name, project[field]),
  );
}

// ============================================================
// v20.12.2：多级自定义审批链
// ============================================================
const APPROVAL_CHAIN_MAX_LEVELS = 10;

/** approval_chain 迁移 SQL 尚未执行时的识别 */
function isMissingApprovalChainColumn(error) {
  const message = `${error?.message || ''} ${error?.details || ''}`;
  return (
    error?.code === '42703' ||
    error?.code === 'PGRST204' ||
    /approval_chain|Could not find the 'approval_chain' column|column .*approval_chain.* does not exist/i.test(
      message,
    )
  );
}

/** 解析数据库中的 approval_chain（保留节点状态） */
function parseStoredApprovalChain(value) {
  let raw = value;

  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(raw)) return [];

  return raw
    .map((node) => {
      if (node === null || node === undefined) return null;

      if (typeof node === 'string' || typeof node === 'number') {
        return {
          id: String(node),
          name: '',
          status: 'pending',
          actedAt: null,
          rejectReason: null,
        };
      }

      if (typeof node !== 'object') return null;

      const id = String(node.id ?? node.userId ?? node.user_id ?? '').trim();
      if (!id) return null;

      const rawStatus = String(node.status ?? 'pending');
      const status = [
        'pending',
        'approved',
        'rejected',
        'returned',
        'skipped',
      ].includes(rawStatus)
        ? rawStatus
        : 'pending';

      return {
        id,
        name: String(node.name ?? node.approverName ?? '').trim(),
        status,
        actedAt: node.actedAt ?? node.approvedAt ?? null,
        rejectReason: node.rejectReason ?? null,
      };
    })
    .filter(Boolean);
}

/**
 * 校验并标准化前端提交的审批链。
 * 支持新字段 approvalChain（数组或 JSON 字符串），
 * 也兼容旧字段 approverId（单级审批）。
 */
async function resolveApprovalChain(inputChain, fallbackApproverId) {
  let ids = [];

  if (Array.isArray(inputChain)) {
    ids = inputChain
      .map((node) =>
        node && typeof node === 'object'
          ? node.id ?? node.userId ?? node.user_id
          : node,
      )
      .map((id) => String(id ?? '').trim())
      .filter(Boolean);
  } else if (typeof inputChain === 'string' && inputChain.trim()) {
    ids = parseStoredApprovalChain(inputChain)
      .map((node) => node.id)
      .filter(Boolean);
  }

  if (ids.length === 0 && fallbackApproverId !== undefined && fallbackApproverId !== null) {
    const fallbackId = String(fallbackApproverId).trim();
    if (fallbackId) ids = [fallbackId];
  }

  if (ids.length === 0) {
    return { error: '请至少选择一位审批人' };
  }

  if (ids.length > APPROVAL_CHAIN_MAX_LEVELS) {
    return {
      error: `审批流程最多支持 ${APPROVAL_CHAIN_MAX_LEVELS} 级`,
    };
  }

  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) {
      return { error: '审批流程中不能重复选择同一审批人' };
    }
    seen.add(id);
  }

  const { data: users, error } = await supabase
    .from('sys_users')
    .select('id, name, role, status, department, position')
    .in('id', ids);

  if (error) return { error: error.message };

  const userMap = new Map(
    (users || []).map((user) => [String(user.id), user]),
  );

  const nodes = [];
  for (let index = 0; index < ids.length; index += 1) {
    const user = userMap.get(ids[index]);
    if (!user || user.status !== 'active') {
      return {
        error: `第 ${index + 1} 级审批人不存在或已停用，请重新选择`,
      };
    }
    nodes.push({
      id: String(user.id),
      name: user.name || '',
      status: 'pending',
    });
  }

  return { nodes };
}

/** 旧调用方的单级审批人校验入口 */
async function resolveApprover(approverId) {
  const { nodes, error } = await resolveApprovalChain([approverId]);
  if (error) return { error };
  return { approver: nodes[0] };
}

/** 写入周报；approval_chain 列尚未迁移时自动降级为单级审批 */
async function insertWeeklyReport(record) {
  let { data, error } = await supabase
    .from('weekly_reports')
    .insert(record)
    .select()
    .single();

  let approvalChainPersisted = true;

  if (error && isMissingApprovalChainColumn(error)) {
    approvalChainPersisted = false;
    const legacyRecord = { ...record };
    delete legacyRecord.approval_chain;
    const retry = await supabase
      .from('weekly_reports')
      .insert(legacyRecord)
      .select()
      .single();
    data = retry.data;
    error = retry.error;
    if (!error) {
      console.warn(
        '⚠️ approval_chain 列不存在，已降级为单级审批。请执行 v20.12.2 迁移 SQL。',
      );
    }
  }

  return { data, error, approvalChainPersisted };
}

/** 审批链的进度摘要，供列表/响应体复用 */
function buildApprovalProgress(chainInput, approvalStatus) {
  const chain = parseStoredApprovalChain(chainInput);
  const approvedCount = chain.filter(
    (node) => node.status === 'approved',
  ).length;
  const rejectedIndex = chain.findIndex(
    (node) => node.status === 'rejected',
  );
  const returnedIndex = chain.findIndex(
    (node) => node.status === 'returned',
  );
  let currentIndex = chain.findIndex((node) => node.status === 'pending');
  if (approvalStatus === 'approved') currentIndex = -1;
  if (approvalStatus === 'rejected' && rejectedIndex >= 0) {
    currentIndex = rejectedIndex;
  }
  if (approvalStatus === 'returned' && returnedIndex >= 0) {
    currentIndex = returnedIndex;
  }

  return {
    totalLevels: chain.length,
    approvedCount,
    currentLevel:
      currentIndex >= 0 ? currentIndex + 1 : approvedCount,
    currentApprover: currentIndex >= 0 ? chain[currentIndex] : null,
    rejectedNode: rejectedIndex >= 0 ? chain[rejectedIndex] : null,
    returnedNode: returnedIndex >= 0 ? chain[returnedIndex] : null,
  };
}

// ============================================================
// v20.12.3：同一项目同一周（日期）的防重规则
// pending / approved / returned 阻断；rejected 允许重新新建
// ============================================================
const REPORT_BLOCKING_STATUSES = ['pending', 'approved', 'returned'];

async function findReportDateConflict(projectId, reportDate, excludeId = null) {
  const { data, error } = await supabase
    .from('weekly_reports')
    .select('id, approval_status')
    .eq('project_id', projectId)
    .eq('report_date', reportDate);

  if (error) throw error;

  const blocking = (data || []).filter((record) => {
    if (excludeId !== null && String(record.id) === String(excludeId)) {
      return false;
    }
    const status = record.approval_status || 'approved';
    return REPORT_BLOCKING_STATUSES.includes(status);
  });

  if (blocking.length === 0) return null;

  if (blocking.some((record) => record.approval_status === 'returned')) {
    return '该日期存在已退回的周报，请在「我的周报」中编辑并重新提交';
  }
  if (blocking.some((record) => record.approval_status === 'pending')) {
    return '该项目在该日期已有审批中的周报，请勿重复提交';
  }
  return '该项目在该日期已有已通过的周报，请勿重复提交';
}

/**
 * 审批通过后，把周报中的进度/最近周报日期同步到项目主表。
 * WBS 项目仍以 WBS 汇总进度为准，不覆盖“当前进度”。
 */
async function applyApprovedReportToProject(report, project) {
  const projectId = report.project_id;
  const rawProgress = report.current_progress;
  const hasProgress =
    rawProgress !== undefined && rawProgress !== null && rawProgress !== '';
  const parsedProgress = hasProgress ? Number(rawProgress) : null;

  const projectHasWbs = await projectHasWbsNodes(projectId);
  const projectUpdate = {};
  let wbsProgressIgnored = false;

  if (hasProgress && Number.isFinite(parsedProgress)) {
    if (projectHasWbs) {
      wbsProgressIgnored = true;
      console.log(
        `🛡️ 项目 ${projectId} 已配置 WBS，忽略审批周报进度 ${parsedProgress}%，以 WBS 汇总为准`,
      );
    } else {
      projectUpdate['当前进度'] = parsedProgress;
    }
  }

  const existingLastDate = project?.['最近周报日期']
    ? String(project['最近周报日期']).slice(0, 10)
    : '';
  const nextReportDate = String(report.report_date || '').slice(0, 10);
  if (nextReportDate && (!existingLastDate || nextReportDate >= existingLastDate)) {
    projectUpdate['最近周报日期'] = nextReportDate;
  }

  if (Object.keys(projectUpdate).length > 0) {
    const { error } = await supabase
      .from('projects')
      .update(projectUpdate)
      .eq('id', projectId)
      .neq('项目状态', '已删除');
    if (error) throw error;
  }

  console.log(
    `✅ 审批通过后项目主表已同步: projectId=${projectId}, ` +
    `进度=${projectUpdate['当前进度'] ?? (wbsProgressIgnored ? 'WBS 汇总托管' : '未变更')}, ` +
    `最近周报日期=${projectUpdate['最近周报日期'] ?? '未变更'}`,
  );

  return { wbsProgressIgnored, projectUpdate };
}

// ============================================================
// 接口 1：POST /api/weekly-reports - 提交周报/月报
// ============================================================
app.post('/api/weekly-reports', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 POST /api/weekly-reports - 请求体:', JSON.stringify(req.body, null, 2));

    const { projectId, businessType, reportDate, reportType, createdBy, weeklySummary } = req.body;

    // 必填字段校验
    const missing = [];
    if (!projectId) missing.push('projectId');
    if (!businessType) missing.push('businessType');
    if (!reportDate) missing.push('reportDate');
    if (!reportType) missing.push('reportType');
    if (!createdBy && !req.user?.name) missing.push('createdBy');
    if (!weeklySummary) missing.push('weeklySummary');

    if (missing.length > 0) {
      console.warn('⚠️ 缺少必填字段:', missing.join(', '));
      return res.status(400).json({ success: false, error: `缺少必填字段: ${missing.join(', ')}` });
    }

    if (!['weekly', 'monthly'].includes(reportType)) {
      return res.status(400).json({ success: false, error: 'reportType 必须为 weekly 或 monthly' });
    }

    // v20.12.3：仅 pending / approved / returned 阻断；
    // 同日期全部为 rejected 时允许重新新建提交。
    const normalizedReportDate = String(reportDate).slice(0, 10);
    const conflictMessage = await findReportDateConflict(
      projectId,
      normalizedReportDate,
    );
    if (conflictMessage) {
      console.warn(
        `⚠️ 周报冲突: projectId=${projectId}, reportDate=${normalizedReportDate}, reason=${conflictMessage}`,
      );
      return res.status(409).json({ success: false, error: conflictMessage });
    }

    // 月报校验：reportType 为 monthly 时，校验所有字段
    if (reportType === 'monthly') {
      const monthlyFields = [
        'monthlyCompletedValue', 'cumulativeCompletedValue',
        'monthlyInvoicedAmount', 'cumulativeInvoicedAmount',
        'monthlyReceivedAmount', 'cumulativeReceivedAmount',
      ];
      const missingMonthly = monthlyFields.filter(f => req.body[f] === undefined || req.body[f] === null);
      if (missingMonthly.length > 0) {
        console.warn('⚠️ 月报缺少字段:', missingMonthly.join(', '));
        return res.status(400).json({
          success: false,
          error: `月报缺少必填字段: ${missingMonthly.join(', ')}`,
        });
      }
    }

    // 严格绑定：周报/月报必须挂到存在且未删除的项目
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .single();

    if (projectError) {
      if (projectError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '项目不存在，无法提交周报' });
      }
      throw projectError;
    }

    if (project['项目状态'] === '已删除') {
      return res.status(400).json({ success: false, error: '项目已删除，无法提交周报' });
    }

    // 当前进度（可选）：只接受 0-100 的合法数字
    const hasProgress =
      req.body.currentProgress !== undefined &&
      req.body.currentProgress !== null &&
      req.body.currentProgress !== '';
    const parsedProgress = hasProgress ? Number(req.body.currentProgress) : null;
    if (hasProgress && (!Number.isFinite(parsedProgress) || parsedProgress < 0 || parsedProgress > 100)) {
      return res.status(400).json({ success: false, error: 'currentProgress 必须为 0-100 的数字' });
    }

    // v20.12.2：支持多级自定义审批链；approverId 继续作为单级兼容字段
    const { nodes: approvalChain, error: approverError } =
      await resolveApprovalChain(req.body.approvalChain, req.body.approverId);
    if (approverError) {
      return res.status(400).json({ success: false, error: approverError });
    }

    const record = mapWeeklyReportToDb(req.body);
    record.report_date = normalizedReportDate;
    record.created_by = req.user?.name || createdBy;
    record.approval_status = 'pending';
    record.approver_id = String(approvalChain[0].id);
    record.approval_chain = approvalChain;
    record.reject_reason = null;
    record.approved_at = null;

    const { data, error, approvalChainPersisted } =
      await insertWeeklyReport(record);

    if (error) {
      console.error('❌ 创建周报失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    // 一律待审批：绝不触碰项目进度 / 最近周报日期 / 分析快照
    console.log(
      `📥 周报已提交待审批: id=${data.id}, projectId=${projectId}, ` +
      `createdBy=${record.created_by}, chain=${approvalChain
        .map((node) => node.name || node.id)
        .join(' → ')}`,
    );

    broadcastWeeklyReportEvent({
      type: 'weekly_report_submitted',
      reportId: data.id,
      projectId,
      projectName: project['项目名称'] || '',
      actor: record.created_by || req.user?.name || '',
      approvalStatus: 'pending',
      message: `${record.created_by || req.user?.name || '员工'} 提交了一份待审批周报`,
    });

    return res.status(201).json({
      success: true,
      data: mapWeeklyReportFromDb(data),
      approvalStatus: 'pending',
      approvalChainPersisted,
      message:
        approvalChain.length > 1
          ? `周报已提交，等待第 1 级审批人${approvalChain[0].name || ''}处理`
          : '周报已提交，等待审批人处理',
    });
  } catch (err) {
    console.error('❌ 创建周报异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 接口 2：GET /api/weekly-reports - 获取某项目所有周报
// ============================================================
app.get('/api/weekly-reports', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { projectId } = req.query;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;

    if (!projectId) {
      return res.status(400).json({ success: false, error: '缺少 projectId 参数' });
    }

    console.log(`📋 GET /api/weekly-reports - projectId=${projectId} page=${page} limit=${limit}`);

    const { data, error, count } = await supabase
      .from('weekly_reports')
      .select('*', { count: 'exact' })
      .eq('project_id', projectId)
      .order('report_date', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('❌ 获取周报列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 周报列表返回 ${(data || []).length} 条记录，共 ${count || 0} 条`);
    res.json({
      success: true,
      data: (data || []).map(mapWeeklyReportFromDb),
      pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) },
    });
  } catch (err) {
    console.error('❌ 获取周报列表异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.12.1 接口 2.0：GET /api/weekly-reports/approvers - 可审批人员列表
// 必须定义在 /:id 之前
// ============================================================
app.get('/api/weekly-reports/approvers', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const projectId = parseInt(req.query.projectId, 10);
    let project = null;

    if (projectId) {
      const { data } = await supabase
        .from('projects')
        .select('项目负责人, 实际项目负责人')
        .eq('id', projectId)
        .maybeSingle();
      project = data || null;
    }

    const { data: users, error } = await supabase
      .from('sys_users')
      .select('id, user_id, name, department, position, role, status')
      .eq('status', 'active')
      .order('id', { ascending: true });

    if (error) throw error;

    // v20.12.2：不再只允许管理员/项目负责人，全量返回所有启用账号
    const resultMap = new Map();
    (users || []).forEach((user) => {
      const id = String(user.id ?? '').trim();
      if (!id) return;

      const isLeader = isProjectLeaderName(user.name, project);
      const source = isLeader
        ? 'project_leader'
        : isAdminRole(user.role)
          ? 'admin'
          : 'user';

      resultMap.set(id, {
        id,
        userId: user.user_id || '',
        name: user.name || '',
        department: user.department || '',
        position: user.position || '',
        role: user.role || 'user',
        source,
      });
    });

    // 项目负责人优先 → 管理员 → 普通员工，同级按姓名排序
    const sourceWeight = { project_leader: 0, admin: 1, user: 2 };
    const list = [...resultMap.values()].sort((a, b) => {
      const weightDiff =
        (sourceWeight[a.source] ?? 9) - (sourceWeight[b.source] ?? 9);
      if (weightDiff !== 0) return weightDiff;
      return a.name.localeCompare(b.name, 'zh-CN');
    });

    res.json({ success: true, data: list });
  } catch (err) {
    console.error('❌ 获取周报审批人列表失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.12.1 接口 2.1：GET /api/weekly-reports/pending - 指派给我的待审批
// 必须定义在 /:id 之前，避免 "pending" 被当作 id
// ============================================================
app.get('/api/weekly-reports/pending', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const offset = (page - 1) * limit;
    const currentUserId = String(req.user?.id ?? '').trim();

    if (!currentUserId) {
      return res.json({
        success: true,
        data: [],
        total: 0,
        pagination: { page, limit, total: 0, totalPages: 0 },
      });
    }

    const { data, error, count } = await supabase
      .from('weekly_reports')
      .select('*', { count: 'exact' })
      .eq('approval_status', 'pending')
      // v20.12.1：只能看到指派给当前登录人的待审批记录
      .eq('approver_id', currentUserId)
      .order('report_date', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      const message = /approval_status|approver_id|column .* does not exist/i.test(
        error.message || '',
      )
        ? '周报审批字段尚未初始化，请先在 Supabase 执行 v20.12.0 迁移 SQL'
        : error.message;
      throw new Error(message);
    }

    const projectIds = [...new Set((data || []).map((report) => report.project_id))];
    const projectMap = new Map();
    if (projectIds.length > 0) {
      const { data: projects, error: projectError } = await supabase
        .from('projects')
        .select('id, 项目名称, 项目负责人, 实际项目负责人')
        .in('id', projectIds);

      if (projectError) {
        console.warn('⚠️ 待审批列表补充项目信息失败:', projectError.message);
      } else {
        (projects || []).forEach((project) => projectMap.set(project.id, project));
      }
    }

    const list = (data || []).map((report) => {
      const project = projectMap.get(report.project_id);
      const progress = buildApprovalProgress(
        report.approval_chain,
        report.approval_status,
      );
      return {
        ...mapWeeklyReportFromDb(report),
        projectName: project?.['项目名称'] || '',
        projectLeader:
          project?.['实际项目负责人'] || project?.['项目负责人'] || '',
        approverName: req.user?.name || '',
        currentLevel: progress.currentLevel,
        totalLevels: progress.totalLevels,
      };
    });

    res.json({
      success: true,
      data: list,
      total: count || 0,
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    });
  } catch (err) {
    console.error('❌ 获取待审批周报失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.12.2 接口 2.15：GET /api/weekly-reports/mine - 我提交的周报
// 必须定义在 /:id 之前，避免 "mine" 被当作 id
// ============================================================
app.get('/api/weekly-reports/mine', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 100);
    const offset = (page - 1) * limit;

    // created_by 历史/新数据都存姓名；同时兼容 userId / sys_users.id
    const identities = [
      req.user?.name,
      req.user?.user_id,
      req.user?.userId,
      req.user?.id,
    ]
      .filter((value) => value !== undefined && value !== null)
      .map((value) => String(value).trim())
      .filter(Boolean);

    const uniqueIdentities = [...new Set(identities)];
    if (uniqueIdentities.length === 0) {
      return res.json({
        success: true,
        data: [],
        total: 0,
        pagination: { page, limit, total: 0, totalPages: 0 },
      });
    }

    const { data, error, count } = await supabase
      .from('weekly_reports')
      .select('*', { count: 'exact' })
      .in('created_by', uniqueIdentities)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;

    const projectIds = [...new Set((data || []).map((report) => report.project_id))];
    const projectMap = new Map();
    if (projectIds.length > 0) {
      const { data: projects, error: projectError } = await supabase
        .from('projects')
        .select('id, 项目名称, 项目负责人, 实际项目负责人')
        .in('id', projectIds);

      if (projectError) {
        console.warn('⚠️ 我的周报补充项目信息失败:', projectError.message);
      } else {
        (projects || []).forEach((project) => projectMap.set(project.id, project));
      }
    }

    const list = (data || []).map((report) => {
      const project = projectMap.get(report.project_id);
      const progress = buildApprovalProgress(
        report.approval_chain,
        report.approval_status,
      );
      return {
        ...mapWeeklyReportFromDb(report),
        projectName: project?.['项目名称'] || '',
        projectLeader:
          project?.['实际项目负责人'] || project?.['项目负责人'] || '',
        currentLevel: progress.currentLevel,
        totalLevels: progress.totalLevels,
        currentApproverName: progress.currentApprover?.name || '',
      };
    });

    res.json({
      success: true,
      data: list,
      total: count || 0,
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
    });
  } catch (err) {
    console.error('❌ 获取我的周报失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.13.0：GET /api/global-search - 项目 / 合同 / 周报聚合搜索
// 每类最多返回 5 条
// ============================================================
app.get('/api/global-search', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const rawKeyword = String(req.query.q || '').trim();
    if (!rawKeyword) {
      return res.json({
        success: true,
        data: { projects: [], contracts: [], weeklyReports: [] },
      });
    }
    if (rawKeyword.length > 50) {
      return res.status(400).json({
        success: false,
        error: '搜索关键词不能超过 50 个字符',
      });
    }

    // 避免 PostgREST or 语法被逗号/括号破坏
    const keyword = rawKeyword.replace(/[,()%]/g, ' ').trim();
    if (!keyword) {
      return res.json({
        success: true,
        data: { projects: [], contracts: [], weeklyReports: [] },
      });
    }
    const pattern = `%${keyword}%`;

    const [projectsRes, contractsRes, reportsRes] = await Promise.all([
      supabase
        .from('projects')
        .select('id, 项目名称, 合同编号, 项目负责人, 项目状态, 当前进度')
        .neq('项目状态', '已删除')
        .or(
          `项目名称.ilike.${pattern},合同编号.ilike.${pattern},项目负责人.ilike.${pattern}`,
        )
        .limit(5),
      canViewContract(req)
        ? supabase
            .from('contracts')
            .select(
              'id, contract_code, contract_name, client_name, amount_total, sign_date',
            )
            .or(
              `contract_name.ilike.${pattern},contract_code.ilike.${pattern},client_name.ilike.${pattern}`,
            )
            .order('sign_date', { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from('weekly_reports')
        .select('*')
        .or(
          `weekly_summary.ilike.${pattern},created_by.ilike.${pattern}`,
        )
        .order('created_at', { ascending: false })
        .limit(5),
    ]);

    for (const [label, result] of [
      ['项目', projectsRes],
      ['合同', contractsRes],
      ['周报', reportsRes],
    ]) {
      if (result?.error) {
        console.warn(`⚠️ 全局搜索「${label}」查询失败:`, result.error.message);
      }
    }

    const projects = (projectsRes.data || []).map((project) => ({
      id: project.id,
      projectName: project['项目名称'] || '',
      contractNumber: project['合同编号'] || '',
      projectLeader: project['项目负责人'] || '',
      projectStatus: project['项目状态'] || '',
      currentProgress: project['当前进度'] ?? null,
    }));

    const contracts = (contractsRes.data || []).map((contract) => ({
      id: contract.id,
      contractCode: contract.contract_code || '',
      contractName: contract.contract_name || '',
      clientName: contract.client_name || '',
      amountTotal: contract.amount_total ?? null,
      signDate: contract.sign_date || null,
    }));

    const weeklyReports = (reportsRes.data || []).map((report) => {
      const mapped = mapWeeklyReportFromDb(report) || {};
      return {
        ...mapped,
        id: report.id,
        projectId: report.project_id,
        projectName: '',
      };
    });

    // 补齐周报所属项目名称
    const reportProjectIds = [
      ...new Set(
        weeklyReports
          .map((report) => report.projectId)
          .filter((value) => value !== undefined && value !== null),
      ),
    ];
    const projectNameMap = new Map(
      projects.map((project) => [project.id, project.projectName]),
    );
    const missingProjectIds = reportProjectIds.filter(
      (projectId) => !projectNameMap.has(projectId),
    );
    if (missingProjectIds.length > 0) {
      const { data: relatedProjects } = await supabase
        .from('projects')
        .select('id, 项目名称')
        .in('id', missingProjectIds);
      (relatedProjects || []).forEach((project) => {
        projectNameMap.set(project.id, project['项目名称'] || '');
      });
    }
    weeklyReports.forEach((report) => {
      report.projectName = projectNameMap.get(report.projectId) || '';
    });

    res.json({
      success: true,
      data: { projects, contracts, weeklyReports },
    });
  } catch (err) {
    console.error('❌ 全局搜索失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.12.0 接口 2.2：POST /api/weekly-reports/:id/approve - 审批通过/驳回
// ============================================================
app.post('/api/weekly-reports/:id/approve', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    const action = req.body?.action;
    const reason = String(req.body?.reason || '').trim();

    if (!['approve', 'reject', 'return'].includes(action)) {
      return res.status(400).json({
        success: false,
        error: "action 必须为 'approve'、'reject' 或 'return'",
      });
    }

    const { data: report, error: findError } = await supabase
      .from('weekly_reports')
      .select('*')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '周报不存在' });
      }
      throw findError;
    }

    if (report.approval_status !== 'pending') {
      return res.status(409).json({
        success: false,
        error: '该周报已处理，无需重复审批',
      });
    }

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('*')
      .eq('id', report.project_id)
      .single();

    if (projectError || !project) {
      return res.status(404).json({
        success: false,
        error: '关联项目不存在，无法审批',
      });
    }

    // v20.12.1：只有被指派的审批人本人可以处理
    const currentUserId = String(req.user?.id ?? '').trim();
    if (
      !report.approver_id ||
      String(report.approver_id) !== currentUserId
    ) {
      return res.status(403).json({
        success: false,
        error: '您不是该周报指定的审批人',
      });
    }

    // v20.12.2：解析多级审批链，定位当前待办节点
    const chain = parseStoredApprovalChain(report.approval_chain);
    const now = new Date().toISOString();
    let currentIndex = -1;

    if (chain.length > 0) {
      currentIndex = chain.findIndex(
        (node) =>
          String(node.id) === currentUserId && node.status === 'pending',
      );
      if (currentIndex < 0) {
        return res.status(409).json({
          success: false,
          error: '审批流程状态异常：当前账号不在待审批节点中，请联系管理员',
        });
      }
    }

    // 更新时带上 approver_id + pending 双重条件，避免并发重复审批
    const updateCurrentNode = async (patch) => {
      const { data: rows, error: updateError } = await supabase
        .from('weekly_reports')
        .update(patch)
        .eq('id', id)
        .eq('approval_status', 'pending')
        .eq('approver_id', currentUserId)
        .select();

      if (updateError) throw updateError;
      if (!rows || rows.length === 0) {
        return { conflict: true };
      }
      return { updated: rows[0] };
    };

    // ── v20.12.3：退回修改（可编辑重提），不结束流程也不更新项目进度 ──
    if (action === 'return') {
      if (!reason) {
        return res.status(400).json({
          success: false,
          error: '退回修改时必须填写退回原因',
        });
      }

      const returnedChain =
        chain.length > 0
          ? chain.map((node, index) =>
              index === currentIndex
                ? {
                    ...node,
                    status: 'returned',
                    actedAt: now,
                    rejectReason: reason,
                  }
                : node,
            )
          : undefined;

      const patch = {
        approval_status: 'returned',
        approver_id: currentUserId,
        reject_reason: reason,
        approved_at: null,
      };
      if (returnedChain) patch.approval_chain = returnedChain;

      const { updated, conflict } = await updateCurrentNode(patch);
      if (conflict) {
        return res.status(409).json({
          success: false,
          error: '该周报已被处理，请刷新后重试',
        });
      }

      console.log(
        `↩️ 周报已退回修改: id=${id}, level=${currentIndex + 1 || 1}/${chain.length || 1}, ` +
        `approver=${req.user?.name || currentUserId}, reason=${reason}`,
      );

      broadcastWeeklyReportEvent({
        type: 'weekly_report_returned',
        reportId: updated.id,
        projectId: updated.project_id,
        projectName: project['项目名称'] || '',
        actor: req.user?.name || currentUserId,
        approvalStatus: 'returned',
        message: `${req.user?.name || '审批人'} 退回了周报，请修改后重新提交`,
      });

      return res.json({
        success: true,
        data: mapWeeklyReportFromDb(updated),
        approvalStatus: 'returned',
        completed: false,
        message: '已退回修改，填报人修改后可重新提交',
      });
    }

    if (action === 'reject') {
      if (!reason) {
        return res.status(400).json({
          success: false,
          error: '驳回时必须填写驳回原因',
        });
      }

      const rejectedChain =
        chain.length > 0
          ? chain.map((node, index) =>
              index === currentIndex
                ? {
                    ...node,
                    status: 'rejected',
                    actedAt: now,
                    rejectReason: reason,
                  }
                : node,
            )
          : undefined;

      const patch = {
        approval_status: 'rejected',
        approver_id: currentUserId,
        reject_reason: reason,
        approved_at: null,
      };
      if (rejectedChain) patch.approval_chain = rejectedChain;

      const { updated, conflict } = await updateCurrentNode(patch);
      if (conflict) {
        return res.status(409).json({
          success: false,
          error: '该周报已被处理，请刷新后重试',
        });
      }

      console.log(
        `❌ 周报已驳回: id=${id}, level=${currentIndex + 1 || 1}/${chain.length || 1}, ` +
        `approver=${req.user?.name || currentUserId}, reason=${reason}`,
      );

      broadcastWeeklyReportEvent({
        type: 'weekly_report_rejected',
        reportId: updated.id,
        projectId: updated.project_id,
        projectName: project['项目名称'] || '',
        actor: req.user?.name || currentUserId,
        approvalStatus: 'rejected',
        message: `${req.user?.name || '审批人'} 驳回了周报`,
      });

      return res.json({
        success: true,
        data: mapWeeklyReportFromDb(updated),
        approvalStatus: 'rejected',
        completed: true,
        message: '已驳回，项目进度未变更',
      });
    }

    // ── 通过：还有下一级 → 仅流转，不同步项目进度 ──
    if (chain.length > 0 && currentIndex < chain.length - 1) {
      const nextChain = chain.map((node, index) =>
        index === currentIndex
          ? { ...node, status: 'approved', actedAt: now, rejectReason: null }
          : node,
      );
      const nextNode = nextChain[currentIndex + 1];

      const { updated, conflict } = await updateCurrentNode({
        approval_status: 'pending',
        approver_id: String(nextNode.id),
        approval_chain: nextChain,
        reject_reason: null,
        approved_at: null,
      });
      if (conflict) {
        return res.status(409).json({
          success: false,
          error: '该周报已被处理，请刷新后重试',
        });
      }

      console.log(
        `✅ 周报第 ${currentIndex + 1}/${chain.length} 级审批通过: id=${id}, ` +
        `approver=${req.user?.name || currentUserId}, next=${nextNode.name || nextNode.id}`,
      );

      broadcastWeeklyReportEvent({
        type: 'weekly_report_approved',
        reportId: updated.id,
        projectId: updated.project_id,
        projectName: project['项目名称'] || '',
        actor: req.user?.name || currentUserId,
        approvalStatus: 'pending',
        message: `${req.user?.name || '审批人'} 通过了第 ${currentIndex + 1} 级审批`,
      });

      return res.json({
        success: true,
        data: mapWeeklyReportFromDb(updated),
        approvalStatus: 'pending',
        completed: false,
        currentLevel: currentIndex + 1,
        nextLevel: currentIndex + 2,
        totalLevels: chain.length,
        nextApprover: { id: nextNode.id, name: nextNode.name || '' },
        message: `第 ${currentIndex + 1} 级审批已通过，已流转至第 ${currentIndex + 2} 级${nextNode.name ? `（${nextNode.name}）` : ''}`,
      });
    }

    // ── 最后一级（或历史单级记录）：落最终通过状态并同步项目 ──
    const finalChain =
      chain.length > 0
        ? chain.map((node, index) =>
            index === currentIndex
              ? { ...node, status: 'approved', actedAt: now, rejectReason: null }
              : node,
          )
        : undefined;

    const finalPatch = {
      approval_status: 'approved',
      approver_id: currentUserId,
      reject_reason: null,
      approved_at: now,
    };
    if (finalChain) finalPatch.approval_chain = finalChain;

    const { updated, conflict } = await updateCurrentNode(finalPatch);
    if (conflict) {
      return res.status(409).json({
        success: false,
        error: '该周报已被处理，请刷新后重试',
      });
    }

    let wbsProgressIgnored = false;
    try {
      const applied = await applyApprovedReportToProject(updated, project);
      wbsProgressIgnored = applied.wbsProgressIgnored;
    } catch (projectUpdateError) {
      console.error(
        `❌ 审批已通过，但项目主表同步失败 (projectId=${report.project_id}):`,
        projectUpdateError,
      );
      // 回滚审批状态，保证“项目未更新”与“周报未通过”一致，允许重新审批
      const rollbackPatch = {
        approval_status: 'pending',
        approver_id: currentUserId,
        approved_at: null,
      };
      if (chain.length > 0) rollbackPatch.approval_chain = chain;

      const { error: rollbackError } = await supabase
        .from('weekly_reports')
        .update(rollbackPatch)
        .eq('id', id);
      if (rollbackError) {
        console.error('❌ 审批状态回滚失败:', rollbackError.message);
      }
      return res.status(500).json({
        success: false,
        error: `项目进度同步失败，审批未生效：${projectUpdateError.message}`,
        data: { ...mapWeeklyReportFromDb(updated), approvalStatus: 'pending' },
      });
    }

    // 审批通过后才重算分析快照
    void scheduleProjectAnalysis(report.project_id);
    console.log(
      `✅ 周报审批全部通过: id=${id}, level=${chain.length || 1}/${chain.length || 1}, ` +
      `approver=${req.user?.name || currentUserId}, projectId=${report.project_id}`,
    );

    broadcastWeeklyReportEvent({
      type: 'weekly_report_approved',
      reportId: updated.id,
      projectId: updated.project_id,
      projectName: project['项目名称'] || '',
      actor: req.user?.name || currentUserId,
      approvalStatus: 'approved',
      message: `${req.user?.name || '审批人'} 通过了周报审批`,
    });

    res.json({
      success: true,
      data: mapWeeklyReportFromDb(updated),
      approvalStatus: 'approved',
      completed: true,
      currentLevel: chain.length || 1,
      totalLevels: chain.length || 1,
      wbsProgressIgnored,
      message:
        chain.length > 1
          ? `第 ${chain.length} 级审批已通过，全部审批完成，项目进度已更新`
          : '审批通过，项目进度已更新',
    });
  } catch (err) {
    console.error('❌ 审批周报异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 接口 3：GET /api/weekly-reports/:id - 获取单条周报详情
// ============================================================
app.get('/api/weekly-reports/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 GET /api/weekly-reports/${id}`);

    const { data, error } = await supabase
      .from('weekly_reports')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '周报不存在' });
      }
      console.error('❌ 获取周报详情失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 周报详情返回:', data.id);
    res.json({ success: true, data: mapWeeklyReportFromDb(data) });
  } catch (err) {
    console.error('❌ 获取周报详情异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.12.3 接口 3.5：PUT /api/weekly-reports/:id/resubmit
// 已退回的周报修改后重新提交：数据回写 + 审批链整体重置为 pending
// ============================================================
app.put('/api/weekly-reports/:id/resubmit', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(
      `📝 PUT /api/weekly-reports/${id}/resubmit - 请求体:`,
      JSON.stringify(req.body, null, 2),
    );

    const { data: existing, error: findError } = await supabase
      .from('weekly_reports')
      .select('*')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '周报不存在' });
      }
      throw findError;
    }

    if (existing.approval_status !== 'returned') {
      return res.status(409).json({
        success: false,
        error: '仅「已退回」的周报可以编辑并重新提交',
      });
    }

    // 仅填报人本人可重新提交
    const requesterIdentities = [
      req.user?.name,
      req.user?.user_id,
      req.user?.userId,
      req.user?.id,
    ]
      .filter((value) => value !== undefined && value !== null)
      .map((value) => String(value).trim())
      .filter(Boolean);

    if (
      !existing.created_by ||
      !requesterIdentities.includes(String(existing.created_by).trim())
    ) {
      return res.status(403).json({
        success: false,
        error: '仅周报填报人本人可以编辑并重新提交',
      });
    }

    const progressValue = req.body.currentProgress;
    const hasProgress =
      progressValue !== undefined &&
      progressValue !== null &&
      progressValue !== '';
    const parsedProgress = hasProgress ? Number(progressValue) : null;
    if (
      hasProgress &&
      (!Number.isFinite(parsedProgress) ||
        parsedProgress < 0 ||
        parsedProgress > 100)
    ) {
      return res.status(400).json({
        success: false,
        error: 'currentProgress 必须为 0-100 的数字',
      });
    }

    // 允许修改日期，但修改后仍需满足同一项目同一日期的防重规则
    const nextReportDate = String(
      req.body.reportDate || existing.report_date || '',
    ).slice(0, 10);
    const conflictMessage = await findReportDateConflict(
      existing.project_id,
      nextReportDate,
      id,
    );
    if (conflictMessage) {
      return res.status(409).json({ success: false, error: conflictMessage });
    }

    // 过滤审批字段 / 只读累计财务字段 / 项目归属字段
    const safeBody = {};
    for (const [key, value] of Object.entries(req.body)) {
      if (
        key === 'projectId' ||
        key === 'project_id' ||
        key === 'createdBy' ||
        REPORT_FORM_READONLY_FINANCIAL_FIELDS.includes(key) ||
        REPORT_APPROVAL_PROTECTED_FIELDS.includes(key)
      ) {
        continue;
      }
      safeBody[key] = value;
    }

    const record = mapWeeklyReportToDb(safeBody);
    record.report_date = nextReportDate;

    // 重置审批链：所有节点回到 pending，approver_id 指向第一级
    const originalChain = parseStoredApprovalChain(existing.approval_chain);
    let resetChain = originalChain.map((node) => ({
      ...node,
      status: 'pending',
      actedAt: null,
      rejectReason: null,
    }));

    if (resetChain.length === 0 && existing.approver_id) {
      const { data: approver } = await supabase
        .from('sys_users')
        .select('id, name')
        .eq('id', existing.approver_id)
        .maybeSingle();

      resetChain = [
        {
          id: String(existing.approver_id),
          name: approver?.name || '',
          status: 'pending',
          actedAt: null,
          rejectReason: null,
        },
      ];
    }

    if (resetChain.length === 0) {
      return res.status(400).json({
        success: false,
        error: '该周报缺少审批链信息，无法重新提交，请联系管理员',
      });
    }

    // 审批人姓名缺失时补齐（例如历史数据回填后姓名被清空）
    const missingNameIds = resetChain
      .filter((node) => !node.name)
      .map((node) => node.id);
    if (missingNameIds.length > 0) {
      const { data: users } = await supabase
        .from('sys_users')
        .select('id, name')
        .in('id', missingNameIds);
      const nameMap = new Map(
        (users || []).map((user) => [String(user.id), user.name || '']),
      );
      resetChain = resetChain.map((node) =>
        node.name ? node : { ...node, name: nameMap.get(node.id) || '' },
      );
    }

    record.approval_status = 'pending';
    record.approver_id = String(resetChain[0].id);
    record.approval_chain = resetChain;
    record.reject_reason = null;
    record.approved_at = null;
    // 保持原填报人不变，避免编辑接口误改归属
    delete record.created_by;

    const { data: rows, error: updateError } = await supabase
      .from('weekly_reports')
      .update(record)
      .eq('id', id)
      .eq('approval_status', 'returned')
      .select();

    if (updateError) {
      if (isMissingApprovalChainColumn(updateError)) {
        return res.status(500).json({
          success: false,
          error: 'approval_chain 字段尚未初始化，请先执行 v20.12.2 迁移 SQL',
        });
      }
      throw updateError;
    }

    if (!rows || rows.length === 0) {
      return res.status(409).json({
        success: false,
        error: '该周报状态已变化，请刷新后重试',
      });
    }

    const updated = rows[0];
    console.log(
      `📤 周报已重新提交: id=${id}, projectId=${updated.project_id}, ` +
      `chain=${resetChain.map((node) => node.name || node.id).join(' → ')}`,
    );

    broadcastWeeklyReportEvent({
      type: 'weekly_report_resubmitted',
      reportId: updated.id,
      projectId: updated.project_id,
      projectName: '',
      actor: updated.created_by || req.user?.name || '',
      approvalStatus: 'pending',
      message: `${updated.created_by || req.user?.name || '员工'} 修改后重新提交了一份周报`,
    });

    return res.json({
      success: true,
      data: mapWeeklyReportFromDb(updated),
      approvalStatus: 'pending',
      message: `已重新提交，等待第 1 级审批人${resetChain[0].name || ''}处理`,
    });
  } catch (err) {
    console.error('❌ 重新提交周报异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 接口 4：PUT /api/weekly-reports/:id - 更新周报（非财务字段）
// ============================================================
app.put('/api/weekly-reports/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 PUT /api/weekly-reports/${id} - 请求体:`, JSON.stringify(req.body, null, 2));

    // 先检查记录是否存在
    const { data: existing, error: findError } = await supabase
      .from('weekly_reports')
      .select('*')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '周报不存在' });
      }
      throw findError;
    }

    // 校验填报人身份：允许前端旧值（createdBy='user'）或当前登录人本人
    const requesterName = String(req.user?.name || '').trim();
    const bodyCreatedBy = String(req.body.createdBy || '').trim();
    if (
      existing.created_by &&
      bodyCreatedBy !== existing.created_by &&
      requesterName !== existing.created_by
    ) {
      return res.status(403).json({ success: false, error: '仅允许填报人修改' });
    }

    // 仅过滤累计财务字段；本月成本/税金允许周报表单填报人修改
    const safeBody = {};
    for (const [key, value] of Object.entries(req.body)) {
      if (
        !REPORT_FORM_READONLY_FINANCIAL_FIELDS.includes(key) &&
        !REPORT_APPROVAL_PROTECTED_FIELDS.includes(key)
      ) {
        safeBody[key] = value;
      }
    }

    const record = mapWeeklyReportToDb(safeBody);

    if (Object.keys(record).length === 0) {
      return res.status(400).json({ success: false, error: '没有需要更新的字段' });
    }

    const { data, error } = await supabase
      .from('weekly_reports')
      .update(record)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新周报失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 周报更新成功:', data.id);

    // 周报内容变化后重算项目分析快照
    void scheduleProjectAnalysis(data.project_id);

    res.json({ success: true, data: mapWeeklyReportFromDb(data) });
  } catch (err) {
    console.error('❌ 更新周报异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 接口 5：DELETE /api/weekly-reports/:id - 删除周报
// ============================================================
app.delete('/api/weekly-reports/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 DELETE /api/weekly-reports/${id}`);

    // 先检查记录是否存在
    const { data: existing, error: findError } = await supabase
      .from('weekly_reports')
      .select('*')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '周报不存在' });
      }
      throw findError;
    }

    // 仅允许填报人删除
    const createdBy = req.query.createdBy || req.body.createdBy;
    if (createdBy && createdBy !== existing.created_by) {
      return res.status(403).json({ success: false, error: '仅允许填报人删除' });
    }

    const { error } = await supabase
      .from('weekly_reports')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('❌ 删除周报失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 周报已删除:', id);

    // 删除周报后重算项目分析快照
    void scheduleProjectAnalysis(existing.project_id);

    res.json({ success: true, message: '周报已删除' });
  } catch (err) {
    console.error('❌ 删除周报异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 接口 6：GET /api/weekly-reports/financial/pending - 财务待填列表
// ============================================================
app.get('/api/weekly-reports/financial/pending', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    // v18.0 RBAC: 财务数据需要编辑权限
    if (!canEditContract(req)) {
      console.warn('⛔ 财务待填列表权限不足:', req.user?.name);
      return res.status(403).json({ success: false, error: '权限不足，仅合同台账编辑用户可访问' });
    }

    console.log('📋 GET /api/weekly-reports/financial/pending - 查询财务待填列表');

    const { data, error } = await supabase
      .from('weekly_reports')
      .select('*')
      .eq('report_type', 'monthly');

    if (error) {
      console.error('❌ 获取财务待填列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    // 筛选财务字段为空的记录
    const pending = (data || []).filter(r => {
      const financialNull = FINANCIAL_FIELDS.map(f => {
        const dbKey = WEEKLY_REPORT_FIELD_MAP_TO_DB[f];
        return dbKey;
      });
      return financialNull.some(key => r[key] === null || r[key] === undefined);
    });

    // 获取关联的项目名称
    const projectIds = [...new Set(pending.map(r => r.project_id).filter(Boolean))];
    const projectNameMap = {};
    if (projectIds.length > 0) {
      const { data: projects } = await supabase
        .from('projects')
        .select('id, 项目名称')
        .in('id', projectIds);
      (projects || []).forEach(p => {
        projectNameMap[p.id] = p['项目名称'] || '未知项目';
      });
    }

    const result = pending.map(r => {
      const pendingFields = FINANCIAL_FIELDS.filter(f => {
        const dbKey = WEEKLY_REPORT_FIELD_MAP_TO_DB[f];
        return r[dbKey] === null || r[dbKey] === undefined;
      });
      return {
        id: r.id,
        projectId: r.project_id,
        projectName: projectNameMap[r.project_id] || '未知项目',
        businessType: r.business_type,
        reportMonth: r.report_date,
        pendingFields,
      };
    });

    console.log(`✅ 财务待填列表返回 ${result.length} 条记录`);
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取财务待填列表异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 接口 7：PUT /api/weekly-reports/financial/batch - 财务批量更新
// ============================================================
app.put('/api/weekly-reports/financial/batch', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    // v18.0 RBAC: 财务数据需要编辑权限
    if (!canEditContract(req)) {
      console.warn('⛔ 财务批量更新权限不足:', req.user?.name);
      return res.status(403).json({ success: false, error: '权限不足，仅合同台账编辑用户可访问' });
    }

    const { records } = req.body;
    if (!records || !Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ success: false, error: '缺少 records 参数或格式不正确' });
    }

    console.log(`📋 PUT /api/weekly-reports/financial/batch - 批量更新 ${records.length} 条记录`);

    let successCount = 0;
    let failCount = 0;
    const errors = [];
    const successfulIds = [];

    for (const record of records) {
      try {
        const { id, ...fields } = record;
        if (!id) {
          failCount++;
          errors.push({ id: null, error: '缺少 id' });
          continue;
        }

        // 仅提取财务字段
        const updateData = {};
        for (const [key, value] of Object.entries(fields)) {
          if (FINANCIAL_FIELDS.includes(key)) {
            const dbKey = WEEKLY_REPORT_FIELD_MAP_TO_DB[key];
            updateData[dbKey] = value;
          }
        }

        if (Object.keys(updateData).length === 0) {
          failCount++;
          errors.push({ id, error: '没有可更新的财务字段' });
          continue;
        }

        const { error } = await supabase
          .from('weekly_reports')
          .update(updateData)
          .eq('id', id);

        if (error) {
          failCount++;
          errors.push({ id, error: error.message });
        } else {
          successCount++;
          successfulIds.push(id);
        }
      } catch (err) {
        failCount++;
        errors.push({ id: record.id, error: err.message });
      }
    }

    if (successfulIds.length > 0) {
      const { data: updatedReports } = await supabase
        .from('weekly_reports')
        .select('project_id')
        .in('id', successfulIds);
      const projectIds = [...new Set((updatedReports || []).map(r => r.project_id).filter(Boolean))];
      projectIds.forEach(projectId => {
        void scheduleProjectAnalysis(projectId);
      });
    }

    console.log(`✅ 财务批量更新完成: 成功=${successCount}, 失败=${failCount}`);
    res.json({
      success: true,
      data: { successCount, failCount, total: records.length, errors: errors.length > 0 ? errors : undefined },
    });
  } catch (err) {
    console.error('❌ 财务批量更新异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：项目总览 KPI
// ============================================================
app.get('/api/stats/projects-overview', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/stats/projects-overview - 查询项目总览KPI');

    // 查询所有未删除的项目
    const { data: projects, error } = await supabase
      .from('projects')
      .select('*')
      .neq('项目状态', '已删除');

    if (error) throw error;

    const list = projects || [];
    const total = list.length;

    let inProgress = 0;
    let completed = 0;
    let paused = 0;
    let planning = 0;
    let totalContractAmount = 0;
    let progressSum = 0;
    let progressCount = 0;
    let weightedProgressSum = 0;
    let contractWeightSum = 0;
    let overdueProjects = 0;
    const todayStr = getLocalDateString();
    const categoryCounts = {};

    list.forEach(project => {
      const status = project['项目状态'] || '';
      if (status === '进行中') inProgress++;
      else if (status === '已结项') completed++;
      else if (status === '暂停') paused++;
      else if (status === '规划中') planning++;

      // 合同金额累加
      const amount = parseFloat(project['合同金额']);
      if (!isNaN(amount)) {
        totalContractAmount += amount;
      }

      // 进度统计
      const progress = parseFloat(project['当前进度']);
      if (!isNaN(progress)) {
        progressSum += progress;
        progressCount++;
        // v18.8: 按合同金额加权，供 CEO 驾驶舱使用
        if (!isNaN(amount) && amount > 0) {
          weightedProgressSum += progress * amount;
          contractWeightSum += amount;
        }
      }

      // v18.8: 延期项目 = 计划结束日期已过且未结项
      const plannedEnd = project['计划结束日期'];
      if (plannedEnd && String(plannedEnd).slice(0, 10) < todayStr && status !== '已结项') {
        overdueProjects++;
      }

      // 服务类别分布
      const cat = cleanField(project['服务类别']) || '未分类';
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    });

    // 读取项目分析快照，按合同金额加权汇总真实毛利润率
    // 不按“今天”过滤：永远取每个项目历史最新的一条快照。
    // 同一天若有多条，用 id 倒序取最后写入的一条。
    const { data: analysisRows, error: analysisError } = await supabase
      .from('project_analysis_data')
      .select('id, project_id, analysis_date, analysis_type, gross_profit_rate, status_indicators')
      .eq('analysis_type', PROJECT_ANALYSIS_TYPE)
      .order('analysis_date', { ascending: false })
      .order('id', { ascending: false });

    if (analysisError) {
      console.warn('⚠️ 读取项目分析快照失败:', analysisError.message);
    }

    const latestAnalysisMap = new Map();
    for (const row of (analysisRows || [])) {
      if (!latestAnalysisMap.has(row.project_id)) {
        latestAnalysisMap.set(row.project_id, row);
      }
    }

    let analyzedProjectCount = 0;
    let profitWeightedSum = 0;
    let profitWeightSum = 0;
    for (const project of list) {
      const analysis = latestAnalysisMap.get(project.id);
      const rawRate = analysis?.gross_profit_rate;
      // null/undefined 表示该项目还没有可计算的产值，不能按 0% 利润参与汇总
      if (rawRate === null || rawRate === undefined) continue;

      const rate = Number(rawRate);
      const contractAmount = parseFloat(project['合同金额']);
      if (Number.isFinite(rate) && Number.isFinite(contractAmount) && contractAmount > 0) {
        analyzedProjectCount++;
        profitWeightedSum += rate * contractAmount;
        profitWeightSum += contractAmount;
      }
    }

    const grossProfitRate = profitWeightSum > 0
      ? Math.round((profitWeightedSum / profitWeightSum) * 100) / 100
      : null;
    const grossProfitAmount = profitWeightSum > 0
      ? Math.round((profitWeightedSum / 100) * 100) / 100
      : 0;

    // 汇总项目分析快照里的 warning（例如“成本未录入，无法计算真实利润率”）
    const warningSet = new Set();
    let analysisWarningProjectCount = 0;
    for (const project of list) {
      const analysis = latestAnalysisMap.get(project.id);
      let indicators = analysis?.status_indicators;
      if (typeof indicators === 'string') {
        try {
          indicators = JSON.parse(indicators);
        } catch {
          indicators = null;
        }
      }
      const warning = indicators?.warning;
      if (typeof warning === 'string' && warning.trim()) {
        warningSet.add(warning.trim());
        analysisWarningProjectCount++;
      }
    }

    const avgProgress = progressCount > 0
      ? Math.round((progressSum / progressCount) * 10) / 10
      : 0;

    const weightedProgress = contractWeightSum > 0
      ? Math.round((weightedProgressSum / contractWeightSum) * 10) / 10
      : avgProgress;

    const result = {
      total,
      inProgress,
      completed,
      paused,
      planning,
      totalContractAmount,
      avgProgress,
      weightedProgress,
      overdueProjects,
      healthyProjects: Math.max(0, total - overdueProjects),
      categoryCounts,
      analyzedProjectCount,
      grossProfitRate,
      grossProfitAmount,
      analysisWarnings: [...warningSet],
      analysisWarningProjectCount,
    };

    console.log(`✅ 项目总览KPI: 总数=${total}, 进行中=${inProgress}, 已结项=${completed}, 暂停=${paused}, 规划中=${planning}, 合同总金额=${totalContractAmount}, 平均进度=${avgProgress}%, 分析项目=${analyzedProjectCount}, 毛利润率=${grossProfitRate ?? '-'}%`);

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取项目总览KPI失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：各项目进度（用于大屏条形图）
// ============================================================
app.get('/api/stats/projects-progress', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    console.log(`📋 GET /api/stats/projects-progress - limit=${limit}`);

    const { data: projects, error } = await supabase
      .from('projects')
      .select('项目名称, 当前进度')
      .neq('项目状态', '已删除')
      .order('当前进度', { ascending: false })
      .limit(limit);

    if (error) throw error;

    const result = (projects || []).map(project => ({
      projectName: project['项目名称'] || '未知项目',
      progress: parseFloat(project['当前进度']) || 0,
    }));

    console.log(`✅ 各项目进度: 返回 ${result.length} 条记录`);

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取各项目进度失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：各服务类别分布（用于大屏饼图）
// ============================================================
app.get('/api/stats/projects-category', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/stats/projects-category - 查询服务类别分布');

    const { data: projects, error } = await supabase
      .from('projects')
      .select('服务类别')
      .neq('项目状态', '已删除');

    if (error) throw error;

    const categoryMap = {};
    (projects || []).forEach(project => {
      const cat = cleanField(project['服务类别']) || '未分类';
      categoryMap[cat] = (categoryMap[cat] || 0) + 1;
    });

    const result = Object.entries(categoryMap).map(([name, value]) => ({ name, value }));

    console.log(`✅ 服务类别分布: ${result.length} 个类别, 详情: ${JSON.stringify(result)}`);

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取服务类别分布失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：人员负荷率
// ============================================================
app.get('/api/stats/workload', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/stats/workload - 计算人员负荷率');

    // 查询进行中项目数
    const { count: projectCount, error: projectError } = await supabase
      .from('projects')
      .select('*', { count: 'exact', head: true })
      .eq('项目状态', '进行中');

    if (projectError) throw projectError;

    // 查询进行中任务数（状态为"进行中"或"未开始"）
    const { count: taskCount, error: taskError } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .in('状态', ['进行中', '未开始']);

    if (taskError) throw taskError;

    // 读取业务部门人数配置
    let businessPersonnel = 15; // 降级默认值
    const { data: configData, error: configError } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'business_personnel_count')
      .maybeSingle();

    if (!configError && configData && configData.value) {
      const count = typeof configData.value === 'object'
        ? (configData.value.count || configData.value.businessPersonnel || 15)
        : (parseInt(configData.value) || 15);
      businessPersonnel = count;
    }

    const weightedLoad = (projectCount || 0) * 1.0 + (taskCount || 0) * 0.1;
    const loadRate = businessPersonnel > 0
      ? Math.round((weightedLoad / businessPersonnel) * 100)
      : 0;

    // v20.10.1：人员维度负荷预警
    // 口径：单人在办任务基准产能 10 项 = 100%，超过 90% 进入移动端效能预警
    let members = [];
    try {
      const { data: taskOwners, error: ownerError } = await supabase
        .from('tasks')
        .select('责任人')
        .in('状态', ['进行中', '未开始'])
        .not('责任人', 'is', null)
        .limit(5000);

      if (ownerError) {
        console.warn('⚠️ 查询人员任务负荷失败:', ownerError.message);
      } else {
        const counts = new Map();
        for (const row of taskOwners || []) {
          const name = String(row['责任人'] || '').trim();
          if (!name) continue;
          counts.set(name, (counts.get(name) || 0) + 1);
        }

        const PERSON_TASK_CAPACITY = 10;
        members = [...counts.entries()]
          .map(([name, count]) => ({
            name,
            taskCount: count,
            loadRate: Math.min(
              999,
              Math.round((count / PERSON_TASK_CAPACITY) * 100),
            ),
          }))
          .sort((a, b) => b.loadRate - a.loadRate)
          .slice(0, 20);
      }
    } catch (memberError) {
      console.warn('⚠️ 计算人员维度负荷异常:', memberError.message);
    }

    console.log(`✅ 人员负荷率: ${loadRate}%, 项目数: ${projectCount || 0}, 任务数: ${taskCount || 0}, 业务人数: ${businessPersonnel}, 超90%人数=${members.filter(m => m.loadRate > 90).length}`);

    res.json({
      success: true,
      data: {
        loadRate,
        projectCount: projectCount || 0,
        taskCount: taskCount || 0,
        businessPersonnel,
        weightedLoad,
        members,
      },
    });
  } catch (err) {
    console.error('❌ 获取人员负荷率失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 统计接口：经营总看板
// ============================================================
app.get('/api/stats/overview', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const currentYear = new Date().getFullYear();
    const year = parseInt(req.query.year) || currentYear;
    const businessType = req.query.businessType || '';

    console.log(`📋 GET /api/stats/overview - 年份: ${year}, 业务类型: ${businessType || '全部'}`);

    // ============================================================
    // 1. 查询所有未删除项目
    // ============================================================
    let projectQuery = supabase
      .from('projects')
      .select('*')
      .neq(FIELD_MAP_TO_DB.projectStatus, '已删除');

    if (businessType) {
      projectQuery = projectQuery.eq(FIELD_MAP_TO_DB.businessType, businessType);
    }

    const { data: projects, error: projectError } = await projectQuery;
    if (projectError) throw projectError;

    const allProjects = projects || [];
    const totalProjects = allProjects.length;

    // 年份筛选辅助：签订日期在指定年份内
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    const isInYear = (p) => {
      const signedDate = parseDate(p[FIELD_MAP_TO_DB.signedDate]);
      if (!signedDate) return true;
      return signedDate >= yearStart && signedDate <= yearEnd;
    };

    // KPI 和图表数据：年份筛选后的项目列表
    const filteredProjects = allProjects.filter(isInYear);

    // ============================================================
    // 2. 查询月报数据（report_type = 'monthly'）
    // ============================================================
    const { data: monthlyReports, error: reportError } = await supabase
      .from('weekly_reports')
      .select('project_id, cumulative_completed_value, cumulative_direct_cost, report_date')
      .eq('report_type', 'monthly')
      .order('report_date', { ascending: false });

    if (reportError) throw reportError;

    // 每个 project_id 只保留最新一条（已按 report_date 降序排列）
    const latestMonthlyMap = {};
    for (const report of (monthlyReports || [])) {
      if (!latestMonthlyMap[report.project_id]) {
        latestMonthlyMap[report.project_id] = report;
      }
    }

    // ============================================================
    // 3. 查询 contract_payments 已付金额
    // ============================================================
    const { data: payments, error: paymentError } = await supabase
      .from('contract_payments')
      .select('已付金额');

    if (paymentError) throw paymentError;

    const paidAmount = (payments || []).reduce((sum, p) => {
      const amount = parseFloat(p['已付金额']);
      return sum + (isNaN(amount) ? 0 : amount);
    }, 0);

    // ============================================================
    // 4. 计算 KPI 指标
    // ============================================================
    let contractAmount = 0;
    let targetCost = 0;
    let receivedAmount = 0;
    let completedValue = 0;
    let expenseContractAmount = 0;

    for (const project of filteredProjects) {
      const ca = parseFloat(project[FIELD_MAP_TO_DB.contractAmount]) || 0;
      const tc = parseFloat(project[FIELD_MAP_TO_DB.targetCost]) || 0;
      const ra = parseFloat(project[FIELD_MAP_TO_DB.receivedAmount]) || 0;

      contractAmount += ca;
      targetCost += tc;
      receivedAmount += ra;

      // 累计完成产值：从月报取
      const monthlyReport = latestMonthlyMap[project.id];
      if (monthlyReport) {
        const cv = parseFloat(monthlyReport.cumulative_completed_value) || 0;
        completedValue += cv;
      }

      // 支出类项目：业务类型 IN ('招标代理', '采购') 或 支出类型 IS NOT NULL
      const bt = project[FIELD_MAP_TO_DB.businessType] || '';
      const et = project[FIELD_MAP_TO_DB.expenseType] || '';
      if (bt === '招标代理' || bt === '采购' || (et && et.trim() !== '')) {
        expenseContractAmount += ca;
      }
    }

    const paymentRate = contractAmount > 0
      ? Math.round((receivedAmount / contractAmount) * 10000) / 100
      : 0;
    const expensePaymentRate = expenseContractAmount > 0
      ? Math.round((paidAmount / expenseContractAmount) * 10000) / 100
      : 0;

    // ============================================================
    // 5. 成本对比分析（按项目，Top 10）
    // ============================================================
    const costComparison = filteredProjects
      .map(project => {
        const projectName = project[FIELD_MAP_TO_DB.projectName] || '未知项目';
        const tc = parseFloat(project[FIELD_MAP_TO_DB.targetCost]) || 0;
        const monthlyReport = latestMonthlyMap[project.id];
        // actualCost：取月报累计直接成本（projects 表无实际成本列；无月报时为 0）
        const actualCost = monthlyReport
          ? (parseFloat(monthlyReport.cumulative_direct_cost) || 0)
          : 0;
        const costProgress = tc > 0
          ? Math.round((actualCost / tc) * 10000) / 100
          : 0;
        return { projectName, actualCost, targetCost: tc, costProgress };
      })
      .sort((a, b) => b.actualCost - a.actualCost)
      .slice(0, 10);

    // ============================================================
    // 6. 支出分类分析（按 支出类型 分组）
    // ============================================================
    const expenseCategoryMap = {};
    for (const project of filteredProjects) {
      const et = (project[FIELD_MAP_TO_DB.expenseType] || '').trim();
      const category = et || '未分类';
      if (!expenseCategoryMap[category]) {
        expenseCategoryMap[category] = { actualCost: 0, targetCost: 0 };
      }
      const tc = parseFloat(project[FIELD_MAP_TO_DB.targetCost]) || 0;
      const monthlyReport = latestMonthlyMap[project.id];
      // actualCost：取月报累计直接成本（projects 表无实际成本列；无月报时为 0）
      const actualCost = monthlyReport
        ? (parseFloat(monthlyReport.cumulative_direct_cost) || 0)
        : 0;
      expenseCategoryMap[category].targetCost += tc;
      expenseCategoryMap[category].actualCost += actualCost;
    }

    const expenseCategory = Object.entries(expenseCategoryMap)
      .map(([category, data]) => ({
        category,
        actualCost: data.actualCost,
        targetCost: data.targetCost,
        costProgress: data.targetCost > 0
          ? Math.round((data.actualCost / data.targetCost) * 10000) / 100
          : 0,
      }))
      .sort((a, b) => b.actualCost - a.actualCost);

    // ============================================================
    // 7. 年度指标（签订日期在当年）
    // ============================================================
    let yearlyNewContract = 0;
    let yearlyNewExpenseContract = 0;
    let yearlyNewCost = 0;

    for (const project of allProjects) {
      const signedDate = parseDate(project[FIELD_MAP_TO_DB.signedDate]);
      if (signedDate && signedDate >= yearStart && signedDate <= yearEnd) {
        const ca = parseFloat(project[FIELD_MAP_TO_DB.contractAmount]) || 0;
        const tc = parseFloat(project[FIELD_MAP_TO_DB.targetCost]) || 0;
        yearlyNewContract += ca;
        yearlyNewCost += tc;

        const bt = project[FIELD_MAP_TO_DB.businessType] || '';
        const et = project[FIELD_MAP_TO_DB.expenseType] || '';
        if (bt === '招标代理' || bt === '采购' || (et && et.trim() !== '')) {
          yearlyNewExpenseContract += ca;
        }
      }
    }

    // ============================================================
    // 8. 返回结果
    // ============================================================
    console.log(`✅ 经营总看板数据返回成功: ${totalProjects} 个项目`);

    res.json({
      success: true,
      data: {
        kpi: {
          contractAmount,
          targetCost,
          receivedAmount,
          paymentRate,
          completedValue,
          expenseContractAmount,
          paidAmount,
          expensePaymentRate,
        },
        costComparison,
        expenseCategory,
        yearlyNewContract,
        yearlyNewExpenseContract,
        yearlyNewCost,
        totalProjects,
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error(`❌ 获取经营总看板数据失败: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 周报接口：提交周报
// ============================================================
app.post('/api/projects/:id/weekly-report', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    const { reportDate, currentProgress, weeklySummary } = req.body;

    console.log(`📋 POST /api/projects/${id}/weekly-report - reportDate=${reportDate}, currentProgress=${currentProgress}`);

    // 必填字段校验
    const missingFields = [];
    if (!reportDate) missingFields.push('reportDate');
    if (currentProgress === undefined || currentProgress === null) missingFields.push('currentProgress');
    if (!weeklySummary) missingFields.push('weeklySummary');

    if (missingFields.length > 0) {
      console.warn(`⚠️ 缺少必填字段: ${missingFields.join(', ')}`);
      return res.status(400).json({
        success: false,
        error: `缺少必填字段: ${missingFields.join(', ')}`,
      });
    }

    // 验证项目是否存在且未删除
    const { data: project, error: findError } = await supabase
      .from('projects')
      .select('*')
      .eq('id', id)
      .single();

    if (findError) {
      if (findError.code === 'PGRST116') {
        console.warn(`⚠️ 项目不存在: id=${id}`);
        return res.status(404).json({ success: false, error: '项目不存在' });
      }
      throw findError;
    }

    if (project['项目状态'] === '已删除') {
      console.warn(`⚠️ 项目已删除，无法提交周报: ${project[FIELD_MAP_TO_DB.projectName] || id}`);
      return res.status(400).json({ success: false, error: '项目已删除，无法提交周报' });
    }

    const projectName = project[FIELD_MAP_TO_DB.projectName] || '未知项目';
    console.log(`✅ 项目验证通过: ${projectName} (id=${id})`);

    // v20.12.2：支持多级审批链；approverId 继续作为单级兼容字段
    const { nodes: approvalChain, error: approverError } =
      await resolveApprovalChain(req.body.approvalChain, req.body.approverId);
    if (approverError) {
      return res.status(400).json({ success: false, error: approverError });
    }

    const normalizedReportDate = String(reportDate).slice(0, 10);
    // v20.12.3：rejected 允许重新提交，pending/approved/returned 阻断
    const conflictMessage = await findReportDateConflict(
      id,
      normalizedReportDate,
    );
    if (conflictMessage) {
      return res.status(409).json({ success: false, error: conflictMessage });
    }

    const weeklyReportRecord = {
      project_id: id,
      report_date: normalizedReportDate,
      report_type: req.body.reportType || 'weekly',
      created_by: req.user?.name || req.body.createdBy || '',
      current_progress: currentProgress,
      weekly_summary: weeklySummary,
      issues_encountered: req.body.issuesEncountered || null,
      next_week_plan: req.body.nextWeekPlan || null,
      risk_self_assessment: req.body.riskSelfAssessment || null,
      approval_status: 'pending',
      approver_id: String(approvalChain[0].id),
      approval_chain: approvalChain,
      reject_reason: null,
      approved_at: null,
    };

    const { data: inserted, error: insertError, approvalChainPersisted } =
      await insertWeeklyReport(weeklyReportRecord);

    if (insertError) {
      console.error('❌ 插入周报失败:', insertError);
      return res.status(500).json({ success: false, error: insertError.message });
    }

    // 待审批：绝不更新项目进度 / 最近周报日期 / 分析快照
    console.log(
      `📥 周报已提交待审批: project=${projectName}, reportDate=${normalizedReportDate}, ` +
      `chain=${approvalChain.map((node) => node.name || node.id).join(' → ')}`,
    );

    broadcastWeeklyReportEvent({
      type: 'weekly_report_submitted',
      reportId: inserted.id,
      projectId: Number(id),
      projectName,
      actor: weeklyReportRecord.created_by || req.user?.name || '',
      approvalStatus: 'pending',
      message: `${weeklyReportRecord.created_by || req.user?.name || '员工'} 提交了一份待审批周报`,
    });

    return res.status(201).json({
      success: true,
      data: mapWeeklyReportFromDb(inserted),
      approvalStatus: 'pending',
      approvalChainPersisted,
      message:
        approvalChain.length > 1
          ? `周报已提交，等待第 1 级审批人${approvalChain[0].name || ''}处理`
          : '周报已提交，等待审批人处理',
    });
  } catch (err) {
    console.error('❌ 提交周报异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 周报接口：获取项目周报历史
// ============================================================
app.get('/api/projects/:id/weekly-reports', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 GET /api/projects/${id}/weekly-reports (优先新表 + 旧表补历史)`);

    const [newRes, legacyRes] = await Promise.all([
      supabase
        .from('weekly_reports')
        .select('*')
        .eq('project_id', id)
        .order('report_date', { ascending: false }),
      supabase
        .from('project_weekly_reports')
        .select('*')
        .eq('project_id', id)
        .order('report_date', { ascending: false }),
    ]);

    // 任一张表可读就返回；两张都失败才报错
    if (newRes.error && legacyRes.error) throw newRes.error;
    if (newRes.error) console.warn('⚠️ 读取新周报表失败，仅返回旧表:', newRes.error.message);
    if (legacyRes.error) console.warn('⚠️ 读取旧周报表失败，仅返回新表:', legacyRes.error.message);

    // 同一日期、同一报告类型：新表优先；旧表只补新表没有的历史记录
    const mergedMap = new Map();
    const makeKey = (report) =>
      `${String(report.reportDate || '').slice(0, 10)}|${report.reportType || 'weekly'}`;

    for (const record of (newRes.data || [])) {
      const mapped = mapWeeklyReportFromDb(record);
      mergedMap.set(makeKey(mapped), { ...mapped, dataSource: 'weekly_reports' });
    }

    for (const record of (legacyRes.data || [])) {
      const mapped = mapWeeklyReportDbToResponse(record);
      const key = makeKey(mapped);
      if (!mergedMap.has(key)) {
        mergedMap.set(key, { ...mapped, dataSource: 'project_weekly_reports' });
      }
    }

    const result = Array.from(mergedMap.values()).sort((a, b) => {
      const dateDiff = String(b.reportDate || '').localeCompare(String(a.reportDate || ''));
      if (dateDiff !== 0) return dateDiff;
      const sourceDiff =
        (b.dataSource === 'weekly_reports' ? 1 : 0) -
        (a.dataSource === 'weekly_reports' ? 1 : 0);
      return sourceDiff || ((b.id || 0) - (a.id || 0));
    });

    console.log(
      `✅ 周报历史(合并): project=${id}, 新表 ${newRes.data?.length || 0} 条, ` +
      `旧表 ${legacyRes.data?.length || 0} 条, 合并后 ${result.length} 条`
    );

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取周报历史失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 周报接口：获取最新一条周报
// ============================================================
app.get('/api/projects/:id/weekly-report/latest', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 GET /api/projects/${id}/weekly-report/latest`);

    const { data, error } = await supabase
      .from('project_weekly_reports')
      .select('*')
      .eq('project_id', id)
      .order('report_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;

    const result = data ? mapWeeklyReportDbToResponse(data) : null;

    console.log(`✅ 最新周报: project=${id}, ${result ? `reportDate=${result.reportDate}` : '无记录'}`);

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ 获取最新周报失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// AI 接口：手动触发单个项目 AI 分析
// ============================================================
app.post('/api/ai/project-analysis/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 POST /api/ai/project-analysis/${id}`);

    const result = await triggerProjectAIAnalysis(id);

    if (result.skipped) {
      return res.status(409).json({
        success: false,
        skipped: true,
        reason: result.reason || 'in-flight',
        error: '该项目 AI 分析正在进行中，请稍后重试',
      });
    }

    if (!result.success) {
      // v20.27.0：按失败类型分类返回错误码（项目不存在 404 / AI 调用失败 502 / 其他 500）
      const status = result.code === 'PROJECT_NOT_FOUND'
        ? 404
        : result.code === 'AI_ANALYSIS_FAILED'
          ? 502
          : 500;
      return res.status(status).json({
        success: false,
        ...(result.code ? { code: result.code } : {}),
        error: result.error,
      });
    }

    console.log(`✅ 项目 AI 分析完成: projectId=${id}, riskLevel=${result.data.riskLevel}`);
    res.json({ success: true, data: result.data });
  } catch (err) {
    console.error('❌ 手动触发项目 AI 分析异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// v20.27.0：手动触发项目巡检 / 查询最近一次巡检结果
// ============================================================
app.post('/api/inspection/run', authMiddleware, requireNonGuest, (req, res) => {
  try {
    const rawScope = req.body?.scope;
    const scope = rawScope === undefined || rawScope === null || rawScope === ''
      ? 'projects'
      : rawScope;

    if (scope !== 'projects' && scope !== 'full') {
      return res.status(400).json({
        success: false,
        error: "scope 仅支持 'projects' 或 'full'",
      });
    }

    if (isDailyWorkflowRunning || isInspectionRunning) {
      return res.status(409).json({
        success: false,
        error: '已有巡检或每日工作流正在运行，请稍后重试',
      });
    }

    const runAt = new Date().toISOString();
    const runner = scope === 'full'
      ? runDailyRiskWorkflow({ source: 'manual' })
      : runProjectsOnlyInspection({ source: 'manual' });

    Promise.resolve(runner).catch((err) => {
      console.error('❌ [Inspection] 手动触发后台执行异常:', err);
    });

    console.log(`⏰ 手动触发巡检：scope=${scope}, runAt=${runAt}`);
    return res.json({ success: true, runAt, scope });
  } catch (err) {
    console.error('❌ [Inspection] 手动触发异常:', err);
    return res.status(500).json({ success: false, error: err.message || '触发巡检失败' });
  }
});

app.get('/api/inspection/last', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const value = await readInspectionLastRun();
    res.json({ success: true, data: value || null });
  } catch (err) {
    console.error('❌ 获取最近巡检结果失败:', err);
    res.status(500).json({ success: false, error: err.message || '获取巡检结果失败' });
  }
});

// ============================================================
// AI 接口：整体项目经营分析
// ============================================================
app.post('/api/ai/projects-overview', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 POST /api/ai/projects-overview - 开始整体项目经营分析');

    // 查询所有未删除的项目
    const { data: projects, error } = await supabase
      .from('projects')
      .select('*')
      .neq('项目状态', '已删除');

    if (error) throw error;

    const list = projects || [];
    const total = list.length;

    if (total === 0) {
      return res.json({
        success: true,
        data: {
          stats: {
            total: 0,
            inProgress: 0,
            completed: 0,
            paused: 0,
            planning: 0,
            totalContractAmount: 0,
            avgProgress: 0,
            categoryCounts: {},
            overdueProjects: 0
          },
          aiAnalysis: {
            summary: '暂无项目数据',
            keyFindings: [],
            suggestions: []
          }
        }
      });
    }

    // 计算统计指标
    let inProgress = 0;
    let completed = 0;
    let paused = 0;
    let planning = 0;
    let totalContractAmount = 0;
    let totalReceivedAmount = 0;
    let progressSum = 0;
    let progressCount = 0;
    let overdueProjects = 0;
    const categoryCounts = {};
    const today = new Date().toISOString().split('T')[0];

    list.forEach(project => {
      const status = project[FIELD_MAP_TO_DB.projectStatus] || '';
      if (status === '进行中') inProgress++;
      else if (status === '已结项') completed++;
      else if (status === '暂停') paused++;
      else if (status === '规划中') planning++;

      // 合同金额
      const amount = parseFloat(project[FIELD_MAP_TO_DB.contractAmount]);
      if (!isNaN(amount)) totalContractAmount += amount;

      // 已收款
      const received = parseFloat(project[FIELD_MAP_TO_DB.receivedAmount]);
      if (!isNaN(received)) totalReceivedAmount += received;

      // 进度
      const progress = parseFloat(project[FIELD_MAP_TO_DB.currentProgress]);
      if (!isNaN(progress)) {
        progressSum += progress;
        progressCount++;
      }

      // 服务类别分布
      const cat = cleanField(project[FIELD_MAP_TO_DB.serviceCategory]) || '未分类';
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;

      // 超期项目：计划结束日期 < 今天 且 状态不是已结项
      const plannedEndRaw = project[FIELD_MAP_TO_DB.plannedEndDate];
      const plannedEndDate = parseDate(plannedEndRaw);
      if (plannedEndDate && plannedEndDate < today && status !== '已结项') {
        overdueProjects++;
      }
    });

    const avgProgress = progressCount > 0
      ? Math.round((progressSum / progressCount) * 10) / 10
      : 0;

    const paymentRate = totalContractAmount > 0
      ? Math.round((totalReceivedAmount / totalContractAmount) * 100)
      : 0;

    const stats = {
      total,
      inProgress,
      completed,
      paused,
      planning,
      totalContractAmount,
      avgProgress,
      categoryCounts,
      overdueProjects,
      paymentRate
    };

    console.log(`📊 整体统计: 总数=${total}, 进行中=${inProgress}, 已结项=${completed}, 暂停=${paused}, 规划中=${planning}, 合同总金额=${totalContractAmount}, 回款率=${paymentRate}%, 平均进度=${avgProgress}%, 超期=${overdueProjects}`);

    // 构造 Prompt
    const prompt = `你是一位项目经营管理专家。请根据以下公司整体项目数据，分析经营状况：

项目总数：${total}
进行中：${inProgress}，已结项：${completed}，暂停：${paused}，规划中：${planning}
合同总金额：${totalContractAmount} 元
平均进度：${avgProgress}%
回款率：${paymentRate}%
服务类别分布：${JSON.stringify(categoryCounts)}
超期项目数：${overdueProjects}

请返回以下 JSON 格式的分析结果：
{
  "summary": "整体经营状况总结（一句话）",
  "keyFindings": ["发现1", "发现2", "发现3"],
  "suggestions": ["建议1", "建议2", "建议3"]
}
请务必只返回纯 JSON，不要包含其他解释文字。`;

    // 调用 AI
    let aiAnalysis;
    try {
      aiAnalysis = await callAI(prompt);
      console.log(`✅ 整体经营分析完成: summary=${aiAnalysis.summary?.slice(0, 50)}...`);
    } catch (aiErr) {
      console.error('❌ 整体经营 AI 分析失败:', aiErr.message);
      aiAnalysis = {
        summary: 'AI 分析暂时不可用，请稍后重试',
        keyFindings: [],
        suggestions: []
      };
    }

    res.json({ success: true, data: { stats, aiAnalysis } });
  } catch (err) {
    console.error('❌ 整体项目经营分析异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// AI 接口：人员负荷率分析
// ============================================================
app.post('/api/ai/workload-analysis', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { loadRate, projectCount, taskCount, businessPersonnel } = req.body;
    console.log(`📋 POST /api/ai/workload-analysis - 人员负荷率AI分析, loadRate=${loadRate}%, projectCount=${projectCount}, taskCount=${taskCount}, businessPersonnel=${businessPersonnel}`);

    // 查询项目风险分布
    const { data: projects, error: projectError } = await supabase
      .from('projects')
      .select('ai_analysis_result')
      .neq('项目状态', '已删除');

    if (projectError) throw projectError;

    let highRiskProjects = 0;
    let mediumRiskProjects = 0;
    let lowRiskProjects = 0;

    (projects || []).forEach(p => {
      const ai = p.ai_analysis_result;
      if (ai && typeof ai === 'object') {
        const level = ai.riskLevel || '';
        if (level === '高风险' || level === '极高风险') highRiskProjects++;
        else if (level === '中风险') mediumRiskProjects++;
        else if (level === '低风险') lowRiskProjects++;
      }
    });

    console.log(`📊 项目风险分布: 高风险=${highRiskProjects}, 中风险=${mediumRiskProjects}, 低风险=${lowRiskProjects}`);

    // 查询任务状态分布
    const { data: tasks, error: taskError } = await supabase
      .from('tasks')
      .select('状态');

    if (taskError) throw taskError;

    let inProgressTasks = 0;
    let completedTasks = 0;
    let notStartedTasks = 0;

    (tasks || []).forEach(t => {
      const status = t['状态'] || '';
      if (status === '进行中') inProgressTasks++;
      else if (status === '已完成' || status === '完成') completedTasks++;
      else if (status === '未开始') notStartedTasks++;
    });

    console.log(`📊 任务状态分布: 进行中=${inProgressTasks}, 已完成=${completedTasks}, 未开始=${notStartedTasks}`);

    // 构造 Prompt
    const prompt = `你是一位人力资源与项目管理专家。请根据以下公司人员负荷数据，分析当前的人力资源配置状况，并以 JSON 格式返回结果。

数据：
- 人员负荷率：${loadRate || 0}%
- 进行中项目数：${projectCount || 0}
- 进行中任务数：${taskCount || 0}
- 业务部门人数：${businessPersonnel || 0}
- 项目风险分布：高风险 ${highRiskProjects} 个，中风险 ${mediumRiskProjects} 个，低风险 ${lowRiskProjects} 个
- 任务状态分布：进行中 ${inProgressTasks} 个，已完成 ${completedTasks} 个，未开始 ${notStartedTasks} 个

请返回以下 JSON 格式的分析结果：
{
  "summary": "整体人员负荷状况总结（一句话）",
  "findings": ["发现1", "发现2", "发现3"],
  "suggestions": ["建议1", "建议2", "建议3"]
}
请务必只返回纯 JSON，不要包含其他解释文字。`;

    // 调用 AI
    let aiAnalysis;
    try {
      aiAnalysis = await callAI(prompt);
      console.log(`✅ 人员负荷率AI分析完成: ${aiAnalysis.summary?.slice(0, 50)}...`);
    } catch (aiErr) {
      console.error('❌ 人员负荷率AI分析失败:', aiErr.message);
      aiAnalysis = {
        summary: 'AI 分析暂时不可用，请稍后重试',
        findings: [],
        suggestions: []
      };
    }

    res.json({ success: true, data: aiAnalysis });
  } catch (err) {
    console.error('❌ 人员负荷率AI分析异常:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// AI 接口：高风险项目综合诊断
// ============================================================
app.post('/api/ai/high-risk-analysis', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { projects } = req.body;
    console.log(`📋 POST /api/ai/high-risk-analysis - 高风险项目综合诊断, 项目数=${(projects || []).length}`);

    if (!projects || !Array.isArray(projects) || projects.length === 0) {
      console.warn('⚠️ 请求中无高风险项目数据');
      return res.status(400).json({ success: false, error: '缺少高风险项目数据' });
    }

    // 构建项目详情列表
    const projectDetails = projects.map((p, i) => {
      const alerts = (p.riskAlerts && Array.isArray(p.riskAlerts))
        ? p.riskAlerts.join('、')
        : '无';
      return `${i + 1}. ${p.name || '未知项目'}
   - 合同编号：${p.contractNumber || '无'}
   - 风险等级：${p.riskLevel || '未知'}
   - AI分析摘要：${p.analysisSummary || '无'}
   - 风险预警：${alerts}`;
    }).join('\n\n');

    // 构造 Prompt
    const prompt = `你是一位项目风险管理专家。请对以下所有高风险项目进行综合诊断分析，以 JSON 格式返回结果。

高风险项目列表：
${projectDetails}

请分析：
1. 这些高风险项目的共性问题是什么
2. 整体风险趋势
3. 按优先级给出处理建议

请返回以下 JSON 格式：
{
  "summary": "综合诊断总结（概述整体情况）",
  "keyFindings": ["关键发现1", "关键发现2", "关键发现3"],
  "suggestions": ["优先处理建议1", "建议2", "建议3"]
}
请务必只返回纯 JSON，不要包含其他解释文字。`;

    // 调用 AI
    let aiAnalysis;
    try {
      aiAnalysis = await callAI(prompt);
      console.log(`✅ 高风险项目综合诊断完成: ${aiAnalysis.summary?.slice(0, 50)}...`);
    } catch (aiErr) {
      console.error('❌ 高风险项目综合诊断 AI 调用失败:', aiErr.message);
      aiAnalysis = {
        summary: 'AI 分析暂时不可用，请稍后重试',
        keyFindings: [],
        suggestions: []
      };
    }

    res.json({ success: true, data: aiAnalysis });
  } catch (err) {
    console.error('❌ 高风险项目综合诊断失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 钉钉通讯录成员列表接口
// ============================================================

// GET /api/dingtalk/contacts - 获取钉钉组织通讯录成员列表
app.get('/api/dingtalk/contacts', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/dingtalk/contacts - 获取钉钉通讯录成员列表');

    const accessToken = await getDingTalkAccessToken();
    if (!accessToken) {
      console.error('❌ 获取通讯录失败: 无法获取钉钉 Access Token');
      return res.status(500).json({ success: false, error: '钉钉认证失败，请稍后重试' });
    }

    // 部门 ID → 部门名称（v20.31.10：供会议邀请人列表展示部门）
    const deptNameMap = new Map();
    // 根部门名称
    try {
      const rootResp = await axios.post(
        'https://oapi.dingtalk.com/topapi/v2/department/get',
        { dept_id: 1 },
        { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
      );
      if (rootResp.data.errcode === 0 && rootResp.data.result?.name) {
        deptNameMap.set(1, rootResp.data.result.name);
      }
    } catch (rootErr) {
      console.warn(`⚠️ 获取根部门信息失败: ${rootErr.message}`);
    }
    if (!deptNameMap.has(1)) deptNameMap.set(1, '森宇集团');

    // 递归获取所有子部门 ID（包含所有层级）
    async function getAllDepartmentIds(accessToken, parentDeptId) {
      const allDeptIds = [];
      try {
        const deptResp = await axios.post(
          'https://oapi.dingtalk.com/topapi/v2/department/listsub',
          { dept_id: parentDeptId },
          { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
        );
        if (deptResp.data.errcode === 0 && deptResp.data.result) {
          const childDepts = deptResp.data.result;
          for (const dept of childDepts) {
            allDeptIds.push(dept.dept_id);
            if (dept.name) deptNameMap.set(dept.dept_id, dept.name);
            // 递归获取子部门的子部门
            const nestedIds = await getAllDepartmentIds(accessToken, dept.dept_id);
            allDeptIds.push(...nestedIds);
          }
        }
      } catch (err) {
        console.warn(`⚠️ 获取部门 ${parentDeptId} 子部门失败: ${err.message}`);
      }
      return allDeptIds;
    }

    // 获取根部门下所有层级的子部门 ID
    let departmentIds = [];
    try {
      departmentIds = await getAllDepartmentIds(accessToken, 1);
      console.log(`✅ 获取部门列表成功: ${departmentIds.length} 个部门（含所有层级）`);
    } catch (deptErr) {
      console.warn(`⚠️ 获取部门列表异常: ${deptErr.message}，尝试使用根部门`);
      departmentIds = [1]; // 降级：使用根部门
    }

    // 遍历所有部门获取成员，去重
    const memberMap = new Map();
    for (const deptId of departmentIds) {
      try {
        let cursor = 0;
        let hasMore = true;
        while (hasMore) {
          const userResp = await axios.post(
            'https://oapi.dingtalk.com/topapi/v2/user/list',
            { dept_id: deptId, cursor, size: 100 },
            { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
          );
          console.log(`📋 部门 ${deptId} 成员列表响应:`, JSON.stringify(userResp.data, null, 2));
          if (userResp.data.errcode === 0 && userResp.data.result) {
            const userList = userResp.data.result.list || [];
            for (const user of userList) {
              const userId = user.userid;
              if (!memberMap.has(userId)) {
                memberMap.set(userId, {
                  userId: userId,
                  name: user.name || userId,
                  unionId: user.unionid || user.union_id || '',
                  department: deptNameMap.get(deptId) || '',
                });
                // 更新姓名缓存
                if (user.name && !userNameCache.has(userId)) {
                  userNameCache.set(userId, user.name);
                }
              } else {
                // 跨部门成员：补齐缺失的部门名称（保持首次命中的部门）
                const existing = memberMap.get(userId);
                if (existing && !existing.department) {
                  existing.department = deptNameMap.get(deptId) || '';
                }
              }
            }
            hasMore = userResp.data.result.has_more || false;
            cursor = userResp.data.result.next_cursor || 0;
          } else {
            console.warn(`⚠️ 获取部门 ${deptId} 成员列表失败: ${userResp.data.errmsg}`);
            hasMore = false;
          }
        }
      } catch (userErr) {
        console.warn(`⚠️ 获取部门 ${deptId} 成员列表异常: ${userErr.message}`);
      }
    }

    const contacts = Array.from(memberMap.values());
    console.log(`✅ 通讯录成员列表获取成功: ${contacts.length} 人`);

    res.json({ success: true, data: contacts });
  } catch (err) {
    console.error('❌ 获取通讯录成员列表失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 钉钉视频会议管理接口
// ============================================================

// v20.31.7：会议安全加固（归属校验 / in-flight 去重 / 最小刷新间隔 / 缓存 TTL）
const MEETING_REFRESH_MIN_INTERVAL_MS = 20000;
const MEETING_CACHE_TTL_MS = 48 * 60 * 60 * 1000;
const MEETING_CACHE_PREFIX = 'meeting_';
const meetingRefreshInFlight = new Map(); // meetingId -> Promise
const meetingRefreshAt = new Map(); // meetingId -> timestamp(ms)

function parseMeetingCacheValue(rawValue) {
  if (!rawValue) return null;
  if (typeof rawValue === 'string') {
    try {
      return JSON.parse(rawValue);
    } catch {
      return null;
    }
  }
  return rawValue;
}

function isMeetingCacheExpired(cacheValue, updatedAt) {
  const createdRaw = cacheValue?.createdAt || updatedAt;
  const createdMs = createdRaw ? Date.parse(createdRaw) : NaN;
  if (!Number.isFinite(createdMs)) return false;
  return Date.now() - createdMs > MEETING_CACHE_TTL_MS;
}

async function loadMeetingCache(meetingId) {
  const key = `${MEETING_CACHE_PREFIX}${meetingId}`;
  const { data: cacheData, error } = await supabase
    .from('system_config')
    .select('value, updated_at')
    .eq('key', key)
    .maybeSingle();
  if (error) throw error;
  if (!cacheData) return { status: 'missing', value: null };
  const value = parseMeetingCacheValue(cacheData.value);
  if (!value) return { status: 'missing', value: null };
  if (isMeetingCacheExpired(value, cacheData.updated_at)) {
    // 惰性清理过期缓存（定时清理任务之外的兜底）
    try {
      await supabase.from('system_config').delete().eq('key', key);
    } catch (err) {
      console.warn(`⚠️ 删除过期会议缓存失败: meetingId=${meetingId}, ${err.message}`);
    }
    meetingRefreshAt.delete(meetingId);
    return { status: 'expired', value: null };
  }
  return { status: 'ok', value };
}

async function refreshMeetingCache(meetingId, cachedInfo) {
  const accessToken = await getDingTalkAccessToken();
  if (!accessToken) {
    console.warn(`⚠️ 异步刷新会议状态失败: meetingId=${meetingId}, 无法获取钉钉 Access Token`);
    return;
  }
  const dingInfo = await getDingTalkMeetingInfo(accessToken, meetingId);
  // v20.31.9：使用归一化后的 status（0/2→active，1→closed），未知时不覆盖缓存旧状态
  const nextStatus = dingInfo.status || cachedInfo?.status || 'active';
  const updatedValue = {
    ...(cachedInfo || {}),
    meetingId,
    status: nextStatus,
    participantCount:
      dingInfo.participantCount !== null && dingInfo.participantCount !== undefined
        ? dingInfo.participantCount
        : (cachedInfo?.participantCount || 0),
    joinUrl: dingInfo.joinUrl || cachedInfo?.joinUrl || '',
    meetingCode: dingInfo.meetingCode || cachedInfo?.meetingCode || '',
    startTime: dingInfo.startTime || cachedInfo?.startTime || '',
    endTime: dingInfo.endTime || cachedInfo?.endTime || '',
    lastRefreshedAt: new Date().toISOString(),
  };
  if (nextStatus === 'closed' && !updatedValue.closedAt) {
    updatedValue.closedAt = dingInfo.endTime || new Date().toISOString();
  }
  const { error: cacheError } = await supabase
    .from('system_config')
    .upsert({
      key: `${MEETING_CACHE_PREFIX}${meetingId}`,
      value: updatedValue,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key' });
  if (cacheError) throw cacheError;
  console.log(
    `✅ 会议缓存已异步刷新: meetingId=${meetingId}, rawStatus=${dingInfo.rawStatus}, status=${nextStatus}, participantCount=${updatedValue.participantCount}`
  );
}

// 异步刷新钉钉最新状态：in-flight 去重 + 最小刷新间隔（不阻塞响应）
function scheduleMeetingCacheRefresh(meetingId, cachedInfo) {
  if (!meetingId) return false;
  if (meetingRefreshInFlight.has(meetingId)) {
    console.log(`📋 会议状态刷新进行中，复用 in-flight 请求: meetingId=${meetingId}`);
    return false;
  }
  const now = Date.now();
  const lastInMemory = meetingRefreshAt.get(meetingId) || 0;
  const lastPersistedRaw = cachedInfo?.lastRefreshedAt ? Date.parse(cachedInfo.lastRefreshedAt) : 0;
  const lastPersisted = Number.isFinite(lastPersistedRaw) ? lastPersistedRaw : 0;
  const lastRefresh = Math.max(lastInMemory, lastPersisted);
  if (now - lastRefresh < MEETING_REFRESH_MIN_INTERVAL_MS) {
    console.log(`📋 会议状态刷新节流（<${MEETING_REFRESH_MIN_INTERVAL_MS / 1000}s）: meetingId=${meetingId}`);
    return false;
  }
  meetingRefreshAt.set(meetingId, now);
  const task = refreshMeetingCache(meetingId, cachedInfo)
    .catch(err => {
      console.warn(`⚠️ 异步刷新会议状态失败: meetingId=${meetingId}, error=${err.message}`);
    })
    .finally(() => {
      meetingRefreshInFlight.delete(meetingId);
    });
  meetingRefreshInFlight.set(meetingId, task);
  return true;
}

function getMeetingRequesterIds(user) {
  return [user?.openId, user?.userId, user?.user_id]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v));
}

function isMeetingCreator(user, cacheValue) {
  const creator = cacheValue?.openId ? String(cacheValue.openId) : '';
  if (!creator) return false;
  return getMeetingRequesterIds(user).includes(creator);
}

// 会议访问权限：创建者 / 项目负责人 / super_admin
// canViewLink：仅创建者与 super_admin 可获取 joinUrl / meetingCode（项目负责人仅见状态与人数）
async function resolveMeetingAccess(user, cacheValue) {
  const isAdmin = user?.role === 'super_admin';
  const isCreator = isMeetingCreator(user, cacheValue);
  if (isAdmin || isCreator) {
    return { allowed: true, canViewLink: true, isCreator, isAdmin };
  }

  const projectId = cacheValue?.projectId;
  const userName = String(user?.name || '').trim();
  if (projectId && userName) {
    try {
      const { data: project, error } = await supabase
        .from('projects')
        .select('项目负责人, 实际项目负责人')
        .eq('id', projectId)
        .maybeSingle();
      if (!error && project) {
        const leader = String(project['项目负责人'] || '');
        const actualLeader = String(project['实际项目负责人'] || '');
        if (leader.includes(userName) || actualLeader.includes(userName)) {
          return { allowed: true, canViewLink: false, isCreator: false, isAdmin: false };
        }
      }
    } catch (err) {
      console.warn(`⚠️ 会议归属校验查询项目负责人失败: projectId=${projectId}, error=${err.message}`);
    }
  }
  return { allowed: false, canViewLink: false, isCreator: false, isAdmin: false };
}

async function cleanupExpiredMeetings() {
  try {
    const { data, error } = await supabase
      .from('system_config')
      .select('key, value, updated_at')
      .like('key', `${MEETING_CACHE_PREFIX}%`);
    if (error) throw error;
    const expiredKeys = (data || [])
      .filter((row) => isMeetingCacheExpired(parseMeetingCacheValue(row.value), row.updated_at))
      .map((row) => row.key);
    if (expiredKeys.length === 0) {
      console.log('🧹 [Meeting] 过期会议缓存清理: 0 条');
      return { deleted: 0 };
    }
    const { error: delError } = await supabase
      .from('system_config')
      .delete()
      .in('key', expiredKeys);
    if (delError) throw delError;
    expiredKeys.forEach((key) => meetingRefreshAt.delete(key.slice(MEETING_CACHE_PREFIX.length)));
    console.log(`🧹 [Meeting] 过期会议缓存清理: ${expiredKeys.length} 条`);
    return { deleted: expiredKeys.length };
  } catch (err) {
    console.error('❌ [Meeting] 清理过期会议缓存失败:', err.message);
    return { deleted: 0, error: err.message };
  }
}

// 1. 创建视频会议
app.post('/api/meeting/create', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { projectId, meetingTitle, startTime, duration, inviteeUnionIds, invitees } = req.body;
    // v20.31.10：邀请人 unionId 列表规范化（非数组按空处理，去空去重）
    const normalizedInviteeUnionIds = Array.isArray(inviteeUnionIds)
      ? Array.from(new Set(
          inviteeUnionIds
            .filter((id) => typeof id === 'string' && id.trim())
            .map((id) => id.trim())
        ))
      : [];
    // v20.31.12：邀请人姓名映射（invite 接口 inviteeList[].nick 必填）
    const inviteeNickMap = new Map();
    if (Array.isArray(invitees)) {
      for (const item of invitees) {
        if (!item || typeof item !== 'object') continue;
        const uid = typeof item.unionId === 'string' ? item.unionId.trim() : '';
        const nick = typeof item.nick === 'string' ? item.nick.trim() : '';
        if (uid && nick) inviteeNickMap.set(uid, nick);
      }
    }
    console.log(`📋 POST /api/meeting/create - 创建视频会议: projectId=${projectId}, meetingTitle="${meetingTitle}"`);
    console.log(`📋 邀请参会人员: ${normalizedInviteeUnionIds.length} 人`);

    // 校验必填字段
    if (!projectId) {
      console.warn('⚠️ 创建会议失败: 缺少 projectId');
      return res.status(400).json({ success: false, error: '缺少项目ID (projectId)' });
    }
    if (!meetingTitle) {
      console.warn('⚠️ 创建会议失败: 缺少 meetingTitle');
      return res.status(400).json({ success: false, error: '缺少会议标题 (meetingTitle)' });
    }

    // 从 JWT 中获取当前用户钉钉 openId
    const openId = req.user?.openId;
    if (!openId) {
      console.warn('⚠️ 创建会议失败: 无法获取当前用户 openId');
      return res.status(400).json({ success: false, error: '无法获取用户信息，请重新登录' });
    }
    console.log(`📋 会议创建者: openId=${openId}`);

    // 获取钉钉 Access Token
    const accessToken = await getDingTalkAccessToken();
    if (!accessToken) {
      console.error('❌ 创建会议失败: 无法获取钉钉 Access Token');
      return res.status(500).json({ success: false, error: '钉钉认证失败，请稍后重试' });
    }

    // 计算会议时间
    const meetingDuration = duration || 60; // 默认 60 分钟
    const now = new Date();
    const meetingStartTime = startTime || now.toISOString();
    const meetingEndTime = new Date(now.getTime() + meetingDuration * 60 * 1000).toISOString();

    console.log(`📋 会议参数: openId=${openId}, duration=${meetingDuration}分钟, startTime=${meetingStartTime}, endTime=${meetingEndTime}`);

    // 调用钉钉 API 创建会议
    let meetingResult;
    try {
      meetingResult = await createDingTalkMeeting(accessToken, openId, {
        meetingTitle,
        startTime: meetingStartTime,
        endTime: meetingEndTime,
        inviteUserIds: normalizedInviteeUnionIds,
      });
    } catch (dingErr) {
      const errMsg = dingErr.response?.data || dingErr.message;
      console.error(`❌ 钉钉创建会议 API 调用失败: openId=${openId}, error=${JSON.stringify(errMsg).slice(0, 500)}`);
      return res.status(502).json({ success: false, error: `钉钉会议创建失败: ${dingErr.response?.data?.message || dingErr.message}` });
    }

    const meetingId = meetingResult.conferenceId;
    const joinUrl = meetingResult.joinUrl || '';
    const meetingCode = meetingResult.meetingCode || '';

    console.log(`✅ 会议创建成功: openId=${openId}, meetingId=${meetingId}, meetingCode=${meetingCode}, 已邀请 ${normalizedInviteeUnionIds.length} 人`);

    // v20.31.12：创建会议只设置参会人列表，需补调「邀请用户入会」接口才会发送钉钉通知
    // 失败仅告警，不阻断会议创建结果返回
    if (meetingId && normalizedInviteeUnionIds.length > 0) {
      try {
        const inviteeList = normalizedInviteeUnionIds.map((id) => ({
          unionId: id,
          nick: inviteeNickMap.get(id) || id,
        }));
        await inviteDingTalkMeetingUsers(accessToken, meetingId, openId, inviteeList);
        console.log(`✅ 会议邀请通知已发送: ${normalizedInviteeUnionIds.length} 人`);
      } catch (inviteErr) {
        const inviteErrBody = inviteErr.response?.data;
        console.warn(
          `⚠️ 会议邀请通知发送失败（不影响会议创建结果）: ${inviteErr.message}` +
          (inviteErrBody ? `, 响应=${JSON.stringify(inviteErrBody)}` : '')
        );
      }
    }

    // 将会议信息缓存到 system_config 表
    const cacheValue = {
      meetingId,
      meetingCode,
      joinUrl,
      projectId,
      meetingTitle,
      openId,
      status: 'active',
      participantCount: 0,
      startTime: meetingStartTime,
      endTime: meetingEndTime,
      createdAt: new Date().toISOString(),
    };

    try {
      const { error: cacheError } = await supabase
        .from('system_config')
        .upsert({
          key: `meeting_${meetingId}`,
          value: cacheValue,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'key' });
      if (cacheError) throw cacheError;
      console.log(`✅ 会议信息已缓存: key=meeting_${meetingId}`);
    } catch (cacheErr) {
      console.warn(`⚠️ 会议信息缓存失败（不影响创建结果）: ${cacheErr.message}`);
    }

    res.json({
      success: true,
      data: {
        meetingId,
        joinUrl,
        meetingCode,
        conferenceId: meetingId,
        status: 'active',
        participantCount: 0,
      },
    });
  } catch (err) {
    console.error('❌ 创建会议失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. 查询会议状态
app.get('/api/meeting/status/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const meetingId = req.params.id;
    console.log(`📋 GET /api/meeting/status/${meetingId} - 查询会议状态`);

    let cacheState;
    try {
      cacheState = await loadMeetingCache(meetingId);
    } catch (cacheErr) {
      console.warn(`⚠️ 读取会议缓存失败: ${cacheErr.message}`);
      return res.status(500).json({ success: false, error: '读取会议缓存失败' });
    }

    if (cacheState.status !== 'ok') {
      console.log(`📋 会议缓存不存在或已过期: meetingId=${meetingId}, state=${cacheState.status}`);
      return res.status(404).json({ success: false, error: '会议不存在或已过期', code: 'MEETING_NOT_FOUND' });
    }
    const cachedInfo = cacheState.value;
    console.log(`📋 会议状态命中缓存: meetingId=${meetingId}, status=${cachedInfo.status}`);

    // v20.31.7：归属校验（创建者 / 项目负责人 / super_admin）
    const access = await resolveMeetingAccess(req.user, cachedInfo);
    if (!access.allowed) {
      console.warn(`⛔ 无权限访问会议: meetingId=${meetingId}, user=${req.user?.name || req.user?.openId || 'unknown'}`);
      return res.status(403).json({ success: false, error: '无权限访问该会议', code: 'MEETING_FORBIDDEN' });
    }

    // 异步刷新钉钉最新状态（in-flight 去重 + 最小刷新间隔，不阻塞响应）
    scheduleMeetingCacheRefresh(meetingId, cachedInfo);

    // 非创建者（项目负责人）：只返回状态与参会人数，不返回 joinUrl / meetingCode
    if (!access.canViewLink) {
      return res.json({
        success: true,
        data: {
          meetingId,
          status: cachedInfo.status || 'active',
          participantCount: cachedInfo.participantCount || 0,
        },
      });
    }

    return res.json({
      success: true,
      data: {
        meetingId,
        joinUrl: cachedInfo.joinUrl || '',
        meetingCode: cachedInfo.meetingCode || '',
        status: cachedInfo.status || 'active',
        participantCount: cachedInfo.participantCount || 0,
        startTime: cachedInfo.startTime || '',
        endTime: cachedInfo.endTime || '',
      },
    });
  } catch (err) {
    console.error('❌ 查询会议状态失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. 关闭视频会议
app.post('/api/meeting/close/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const meetingId = req.params.id;
    console.log(`📋 POST /api/meeting/close/${meetingId} - 关闭视频会议`);

    let cacheState;
    try {
      cacheState = await loadMeetingCache(meetingId);
    } catch (cacheErr) {
      console.warn(`⚠️ 读取会议缓存失败: ${cacheErr.message}`);
      return res.status(500).json({ success: false, error: '读取会议缓存失败' });
    }

    if (cacheState.status !== 'ok') {
      console.log(`📋 会议缓存不存在或已过期: meetingId=${meetingId}, state=${cacheState.status}`);
      return res.status(404).json({ success: false, error: '会议不存在或已过期', code: 'MEETING_NOT_FOUND' });
    }
    const cachedInfo = cacheState.value;

    // v20.31.7：归属校验（创建者 / 项目负责人 / super_admin）
    const access = await resolveMeetingAccess(req.user, cachedInfo);
    if (!access.allowed) {
      console.warn(`⛔ 无权限关闭会议: meetingId=${meetingId}, user=${req.user?.name || req.user?.openId || 'unknown'}`);
      return res.status(403).json({ success: false, error: '无权限访问该会议', code: 'MEETING_FORBIDDEN' });
    }

    const accessToken = await getDingTalkAccessToken();
    if (!accessToken) {
      console.error('❌ 关闭会议失败: 无法获取钉钉 Access Token');
      return res.status(500).json({ success: false, error: '钉钉认证失败，请稍后重试' });
    }

    const openId = req.user?.openId;
    if (!openId) {
      console.error('❌ 关闭会议失败: 无法获取当前用户 openId');
      return res.status(400).json({ success: false, error: '无法获取用户信息，请重新登录' });
    }

    console.log(`📋 关闭会议参数验证: meetingId=${meetingId}, accessToken=${accessToken ? accessToken.slice(0, 10) + '...' : '(空)'}, openId=${openId}`);
    try {
      await closeDingTalkMeeting(accessToken, meetingId, openId);
    } catch (dingErr) {
      console.error(`❌ 钉钉关闭会议 API 失败: ${dingErr.message}`);
      if (dingErr.response) {
        console.error(`  状态码: ${dingErr.response.status}`);
        console.error(`  响应头: ${JSON.stringify(dingErr.response.headers)}`);
        console.error(`  响应体: ${JSON.stringify(dingErr.response.data)}`);
      } else if (dingErr.request) {
        console.error(`  无响应: ${dingErr.request}`);
      }
      return res.status(502).json({ success: false, error: `钉钉会议关闭失败: ${dingErr.response?.data?.message || dingErr.message}` });
    }

    // 更新本地缓存状态为已关闭
    try {
      const updatedValue = {
        ...(cachedInfo || {}),
        meetingId,
        status: 'closed',
        closedAt: new Date().toISOString(),
      };

      const { error: cacheError } = await supabase
        .from('system_config')
        .upsert({
          key: `${MEETING_CACHE_PREFIX}${meetingId}`,
          value: updatedValue,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'key' });
      if (cacheError) throw cacheError;
      console.log(`✅ 会议缓存已更新为已关闭: meetingId=${meetingId}`);
    } catch (cacheErr) {
      console.warn(`⚠️ 更新会议缓存失败: ${cacheErr.message}`);
    }

    console.log(`✅ 会议已关闭: meetingId=${meetingId}`);
    res.json({ success: true, data: { meetingId, status: 'closed' } });
  } catch (err) {
    console.error('❌ 关闭会议失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. 钉钉事件回调（v20.31.6 已下线：原端点无鉴权/无验签/无 AES 解密，匿名可篡改 meeting_* 缓存）
// 保留带日志的 404 以利于排查；确认钉钉后台无回调订阅后可整段删除
app.post('/api/meeting/callback', (req, res) => {
  console.log('⚠️ [Meeting] /api/meeting/callback 已下线——v20.31.6 安全清理（原端点无鉴权无验签）');
  return res.status(404).json({
    success: false,
    error: '会议回调端点已下线',
    code: 'MEETING_CALLBACK_DEPRECATED',
  });
});

// ============================================================
// GET /api/stats/employee-count - 获取当前集团在职人数及本月新进人数
// ============================================================
app.get('/api/stats/employee-count', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/stats/employee-count - 获取集团在职人数及本月新进人数');

    // 查询本月新进人数（手动设定）
    let newCount = 0;
    const { data: newCountData, error: newCountError } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'monthly_new_employee_count')
      .maybeSingle();

    if (newCountError) {
      console.warn('⚠️ 查询 system_config monthly_new_employee_count 失败:', newCountError.message);
    }

    if (newCountData && newCountData.value !== null && newCountData.value !== undefined) {
      const parsed = parseInt(newCountData.value, 10);
      if (!isNaN(parsed) && parsed >= 0) {
        newCount = parsed;
      }
    }

    // 先查询是否有手动设置的值
    const { data: configData, error: configError } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'employee_count_manual')
      .maybeSingle();

    if (configError) {
      console.warn('⚠️ 查询 system_config employee_count_manual 失败:', configError.message);
    }

    if (configData && configData.value !== null && configData.value !== undefined) {
      const manualCount = parseInt(configData.value, 10);
      if (!isNaN(manualCount) && manualCount >= 0) {
        console.log(`✅ 返回手动设置: count=${manualCount} (source=manual), newCount=${newCount}`);
        return res.json({ success: true, data: { count: manualCount, source: 'manual', newCount } });
      }
    }

    // 没有手动设置，从钉钉通讯录获取
    console.log('📋 未找到手动设置，从钉钉通讯录获取在职人数...');
    const accessToken = await getDingTalkAccessToken();
    if (!accessToken) {
      console.error('❌ 获取在职人数失败: 无法获取钉钉 Access Token');
      return res.status(500).json({ success: false, error: '钉钉认证失败，请稍后重试' });
    }

    // 递归获取所有子部门 ID
    async function getAllDeptIdsForCount(accessToken, parentDeptId) {
      const allDeptIds = [];
      try {
        const deptResp = await axios.post(
          'https://oapi.dingtalk.com/topapi/v2/department/listsub',
          { dept_id: parentDeptId },
          { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
        );
        if (deptResp.data.errcode === 0 && deptResp.data.result) {
          for (const dept of deptResp.data.result) {
            allDeptIds.push(dept.dept_id);
            const nestedIds = await getAllDeptIdsForCount(accessToken, dept.dept_id);
            allDeptIds.push(...nestedIds);
          }
        }
      } catch (err) {
        console.warn(`⚠️ 获取部门 ${parentDeptId} 子部门失败: ${err.message}`);
      }
      return allDeptIds;
    }

    const departmentIds = await getAllDeptIdsForCount(accessToken, 1);
    console.log(`✅ 获取部门列表成功: ${departmentIds.length} 个部门`);

    // 遍历所有部门获取成员，去重
    const memberMap = new Map();
    for (const deptId of departmentIds) {
      try {
        let cursor = 0;
        let hasMore = true;
        while (hasMore) {
          const userResp = await axios.post(
            'https://oapi.dingtalk.com/topapi/v2/user/list',
            { dept_id: deptId, cursor, size: 100 },
            { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
          );
          if (userResp.data.errcode === 0 && userResp.data.result) {
            const userList = userResp.data.result.list || [];
            for (const user of userList) {
              if (!memberMap.has(user.userid)) {
                memberMap.set(user.userid, { userId: user.userid, name: user.name || user.userid });
              }
            }
            hasMore = userResp.data.result.has_more || false;
            cursor = userResp.data.result.next_cursor || 0;
          } else {
            console.warn(`⚠️ 获取部门 ${deptId} 成员列表失败: ${userResp.data.errmsg}`);
            hasMore = false;
          }
        }
      } catch (userErr) {
        console.warn(`⚠️ 获取部门 ${deptId} 成员列表异常: ${userErr.message}`);
      }
    }

    const count = memberMap.size;
    console.log(`✅ 钉钉通讯录在职人数: ${count} 人 (source=dingtalk), newCount=${newCount}`);
    res.json({ success: true, data: { count, source: 'dingtalk', newCount } });
  } catch (err) {
    console.error('❌ 获取在职人数失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// POST /api/stats/employee-count - 保存手动调整的在职人数及本月新进人数
// ============================================================
app.post('/api/stats/employee-count', authMiddleware, requirePermission('can_admin_basic_data'), async (req, res) => {
  try {
    // 权限：超级管理员，或被授予「基础数据管理」权限的人员（大屏端只读）
    if (req.user?.role !== 'super_admin' && req.user?.can_admin_basic_data !== true) {
      return res.status(403).json({ success: false, error: '无基础数据修改权限' });
    }

    const { count, newCount } = req.body;
    console.log(`📋 POST /api/stats/employee-count - 保存手动设置: count=${count}, newCount=${newCount}`);

    // 校验 count
    if (count === undefined || count === null || isNaN(Number(count)) || Number(count) < 0) {
      console.warn(`⚠️ 参数校验失败: count=${count}，必须是有效的非负数字`);
      return res.status(400).json({ success: false, error: 'count 必须是有效的非负数字' });
    }

    const numCount = Number(count);

    if (numCount === 0) {
      // 输入 0，删除手动设置，恢复钉钉自动统计
      console.log('📋 count=0，删除手动设置，恢复钉钉自动统计');
      const { error: deleteError } = await supabase
        .from('system_config')
        .delete()
        .eq('key', 'employee_count_manual');
      if (deleteError) {
        console.error('❌ 删除手动设置失败:', deleteError.message);
        return res.status(500).json({ success: false, error: deleteError.message });
      }
      console.log('✅ 手动设置已删除，系统将恢复钉钉自动统计');
    } else {
      // 保存手动设置
      const { error: upsertError } = await supabase
        .from('system_config')
        .upsert({ key: 'employee_count_manual', value: numCount, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (upsertError) {
        console.error('❌ 保存手动设置失败:', upsertError.message);
        return res.status(500).json({ success: false, error: upsertError.message });
      }
      console.log(`✅ 手动在职人数已保存: ${numCount}`);
    }

    // 处理 newCount（本月新进人数）
    if (newCount !== undefined && newCount !== null) {
      if (isNaN(Number(newCount)) || Number(newCount) < 0 || !Number.isInteger(Number(newCount))) {
        console.warn(`⚠️ 参数校验失败: newCount=${newCount}，必须是有效的非负整数`);
        return res.status(400).json({ success: false, error: 'newCount 必须是有效的非负整数' });
      }

      const numNewCount = Number(newCount);

      if (numNewCount === 0) {
        // 清零：删除或设置为 0
        console.log('📋 newCount=0，将本月新进人数清零');
        const { error: upsertError } = await supabase
          .from('system_config')
          .upsert({ key: 'monthly_new_employee_count', value: 0, updated_at: new Date().toISOString() }, { onConflict: 'key' });
        if (upsertError) {
          console.error('❌ 清零本月新进人数失败:', upsertError.message);
          return res.status(500).json({ success: false, error: upsertError.message });
        }
        console.log('✅ 本月新进人数已清零');
      } else {
        const { error: upsertError } = await supabase
          .from('system_config')
          .upsert({ key: 'monthly_new_employee_count', value: numNewCount, updated_at: new Date().toISOString() }, { onConflict: 'key' });
        if (upsertError) {
          console.error('❌ 保存本月新进人数失败:', upsertError.message);
          return res.status(500).json({ success: false, error: upsertError.message });
        }
        console.log(`✅ 本月新进人数已保存: ${numNewCount}`);
      }
    }

    res.json({ success: true });
  } catch (err) {
    console.error('❌ 保存在职人数失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// GET /api/dingtalk/organization - 获取钉钉组织架构树（含部门、成员）
// ============================================================
app.get('/api/dingtalk/organization', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    console.log('📋 GET /api/dingtalk/organization - 获取钉钉组织架构');

    const accessToken = await getDingTalkAccessToken();
    if (!accessToken) {
      console.error('❌ 获取组织架构失败: 无法获取钉钉 Access Token');
      return res.status(500).json({ success: false, error: '钉钉认证失败，请稍后重试' });
    }

    // 递归获取所有子部门（含名称和层级）
    async function getAllDepartments(accessToken, parentDeptId) {
      const departments = [];
      try {
        const deptResp = await axios.post(
          'https://oapi.dingtalk.com/topapi/v2/department/listsub',
          { dept_id: parentDeptId },
          { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
        );
        if (deptResp.data.errcode === 0 && deptResp.data.result) {
          for (const dept of deptResp.data.result) {
            departments.push({
              deptId: dept.dept_id,
              name: dept.name,
              parentId: dept.parent_id,
            });
            const children = await getAllDepartments(accessToken, dept.dept_id);
            departments.push(...children);
          }
        }
      } catch (err) {
        console.warn(`⚠️ 获取部门 ${parentDeptId} 子部门失败: ${err.message}`);
      }
      return departments;
    }

    // 获取根部门信息
    let rootDept = { deptId: 1, name: '森宇集团', parentId: 0 };
    try {
      const rootResp = await axios.post(
        'https://oapi.dingtalk.com/topapi/v2/department/get',
        { dept_id: 1 },
        { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
      );
      if (rootResp.data.errcode === 0 && rootResp.data.result) {
        rootDept = {
          deptId: rootResp.data.result.dept_id,
          name: rootResp.data.result.name,
          parentId: rootResp.data.result.parent_id,
        };
      }
    } catch (err) {
      console.warn(`⚠️ 获取根部门信息失败: ${err.message}`);
    }

    const departments = [rootDept, ...(await getAllDepartments(accessToken, 1))];
    console.log(`✅ 获取部门列表成功: ${departments.length} 个部门`);

    // 获取所有部门成员，按部门汇总
    const departmentMembers = {}; // deptId -> members[]
    const allMemberMap = new Map(); // userId -> member info

    for (const dept of departments) {
      const members = [];
      try {
        let cursor = 0;
        let hasMore = true;
        while (hasMore) {
          const userResp = await axios.post(
            'https://oapi.dingtalk.com/topapi/v2/user/list',
            { dept_id: dept.deptId, cursor, size: 100 },
            { params: { access_token: accessToken }, headers: { 'Content-Type': 'application/json' } }
          );
          if (userResp.data.errcode === 0 && userResp.data.result) {
            const userList = userResp.data.result.list || [];
            for (const user of userList) {
              const member = {
                userId: user.userid,
                name: user.name || user.userid,
                unionId: user.unionid || user.union_id || '',
                deptId: dept.deptId,
              };
              members.push(member);
              if (!allMemberMap.has(user.userid)) {
                allMemberMap.set(user.userid, member);
              }
            }
            hasMore = userResp.data.result.has_more || false;
            cursor = userResp.data.result.next_cursor || 0;
          } else {
            console.warn(`⚠️ 获取部门 ${dept.deptId} 成员列表失败: ${userResp.data.errmsg}`);
            hasMore = false;
          }
        }
      } catch (userErr) {
        console.warn(`⚠️ 获取部门 ${dept.deptId} 成员列表异常: ${userErr.message}`);
      }
      departmentMembers[dept.deptId] = members;
    }

    const allMembers = Array.from(allMemberMap.values());
    console.log(`✅ 组织架构获取成功: ${departments.length} 个部门, ${allMembers.length} 名成员`);

    res.json({
      success: true,
      data: {
        departments,
        members: allMembers,
        departmentMembers,
      },
    });
  } catch (err) {
    console.error('❌ 获取组织架构失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 启动服务器
// ============================================================
// ============================================================
// 钉钉消息发送函数
// ============================================================
async function sendDingTalkMessage(message) {
  try {
    const webhookUrl = process.env.DINGTALK_WEBHOOK_URL;
    if (!webhookUrl) {
      console.warn('⚠️ DINGTALK_WEBHOOK_URL 未配置，跳过发送');
      return { success: false, error: 'webhook未配置' };
    }
    const response = await retryRequest(() => axios.post(webhookUrl, {
      msgtype: 'markdown',
      markdown: {
        title: '📋 周报提交提醒',
        text: message,
      },
    }));
    if (response.data.errcode === 0) {
      console.log('✅ 钉钉消息发送成功');
      return { success: true };
    } else {
      console.error('❌ 钉钉消息发送失败:', response.data);
      return { success: false, error: response.data.errmsg };
    }
  } catch (err) {
    console.error('❌ 钉钉消息发送异常:', err.message);
    return { success: false, error: err.message };
  }
}

// ============================================================
// AI 智能问答助手（后续接入 RAGFlow 知识库）
// ============================================================
app.post('/api/ai/knowledge-chat', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { question, mode } = req.body;
    if (!question || !question.trim()) {
      return res.status(400).json({ success: false, error: '问题不能为空' });
    }

    // v20.11.2：最近 6 轮对话，用于识别“企业/个人”这类续答
    const history = Array.isArray(req.body.history)
      ? req.body.history.slice(-6)
      : [];
    const historyStr = history
      .filter((m) => m && typeof m.content === 'string' && m.content.trim())
      .map((m) => `${m.role === 'ai' ? '助手' : '用户'}：${m.content.trim().slice(0, 500)}`)
      .join('\n');

    console.log(`📋 AI 知识库问答收到问题 [mode=${mode || 'dashboard'}]:`, question.slice(0, 100));

    // 查库：如果问题涉及任务，拉取未完成任务列表
    let taskDataStr = '';
    const taskKeywords = ['未完成', '待办', '进行中', '任务', '进度'];
    if (taskKeywords.some(kw => question.includes(kw))) {
      try {
        const isExecutive = req.user?.roles?.dashboard === true || req.user?.role === 'super_admin';
        let taskQuery = supabase
          .from('tasks')
          .select('任务名称, 责任人, "当前进度(%)", 状态')
          .in('状态', ['进行中', '未开始'])
          .limit(30);

        if (!isExecutive && req.user?.name) {
          const cleanName = req.user.name.replace(/（企业）|\(企业\)/g, '').trim();
          taskQuery = taskQuery.ilike('责任人', `%${cleanName}%`);
          console.log(`🛡️ AI查库隔离：普通员工 ${req.user.name} 仅查询自己的任务`);
        }

        const { data: tasks, error } = await taskQuery;
        if (!error && tasks && tasks.length > 0) {
          taskDataStr = JSON.stringify(tasks);
          console.log(`📦 查库：获取到 ${tasks.length} 条未完成任务`);
        }
      } catch (e) {
        console.error('查库获取未完成任务失败:', e.message);
      }
    }

    // ============================================================
    // 根据 mode 分支装配不同的 Prompt
    // ============================================================
    let prompt = '';

    if (mode === 'workspace') {
      // 员工工作台模式：保留 OPEN_TASK / OPEN_PROJECT / NAVIGATE，禁用高管专属动作
      prompt = `你现在是"森宇员工工作台"的内置 AI 助理。你当前处于员工工作台，你的职责是协助普通员工查阅任务、项目、规范或填报信息。

【系统动作指令】
1. 当用户要求查看某个"任务"的详情时（例如："打开任务的不良资产盘活方案"、"看看围护结构的进度"），你必须在回答最开头输出：
[ACTION:OPEN_TASK:任务名称]
【注意】提取任务名时请去掉引号，仅保留文字，不准纠错。

2. 当用户要求打开某个具体的"项目"详情时（例如："打开滨海高新区项目"、"看看 XX 项目的详情"），请在回答末尾附加隐藏标记：
[ACTION:OPEN_PROJECT:项目名称]
【注意】提取项目名时请去掉引号，仅保留文字，不准纠错。

3. 当用户要求打开某个功能页面时，只能在回答末尾附加下方【路由键白名单】中明确列出的隐藏标记：
【路由键白名单（只能原样输出，绝对不能自己发明、改写或胡乱匹配）】
- 工作台首页 → [ACTION:NAVIGATE:home]
- 周报审批 → [ACTION:NAVIGATE:reportapproval]
- 人员资质 → [ACTION:NAVIGATE:qualifications]
- 官网管理 → [ACTION:NAVIGATE:sitehub]
- 打印分摊 → [ACTION:NAVIGATE:print]
- 企业知识库 → [ACTION:NAVIGATE:knowledge]
- 个人知识库 → [ACTION:NAVIGATE:myfiles]
- OA 审批 → [ACTION:NAVIGATE:oa]
- 发票提取器 → [ACTION:NAVIGATE:invoice]
- 合同提取 → [ACTION:NAVIGATE:contractextractor]
- 合同台账 → [ACTION:NAVIGATE:contract]
- 系统设置 → [ACTION:NAVIGATE:settings]

【知识库歧义必须反问（极其重要）】
如果用户说“打开知识库”（未明确说明“企业”还是“个人”），因为系统同时包含“企业知识库”和“个人知识库”，你必须直接在回答中询问用户：“请问您是要打开企业知识库还是个人知识库？”，绝对不要输出任何 [ACTION:NAVIGATE:...] 标记。
只有当用户明确说出“企业知识库”或“个人知识库”时，才允许输出对应路由键的跳转指令。

【极其重要：多轮对话中断规则】
如果上一轮对话中，你因为歧义询问了用户“要打开企业还是个人”，而这一轮用户直接回答了“个人”、“个人的”或“企业”、“企业的”，你必须直接输出对应的跳转指令（个人 → [ACTION:NAVIGATE:myfiles]，企业 → [ACTION:NAVIGATE:knowledge]），绝对不准再次反问！只有在用户第一次给出模糊指令时才允许反问。

【隐藏标记纪律（极其重要）】
1. 不要向用户解释这些标记，不要在正文中重复标记。
2. 只能使用上方白名单中逐字列出的路由键，不得发明新键、不得使用同义词或拼写变体、不得根据模糊语义胡乱匹配。
3. 不在白名单中的页面，一律不要输出 NAVIGATE 标记，可用文字说明暂不支持跳转。
4. 一次回答最多输出一个 NAVIGATE 标记。

【严禁越权（极其重要）】
你当前处于员工工作台模式，绝对没有任何权限访问效能面板、经营大盘、财务数据。
即使用户要求你打开效能面板，你也绝对不准输出"正在为您打开"等顺从词汇！
遇到此类请求，你只能直接输出以下这句话（不要带任何其它废话）：
"⚠️ 您当前处于员工工作台，无权限访问人员效能面板或经营大盘。如需查阅，请前往指挥大屏。"

【数据查询上下文】
如果你收到了下面的任务数据，请根据这些数据回答用户的问题，不要自己编造。
如果用户问"我的任务"或"我负责的任务"，请从数据中筛选责任人与当前用户名匹配的任务：
${taskDataStr || '暂无任务数据'}

请严格遵守以上规则，直接输出执行结果。

【输出格式要求（极其重要）】
1. 绝对不准输出你的分析过程和判断逻辑！
2. 如果用户查询任务列表，请直接给出最终的清单。
3. 必须使用 Markdown 格式！请用 "1. " 或 "- " 进行分行列表，每条任务单独一行，适当使用加粗。如果不使用分行，用户将无法阅读！
【最近对话上下文】
${historyStr || '（无）'}

用户问题：${question}`;
    } else {
      // 大屏模式（默认）：保留所有高管动作
      prompt = `你现在是"森宇项目指挥大屏"的内置 AI 控制助手。你已经拥有控制当前大屏界面的最高权限！请绝对不要输出"我无法操作"、"请联系管理员"或解释你的权限限制。

【系统动作指令】
1. 当用户要求查看某个人的效能、详情或数据时（例如："打开赵莘的效能"、"看看何朝辉（企业）的面板"），你必须在回答的最开头输出：
[ACTION:OPEN_KPI:人员姓名]
【注意】提取姓名时，必须严格原样提取，如果用户输入中包含括号（如"（企业）"），请务必完整保留括号及其内容，绝对不准自动纠错或省略！
例如，用户说"帮我打开何朝辉（企业）的效能面板"，你只能输出： [ACTION:OPEN_KPI:何朝辉（企业）] 正在为您打开该人员的效能面板...

2. 当用户要求查看"经营总看板"或"总体经营情况"时，你必须在回答的最开头输出：
[ACTION:OPEN_OVERVIEW] 正在为您打开经营总看板...

3. 当用户要求查看某个"任务"的详情时（例如："打开任务的不良资产盘活方案"、"看看围护结构的进度"），你必须在回答最开头输出：
[ACTION:OPEN_TASK:任务名称]
【注意】提取任务名时请去掉引号，仅保留文字，不准纠错。

4. 对于其他不涉及上述操作的普通问题，正常回答即可。

【数据查询上下文】
如果你收到了下面的任务数据，请根据这些数据回答用户的问题，不要自己编造：
${taskDataStr || '暂无任务数据'}

请严格遵守以上规则，直接输出执行结果。

【输出格式要求（极其重要）】
1. 绝对不准输出你的分析过程和判断逻辑！不要解释"状态不为进行中且进度未达100%"这种废话。
2. 如果用户查询任务列表，请直接给出最终的清单。
3. 必须使用 Markdown 格式！请用 "1. " 或 "- " 进行分行列表，每条任务单独一行，适当使用加粗。如果不使用分行，用户将无法阅读！
【最近对话上下文】
${historyStr || '（无）'}

用户问题：${question}`;
    }

    console.log('⏳ 正在调用 AI 文本分析...');
    const answer = await callAIText(prompt);

    console.log(`✅ AI 问答完成 [mode=${mode || 'dashboard'}], 回答长度: ${answer.length}`);

    // 全量审计日志留存（异步，不阻塞回答返回）
    supabase.from('ai_chat_logs').insert({
      user_id: req.user.userId,
      user_name: req.user.name,
      mode: mode || 'dashboard',
      question: question,
      answer: answer
    }).then(({ error }) => {
      if (error) console.error('❌ AI 审计日志写入失败:', error.message);
    }).catch(err => {
      console.error('❌ AI 审计日志异常:', err.message);
    });

    res.json({ success: true, data: { answer } });
  } catch (err) {
    console.error('❌ AI 知识库问答失败:', err.message);
    res.status(500).json({ success: false, error: 'AI 分析暂时不可用，请稍后重试' });
  }
});

// ============================================================
// 人员资质查询（模糊搜索 + 精确筛选）
// ============================================================
app.get('/api/staff/qualifications', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { keyword, title, major } = req.query;

    // 清洗关键词：去标点 / 去 SQL 通配符 / 截长（复用 AI 搜索的 sanitizeKeyword）
    let cleanedKeyword = '';
    if (keyword && keyword.trim()) {
      cleanedKeyword = sanitizeKeyword(keyword);
    }

    console.log('📋 GET /api/staff/qualifications - 人员资质查询');
    console.log(`📋 查询参数: keyword="${keyword || ''}" → 清洗后="${cleanedKeyword || '(无)'}", title="${title || ''}", major="${major || ''}"`);

    // 关键防御：原始 keyword 非空但清洗后为空（纯标点/通配符等无效输入）
    // → 直接返回空结果，不查全表
    if (keyword && keyword.trim() && !cleanedKeyword) {
      console.log('⚠️ 关键词清洗后为空（无效输入），返回空结果');
      return res.json({ success: true, data: [], total: 0 });
    }

    let query = supabase.from('staff_qualifications').select('*', { count: 'exact' });

    // 模糊搜索：姓名、证书类型、职称、证书专业、注册专业（v20.31.2 补 register_major）
    if (cleanedKeyword) {
      const kw = `%${cleanedKeyword}%`;
      query = query.or(
        `name.ilike.${kw},cert_type.ilike.${kw},title.ilike.${kw},cert_major.ilike.${kw},register_major.ilike.${kw}`
      );
    }

    // 精确筛选：职称
    if (title && title.trim()) {
      query = query.eq('title', title.trim());
    }

    // 精确筛选：证书专业
    if (major && major.trim()) {
      query = query.eq('cert_major', major.trim());
    }

    const { data, count, error } = await query.order('created_at', { ascending: false });

    if (error) {
      console.error('❌ 人员资质查询失败:', error.message);
      console.error('   完整错误:', JSON.stringify(error));
      return res.status(500).json({ success: false, error: `数据库查询失败: ${error.message}` });
    }

    console.log(`✅ 人员资质查询成功，共 ${count} 条记录`);
    res.json({
      success: true,
      data: data || [],
      total: count || 0
    });
  } catch (err) {
    console.error('❌ 人员资质查询异常:', err.message);
    res.status(500).json({ success: false, error: '查询人员资质失败，请稍后重试' });
  }
});

// ============================================================
// POST /api/staff/ai-search — AI 自然语言搜索人员资质
// ============================================================
// v20.31.2: 常见职称/证书缩写映射（按 staff_qualifications 实际 title/cert_type 值维护）
const STAFF_ABBR_MAP = {
  '高工': '高级工程师',
  '助工': '助理工程师',
  '一建': '一级建造师',
  '二建': '二级建造师',
  '一造': '一级造价师',
  '注安': '注册安全工程师',
  '注会': '注册会计师',
};
const STAFF_KEYWORD_SUFFIXES = ['专业', '证书', '职称', '人员'];

app.post('/api/staff/ai-search', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { question } = req.body;
    if (!question || !question.trim()) {
      return res.status(400).json({ success: false, error: '请输入查询内容' });
    }

    console.log('🤖 AI 资质搜索:', question);

    // 调用 AI 提取关键词（v20.31.2: 短词 + 去后缀 + 缩写展开）
    let rawKeyword = '';
    try {
      rawKeyword = await callAIText(
        `你是一个数据查询助手。请从用户的自然语言中提取出用于查询人员资质的最核心关键词。

规则：
1. 只返回数据库中可能存在的字段值/最短核心词
2. 去掉「专业/证书/职称/人员」等后缀（如「土建专业」→「土建」）；完整职称不要截断（如「高级工程师」保留原样）
3. 识别职称缩写并展开（如「高工」→「高级工程师」、「一建」→「一级建造师」）
4. 直接返回关键词，不要返回任何标点符号或解释

用户输入：${question}`
      );
    } catch (aiErr) {
      console.error('❌ AI 提取关键词调用失败:', aiErr.message);
      return res.status(500).json({ success: false, error: 'AI 服务暂时不可用，请稍后重试' });
    }

    console.log('🔑 AI 原始返回:', rawKeyword);

    // 清洗关键词：trim / 去标点 / 去通配符 / 限制长度
    const keyword = sanitizeKeyword(rawKeyword);
    console.log('🔑 清洗后关键词:', keyword || '(空)');

    // 清洗后为空 → 不执行查询，不返回全部人员
    if (!keyword) {
      return res.json({ success: false, message: 'AI未识别到关键词，请尝试更具体的描述' });
    }

    // v20.31.2: 候选关键词 = 原词 → 缩写映射 → 去后缀（专业/证书/职称/人员）→ 去后缀后再做缩写映射
    const candidates = [];
    const addCandidate = (raw) => {
      const cleaned = sanitizeKeyword(raw);
      if (cleaned && !candidates.includes(cleaned)) candidates.push(cleaned);
    };
    const addWithAbbr = (raw) => {
      addCandidate(raw);
      const cleaned = sanitizeKeyword(raw);
      if (cleaned && STAFF_ABBR_MAP[cleaned]) addCandidate(STAFF_ABBR_MAP[cleaned]);
    };
    addWithAbbr(keyword);
    for (const suffix of STAFF_KEYWORD_SUFFIXES) {
      if (keyword.endsWith(suffix) && keyword.length > suffix.length) {
        addWithAbbr(keyword.slice(0, -suffix.length));
      }
    }

    // 按候选词依次查询，命中即停（整词匹配不到时自动降级去后缀/缩写）
    let finalKeyword = keyword;
    let queryData = [];
    let queryCount = 0;
    let queryError = null;
    for (const cand of candidates) {
      const kw = `%${cand}%`;
      const { data, count, error } = await supabase
        .from('staff_qualifications')
        .select('*', { count: 'exact' })
        .or(
          `name.ilike.${kw},title.ilike.${kw},cert_type.ilike.${kw},cert_major.ilike.${kw},register_major.ilike.${kw}`
        )
        .order('created_at', { ascending: false });

      if (error) {
        queryError = error;
        break;
      }
      finalKeyword = cand;
      queryData = data || [];
      queryCount = count || 0;
      if (queryData.length > 0) break;
      console.log(`🔎 AI 关键词候选 "${cand}" 无命中，继续尝试兜底候选`);
    }

    if (queryError) {
      console.error('❌ AI 资质搜索 - Supabase 查询失败:', queryError.message);
      console.error('   完整错误:', JSON.stringify(queryError));
      return res.status(500).json({ success: false, error: `数据库查询失败: ${queryError.message}` });
    }

    console.log(`✅ AI 资质搜索成功，共 ${queryCount} 条记录，关键词: "${finalKeyword}"（原始: "${keyword}", 候选: ${candidates.join(' / ')}）`);
    res.json({
      success: true,
      data: queryData,
      total: queryCount,
      aiKeyword: finalKeyword
    });
  } catch (err) {
    console.error('❌ AI 资质搜索异常:', err.message);
    console.error('   完整异常:', err.stack || err);
    res.status(500).json({ success: false, error: `AI 搜索失败: ${err.message}` });
  }
});

// ============================================================
// 官网内容管理 — site_news（新闻）CRUD
// ============================================================

// GET /api/site/news — 获取新闻列表（分页）
app.get('/api/site/news', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data, count, error } = await supabase
      .from('site_news')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('❌ 获取新闻列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    res.json({ success: true, data: data || [], total: count || 0, page, limit });
  } catch (err) {
    console.error('❌ 获取新闻列表异常:', err.message);
    res.status(500).json({ success: false, error: '获取新闻列表失败' });
  }
});

// POST /api/site/news — 新增新闻
app.post('/api/site/news', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { title, cover_image, content } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '标题不能为空' });
    }

    const { data, error } = await supabase
      .from('site_news')
      .insert({
        title: title.trim(),
        cover_image: (cover_image || '').trim(),
        content: content || '',
      })
      .select()
      .single();

    if (error) {
      console.error('❌ 新增新闻失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 新闻已创建:', data.id);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增新闻异常:', err.message);
    res.status(500).json({ success: false, error: '新增新闻失败' });
  }
});

// PUT /api/site/news/:id — 更新新闻
app.put('/api/site/news/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, cover_image, content } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '标题不能为空' });
    }

    const { data, error } = await supabase
      .from('site_news')
      .update({
        title: title.trim(),
        cover_image: (cover_image || '').trim(),
        content: content || '',
      })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新新闻失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 新闻已更新:', id);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 更新新闻异常:', err.message);
    res.status(500).json({ success: false, error: '更新新闻失败' });
  }
});

// DELETE /api/site/news/:id — 删除新闻
app.delete('/api/site/news/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;

    const { error } = await supabase
      .from('site_news')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('❌ 删除新闻失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 新闻已删除:', id);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ 删除新闻异常:', err.message);
    res.status(500).json({ success: false, error: '删除新闻失败' });
  }
});

// ============================================================
// 官网内容管理 — site_cases（案例）CRUD
// ============================================================

// GET /api/site/cases — 获取案例列表（分页）
app.get('/api/site/cases', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data, count, error } = await supabase
      .from('site_cases')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('❌ 获取案例列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    res.json({ success: true, data: data || [], total: count || 0, page, limit });
  } catch (err) {
    console.error('❌ 获取案例列表异常:', err.message);
    res.status(500).json({ success: false, error: '获取案例列表失败' });
  }
});

// POST /api/site/cases — 新增案例
app.post('/api/site/cases', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { title, cover_image, content, tags } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '标题不能为空' });
    }

    const { data, error } = await supabase
      .from('site_cases')
      .insert({
        title: title.trim(),
        cover_image: (cover_image || '').trim(),
        content: content || '',
        tags: (tags || '').trim(),
      })
      .select()
      .single();

    if (error) {
      console.error('❌ 新增案例失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 案例已创建:', data.id);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增案例异常:', err.message);
    res.status(500).json({ success: false, error: '新增案例失败' });
  }
});

// PUT /api/site/cases/:id — 更新案例
app.put('/api/site/cases/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, cover_image, content, tags } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '标题不能为空' });
    }

    const { data, error } = await supabase
      .from('site_cases')
      .update({
        title: title.trim(),
        cover_image: (cover_image || '').trim(),
        content: content || '',
        tags: (tags || '').trim(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新案例失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 案例已更新:', id);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 更新案例异常:', err.message);
    res.status(500).json({ success: false, error: '更新案例失败' });
  }
});

// DELETE /api/site/cases/:id — 删除案例
app.delete('/api/site/cases/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;

    const { error } = await supabase
      .from('site_cases')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('❌ 删除案例失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 案例已删除:', id);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ 删除案例异常:', err.message);
    res.status(500).json({ success: false, error: '删除案例失败' });
  }
});

/* ═══════════════════════════════════════════════════════════
   官网 CMS — site_texts（纯文本）CRUD
   page_key 作为主键，支持 GET 单条 + PUT Upsert
   ═══════════════════════════════════════════════════════════ */

// GET /api/site/texts — 获取文本（?page_key=about_intro 查单条，不传则查全部）
app.get('/api/site/texts', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { page_key } = req.query;
    let query = supabase.from('site_texts').select('*');

    if (page_key) {
      query = query.eq('page_key', page_key).maybeSingle();
    }

    const { data, error } = page_key
      ? await query
      : await query.order('page_key');

    if (error) {
      console.error('❌ 获取文本失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`📋 文本查询: page_key=${page_key || '(全部)'}`);
    res.json({ success: true, data: data || (page_key ? null : []) });
  } catch (err) {
    console.error('❌ 获取文本异常:', err.message);
    res.status(500).json({ success: false, error: '获取文本失败' });
  }
});

// PUT /api/site/texts/:page_key — 创建或更新文本（Upsert）
//   支持字段: content (必填), big_title, sub_title, cover_image (选填)
app.put('/api/site/texts/:page_key', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { page_key } = req.params;
    const { content, big_title, sub_title, cover_image } = req.body;

    if (!content && content !== '') {
      return res.status(400).json({ success: false, error: 'content 不能为空' });
    }

    const upsertRow = {
      page_key,
      content,
      updated_at: new Date().toISOString(),
    };
    // 只传非 undefined 的字段（保留已有值不被 null 覆盖）
    if (big_title !== undefined) upsertRow.big_title = big_title || null;
    if (sub_title !== undefined) upsertRow.sub_title = sub_title || null;
    if (cover_image !== undefined) upsertRow.cover_image = cover_image || null;

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('site_texts')
      .upsert(upsertRow, { onConflict: 'page_key' })
      .select()
      .single();

    if (error) {
      console.error('❌ 保存文本失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 文本已保存: page_key=${page_key} (content=${content.length} chars, big_title=${big_title || '(不变)'})`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 保存文本异常:', err.message);
    res.status(500).json({ success: false, error: '保存文本失败' });
  }
});

/* ═══════════════════════════════════════════════════════════
   官网 CMS — site_cards（列表卡片）CRUD
   支持按 page_key 分组查询 + 排序
   ═══════════════════════════════════════════════════════════ */

// GET /api/site/cards — 获取卡片列表（?page_key=services 筛选）
app.get('/api/site/cards', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { page_key } = req.query;
    let query = supabase.from('site_cards').select('*').order('sort_order', { ascending: true });

    if (page_key) {
      query = query.eq('page_key', page_key);
    }

    const { data, error } = await query;

    if (error) {
      console.error('❌ 获取卡片列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`📋 卡片查询: page_key=${page_key || '(全部)'}, 共 ${(data || []).length} 条`);
    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 获取卡片列表异常:', err.message);
    res.status(500).json({ success: false, error: '获取卡片列表失败' });
  }
});

// POST /api/site/cards — 新增卡片
app.post('/api/site/cards', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { page_key, title, subtitle, icon, items } = req.body;
    if (!page_key || !page_key.trim()) {
      return res.status(400).json({ success: false, error: 'page_key 不能为空' });
    }
    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '标题不能为空' });
    }

    // 自动分配 sort_order（当前 page_key 下最大值 + 1）
    const { data: last } = await supabase
      .from('site_cards')
      .select('sort_order')
      .eq('page_key', page_key)
      .order('sort_order', { ascending: false })
      .limit(1);

    const sort_order = last && last.length > 0 ? last[0].sort_order + 1 : 0;

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('site_cards')
      .insert({
        page_key: page_key.trim(),
        title: title.trim(),
        subtitle: subtitle || null,
        icon: icon || null,
        items: items || [],
        sort_order,
      })
      .select()
      .single();

    if (error) {
      console.error('❌ 新增卡片失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 卡片已创建: [${page_key}] ${title}`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增卡片异常:', err.message);
    res.status(500).json({ success: false, error: '新增卡片失败' });
  }
});

// PUT /api/site/cards/:id — 更新卡片
app.put('/api/site/cards/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, subtitle, icon, items, sort_order } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '标题不能为空' });
    }

    const updates = {
      title: title.trim(),
      subtitle: subtitle || null,
      icon: icon || null,
      items: items || [],
      updated_at: new Date().toISOString(),
    };
    if (sort_order !== undefined) updates.sort_order = sort_order;

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('site_cards')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新卡片失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 卡片已更新: ${id}`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 更新卡片异常:', err.message);
    res.status(500).json({ success: false, error: '更新卡片失败' });
  }
});

// DELETE /api/site/cards/:id — 删除卡片
app.delete('/api/site/cards/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;

    const client = supabaseAdmin || supabase;
    const { error } = await client
      .from('site_cards')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('❌ 删除卡片失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 卡片已删除:', id);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ 删除卡片异常:', err.message);
    res.status(500).json({ success: false, error: '删除卡片失败' });
  }
});

// PUT /api/site/cards/reorder — 批量排序 [{id, sort_order}, ...]
app.put('/api/site/cards/reorder', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { orders } = req.body;
    if (!orders || !Array.isArray(orders) || orders.length === 0) {
      return res.status(400).json({ success: false, error: 'orders 必须是非空数组 [{id, sort_order}]' });
    }

    const client = supabaseAdmin || supabase;
    const results = [];
    for (const item of orders) {
      const { error } = await client
        .from('site_cards')
        .update({ sort_order: item.sort_order, updated_at: new Date().toISOString() })
        .eq('id', item.id);

      if (error) {
        console.error(`❌ 排序卡片 ${item.id} 失败:`, error.message);
        return res.status(500).json({ success: false, error: `排序失败: ${error.message}` });
      }
      results.push(item.id);
    }

    console.log(`✅ 卡片批量排序完成: ${results.length} 条`);
    res.json({ success: true, data: results });
  } catch (err) {
    console.error('❌ 批量排序异常:', err.message);
    res.status(500).json({ success: false, error: '批量排序失败' });
  }
});

/* ═══════════════════════════════════════════════════════════
   官网 CMS — site_team（核心团队）CRUD
   支持排序 + 软删除（is_active）
   ═══════════════════════════════════════════════════════════ */

// GET /api/site/team — 获取团队列表（admin 视角不区分 is_active）
app.get('/api/site/team', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('site_team')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('❌ 获取团队列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`📋 团队查询: 共 ${(data || []).length} 人`);
    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 获取团队列表异常:', err.message);
    res.status(500).json({ success: false, error: '获取团队列表失败' });
  }
});

// POST /api/site/team — 新增团队成员
app.post('/api/site/team', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { name, avatar, titles, bio } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, error: '姓名不能为空' });
    }

    const { data: last } = await supabase
      .from('site_team')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);

    const sort_order = last && last.length > 0 ? last[0].sort_order + 1 : 0;

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('site_team')
      .insert({
        name: name.trim(),
        avatar: avatar || null,
        titles: titles || [],
        bio: bio || null,
        sort_order,
        is_active: true,
      })
      .select()
      .single();

    if (error) {
      console.error('❌ 新增团队成员失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 团队成员已创建: ${name}`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增团队成员异常:', err.message);
    res.status(500).json({ success: false, error: '新增团队成员失败' });
  }
});

// PUT /api/site/team/:id — 更新团队成员
app.put('/api/site/team/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, avatar, titles, bio, is_active, sort_order } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, error: '姓名不能为空' });
    }

    const updates = {
      name: name.trim(),
      avatar: avatar || null,
      titles: titles || [],
      bio: bio || null,
      updated_at: new Date().toISOString(),
    };
    if (is_active !== undefined) updates.is_active = is_active;
    if (sort_order !== undefined) updates.sort_order = sort_order;

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('site_team')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新团队成员失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 团队成员已更新: ${id} — ${name}`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 更新团队成员异常:', err.message);
    res.status(500).json({ success: false, error: '更新团队成员失败' });
  }
});

// DELETE /api/site/team/:id — 删除团队成员（软删除：设置 is_active=false）
app.delete('/api/site/team/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;

    const client = supabaseAdmin || supabase;
    const { error } = await client
      .from('site_team')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) {
      console.error('❌ 删除团队成员失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 团队成员已下架（软删除）:', id);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ 删除团队成员异常:', err.message);
    res.status(500).json({ success: false, error: '删除团队成员失败' });
  }
});

// PUT /api/site/team/reorder — 批量排序 [{id, sort_order}, ...]
app.put('/api/site/team/reorder', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { orders } = req.body;
    if (!orders || !Array.isArray(orders) || orders.length === 0) {
      return res.status(400).json({ success: false, error: 'orders 必须是非空数组 [{id, sort_order}]' });
    }

    const client = supabaseAdmin || supabase;
    for (const item of orders) {
      const { error } = await client
        .from('site_team')
        .update({ sort_order: item.sort_order, updated_at: new Date().toISOString() })
        .eq('id', item.id);

      if (error) {
        console.error(`❌ 排序团队成员 ${item.id} 失败:`, error.message);
        return res.status(500).json({ success: false, error: `排序失败: ${error.message}` });
      }
    }

    console.log(`✅ 团队批量排序完成: ${orders.length} 人`);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ 批量排序异常:', err.message);
    res.status(500).json({ success: false, error: '批量排序失败' });
  }
});

/* ═══════════════════════════════════════════════════════════
   官网 CMS — site_credentials（荣誉资质）CRUD
   ═══════════════════════════════════════════════════════════ */

// GET /api/site/credentials — 获取资质列表（?category=体系认证 筛选）
app.get('/api/site/credentials', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { category } = req.query;
    let query = supabase.from('site_credentials').select('*').order('sort_order', { ascending: true });

    if (category) {
      query = query.eq('category', category);
    }

    const { data, error } = await query;

    if (error) {
      console.error('❌ 获取资质列表失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`📋 资质查询: category=${category || '(全部)'}, 共 ${(data || []).length} 条`);
    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 获取资质列表异常:', err.message);
    res.status(500).json({ success: false, error: '获取资质列表失败' });
  }
});

// POST /api/site/credentials — 新增资质
app.post('/api/site/credentials', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { title, image_url, category } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '资质名称不能为空' });
    }
    if (!image_url || !image_url.trim()) {
      return res.status(400).json({ success: false, error: '图片 URL 不能为空' });
    }

    const { data: last } = await supabase
      .from('site_credentials')
      .select('sort_order')
      .eq('category', category || '企业资质')
      .order('sort_order', { ascending: false })
      .limit(1);

    const sort_order = last && last.length > 0 ? last[0].sort_order + 1 : 0;

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('site_credentials')
      .insert({
        title: title.trim(),
        image_url: image_url.trim(),
        category: category || '企业资质',
        sort_order,
      })
      .select()
      .single();

    if (error) {
      console.error('❌ 新增资质失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 资质已创建: [${category || '企业资质'}] ${title}`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增资质异常:', err.message);
    res.status(500).json({ success: false, error: '新增资质失败' });
  }
});

// PUT /api/site/credentials/:id — 更新资质
app.put('/api/site/credentials/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, image_url, category } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, error: '资质名称不能为空' });
    }

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('site_credentials')
      .update({
        title: title.trim(),
        image_url: (image_url || '').trim(),
        category: category || '企业资质',
      })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ 更新资质失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ 资质已更新: ${id}`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 更新资质异常:', err.message);
    res.status(500).json({ success: false, error: '更新资质失败' });
  }
});

// DELETE /api/site/credentials/:id — 删除资质
app.delete('/api/site/credentials/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { id } = req.params;

    const client = supabaseAdmin || supabase;
    const { error } = await client
      .from('site_credentials')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('❌ 删除资质失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 资质已删除:', id);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ 删除资质异常:', err.message);
    res.status(500).json({ success: false, error: '删除资质失败' });
  }
});

/* ═══════════════════════════════════════════════════════════
   官网 CMS — site_contact（联系信息）单例 CRUD
   ═══════════════════════════════════════════════════════════ */

// GET /api/site/contact — 获取联系信息
app.get('/api/site/contact', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('site_contact')
      .select('*')
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('❌ 获取联系信息失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('📋 联系信息查询');
    res.json({ success: true, data: data || null });
  } catch (err) {
    console.error('❌ 获取联系信息异常:', err.message);
    res.status(500).json({ success: false, error: '获取联系信息失败' });
  }
});

// PUT /api/site/contact — 更新联系信息（Upsert 单例）
app.put('/api/site/contact', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const { phone, address, website, email, qrcode, map_coords } = req.body;

    const client = supabaseAdmin || supabase;

    // 查找已有记录
    const { data: existing } = await supabase
      .from('site_contact')
      .select('id')
      .limit(1);

    let data, error;
    if (existing && existing.length > 0) {
      // 更新
      const result = await client
        .from('site_contact')
        .update({
          phone: phone || null,
          address: address || null,
          website: website || null,
          email: email || null,
          qrcode: qrcode || null,
          map_coords: map_coords || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing[0].id)
        .select()
        .single();
      data = result.data;
      error = result.error;
    } else {
      // 插入
      const result = await client
        .from('site_contact')
        .insert({
          phone: phone || null,
          address: address || null,
          website: website || null,
          email: email || null,
          qrcode: qrcode || null,
          map_coords: map_coords || null,
        })
        .select()
        .single();
      data = result.data;
      error = result.error;
    }

    if (error) {
      console.error('❌ 保存联系信息失败:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ 联系信息已保存');
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 保存联系信息异常:', err.message);
    res.status(500).json({ success: false, error: '保存联系信息失败' });
  }
});

// ============================================================
// v12.1 企业知识库管理 API（审批流转 + 自动脱敏扫描）
// ============================================================

const zlib = require('zlib');

/**
 * 从 DOCX 缓冲区提取纯文本（内置 ZIP 解析，无外部依赖）
 * DOCX 本质是 ZIP 包，其中 word/document.xml 包含正文
 */
function extractDocxText(buffer) {
  try {
    // 查找 word/document.xml 的 Local File Header
    const targetName = Buffer.from('word/document.xml', 'utf8');
    let offset = 0;
    while (offset < buffer.length - 30) {
      // Local File Header signature: 0x504B0304
      if (buffer[offset] === 0x50 && buffer[offset + 1] === 0x4B &&
          buffer[offset + 2] === 0x03 && buffer[offset + 3] === 0x04) {
        // 读取文件名长度 (offset 26, 2 bytes LE)
        const nameLen = buffer.readUInt16LE(offset + 26);
        const extraLen = buffer.readUInt16LE(offset + 28);
        const name = buffer.slice(offset + 30, offset + 30 + nameLen).toString('utf8');

        if (name === 'word/document.xml') {
          // 压缩数据在 30 + nameLen + extraLen 之后
          const compStart = offset + 30 + nameLen + extraLen;
          // 压缩大小在 offset 18 (4 bytes LE)
          const compSize = buffer.readUInt32LE(offset + 18);
          const compressed = buffer.slice(compStart, compStart + compSize);

          // 尝试 zlib inflate
          const xml = zlib.inflateRawSync(compressed).toString('utf8');
          // 去除 XML 标签
          return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        }
      }
      offset++;
    }
    return '';
  } catch (e) {
    console.warn('⚠️ [kb] DOCX 文本提取失败:', e.message);
    return '';
  }
}

// v20.15.2：复用 pdfjs-dist 自带 cMap 资源，降低中文符号/生僻字提取失败概率
const PDFJS_CMAP_URL = `${path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'cmaps').replace(/\\/g, '/')}/`;
const PDFJS_LOAD_OPTIONS = {
  cMapUrl: PDFJS_CMAP_URL,
  cMapPacked: true,
};

/**
 * 受限版 PDF 文本提取（最多 5 页 / 6000 字符）
 * 仅供敏感信息扫描、发票 OCR 等只需要前几页的场景使用。
 * 企业知识库全文解析请使用 extractPdfTextFull。
 */
async function extractPdfText(buffer) {
  try {
    // pdfjs-dist 需要 Uint8Array
    const data = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const doc = await getDocument({ data, ...PDFJS_LOAD_OPTIONS }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 5); i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map(item => item.str).join(' ') + ' ';
      if (text.length > 6000) break; // 够用就停
    }
    return text.replace(/\s+/g, ' ').trim();
  } catch (e) {
    console.warn('⚠️ [kb] PDF 文本提取失败:', e.message);
    return '';
  }
}

const MAX_FULL_PDF_PAGES = 200;
const MAX_FULL_PDF_CHARS = 300000;

/**
 * 全量逐页提取 PDF 文本（企业知识库专用）
 * 上限：最多 200 页 / 300,000 字符，防止超大 PDF 撑爆内存。
 * @returns {Promise<{ text: string, totalPages: number }>}
 */
async function extractPdfTextFull(buffer) {
  const data = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const doc = await getDocument({ data, ...PDFJS_LOAD_OPTIONS }).promise;
  try {
    const totalPages = doc.numPages;
    const pageLimit = Math.min(totalPages, MAX_FULL_PDF_PAGES);
    const textParts = [];
    let totalChars = 0;

    for (let i = 1; i <= pageLimit; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items.map(item => item.str).join(' ');
      textParts.push(pageText);
      totalChars += pageText.length;
      if (totalChars >= MAX_FULL_PDF_CHARS) {
        console.warn(`⚠️ [PDF全文] 达到字符上限 ${MAX_FULL_PDF_CHARS}，提前停止于第 ${i}/${totalPages} 页`);
        break;
      }
    }

    if (totalPages > pageLimit) {
      console.warn(`⚠️ [PDF全文] 页数超过上限 ${MAX_FULL_PDF_PAGES}，仅提取前 ${pageLimit}/${totalPages} 页`);
    }

    const text = textParts.join('\n');
    return {
      text: text.length > MAX_FULL_PDF_CHARS ? text.slice(0, MAX_FULL_PDF_CHARS) : text,
      totalPages,
    };
  } finally {
    try {
      await doc.destroy();
    } catch (_) {
      // 清理失败不影响已提取文本
    }
  }
}

/**
 * 扫描文本中的敏感信息（手机号、身份证号）
 * @returns 命中的敏感信息列表，为空表示安全
 */
function scanSensitiveInfo(text) {
  const findings = [];

  // 手机号：1[3-9] 开头 + 9 位数字，前后需是边界
  const phoneRegex = /1[3-9]\d{9}/g;
  let phoneMatch;
  while ((phoneMatch = phoneRegex.exec(text)) !== null) {
    // 过滤明显不是手机号的（前后紧跟数字说明是更大数字的一部分）
    const start = phoneMatch.index;
    const end = start + 11;
    const prevChar = start > 0 ? text[start - 1] : '';
    const nextChar = end < text.length ? text[end] : '';
    if (!/\d/.test(prevChar) && !/\d/.test(nextChar)) {
      findings.push({ type: '手机号', value: phoneMatch[0] });
    }
    if (findings.length >= 5) break; // 已经够了
  }

  // 身份证号：17 位数字 + 数字或 X
  const idRegex = /\d{17}[\dXx]/g;
  let idMatch;
  while ((idMatch = idRegex.exec(text)) !== null) {
    // 简单校验：前 6 位像地区码，第 7-14 位像生日
    const id = idMatch[0];
    const birth = id.substring(6, 14);
    const year = parseInt(birth.substring(0, 4));
    const month = parseInt(birth.substring(4, 6));
    const day = parseInt(birth.substring(6, 8));
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      findings.push({ type: '身份证号', value: id.substring(0, 3) + '****' + id.substring(14) + '(已脱敏显示)' });
    }
    if (findings.length >= 5) break;
  }

  return findings;
}

/**
 * 提取文件文本内容（前 5000 字符），供敏感信息扫描
 */
async function extractTextForScan(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype || '';

  try {
    if (ext === '.pdf' || mime === 'application/pdf') {
      return await extractPdfText(file.buffer);
    }

    if (ext === '.docx' || mime.includes('officedocument.wordprocessingml')) {
      return extractDocxText(file.buffer).slice(0, 5000);
    }

    if (ext === '.txt' || mime === 'text/plain') {
      return file.buffer.toString('utf8').slice(0, 5000).replace(/\s+/g, ' ').trim();
    }

    // DOC / XLS / XLSX：暂不提取（二进制旧格式复杂）
    if (ext === '.doc' || ext === '.xls') {
      return ''; // 旧格式跳过扫描
    }

    // XLSX 也是 ZIP，里面是 shared strings + sheet xml，跳过
    if (ext === '.xlsx' || mime.includes('spreadsheetml')) {
      return ''; // Excel 是结构化数据，跳过文本扫描
    }

    return '';
  } catch (e) {
    console.warn('⚠️ [kb] 文本提取异常:', e.message);
    return '';
  }
}

const kbUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_UPLOAD_BYTES }, // v20.15.0: 文档 20MB / 图片 10MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.pdf', '.doc', '.docx', '.txt', '.xls', '.xlsx', '.ppt', '.pptx'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) return cb(null, true);
    cb(new Error('仅支持 PDF / Word / Excel / PPT / TXT 格式'));
  },
});

// GET /api/kb/documents — 文档列表
app.get('/api/kb/documents', authMiddleware, requirePermission('can_view_kb'), async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('kb_documents')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('❌ [kb] 查询文档列表失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`📚 [kb] 查询文档列表: ${data?.length || 0} 条`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ [kb] 查询文档列表异常:', err.message);
    res.status(500).json({ success: false, error: '查询文档列表失败' });
  }
});

// POST /api/kb/documents — 上传文档（v16.5: 支持 FormData + JSON OSS 元数据）
app.post('/api/kb/documents', authMiddleware, requirePermission('can_edit_kb'), kbUpload.single('file'), enforceUploadSizeLimit, async (req, res) => {
  try {
    // v16.5: 检测 OSS 直传模式 — JSON 元数据不含 file 字段
    const isOssMode = !req.file && req.body && req.body.oss_key;

    if (isOssMode) {
      console.log('📦 [kb OSS] JSON 元数据模式:', req.body.file_name);
    } else if (!req.file) {
      return res.status(400).json({ success: false, error: '请选择要上传的文件' });
    }

    const { category, doc_type, security_level, department, experience_risk, experience_strategy, experience_motto } = req.body;
    if (!category || !doc_type || !security_level) {
      return res.status(400).json({ success: false, error: '请填写文档分类信息（业务大类/文档类型/密级）' });
    }

    if (!experience_risk || !experience_strategy || !experience_motto) {
      return res.status(400).json({ success: false, error: '请完整填写经验提炼表单（隐蔽风险、化解策略、避坑箴言）' });
    }

    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置，无法上传文件' });
    }

    // 从 token 解析上传人 + userId
    let uploader = '未知用户';
    let uploaderId = '';
    try {
      const token = req.cookies?.token || (req.headers.authorization || '').replace('Bearer ', '');
      if (token) {
        const decoded = jwt.verify(token, JWT_SECRET);
        uploader = decoded.name || decoded.userId || '未知用户';
        uploaderId = decoded.userId || '';
      }
    } catch (e) {
      console.warn('⚠️ [kb] 无法解析上传用户:', e.message);
    }

    if (isOssMode) {
      // ══ OSS 直传模式：文件已在 OSS，仅存元数据 ══
      const { file_name, oss_key, file_size } = req.body;
      if (!file_name || !oss_key) {
        return res.status(400).json({ success: false, error: '缺少必要参数（file_name, oss_key）' });
      }
      console.log(`📦 [kb OSS] 存库: ${file_name}, oss_key=${oss_key}`);

      const { data: doc, error: dbErr } = await client
        .from('kb_documents')
        .insert({
          file_name: file_name,
          file_url: oss_key,
          storage_path: oss_key,
          category,
          doc_type,
          security_level,
          uploader,
          uploader_id: uploaderId,
          department: department || '',
          experience_risk: experience_risk || '',
          experience_strategy: experience_strategy || '',
          experience_motto: experience_motto || '',
          status: '待审核',
          reject_reason: '',
        })
        .select()
        .single();

      if (dbErr) {
        console.error('❌ [kb OSS] 数据库写入失败:', dbErr);
        return res.status(500).json({ success: false, error: '保存文档信息失败: ' + dbErr.message });
      }

      console.log(`✅ [kb OSS] 文档入库(待审核): ID=${doc.id} | ${doc.file_name}`);
      return res.json({ success: true, data: doc });
    }

    // ══ 原有 FormData 模式（multer 文件上传 + Supabase Storage + 敏感信息扫描）════

    // ── v12.1: 自动脱敏扫描 ──
    const fileExt = path.extname(req.file.originalname).toLowerCase();
    const scanableExts = ['.pdf', '.docx', '.txt'];
    if (scanableExts.includes(fileExt)) {
      console.log(`🔍 [kb] 开始敏感信息扫描: ${req.file.originalname}`);
      const text = await extractTextForScan(req.file);
      if (text.length > 0) {
        const findings = scanSensitiveInfo(text);
        if (findings.length > 0) {
          const detail = findings.map(f => `• ${f.type}: ${f.value}`).join('\n');
          console.warn(`⚠️ [kb] 检测到敏感信息:\n${detail}`);
          return res.status(400).json({
            success: false,
            error: '文件包含未脱敏的敏感信息，请处理后重试',
            findings: findings.map(f => ({ type: f.type, value: f.value })),
          });
        }
        console.log(`✅ [kb] 敏感信息扫描通过 (扫描 ${text.length} 字符)`);
      } else {
        console.log(`ℹ️ [kb] 未能提取文本内容，跳过敏感信息扫描`);
      }
    }

    // 从 token 解析上传人 + userId
    // 生成存储路径: kb_docs/YYYY/MM/timestamp_UUID.ext（v12.6：修复中文文件名编码）
    let kbDisplayName = req.file.originalname;
    try {
      kbDisplayName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    } catch (_) {}
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const timestamp = Date.now();
    const crypto = require('crypto');
    const ext = path.extname(kbDisplayName).toLowerCase() || path.extname(req.file.originalname).toLowerCase();
    const safeFileName = `${timestamp}_${crypto.randomUUID()}${ext}`;
    const storagePath = `kb_docs/${year}/${month}/${safeFileName}`;

    console.log(`📤 [kb] 上传文件: ${kbDisplayName} → ${storagePath}`);

    // 上传到 Supabase Storage
    const { data: uploadData, error: uploadErr } = await client.storage
      .from('kb_files')
      .upload(storagePath, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false,
      });

    if (uploadErr) {
      console.error('❌ [kb] Supabase Storage 上传失败:', uploadErr);
      return res.status(500).json({ success: false, error: '文件存储失败: ' + uploadErr.message });
    }

    // 获取公开 URL
    const { data: urlData } = await client.storage
      .from('kb_files')
      .getPublicUrl(storagePath);

    const fileUrl = urlData?.publicUrl || '';

    // 写入数据库（状态为 '待审核'）
    const { data: doc, error: dbErr } = await client
      .from('kb_documents')
      .insert({
        file_name: kbDisplayName,
        file_url: fileUrl,
        storage_path: storagePath,  // v12.9
        category,
        doc_type,
        security_level,
        uploader,
        uploader_id: uploaderId,
        department: department || '',
        experience_risk: experience_risk || '',
        experience_strategy: experience_strategy || '',
        experience_motto: experience_motto || '',
        status: '待审核',
        reject_reason: '',
      })
      .select()
      .single();

    if (dbErr) {
      console.error('❌ [kb] 数据库写入失败:', dbErr);
      try { await client.storage.from('kb_files').remove([storagePath]); } catch (_) {}
      return res.status(500).json({ success: false, error: '保存文档信息失败: ' + dbErr.message });
    }

    console.log(`✅ [kb] 文档上传成功(待审核): ID=${doc.id} | ${doc.file_name}`);
    res.json({ success: true, data: doc });
  } catch (err) {
    console.error('❌ [kb] 上传文档异常:', err.message);
    res.status(500).json({ success: false, error: '上传文档失败: ' + err.message });
  }
});

// PUT /api/kb/documents/:id/approve — 确认入库（高管审批通过）
app.put('/api/kb/documents/:id/approve', authMiddleware, requirePermission('can_admin_kb'), async (req, res) => {
  try {
    const { id } = req.params;
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    // v18.0 RBAC: 审批入库需要编辑权限
    if (!canEditContract(req)) {
      return res.status(403).json({ success: false, error: '仅管理层可审批入库，您没有此权限' });
    }

    const { data: updated, error } = await client
      .from('kb_documents')
      .update({ status: '已入库', reject_reason: '' })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ [kb] 审批入库失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`✅ [kb] 文档已入库: ID=${id} | ${updated.file_name}`);

    // v17.1.1: 入库后异步触发向量化（不阻塞 HTTP 响应 + 异常捕获 + 状态标记）
    const client2 = supabaseAdmin || supabase;
    vectorizeDocument(parseInt(id)).then(
      r => {
        console.log(`🤖 [kb] 自动向量化完成: ${updated.file_name}, ${r.inserted}/${r.totalChunks} 切片`);
        client2.from('kb_documents').update({ vectorize_status: 'done' }).eq('id', id)
          .then(() => {}, () => {});
      },
      e => {
        console.error(`❌ [kb] 自动向量化失败: ${updated.file_name} →`, e.message);
        client2.from('kb_documents').update({ vectorize_status: 'failed' }).eq('id', id)
          .then(() => {}, () => {});
      }
    ).catch(err => {
      console.error(`❌ [kb] 异步向量化未捕获异常 id=${id}:`, err);
      client2.from('kb_documents').update({ vectorize_status: 'failed' }).eq('id', id)
        .then(() => {}, () => {});
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('❌ [kb] 审批入库异常:', err.message);
    res.status(500).json({ success: false, error: '审批入库失败' });
  }
});

// PUT /api/kb/documents/:id/reject — 打回（高管审批拒绝）
app.put('/api/kb/documents/:id/reject', authMiddleware, requirePermission('can_admin_kb'), async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ success: false, error: '请填写打回原因' });
    }

    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    // v18.0 RBAC: 打回操作需要编辑权限
    if (!canEditContract(req)) {
      return res.status(403).json({ success: false, error: '仅管理层可执行打回操作，您没有此权限' });
    }

    const { data: updated, error } = await client
      .from('kb_documents')
      .update({ status: '已打回', reject_reason: reason.trim() })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('❌ [kb] 打回失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`↩️ [kb] 文档已打回: ID=${id} | 原因: ${reason.trim()}`);
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('❌ [kb] 打回异常:', err.message);
    res.status(500).json({ success: false, error: '打回操作失败' });
  }
});

// DELETE /api/kb/documents/:id — 删除文档
app.delete('/api/kb/documents/:id', authMiddleware, requirePermission('can_edit_kb'), async (req, res) => {
  try {
    const { id } = req.params;
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置，无法删除文档' });
    }

    // 先查出文档记录（获取 file_url）
    const { data: doc, error: findErr } = await client
      .from('kb_documents')
      .select('id, file_name, file_url')
      .eq('id', id)
      .single();

    if (findErr || !doc) {
      return res.status(404).json({ success: false, error: '文档不存在' });
    }

    // 从 file_url 中提取 storage path
    const url = doc.file_url;
    let deletedFromStorage = false;
    try {
      // URL 格式: https://xxx.supabase.co/storage/v1/object/public/kb_files/kb_docs/2026/11/xxx.pdf
      const urlObj = new URL(url);
      const pathMatch = urlObj.pathname.match(/\/kb_files\/(.+)$/);
      if (pathMatch) {
        const storagePath = decodeURIComponent(pathMatch[1]);
        console.log(`🗑️ [kb] 删除存储文件: ${storagePath}`);
        const { error: rmErr } = await client.storage
          .from('kb_files')
          .remove([storagePath]);
        if (rmErr) {
          console.warn('⚠️ [kb] 存储文件删除失败（继续删除数据库记录）:', rmErr.message);
        } else {
          deletedFromStorage = true;
        }
      }
    } catch (e) {
      console.warn('⚠️ [kb] 解析 file_url 失败，跳过存储删除:', e.message);
    }

    // 删除数据库记录（外键 CASCADE 会自动删除关联的 kb_chunks）
    const { error: delErr } = await client
      .from('kb_documents')
      .delete()
      .eq('id', id);

    if (delErr) {
      console.error('❌ [kb] 删除文档失败:', delErr);
      return res.status(500).json({ success: false, error: '删除文档失败: ' + delErr.message });
    }

    console.log(`✅ [kb] 文档已删除: ID=${id} | ${doc.file_name} | 存储清理: ${deletedFromStorage}`);
    res.json({ success: true, message: '文档已删除' });
  } catch (err) {
    console.error('❌ [kb] 删除文档异常:', err.message);
    res.status(500).json({ success: false, error: '删除文档失败' });
  }
});

// ============================================================
// v17.0: 知识库 RAG — Embedding + 切片 + 向量检索 + 智能问答
// ============================================================

const DASHSCOPE_EMBEDDING_URL = 'https://dashscope.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding';

/**
 * getEmbedding — 调用阿里云 DashScope text-embedding-v4，返回 1536 维向量
 */
async function getEmbedding(text) {
  console.log(`🔢 [Embedding] 开始向量化: ${text.length} 字符 → "${text.slice(0, 60)}..."`);
  const response = await retryRequest(() => axios.post(
    DASHSCOPE_EMBEDDING_URL,
    {
      model: 'text-embedding-v4',
      input: { texts: [text] },
      parameters: { text_type: 'document', dimensions: 1536 },
    },
    {
      headers: {
        'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      timeout: 30000,
    }
  ));

  const embedding = response.data?.output?.embeddings?.[0]?.embedding;
  if (!embedding || !Array.isArray(embedding)) {
    throw new Error('Embedding 返回格式异常: ' + JSON.stringify(response.data));
  }
  if (embedding.length !== 1536) {
    throw new Error(`Embedding 维度不匹配: 期望 1536, 实际 ${embedding.length}`);
  }
  const nonZero = embedding.filter(v => v !== 0).length;
  const sumAbs = embedding.reduce((s, v) => s + Math.abs(v), 0);
  console.log(`✅ [Embedding] 向量化完成: ${embedding.length} 维, 非零值: ${nonZero}, 绝对值之和: ${sumAbs.toFixed(2)}`);
  if (nonZero < 10 || sumAbs < 1) {
    console.warn(`⚠️ [Embedding] 警告: 向量疑似退化（非零值=${nonZero}, sumAbs=${sumAbs.toFixed(2)}）`);
  }
  return embedding;
}

/**
 * chunkText — 按 maxChars 切割文本，尽量在句号/换行处断句
 */
function chunkText(text, maxChars = 500) {
  const chunks = [];
  let remaining = String(text || '').trim();
  while (remaining.length > 0) {
    if (remaining.length <= maxChars) {
      const piece = remaining.trim();
      if (piece) chunks.push(piece);
      break;
    }
    // 在 maxChars 范围内找最后一个断句点
    let cutAt = maxChars;
    const slice = remaining.slice(0, maxChars);
    const lastPeriod = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('？'), slice.lastIndexOf('！'), slice.lastIndexOf('\n'));
    if (lastPeriod > maxChars * 0.3) {
      cutAt = lastPeriod + 1;
    }
    const piece = remaining.slice(0, cutAt).trim();
    if (piece) chunks.push(piece);
    remaining = remaining.slice(cutAt).trim();
  }
  console.log(`📄 [切片] ${String(text || '').length} 字符 → ${chunks.length} 个切片`);
  return chunks;
}

/**
 * extractDocumentText — 下载文档并提取纯文本
 * 支持 PDF（pdfjs-dist）、DOCX（mammoth）、TXT
 */
async function extractDocumentText(doc) {
  const client = supabaseAdmin || supabase;
  if (!supabaseAdmin) throw new Error('Service Role 未配置');

  const fileUrl = doc.file_url || doc.storage_path || '';
  if (!fileUrl) throw new Error('文档无 file_url / storage_path，无法提取文本');

  const OSS_PREFIXES = ['kb_documents/', 'personal_kb/', 'oa_attachments/'];
  const isOssKey = OSS_PREFIXES.some(p => fileUrl.startsWith(p));
  let fileBuffer;

  console.log(`📥 [文本提取] 文档ID=${doc.id}, 文件名=${doc.file_name}, 路径=${fileUrl}`);

  // ── OSS 私有桶：用 ali-oss SDK 直接 get ──
  if (isOssKey && ossClient) {
    const ossKey = fileUrl.replace(/^\/+/, '');
    console.log(`📥 [文本提取] OSS SDK get → key: ${ossKey}, bucket: ${ossClient.options.bucket}`);
    try {
      const result = await ossClient.get(ossKey);
      fileBuffer = result.content;
      console.log(`📥 [文本提取] OSS SDK 下载成功: ${(fileBuffer.length / 1024).toFixed(1)}KB`);
    } catch (ossErr) {
      console.error(`❌ [文本提取] OSS SDK 下载失败:`);
      console.error(`   错误码: ${ossErr.code || '无'}`);
      console.error(`   错误消息: ${ossErr.message}`);
      console.error(`   RequestId: ${ossErr.requestId || '无'}`);
      console.error(`   OSS Key: ${ossKey}`);
      throw new Error(`OSS下载失败 [${ossErr.code || 'UNKNOWN'}]: ${ossErr.message}`);
    }
  }

  // ── 公开 HTTP/HTTPS URL ──
  if (!fileBuffer && (fileUrl.startsWith('http://') || fileUrl.startsWith('https://'))) {
    console.log(`📥 [文本提取] HTTP 下载: ${fileUrl}`);
    try {
      const resp = await axios.get(fileUrl, { responseType: 'arraybuffer', timeout: 60000 });
      fileBuffer = Buffer.from(resp.data);
      console.log(`📥 [文本提取] HTTP 下载成功: ${(fileBuffer.length / 1024).toFixed(1)}KB, status=${resp.status}`);
    } catch (httpErr) {
      console.error(`❌ [文本提取] HTTP 下载失败: status=${httpErr.response?.status}, message=${httpErr.message}`);
      throw new Error(`HTTP下载失败 [${httpErr.response?.status || 'NET'}]: ${httpErr.message}`);
    }
  }

  // ── Supabase Storage ──
  if (!fileBuffer) {
    console.log(`📥 [文本提取] Supabase Storage: ${fileUrl}`);
    const { data: blob, error: dlErr } = await client.storage
      .from('kb_files')
      .download(fileUrl);
    if (dlErr || !blob) {
      console.error(`❌ [文本提取] Supabase 下载失败: code=${dlErr?.code}, message=${dlErr?.message}`);
      throw new Error('Supabase下载失败: ' + (dlErr?.message || 'blob 为空'));
    }
    fileBuffer = Buffer.from(await blob.arrayBuffer());
    console.log(`📥 [文本提取] Supabase 下载成功: ${(fileBuffer.length / 1024).toFixed(1)}KB`);
  }

  if (!fileBuffer) throw new Error('无法获取文档内容：所有下载方式均失败');

  const fileName = (doc.file_name || '').toLowerCase();
  console.log(`📄 [文本提取] 文件大小: ${(fileBuffer.length / 1024).toFixed(1)}KB, 类型: ${fileName}`);

  // PDF
  if (fileName.endsWith('.pdf')) {
    const { text: extractedText, totalPages } = await extractPdfTextFull(fileBuffer);
    let fullText = extractedText;
    console.log(`📄 [文本提取] PDF: ${totalPages} 页, ${fullText.length} 字符`);

    // v17.1.7: 扫描件兜底 — 文本过短说明是图片型 PDF，改用视觉模型 OCR
    if (fullText.trim().length < 20) {
      console.log(`🖼️ [PDF-OCR兜底] 文本仅 ${fullText.trim().length} 字符，判定为扫描件，启用视觉模型 OCR`);
      if (!DASHSCOPE_API_KEY) {
        console.warn('⚠️ [PDF-OCR兜底] DASHSCOPE_API_KEY 未配置，返回原始短文本');
        return fullText;
      }

      const maxPages = Math.min(totalPages, 10);
      const ocrParts = [];
      for (let i = 1; i <= maxPages; i++) {
        try {
          console.log(`🖼️ [PDF-OCR兜底] 渲染第${i}/${maxPages}页...`);
          const pngBuffer = await renderPdfPageToJpg(fileBuffer, i);
          const b64 = pngBuffer.toString('base64');
          const dataUri = `data:image/png;base64,${b64}`;

          console.log(`⏳ [PDF-OCR兜底] 调用 qwen4-max 识别第${i}页...`);
          const response = await retryRequest(() => axios.post(
            DASHSCOPE_VISION_URL,
            {
              model: 'qwen4-max',
              parameters: { temperature: 0.1 },
              input: {
                messages: [{
                  role: 'user',
                  content: [
                    { image: dataUri },
                    { text: '请完整提取这张图片中的所有文字内容，保持段落结构，不要遗漏。如果图片中没有文字，请返回空字符串。' },
                  ],
                }],
              },
            },
            {
              headers: {
                'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
                'Content-Type': 'application/json',
              },
              timeout: 60000,
            }
          ));

          const rawContent = response.data?.output?.choices?.[0]?.message?.content;
          // v17.1.10: qwen4-max 多模态响应 content 可能是数组 [{text:"..."}]
          let pageOcrText = '';
          if (typeof rawContent === 'string') {
            pageOcrText = rawContent;
          } else if (Array.isArray(rawContent)) {
            pageOcrText = rawContent.map(c => c.text || '').join('');
          }
          console.log(`📄 [PDF-OCR兜底] 第${i}页 OCR: ${pageOcrText.length} 字符`);
          ocrParts.push(pageOcrText);
        } catch (pageErr) {
          console.warn(`⚠️ [PDF-OCR兜底] 第${i}页 OCR 失败:`, pageErr.message);
        }
      }

      fullText = ocrParts.join('\n');
      console.log(`✅ [PDF-OCR兜底] 视觉 OCR 完成: ${maxPages} 页, ${fullText.length} 字符`);
    }

    return fullText;
  }

  // DOCX
  if (fileName.endsWith('.docx')) {
    try {
      const mammoth = require('mammoth');
      const result = await mammoth.extractRawText({ buffer: fileBuffer });
      const text = result.value || '';
      console.log(`📄 [文本提取] DOCX: ${text.length} 字符`);
      return text;
    } catch (e) {
      console.warn('⚠️ [文本提取] mammoth 失败，回退到原始字符串:', e.message);
      return fileBuffer.toString('utf-8').slice(0, 50000);
    }
  }

  // TXT / 其他 → 直接读 UTF-8
  const text = fileBuffer.toString('utf-8');
  console.log(`📄 [文本提取] 纯文本: ${text.length} 字符`);
  return text;
}

// v17.1.1: 可复用的文档向量化函数（状态标记 + 异常保护）
async function vectorizeDocument(docId) {
  const client = supabaseAdmin || supabase;
  if (!supabaseAdmin) throw new Error('Service Role 未配置');

  // 标记为处理中
  await client.from('kb_documents').update({ vectorize_status: 'pending' }).eq('id', docId);

  // 1. 查文档记录
  const { data: doc, error: findErr } = await client
    .from('kb_documents')
    .select('*')
    .eq('id', docId)
    .single();
  if (findErr || !doc) throw new Error('文档不存在: ' + (findErr?.message || 'ID ' + docId));

  // 2. 提取全文
  const fullText = await extractDocumentText(doc);
  if (!fullText || fullText.trim().length < 10) throw new Error('文档内容过短，无法向量化');

  // 3. 切片（过滤空切片 / 过短切片，保证入库内容非空）
  const chunks = chunkText(fullText, 500).filter(
    (chunk) => typeof chunk === 'string' && chunk.trim().length >= 5,
  );
  console.log(`🔍 [诊断-切片] 共 ${chunks.length} 片, 第1片前100字: "${chunks[0]?.slice(0, 100) || ''}"`);

  // 4. 逐片 embedding + 入库（先清旧数据）
  await client.from('kb_chunks').delete().eq('document_id', docId);

  let inserted = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    try {
      const embedding = await getEmbedding(chunk);
      const { error: insErr } = await client
        .from('kb_chunks')
        .insert({ document_id: parseInt(docId), content: chunk, embedding, chunk_index: i });
      if (insErr) {
        console.warn(`⚠️ [向量化] 切片 ${i} 入库失败:`, insErr.message);
      } else {
        inserted++;
      }
    } catch (e) {
      console.warn(`⚠️ [向量化] 切片 ${i} embedding 失败:`, e.message);
    }
  }

  // 5. 更新文档状态为已完成
  await client.from('kb_documents').update({ vectorize_status: 'done' }).eq('id', docId);

  console.log(`✅ [向量化] 文档 ${doc.file_name}: ${inserted}/${chunks.length} 切片入库`);
  return { totalChunks: chunks.length, inserted, documentId: parseInt(docId) };
}

// POST /api/kb/:id/vectorize — v17.1: 文档向量化入库（复用 vectorizeDocument）
app.post('/api/kb/:id/vectorize', authMiddleware, requirePermission('can_edit_kb'), async (req, res) => {
  try {
    const result = await vectorizeDocument(req.params.id);
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('❌ [向量化] 异常:', err.message);
    res.status(500).json({ success: false, error: '向量化失败: ' + err.message });
  }
});

// POST /api/kb/ask — v17.1: 知识库智能问答（RAG + 密级权限过滤）
app.post('/api/kb/ask', authMiddleware, requirePermission('can_view_kb'), async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: 'Service Role 未配置' });

    const { question } = req.body;
    if (!question || !question.trim()) {
      return res.status(400).json({ success: false, error: '请输入问题' });
    }

    // v18.0 RBAC: 高管可查看机密文档 (super_admin 或 can_view_contract)
    const userId = req.user?.userId || '';
    const isExecutive = req.user?.role === 'super_admin' || req.user?.can_view_contract === true;

    console.log(`💬 [RAG] 用户提问: "${question.trim()}" | 高管: ${isExecutive} | userId: ${userId}`);

    // 1. 向量化用户提问
    const questionEmbedding = await getEmbedding(question.trim());

    // 2. RPC 检索 Top 5 相关切片（v17.1.9: 阈值降至 0.2 提升召回）
    const { data: chunks, error: rpcErr } = await client.rpc('match_kb_chunks', {
      query_embedding: questionEmbedding,
      match_threshold: 0.2,
      match_count: 5,
      exclude_confidential: !isExecutive,
    });
    console.log(`🔍 [诊断-RAG] RPC 检索结果: ${chunks?.length || 0} 条`);
    if (chunks && chunks.length > 0) {
      chunks.forEach((c, i) => console.log(`🔍 [诊断-RAG]   [${i}] docId=${c.document_id} sim=${(c.similarity*100).toFixed(1)}% 前80字="${c.content?.slice(0,80)}"`));
    } else {
      console.warn('⚠️ [诊断-RAG] 检索结果为空！可能原因: 阈值过高 / 无相关文档 / embedding 维度不对');
    }

    if (rpcErr) {
      // v17.1: 如果 RPC 函数尚未更新，降级到旧版本（不带密级过滤）
      console.warn('⚠️ [RAG] 新版 RPC 调用失败，尝试旧版:', rpcErr.message);
      const { data: fallbackChunks, error: fallbackErr } = await client.rpc('match_kb_chunks', {
        query_embedding: questionEmbedding,
        match_threshold: 0.2,
        match_count: 5,
      });
      if (fallbackErr) {
        return res.status(500).json({ success: false, error: '向量检索失败: ' + fallbackErr.message });
      }
      // 后端安全网：非高管手动过滤机密文档
      const filtered = isExecutive ? (fallbackChunks || []) : [];
      if (!isExecutive && fallbackChunks) {
        const docIds = [...new Set(fallbackChunks.map(c => c.document_id))];
        const { data: secDocs } = await client
          .from('kb_documents')
          .select('id, security_level')
          .in('id', docIds);
        const confidentialIds = new Set(
          (secDocs || []).filter(d => d.security_level === '机密').map(d => d.id)
        );
        for (const c of fallbackChunks) {
          if (!confidentialIds.has(c.document_id)) filtered.push(c);
        }
      }
      console.log(`📊 [RAG] 检索到 ${filtered.length} 个切片（安全网过滤）`);

      const contextText = filtered.map((c, i) =>
        `【参考资料 ${i + 1}】（相似度: ${(c.similarity * 100).toFixed(1)}%）\n${c.content}`).join('\n\n');

      const prompt = contextText
        ? `你是一个专业的企业知识库助手。请基于以下参考资料回答用户的问题。如果参考资料不足以回答问题，请明确说明"该问题在现有知识库中未找到充分依据"，不要凭空编造。\n\n参考资料：\n${contextText}\n\n用户问题：${question.trim()}\n\n请用简洁专业的中文回答：`
        : `你是一个专业的企业知识库助手。用户的提问是："${question.trim()}"。当前知识库中未检索到相关资料，请如实告知用户。`;

      const answer = await callAIText(prompt);
      return res.json({
        success: true,
        data: {
          question: question.trim(),
          answer,
          sources: filtered.map(c => ({
            documentId: c.document_id,
            content: c.content,
            similarity: c.similarity,
          })),
        },
      });
    }

    console.log(`📊 [RAG] 检索到 ${chunks?.length || 0} 个相关切片`);

    // 3. 拼接 Prompt
    let contextText = '';
    if (chunks && chunks.length > 0) {
      contextText = chunks
        .map((c, i) => `【参考资料 ${i + 1}】（相似度: ${(c.similarity * 100).toFixed(1)}%）\n${c.content}`)
        .join('\n\n');
    }

    const prompt = contextText
      ? `你是一个专业的企业知识库助手。请基于以下参考资料回答用户的问题。如果参考资料不足以回答问题，请明确说明"该问题在现有知识库中未找到充分依据"，不要凭空编造。\n\n参考资料：\n${contextText}\n\n用户问题：${question.trim()}\n\n请用简洁专业的中文回答：`
      : `你是一个专业的企业知识库助手。用户的提问是："${question.trim()}"。当前知识库中未检索到相关资料，请如实告知用户。`;

    // 4. 调用大模型生成回答
    const answer = await callAIText(prompt);

    console.log(`✅ [RAG] 回答生成完成: ${answer.length} 字符`);
    res.json({
      success: true,
      data: {
        question: question.trim(),
        answer,
        sources: (chunks || []).map(c => ({
          documentId: c.document_id,
          content: c.content,
          similarity: c.similarity,
        })),
      },
    });
  } catch (err) {
    console.error('❌ [RAG] 问答异常:', err.message);
    res.status(500).json({ success: false, error: '智能问答失败: ' + err.message });
  }
});

// GET /api/kb/documents/:id/preview — v16.6：OSS + Supabase 双模式签名
app.get('/api/kb/documents/:id/preview', authMiddleware, requirePermission('can_view_kb'), async (req, res) => {
  try {
    const { id } = req.params;
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    // 查记录
    const { data: doc, error: findErr } = await client
      .from('kb_documents')
      .select('id, file_name, file_url, storage_path')
      .eq('id', id)
      .single();

    if (findErr || !doc) {
      return res.status(404).json({ success: false, error: '文档不存在' });
    }

    console.log('====== [kb] PREVIEW 接口 v16.6 ======');
    console.log('1. 请求的文档 ID:', req.params.id);

    // v16.6: OSS 前缀检测
    const rawPath = (doc.storage_path || doc.file_url || '').toString();
    const OSS_PREFIXES = ['kb_documents/', 'personal_kb/', 'oa_attachments/'];
    const isOssFile = OSS_PREFIXES.some(p => rawPath.startsWith(p));

    if (isOssFile && ossClient) {
      // ══ OSS 签名模式 ══
      const ossKey = rawPath.replace(/^\/+/, '');
      console.log('2. [OSS模式] 签名路径:', ossKey);

      const signOpts = { expires: 3600 };
      if (req.query.download && doc.file_name) {
        signOpts.response = { 'content-disposition': `attachment; filename="${encodeURIComponent(doc.file_name)}"` };
      }

      const signedUrl = ossClient.signatureUrl(ossKey, signOpts);
      console.log('3. [OSS模式] 签名成功:', signedUrl.slice(0, 80) + '...');
      console.log('===================================');
      return res.json({ success: true, signedUrl, file_name: doc.file_name || '' });
    }

    // ══ Supabase 签名模式（旧文件）════
    console.log('2. [Supabase模式] 记录:', JSON.stringify({ file_name: doc.file_name, storage_path: doc.storage_path }));

    let supabasePath = doc.storage_path || '';
    if (!supabasePath) {
      try {
        const urlObj = new URL(doc.file_url);
        const m = urlObj.pathname.match(/\/kb_files\/(.+)$/);
        if (m) supabasePath = decodeURIComponent(m[1]);
      } catch (_) {}
    }

    const cleanPath = String(supabasePath).replace(/^\/+/, '').replace(/^kb_files\//, '');
    console.log('3. [Supabase模式] 桶名: kb_files, 路径:', cleanPath);

    if (!cleanPath || cleanPath === 'undefined' || cleanPath === 'null') {
      console.error('❌ [Supabase模式] 路径为空！');
      return res.status(500).json({
        success: false,
        error: '文件路径为空。storage_path=' + (doc.storage_path || '(空)') + ' file_url=' + (doc.file_url || '(空)'),
      });
    }

    const signOpts = {};
    if (req.query.download && doc.file_name) {
      signOpts.download = doc.file_name;
    }

    const { data: signedData, error: signedErr } = await client.storage
      .from('kb_files')
      .createSignedUrl(cleanPath, 3600, signOpts);

    if (signedErr) {
      return res.status(500).json({
        success: false,
        error: 'Supabase 签名失败: ' + (signedErr.message || JSON.stringify(signedErr)),
        detail: { bucket: 'kb_files', path: cleanPath },
      });
    }

    if (!signedData?.signedUrl) {
      return res.status(500).json({ success: false, error: '签名链接为空' });
    }

    console.log('===================================');
    res.json({ success: true, signedUrl: signedData.signedUrl, file_name: doc.file_name || '' });
  } catch (err) {
    console.error('❌ [kb] 预览异常:', err.message);
    res.status(500).json({ success: false, error: '获取预览链接失败' });
  }
});

// ============================================================
// v12.4 个人知识库 API
// ============================================================

const myFilesUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_UPLOAD_BYTES }, // v20.15.0: 文档 20MB / 图片 10MB
});

// GET /api/my-files — 获取当前用户的文件列表
app.get('/api/my-files', authMiddleware, async (req, res) => {
  try {
    // v12.7: 使用 authMiddleware 注入的 req.user，而非重新解析 JWT（兼容 mock token）
    let userId = req.user?.userId || '';
    if (!userId && process.env.NODE_ENV !== 'production') {
      userId = 'dev';
      console.log('🔧 [MyFiles DEV] 使用默认 mock 用户: dev');
    }
    console.log('🔍 [MyFiles GET] 当前用户 ID:', userId);

    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('personal_files')
      .select('*')
      .eq('uploader_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('❌ [my-files] 查询失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log(`🗂️ [my-files] 用户 ${userId} 查询: ${data?.length || 0} 个文件`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ [my-files] 查询异常:', err.message);
    res.status(500).json({ success: false, error: '查询文件列表失败' });
  }
});

// POST /api/my-files — 上传文件（v16.5: 支持 FormData 和 JSON OSS 元数据两种模式）
app.post('/api/my-files', authMiddleware, myFilesUpload.single('file'), enforceUploadSizeLimit, async (req, res) => {
  try {
    // v16.5: 检测 OSS 直传模式 — JSON 元数据不含 file 字段
    const isOssMode = !req.file && req.body && req.body.oss_key;
    if (isOssMode) {
      console.log('📦 [my-files OSS] JSON 元数据模式:', req.body.file_name);
    } else if (!req.file) {
      return res.status(400).json({ success: false, error: '请选择要上传的文件' });
    }

    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    let uploaderId = req.user?.userId || '';
    if (!uploaderId && process.env.NODE_ENV !== 'production') {
      uploaderId = 'dev';
    }
    console.log('🔍 [MyFiles POST] 上传者 ID:', uploaderId);

    if (isOssMode) {
      // ══ OSS 直传模式：文件已在 OSS，仅存元数据 ══
      const { file_name, oss_key, file_size } = req.body;
      if (!file_name || !oss_key) {
        return res.status(400).json({ success: false, error: '缺少必要参数（file_name, oss_key）' });
      }
      console.log(`📦 [my-files OSS] 存库: ${file_name}, oss_key=${oss_key}, size=${file_size}`);

      const { data: file, error: dbErr } = await client
        .from('personal_files')
        .insert({
          file_name: file_name,
          file_url: oss_key,        // 存 oss_key 而非完整 URL
          storage_path: oss_key,     // v16.5: 标记为 OSS 路径
          file_size: file_size || 0,
          uploader_id: uploaderId,
        })
        .select()
        .single();

      if (dbErr) {
        console.error('❌ [my-files OSS] 数据库写入失败:', dbErr);
        return res.status(500).json({ success: false, error: '保存文件信息失败: ' + dbErr.message });
      }

      console.log(`✅ [my-files OSS] 元数据入库: ID=${file.id} | ${file.file_name}`);
      return res.json({ success: true, data: file });
    }

    // ══ 原有 FormData 模式（multer 文件上传 + Supabase Storage）════

    // v12.7: 文件名获取（三层回退）
    let displayName = '';
    // 第1层：前端显式传的 file_name（最可靠）
    if (req.body.file_name && req.body.file_name.trim() !== '') {
      displayName = req.body.file_name.trim();
    }
    // 第2层：修复 multer 的 latin1→utf8 编码
    if (!displayName) {
      try {
        const fixed = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
        if (fixed && fixed !== req.file.originalname && !fixed.includes('�')) {
          displayName = fixed;
        }
      } catch (_) {}
    }
    // 第3层：直接用 originalname（纯 ASCII 文件）
    if (!displayName) {
      displayName = req.file.originalname;
    }
    console.log('🔍 [MyFiles POST] 最终 displayName:', JSON.stringify(displayName));

    // v12.7: 存储路径不再包含桶名前缀！
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const ext = path.extname(displayName).toLowerCase() || path.extname(req.file.originalname).toLowerCase();
    const safeFileName = `${Date.now()}_${require('crypto').randomUUID()}${ext}`;
    const storagePath = `${year}/${month}/${uploaderId}/${safeFileName}`;  // ← 不带 my_files/ 前缀

    console.log('🔍 [MyFiles POST] storagePath:', storagePath);
    console.log(`📤 [my-files] 上传: ${displayName} → ${storagePath}`);

    // 上传到 my_files 存储桶
    const { error: uploadErr } = await client.storage
      .from('my_files')
      .upload(storagePath, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false,
      });

    if (uploadErr) {
      console.error('❌ [my-files] Storage 上传失败:', uploadErr);
      return res.status(500).json({ success: false, error: '文件存储失败: ' + uploadErr.message });
    }

    const { data: urlData } = await client.storage
      .from('my_files')
      .getPublicUrl(storagePath);

    const fileUrl = urlData?.publicUrl || '';

    const { data: file, error: dbErr } = await client
      .from('personal_files')
      .insert({
        file_name: displayName,
        file_url: fileUrl,
        storage_path: storagePath,  // v12.9: 存原始相对路径
        file_size: req.file.size,
        uploader_id: uploaderId,
      })
      .select()
      .single();

    if (dbErr) {
      console.error('❌ [my-files] 数据库写入失败:', dbErr);
      try { await client.storage.from('my_files').remove([storagePath]); } catch (_) {}
      return res.status(500).json({ success: false, error: '保存文件信息失败: ' + dbErr.message });
    }

    console.log(`✅ [my-files] 上传成功: ID=${file.id} | ${file.file_name}`);
    res.json({ success: true, data: file });
  } catch (err) {
    console.error('❌ [my-files] 上传异常:', err.message);
    res.status(500).json({ success: false, error: '上传文件失败' });
  }
});

// DELETE /api/my-files/:id — 删除文件（仅所有者可删）
app.delete('/api/my-files/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    // v12.7: 使用 req.user
    let userId = req.user?.userId || '';
    if (!userId && process.env.NODE_ENV !== 'production') {
      userId = 'dev';
    }
    console.log('🔍 [MyFiles DELETE] 当前用户 ID:', userId);

    // 先查记录，校验所有权 — v12.9 读 storage_path
    const { data: file, error: findErr } = await client
      .from('personal_files')
      .select('id, file_name, file_url, storage_path, uploader_id')
      .eq('id', id)
      .single();

    if (findErr || !file) {
      return res.status(404).json({ success: false, error: '文件不存在' });
    }

    if (file.uploader_id !== userId) {
      return res.status(403).json({ success: false, error: '无权删除他人文件' });
    }

    // v12.9: 优先用 storage_path 删除，回退到 URL 解析
    let removePath = file.storage_path || '';
    if (!removePath) {
      try {
        const urlObj = new URL(file.file_url);
        const pathMatch = urlObj.pathname.match(/\/my_files\/(.+)$/);
        if (pathMatch) removePath = decodeURIComponent(pathMatch[1]);
      } catch (_) {}
    }
    removePath = String(removePath).replace(/^\/+/, '');

    if (removePath) {
      console.log('🔍 [MyFiles DELETE] 删除存储路径:', removePath);
      const { error: rmErr } = await client.storage.from('my_files').remove([removePath]);
      if (rmErr) console.warn('⚠️ [my-files] 存储文件清理失败:', rmErr.message);
    }

    // 删除数据库记录
    const { error: delErr } = await client
      .from('personal_files')
      .delete()
      .eq('id', id);

    if (delErr) {
      console.error('❌ [my-files] 删除失败:', delErr);
      return res.status(500).json({ success: false, error: '删除文件失败: ' + delErr.message });
    }

    console.log(`✅ [my-files] 已删除: ID=${id} | ${file.file_name}`);
    res.json({ success: true, message: '文件已删除' });
  } catch (err) {
    console.error('❌ [my-files] 删除异常:', err.message);
    res.status(500).json({ success: false, error: '删除文件失败' });
  }
});

// GET /api/my-files/:id/preview — v16.6：OSS + Supabase 双模式签名
app.get('/api/my-files/:id/preview', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    let userId = req.user?.userId || '';
    if (!userId && process.env.NODE_ENV !== 'production') {
      userId = 'dev';
    }

    // 查记录 — v16.6: 补选 file_name
    const { data: file, error: findErr } = await client
      .from('personal_files')
      .select('id, file_name, file_url, storage_path, uploader_id')
      .eq('id', id)
      .single();

    if (findErr || !file) {
      return res.status(404).json({ success: false, error: '文件不存在' });
    }

    console.log('====== [my-files] PREVIEW 接口 v16.6 ======');
    console.log('1. 请求的文件 ID:', req.params.id);

    // v16.6: OSS 前缀检测 — 直传路径以 personal_kb/ / oa_attachments/ / kb_documents/ 开头
    const rawPath = (file.storage_path || file.file_url || '').toString();
    const OSS_PREFIXES = ['personal_kb/', 'oa_attachments/', 'kb_documents/'];
    const isOssFile = OSS_PREFIXES.some(p => rawPath.startsWith(p));

    if (isOssFile && ossClient) {
      // ══ OSS 签名模式 ══
      const ossKey = rawPath.replace(/^\/+/, '');
      console.log('2. [OSS模式] 签名路径:', ossKey);

      const signOpts = { expires: 3600 };
      if (req.query.download && file.file_name) {
        signOpts.response = { 'content-disposition': `attachment; filename="${encodeURIComponent(file.file_name)}"` };
      }

      const signedUrl = ossClient.signatureUrl(ossKey, signOpts);
      console.log('3. [OSS模式] 签名成功:', signedUrl.slice(0, 80) + '...');
      console.log('===================================');
      return res.json({ success: true, signedUrl, file_name: file.file_name || '' });
    }

    // ══ Supabase 签名模式（旧文件）════
    console.log('2. [Supabase模式] 记录:', JSON.stringify({ file_name: file.file_name, storage_path: file.storage_path }));

    let supabasePath = file.storage_path || '';
    if (!supabasePath) {
      try {
        const urlObj = new URL(file.file_url);
        const m = urlObj.pathname.match(/\/my_files\/(.+)$/);
        if (m) supabasePath = decodeURIComponent(m[1]);
      } catch (_) {}
    }

    const cleanPath = String(supabasePath).replace(/^\/+/, '').replace(/^my_files\//, '');
    console.log('3. [Supabase模式] 桶名: my_files, 路径:', cleanPath);

    if (!cleanPath || cleanPath === 'undefined' || cleanPath === 'null') {
      console.error('❌ [Supabase模式] 路径为空！');
      return res.status(500).json({ success: false, error: '文件路径为空，无法生成签名链接。storage_path=' + (file.storage_path || '(空)') });
    }

    const signOpts = {};
    if (req.query.download && file.file_name) {
      signOpts.download = file.file_name;
    }

    const { data: signedData, error: signedErr } = await client.storage
      .from('my_files')
      .createSignedUrl(cleanPath, 3600, signOpts);

    if (signedErr) {
      return res.status(500).json({
        success: false,
        error: 'Supabase 签名失败: ' + (signedErr.message || JSON.stringify(signedErr)),
        detail: { bucket: 'my_files', path: cleanPath },
      });
    }

    if (!signedData?.signedUrl) {
      return res.status(500).json({ success: false, error: '签名链接为空' });
    }

    console.log('===================================');
    res.json({ success: true, signedUrl: signedData.signedUrl, file_name: file.file_name || '' });
  } catch (err) {
    console.error('❌ [my-files] 预览异常:', err.message);
    res.status(500).json({ success: false, error: '获取预览链接失败' });
  }
});

// ============================================================
// v14.2 Office 文档在线预览 API（docx → HTML via mammoth, xlsx/xls → HTML table via xlsx）
// ============================================================
app.get('/api/office-preview/:source/:id', authMiddleware, async (req, res) => {
  try {
    const { source, id } = req.params;
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    // 根据 source 确定表、桶、字段
    const isKB = source === 'kb';
    if (!isKB && source !== 'my-files') {
      return res.status(400).json({ success: false, error: '无效的来源类型，仅支持 kb 或 my-files' });
    }

    const table = isKB ? 'kb_documents' : 'personal_files';
    const bucket = isKB ? 'kb_files' : 'my_files';

    // 查记录
    const { data: doc, error: findErr } = await client
      .from(table)
      .select(isKB ? 'id, file_name, file_url, storage_path' : 'id, file_name, file_url, storage_path, uploader_id')
      .eq('id', id)
      .single();

    if (findErr || !doc) {
      return res.status(404).json({ success: false, error: '文档不存在' });
    }

    // 校验文件扩展名
    const fileName = doc.file_name || '';
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    if (!['docx', 'xlsx', 'xls'].includes(ext)) {
      return res.status(400).json({ success: false, error: `该文件格式(${ext || '未知'})不支持在线预览，仅支持 docx/xlsx/xls` });
    }

    // 解析 storage_path
    let rawPath = doc.storage_path || '';
    if (!rawPath) {
      try {
        const urlObj = new URL(doc.file_url);
        const m = urlObj.pathname.match(new RegExp(`/${bucket}/(.+)$`));
        if (m) rawPath = decodeURIComponent(m[1]);
      } catch (_) {}
    }
    const cleanPath = String(rawPath).replace(/^\/+/, '').replace(new RegExp(`^${bucket}/`), '');
    if (!cleanPath || cleanPath === 'undefined' || cleanPath === 'null') {
      return res.status(500).json({ success: false, error: '文件路径为空，无法访问' });
    }

    // 生成签名 URL
    const { data: signedData, error: signedErr } = await client.storage
      .from(bucket)
      .createSignedUrl(cleanPath, 3600);

    if (signedErr || !signedData?.signedUrl) {
      return res.status(500).json({ success: false, error: '生成签名链接失败' });
    }

    // 下载文件到内存
    console.log(`📥 [office-preview] 下载文件: ${fileName} (${ext})`);
    const fileResp = await axios.get(signedData.signedUrl, { responseType: 'arraybuffer' });
    const fileBuffer = Buffer.from(fileResp.data);

    // 根据扩展名转换为 HTML
    let html = '';
    if (ext === 'docx') {
      const mammoth = require('mammoth');
      const result = await mammoth.convertToHtml({ buffer: fileBuffer });
      html = result.value || '';
      if (result.messages && result.messages.length > 0) {
        console.warn('⚠️ [office-preview] mammoth 转换提示:', JSON.stringify(result.messages));
      }
    } else if (ext === 'xlsx' || ext === 'xls') {
      const XLSX = require('xlsx');
      const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
      const sheetNames = workbook.SheetNames || [];
      if (sheetNames.length === 0) {
        return res.status(500).json({ success: false, error: 'Excel 文件中没有任何工作表' });
      }
      // 多 sheet：依次渲染为 HTML table
      const parts = [];
      for (const sheetName of sheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const tableHtml = XLSX.utils.sheet_to_html(sheet, { id: `xlsx-sheet-${sheetName.replace(/\s+/g, '-')}` });
        parts.push(`<h3 class="xlsx-sheet-title">${sheetName}</h3>`, tableHtml);
      }
      html = parts.join('\n');
    }

    console.log(`✅ [office-preview] 转换完成: ${fileName}, HTML 长度: ${html.length}`);
    res.json({ success: true, html, file_name: fileName });
  } catch (err) {
    console.error('❌ [office-preview] 异常:', err.message);
    res.status(500).json({ success: false, error: '解析 Office 文档失败: ' + err.message });
  }
});

// ============================================================
// v16.1 OA 审批 API — 前端直传 OSS 方案（@alicloud/pop-core）
// ============================================================

const RPCClient = require('@alicloud/pop-core');

// GET /api/oa/oss-token — 下发 STS 临时凭证（v16.1：@alicloud/pop-core）
app.get('/api/oa/oss-token', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    if (!process.env.OSS_ROLE_ARN) {
      return res.status(500).json({ success: false, error: '未配置OSS' });
    }
    if (!process.env.OSS_ACCESS_KEY_ID || !process.env.OSS_ACCESS_KEY_SECRET) {
      return res.status(500).json({ success: false, error: '未配置OSS' });
    }
    if (!process.env.OSS_REGION || !process.env.OSS_BUCKET) {
      return res.status(500).json({ success: false, error: '未配置OSS' });
    }

    console.log('🔍 [STS] RoleArn:', process.env.OSS_ROLE_ARN, 'Bucket:', process.env.OSS_BUCKET);

    const stsClient = new RPCClient({
      accessKeyId: process.env.OSS_ACCESS_KEY_ID,
      accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET,
      endpoint: 'https://sts.aliyuncs.com',
      apiVersion: '2015-04-01',
    });

    const params = {
      RoleArn:         process.env.OSS_ROLE_ARN,
      RoleSessionName: `oa-upload-${Date.now()}`,
      DurationSeconds: 3600,
      Policy: JSON.stringify({
        Version: '1',
        Statement: [{
          Effect: 'Allow',
          Action: ['oss:PutObject', 'oss:GetObject', 'oss:AbortMultipartUpload'],
          Resource: [`acs:oss:*:*:${process.env.OSS_BUCKET}/*`],
        }],
      }),
    };

    const result = await stsClient.request('AssumeRole', params);
    console.log('✅ [STS] AssumeRole 成功, RequestId:', result.RequestId);

    const creds = result.Credentials;
    if (!creds || !creds.AccessKeyId) {
      console.error('❌ [STS] Credentials 缺失, result:', JSON.stringify(result).slice(0, 300));
      return res.status(500).json({
        success: false,
        error: '无法获取直传凭证，请联系管理员检查 RAM 角色信任策略',
      });
    }

    res.json({
      success: true,
      credentials: {
        accessKeyId:     creds.AccessKeyId,
        accessKeySecret: creds.AccessKeySecret,
        securityToken:   creds.SecurityToken,
        expiration:      creds.Expiration,
      },
      region: process.env.OSS_REGION,
      bucket: process.env.OSS_BUCKET,
    });
  } catch (err) {
    console.error('❌ [STS] 失败 — code:', err.code, 'message:', err.message);
    if (err.data) {
      console.error('❌ [STS] 详情:', JSON.stringify(err.data).slice(0, 500));
    }
    res.status(500).json({
      success: false,
      error: '无法获取直传凭证，请联系管理员检查 RAM 角色信任策略',
    });
  }
});

// POST /api/oa/attachments — 前端直传成功后存入 Supabase（v15.5：纯元数据，不走文件流）
app.post('/api/oa/attachments', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    const { file_name, oss_key, file_size } = req.body;
    if (!file_name || !oss_key) {
      return res.status(400).json({ success: false, error: '缺少 file_name 或 oss_key' });
    }

    // v15.5: 中文文件名兜底
    let safeName = file_name;
    try {
      const fixed = Buffer.from(file_name, 'latin1').toString('utf8');
      if (fixed && !fixed.includes('')) safeName = fixed;
    } catch (_) {}

    const { data: attachment, error: insertErr } = await client
      .from('oa_attachments')
      .insert({
        file_name: safeName,
        oss_key: oss_key,
        file_size: file_size || 0,
        uploader_id: req.user?.userId || 'unknown',
      })
      .select('id, file_name, oss_key, file_size, created_at')
      .single();

    if (insertErr) {
      console.error('❌ [OA] 附件元数据写入失败:', insertErr.message);
      return res.status(500).json({ success: false, error: '附件记录保存失败: ' + insertErr.message });
    }

    console.log(`📎 [OA] 附件元数据已入库: id=${attachment.id}, file=${safeName}`);
    res.json({ success: true, data: attachment });
  } catch (err) {
    console.error('❌ [OA] 附件保存异常:', err.message);
    res.status(500).json({ success: false, error: '附件保存失败' });
  }
});

// v20.16.0：旧附件下载权限校验 — 仅发起人 / 审批链上的审批人 / 抄送人可下载
async function canDownloadOaAttachment(attachment, req) {
  const client = supabaseAdmin || supabase;
  const identities = new Set(
    [req.user?.id, req.user?.userId, req.user?.user_id]
      .filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
      .map((value) => String(value).trim()),
  );
  if (identities.size === 0) return false;

  // 上传者本人（通常为发起人）
  if (attachment.uploader_id && identities.has(String(attachment.uploader_id))) {
    return true;
  }

  // 旧版 OA 审批：申请人或当前审批人
  if (attachment.approval_id) {
    const { data: legacy } = await client
      .from('oa_approvals')
      .select('id, applicant_id, current_approver_id')
      .eq('id', attachment.approval_id)
      .maybeSingle();
    if (legacy) {
      if (legacy.applicant_id && identities.has(String(legacy.applicant_id))) return true;
      if (legacy.current_approver_id && identities.has(String(legacy.current_approver_id))) return true;
    }
  }

  // 新版审批引擎：附件 ID 保存在 approval_requests.payload.attachmentIds
  const attachmentNumId = Number(attachment.id);
  if (!Number.isInteger(attachmentNumId)) return false;

  const { data: requests } = await client
    .from('approval_requests')
    .select('id, applicant_id, current_approver_id, status')
    .contains('payload', { attachmentIds: [attachmentNumId] });

  for (const request of requests || []) {
    if (request.applicant_id && identities.has(String(request.applicant_id))) return true;
    if (
      request.status === 'pending' &&
      request.current_approver_id &&
      identities.has(String(request.current_approver_id))
    ) {
      return true;
    }

    const identityList = [...identities];
    const [{ data: steps }, { data: ccs }] = await Promise.all([
      client
        .from('approval_steps')
        .select('approver_id')
        .eq('request_id', request.id)
        .in('approver_id', identityList),
      client
        .from('approval_cc')
        .select('cc_user_id')
        .eq('request_id', request.id)
        .in('cc_user_id', identityList),
    ]);

    if ((steps && steps.length > 0) || (ccs && ccs.length > 0)) return true;
  }

  return false;
}

// GET /api/oa/attachments/:id/download — 生成 OSS 签名下载链接（1小时有效）
app.get('/api/oa/attachments/:id/download', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    if (!ossClient) {
      return res.status(500).json({ success: false, error: '未配置OSS' });
    }

    const client = supabaseAdmin || supabase;
    const { data: attachment, error: findErr } = await client
      .from('oa_attachments')
      .select('id, file_name, oss_key, uploader_id, approval_id')
      .eq('id', req.params.id)
      .single();

    if (findErr || !attachment) {
      return res.status(404).json({ success: false, error: '附件不存在' });
    }

    const allowed = await canDownloadOaAttachment(attachment, req);
    if (!allowed) {
      return res.status(403).json({ success: false, error: '无权下载该附件' });
    }

    const signedUrl = ossClient.signatureUrl(attachment.oss_key, { expires: 3600 });
    res.json({ success: true, signedUrl, file_name: attachment.file_name });
  } catch (err) {
    console.error('❌ [OA-OSS] 签名异常:', err.message);
    res.status(500).json({ success: false, error: '生成下载链接失败' });
  }
});

// POST /api/oa/approvals — 发起审批（v15.5：附件关联加固）
app.post('/api/oa/approvals', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: '服务端 Service Role 未配置' });
    }

    const { title, type, content, attachmentIds } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ success: false, error: '审批标题不能为空' });
    if (!type || !['报销', '合同', '用印', '请假', '其他'].includes(type)) {
      return res.status(400).json({ success: false, error: '无效的审批类型' });
    }

    const applicantId = req.user?.userId || '';
    const applicantName = req.user?.name || '';

    const { data: approval, error: insertErr } = await client
      .from('oa_approvals')
      .insert({
        title: title.trim(),
        type,
        applicant_id: applicantId,
        applicant_name: applicantName,
        status: 'pending',
        content: content || '',
      })
      .select('*')
      .single();

    if (insertErr) {
      return res.status(500).json({ success: false, error: '创建审批失败: ' + insertErr.message });
    }

    // 关联附件 — 只能绑定自己上传的、尚未绑定的附件
    if (attachmentIds && Array.isArray(attachmentIds) && attachmentIds.length > 0) {
      const { error: linkErr } = await client
        .from('oa_attachments')
        .update({ approval_id: approval.id })
        .in('id', attachmentIds)
        .eq('uploader_id', applicantId)
        .is('approval_id', null);

      if (linkErr) {
        console.warn('⚠️ [OA] 附件关联失败:', linkErr.message);
      } else {
        console.log(`📎 [OA] ${attachmentIds.length} 个附件绑定到审批 #${approval.id}`);
      }
    }

    console.log(`📝 [OA] 审批创建: id=${approval.id}, title=${title}, applicant=${applicantName}`);
    res.json({ success: true, data: approval });
  } catch (err) {
    console.error('❌ [OA] 创建审批异常:', err.message);
    res.status(500).json({ success: false, error: '创建审批失败' });
  }
});

// GET /api/oa/approvals — 旧版审批列表接口（v20.31.3 下线：保留空列表兼容旧客户端）
app.get('/api/oa/approvals', authMiddleware, requireNonGuest, async (req, res) => {
  console.log('ℹ️ [OA] 旧版列表接口 /api/oa/approvals 已下线，返回空列表；请使用 /api/oa/approval-requests');
  res.json({
    success: true,
    data: [],
    deprecated: true,
    message: '旧版审批列表接口已下线，请使用 /api/oa/approval-requests',
  });
});

// PUT /api/oa/approvals/:id/approve — 通过审批
app.put('/api/oa/approvals/:id/approve', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: 'Service Role 未配置' });

    const userId = req.user?.userId || '';
    const { data: existing } = await client
      .from('oa_approvals')
      .select('id, status, current_approver_id')
      .eq('id', req.params.id)
      .single();

    if (!existing) return res.status(404).json({ success: false, error: '审批不存在' });
    if (existing.status !== 'pending') return res.status(400).json({ success: false, error: '该审批已处理' });
    if (existing.current_approver_id && existing.current_approver_id !== userId) {
      return res.status(403).json({ success: false, error: '无权审批该单据' });
    }

    const { error: updateErr } = await client
      .from('oa_approvals')
      .update({ status: 'approved', current_approver_id: userId })
      .eq('id', req.params.id);
    if (updateErr) return res.status(500).json({ success: false, error: updateErr.message });

    console.log(`✅ [OA] 审批通过: id=${req.params.id}, approver=${userId}`);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ [OA] 通过审批异常:', err.message);
    res.status(500).json({ success: false, error: '审批操作失败' });
  }
});

// PUT /api/oa/approvals/:id/reject — 驳回审批
app.put('/api/oa/approvals/:id/reject', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: 'Service Role 未配置' });

    const userId = req.user?.userId || '';
    const { data: existing } = await client
      .from('oa_approvals')
      .select('id, status, current_approver_id')
      .eq('id', req.params.id)
      .single();

    if (!existing) return res.status(404).json({ success: false, error: '审批不存在' });
    if (existing.status !== 'pending') return res.status(400).json({ success: false, error: '该审批已处理' });
    if (existing.current_approver_id && existing.current_approver_id !== userId) {
      return res.status(403).json({ success: false, error: '无权审批该单据' });
    }

    const { error: updateErr } = await client
      .from('oa_approvals')
      .update({ status: 'rejected', current_approver_id: userId })
      .eq('id', req.params.id);
    if (updateErr) return res.status(500).json({ success: false, error: updateErr.message });

    console.log(`❌ [OA] 审批驳回: id=${req.params.id}, approver=${userId}`);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ [OA] 驳回审批异常:', err.message);
    res.status(500).json({ success: false, error: '审批操作失败' });
  }
});

// DELETE /api/oa/approvals/:id — v16.14: 删除审批（仅申请人可删）
app.delete('/api/oa/approvals/:id', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: 'Service Role 未配置' });

    const userId = req.user?.userId || '';
    const approvalId = req.params.id;

    // 1. 查询审批记录，验证存在性 + 申请人身份
    const { data: existing, error: findErr } = await client
      .from('oa_approvals')
      .select('id, applicant_id, applicant_name')
      .eq('id', approvalId)
      .single();

    if (findErr || !existing) {
      return res.status(404).json({ success: false, error: '审批记录不存在' });
    }
    if (existing.applicant_id !== userId) {
      return res.status(403).json({ success: false, error: '仅申请人可删除自己的审批记录' });
    }

    // 2. 删除关联附件记录（Supabase 元数据）
    const { error: attDelErr } = await client
      .from('oa_attachments')
      .delete()
      .eq('approval_id', approvalId);
    if (attDelErr) {
      console.warn('⚠️ [OA] 删除附件记录失败:', attDelErr.message);
    }

    // 3. 删除审批记录
    const { error: delErr } = await client
      .from('oa_approvals')
      .delete()
      .eq('id', approvalId);
    if (delErr) {
      return res.status(500).json({ success: false, error: '删除审批失败: ' + delErr.message });
    }

    console.log(`🗑️ [OA] 审批已删除: id=${approvalId}, applicant=${existing.applicant_name}`);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ [OA] 删除审批异常:', err.message);
    res.status(500).json({ success: false, error: '删除审批失败' });
  }
});

// ============================================================
// 打印费分摊 API
// ============================================================

// GET /api/print/departments — 获取部门模板列表
app.get('/api/print/departments', authMiddleware, requirePermission('can_access_print'), async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    console.log('📋 [print_departments] 查询部门模板, 使用客户端:', supabaseAdmin ? 'supabaseAdmin (绕过RLS)' : 'supabase (anon)');
    const { data, error } = await client
      .from('print_departments')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) {
      console.error('❌ [print_departments] 查询失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }
    console.log('📋 [print_departments] 查询结果: ' + (data?.length || 0) + ' 条', data);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ [print_departments] 异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/print/departments — 新增部门模板（带去重）
app.post('/api/print/departments', authMiddleware, requirePermission('can_admin_print'), async (req, res) => {
  try {
    const { dept_name, machine_location, machine_number, sort_order } = req.body;
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: '服务端 Service Role 未配置，请联系管理员' });
    if (!dept_name || !dept_name.trim()) return res.status(400).json({ success: false, error: '部门名称不能为空' });

    const name = dept_name.trim();

    // 查重：已有同名部门则直接返回已有记录
    const { data: existing } = await supabaseAdmin
      .from('print_departments')
      .select('*')
      .ilike('dept_name', name)
      .limit(1);
    if (existing && existing.length > 0) {
      console.log('⚠️ [print_departments] 部门已存在，返回已有记录:', name);
      return res.json({ success: true, data: existing[0], existed: true });
    }

    const { data, error } = await supabaseAdmin
      .from('print_departments')
      .insert({ dept_name: name, machine_location: machine_location || '', machine_number: machine_number || '', sort_order: sort_order || 0 })
      .select()
      .single();
    if (error) return res.status(500).json({ success: false, error: error.message });
    console.log('✅ [print_departments] 新增部门:', name);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/print/departments/batch — 批量保存部门模板（去重）
app.post('/api/print/departments/batch', authMiddleware, requirePermission('can_admin_print'), async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: '服务端 Service Role 未配置，请联系管理员' });
    const { departments } = req.body;
    console.log('📝 [print_departments/batch] 收到请求, departments count=' + (departments?.length || 0), departments);
    if (!Array.isArray(departments) || departments.length === 0) {
      return res.status(400).json({ success: false, error: 'departments 必须是非空数组' });
    }

    // 先查出所有已有部门名
    const { data: existing, error: existErr } = await supabaseAdmin
      .from('print_departments')
      .select('dept_name');
    if (existErr) {
      console.error('❌ [print_departments/batch] 查询已有部门失败:', existErr);
      return res.status(500).json({ success: false, error: existErr.message });
    }
    console.log('📝 [print_departments/batch] 已有 ' + (existing?.length || 0) + ' 个部门:', existing?.map(d => d.dept_name));

    const existingNames = new Set((existing || []).map(d => (d.dept_name || '').trim().toLowerCase()));
    const toInsert = [];
    let skipped = 0;

    for (const d of departments) {
      const name = (d.dept_name || '').trim();
      if (!name) { skipped++; continue; }
      const key = name.toLowerCase();
      if (existingNames.has(key)) { skipped++; continue; }
      toInsert.push({
        dept_name: name,
        machine_location: d.machine_location || '',
        machine_number: d.machine_number || '',
        sort_order: d.sort_order || 0,
      });
      existingNames.add(key);
    }

    if (toInsert.length === 0) {
      console.log('📝 [print_departments/batch] 全部重名，无新增 (skipped=' + skipped + ')');
      return res.json({ success: true, count: 0, skipped, message: '所有部门已存在，无新增' });
    }

    console.log('📝 [print_departments/batch] 准备插入 ' + toInsert.length + ' 条, 跳过 ' + skipped + ' 条:', toInsert.map(d => d.dept_name));
    const { error } = await supabaseAdmin
      .from('print_departments')
      .insert(toInsert);

    if (error) {
      console.error('❌ [print_departments/batch] 插入失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('✅ [print_departments/batch] 插入成功: ' + toInsert.length + ' 条');
    res.json({ success: true, count: toInsert.length, skipped });
  } catch (err) {
    console.error('❌ [print_departments/batch] 异常:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/print/departments/:id — 删除部门模板
app.delete('/api/print/departments/:id', authMiddleware, requirePermission('can_admin_print'), async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: '服务端 Service Role 未配置，请联系管理员' });
    const { error } = await supabaseAdmin
      .from('print_departments')
      .delete()
      .eq('id', req.params.id);
    if (error) return res.status(500).json({ success: false, error: error.message });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/print/records — 保存一期核算记录（母表 + 子表）
// status: 'draft' → 一个月仅一份草稿（覆盖旧草稿）；'saved' → 正式账单
app.post('/api/print/records', authMiddleware, requirePermission('can_access_print'), async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: '服务端 Service Role 未配置，请联系管理员' });

    const {
      billing_month, invoice_total, total_bw_pages, total_color_pages, total_pages,
      bw_total_fee, color_fee, secret_fee, theoretical_total, difference,
      items, status,
    } = req.body;

    const recordStatus = status || 'saved';

    // v20.31.2: 草稿（draft / draft_invoice）统一按月份合并，保证一个月最多一条未确认草稿
    const isPendingDraft = recordStatus === 'draft' || recordStatus === 'draft_invoice';
    if (isPendingDraft && billing_month) {
      const { data: oldDrafts } = await supabaseAdmin
        .from('print_records')
        .select('id')
        .eq('billing_month', billing_month)
        .in('status', ['draft', 'draft_invoice']);

      if (oldDrafts && oldDrafts.length > 0) {
        for (const old of oldDrafts) {
          await supabaseAdmin.from('print_record_items').delete().eq('record_id', old.id);
        }
        await supabaseAdmin.from('print_records').delete()
          .eq('billing_month', billing_month)
          .in('status', ['draft', 'draft_invoice']);
        console.log('🧹 [print_records] 已删除 ' + billing_month + ' 的旧草稿 ' + oldDrafts.length + ' 条（draft/draft_invoice）');
      }
    }

    // 插入母表
    const { data: record, error: recErr } = await supabaseAdmin
      .from('print_records')
      .insert({
        billing_month, invoice_total, total_bw_pages, total_color_pages, total_pages,
        bw_total_fee, color_fee, secret_fee, theoretical_total, difference,
        created_by: req.user?.name || '',
        status: recordStatus,
      })
      .select()
      .single();
    if (recErr) return res.status(500).json({ success: false, error: recErr.message });

    // 插入子表
    const itemsWithRecord = (items || []).map(item => ({
      ...item,
      record_id: record.id,
    }));
    if (itemsWithRecord.length > 0) {
      const { error: itemErr } = await supabaseAdmin
        .from('print_record_items')
        .insert(itemsWithRecord);
      if (itemErr) return res.status(500).json({ success: false, error: itemErr.message });
    }

    console.log('✅ [print_records] ' + recordStatus + ' 已保存: ' + billing_month);
    res.json({ success: true, data: record });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/print/records/month/:month — 彻底删除整月账单（母表 + 子表）
app.delete('/api/print/records/month/:month', authMiddleware, requirePermission('can_admin_print'), async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(500).json({ success: false, error: '服务端 Service Role 未配置，请联系管理员' });
    const month = req.params.month;
    if (!month) return res.status(400).json({ success: false, error: 'month 参数必填' });

    // 查找该月所有记录
    const { data: records, error: findErr } = await supabaseAdmin
      .from('print_records')
      .select('id')
      .eq('billing_month', month);

    if (findErr) return res.status(500).json({ success: false, error: findErr.message });
    if (!records || records.length === 0) {
      return res.json({ success: true, deleted: 0, message: '该月无账单记录' });
    }

    const ids = records.map(r => r.id);

    // 删除子表
    const { error: itemErr } = await supabaseAdmin
      .from('print_record_items')
      .delete()
      .in('record_id', ids);

    if (itemErr) return res.status(500).json({ success: false, error: itemErr.message });

    // 删除母表
    const { error: recErr } = await supabaseAdmin
      .from('print_records')
      .delete()
      .in('id', ids);

    if (recErr) return res.status(500).json({ success: false, error: recErr.message });

    console.log('🗑️ [print_records] 已彻底删除 ' + month + ' 账单, 共 ' + records.length + ' 条记录');
    res.json({ success: true, deleted: records.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/print/records/check?month=YYYY-MM — v13.9：查询某月账单（saved 优先，draft 兜底）
app.get('/api/print/records/check', authMiddleware, requirePermission('can_access_print'), async (req, res) => {
  try {
    const month = req.query.month;
    if (!month) return res.status(400).json({ success: false, error: 'month 参数必填' });
    const client = supabaseAdmin || supabase;

    // v20.31.2: 不再按固定状态优先级，按 created_at 取该月最新一条（saved/draft/draft_invoice）
    const { data: record, error: recErr } = await client
      .from('print_records')
      .select('*')
      .eq('billing_month', month)
      .in('status', ['saved', 'draft', 'draft_invoice'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (recErr) {
      console.error('❌ [check] 查询母表失败:', recErr);
      return res.status(500).json({ success: false, error: recErr.message });
    }

    if (!record) {
      console.log('📅 [check] ' + month + ' 无账单（saved 或 draft）');
      return res.json({ success: true, found: false });
    }

    // 查子表明细
    const { data: items, error: itemErr } = await client
      .from('print_record_items')
      .select('*')
      .eq('record_id', record.id)
      .order('id', { ascending: true });

    if (itemErr) {
      console.error('❌ [check] 查询子表失败:', itemErr);
      return res.status(500).json({ success: false, error: itemErr.message });
    }

    console.log('📅 [check] ' + month + ' 找到账单: ¥' + record.invoice_total + ', ' + (items?.length || 0) + ' 个部门, 状态=' + record.status);
    res.json({ success: true, found: true, record, items });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/print/records/latest — v14.0：返回最近一条记录（saved / draft / draft_invoice）
app.get('/api/print/records/latest', authMiddleware, requirePermission('can_access_print'), async (req, res) => {
  try {
    const client = supabaseAdmin || supabase;
    const { data, error } = await client
      .from('print_records')
      .select('id, billing_month, status, created_at')
      .in('status', ['saved', 'draft', 'draft_invoice'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error('❌ [latest] 查询最新记录失败:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    console.log('📡 [Latest] 最新记录:', data ? `ID=${data.id} 月份=${data.billing_month} 状态=${data.status}` : '(空)');
    res.json({ success: true, latest: data || null });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// OCR 视觉识别上传（v9.0）
// ══════════════════════════════════════════════════════════════
const DASHSCOPE_VISION_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';

const ocrUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.pdf'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) return cb(null, true);
    cb(new Error('仅支持 JPG / PNG / PDF 格式的账单文件'));
  },
});

// POST /api/print/ocr — AI 视觉识别上传
app.post('/api/print/ocr', authMiddleware, requirePermission('can_access_print'), ocrUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: '请上传账单照片或 PDF 文件' });
    }

    if (!DASHSCOPE_API_KEY) {
      console.error('❌ [OCR] DASHSCOPE_API_KEY 未配置');
      return res.status(500).json({ success: false, error: 'AI 识别服务未配置，请联系管理员设置 API Key' });
    }

    // 文件转 Base64
    const mime = req.file.mimetype || 'image/jpeg';
    const b64 = req.file.buffer.toString('base64');
    const dataUri = `data:${mime};base64,${b64}`;

    console.log(`📷 [OCR] 接收文件: ${req.file.originalname} (${(req.file.size / 1024).toFixed(1)}KB), MIME: ${mime}`);

    const prompt = `你是一个高精度的表格提取助手。请严格按照物理列的相对位置提取数据。

【核心规则：无视表头，只看每行的数据列】
找到每一个部门名称（如"5 行政"、"6 数据中心"），顺着该行向右看紧挨着的两行数字（总计、大尺寸）。

对于"总计"这一行，从左到右：
- 第 1 列数字（通常最大）：是总印量，【绝对不要提取】！
- 第 2 列数字：是"黑色"印量，提取填入 bw_pages。
- 第 3 列数字：是"彩色"印量，提取填入 color_pages。

【下划线/手写优先规则】
如果发现第 2 列或第 3 列的数字有手写的下划线，或者原数字被划掉旁边写了新数字，必须提取手写或修改后的最终数字。
例如："295 被划掉手写 293"提取 293；"0 被划掉手写 2"提取 2。

【输出格式】
仅返回 JSON 数组：[{"dept_name": "行政", "bw_pages": 72, "color_pages": 0}]
不要任何解释文字。`;

    // 调用通义千问视觉模型（v16.11.2: 低温度防幻觉）
    console.log('⏳ [OCR] 正在调用 qwen4-max 视觉模型（低温度）...');
    const response = await retryRequest(() => axios.post(
      DASHSCOPE_VISION_URL,
      {
        model: 'qwen4-max',
        parameters: { temperature: 0.1 },
        input: {
          messages: [{
            role: 'user',
            content: [
              { image: dataUri },
              { text: prompt },
            ],
          }],
        },
      },
      {
        headers: {
          'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
          'Content-Type': 'application/json',
        },
        timeout: 60000,
      }
    ));

    console.log('✅ [OCR] 视觉模型响应成功');

    // 提取文本内容（multimodal 响应结构：output.choices[0].message.content 是数组）
    const outputContent = response.data?.output?.choices?.[0]?.message?.content;
    if (!outputContent) {
      console.error('❌ [OCR] 响应结构异常:', JSON.stringify(response.data).slice(0, 500));
      return res.status(500).json({ success: false, error: 'AI 模型返回数据异常，请重试' });
    }

    // content 可能是字符串或数组（multimodal 格式）
    let resultText = '';
    if (typeof outputContent === 'string') {
      resultText = outputContent;
    } else if (Array.isArray(outputContent)) {
      resultText = outputContent.map((c) => c.text || '').join('');
    }
    console.log('📝 [OCR] AI 原始响应:', resultText.slice(0, 300));

    // 解析 JSON（兼容模型返回 ```json 代码块包裹）
    let items;
    try {
      let jsonStr = resultText.trim();
      // 策略 1：提取 markdown 代码块中的 JSON
      const match = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (match) {
        jsonStr = match[1].trim();
        console.log('🔧 [OCR] 从 markdown 代码块中提取 JSON');
      }
      // 策略 2：尝试直接解析（去除可能的 BOM 和首尾空白）
      items = JSON.parse(jsonStr);
    } catch (parseErr) {
      console.error('❌ [OCR] JSON 解析失败:', parseErr.message);
      console.error('   原始文本:', resultText.slice(0, 500));
      return res.status(400).json({
        success: false,
        error: 'AI 返回格式异常，请重试。提示：确保图片清晰、表格完整。',
        rawPreview: resultText.slice(0, 200),
      });
    }

    // 校验结果格式
    if (!Array.isArray(items)) {
      console.error('❌ [OCR] 返回结果不是数组:', typeof items);
      return res.status(400).json({ success: false, error: 'AI 返回格式异常（非数组），请重试' });
    }

    // 清洗数据：确保每项有 dept_name / bw_pages / color_pages
    const cleaned = items.map((item) => ({
      dept_name: String(item.dept_name || '').trim(),
      bw_pages: parseInt(item.bw_pages, 10) || 0,
      color_pages: parseInt(item.color_pages, 10) || 0,
    })).filter((item) => item.dept_name); // 剔除空部门名

    console.log(`✅ [OCR] 识别成功: ${cleaned.length} 个部门`, cleaned);
    res.json({ success: true, items: cleaned });
  } catch (err) {
    console.error('❌ [OCR] 调用失败:', err.message);
    if (err.response) {
      console.error('   响应状态:', err.response.status);
      console.error('   响应数据:', JSON.stringify(err.response.data || {}).slice(0, 500));
    }
    res.status(500).json({ success: false, error: 'AI 识别服务调用失败: ' + (err.response?.data?.message || err.message) });
  }
});

// ══════════════════════════════════════════════════════════════
// 发票金额识别（v11.0 后端 pdf.js 解析 PDF / 图片视觉模型）
// ══════════════════════════════════════════════════════════════

/**
 * 图片发票：使用通义千问视觉模型提取金额
 */
async function extractInvoiceAmountFromImage(base64Data, mimeType) {
  const dataUri = `data:${mimeType};base64,${base64Data}`;
  const prompt = '提取这张发票的价税合计金额，仅返回纯数字。如果图片模糊无法识别，返回【无法识别】，绝对禁止猜测或编造金额。';

  console.log('⏳ [Invoice-OCR] 调用 qwen4-max 视觉模型（低温度）...');

  const response = await retryRequest(() => axios.post(
    DASHSCOPE_VISION_URL,
    {
      model: 'qwen4-max',
      input: {
        messages: [{
          role: 'user',
          content: [
            { image: dataUri },
            { text: prompt },
          ],
        }],
      },
      parameters: { temperature: 0.1 },
    },
    {
      headers: {
        'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      timeout: 60000,
    }
  ));

  const outputContent = response.data?.output?.choices?.[0]?.message?.content;
  let resultText = '';
  if (typeof outputContent === 'string') {
    resultText = outputContent;
  } else if (Array.isArray(outputContent)) {
    resultText = outputContent.map((c) => c.text || '').join('');
  }
  console.log('📝 [Invoice-OCR] 模型响应:', resultText);

  const numMatch = resultText.match(/(\d+\.?\d*)/);
  if (!numMatch) {
    throw new Error('未能识别发票金额，原始响应: ' + resultText.slice(0, 100));
  }
  return parseFloat(numMatch[1]);
}

// v16.11.1: 扫描件 PDF → 渲染为 JPG（@napi-rs/canvas + pdfjs-dist）
let canvasModule = null;
try {
  canvasModule = require('@napi-rs/canvas');
  // 注册中文字体 — pdfjs-dist 渲染 PDF 文本需要
  const { GlobalFonts } = canvasModule;
  const fontPaths = [
    { path: 'C:\\Windows\\Fonts\\msyh.ttc',  family: 'Microsoft YaHei' },
    { path: 'C:\\Windows\\Fonts\\simsun.ttc', family: 'SimSun' },
    { path: 'C:\\Windows\\Fonts\\simhei.ttf', family: 'SimHei' },
  ];
  let registered = 0;
  for (const fp of fontPaths) {
    try {
      const fs = require('fs');
      if (fs.existsSync(fp.path)) {
        GlobalFonts.registerFromPath(fp.path, { family: fp.family });
        GlobalFonts.registerFromPath(fp.path, { family: 'sans-serif' });
        registered++;
      }
    } catch (e) { console.warn('⚠️ [PDF转图] 字体注册失败:', fp.family, e.message); }
  }
  console.log(`✅ [PDF转图] @napi-rs/canvas 已加载，注册 ${registered}/${fontPaths.length} 个中文字体`);
} catch (e) {
  console.warn('⚠️ [PDF转图] @napi-rs/canvas 不可用:', e.message);
}

async function renderPdfPageToJpg(buffer, pageNum = 1) {
  if (!canvasModule) throw new Error('@napi-rs/canvas 未安装');
  const { createCanvas } = canvasModule;
  const loadingTask = getDocument({ data: new Uint8Array(buffer), ...PDFJS_LOAD_OPTIONS });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(pageNum);
  // v16.11.2: scale 提升至 3.5，确保文字清晰可辨
  const viewport = page.getViewport({ scale: 3.5 });
  const canvas = createCanvas(viewport.width, viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, viewport.width, viewport.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  // v16.11.2: 无损 PNG 防止文字细节丢失
  const pngBuffer = canvas.toBuffer('image/png');
  console.log(`🖼️ [PDF转图] 第${pageNum}页渲染完成: ${viewport.width}x${viewport.height} → ${(pngBuffer.length / 1024).toFixed(1)}KB PNG`);

  
  return pngBuffer;
}

const invoiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_UPLOAD_BYTES }, // v20.15.0: 图片 10MB / PDF 20MB
  fileFilter: (req, file, cb) => {
    const allowedExts = ['.jpg', '.jpeg', '.png', '.pdf'];
    const allowedMimes = ['image/jpeg', 'image/png', 'application/pdf'];
    const ext = path.extname(file.originalname).toLowerCase();
    // v16.8.3: 同时检查扩展名和 MIME，兼容 PDF
    if (allowedExts.includes(ext) || allowedMimes.includes(file.mimetype)) return cb(null, true);
    cb(new Error(`不支持的文件格式: ${ext} / ${file.mimetype}，仅支持 JPG/PNG/PDF`));
  },
});

// POST /api/print/ocr-invoice — AI 发票金额识别（v11.0 后端解析）
app.post('/api/print/ocr-invoice', authMiddleware, requirePermission('can_access_print'), invoiceUpload.single('file'), enforceUploadSizeLimit, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: '请上传发票照片或 PDF 文件' });
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    const isPdf = ext === '.pdf';
    console.log(`🧾 [Invoice-OCR] 接收: ${req.file.originalname} (${(req.file.size / 1024).toFixed(1)}KB)${isPdf ? ' [PDF]' : ' [图片]'}`);

    let totalAmount;

    if (isPdf) {
      // ══════ PDF：Node.js pdfjs-dist 提取文本 ══════
      console.log('📄 [Invoice-OCR] 后端提取 PDF 文本...');
      let pdfText;
      try {
        pdfText = await extractPdfText(req.file.buffer);
      } catch (pdfErr) {
        console.error('❌ [Invoice-OCR] PDF 文本提取失败:', pdfErr.message);
        return res.status(400).json({ success: false, error: 'PDF 解析失败，请确认文件为有效电子发票' });
      }

      console.log('✅ [Invoice-OCR] PDF 文本提取成功，前100字:', pdfText.slice(0, 100));
      console.log('📝 [Invoice-OCR] 全文长度:', pdfText.length, '字符');

      if (pdfText.length < 20) {
        // v16.11: 扫描件 PDF → 自动渲染为 JPG → 视觉模型兜底
        console.warn('⚠️ [Invoice-OCR] 文本过短（<20字符），触发扫描件转图兜底...');
        try {
          const jpgBuffer = await renderPdfPageToJpg(req.file.buffer, 1);
          const b64 = jpgBuffer.toString('base64');
          const mime = 'image/jpeg';
          totalAmount = await extractInvoiceAmountFromImage(b64, mime);
          console.log('✅ [Invoice-OCR] 扫描件转图成功，金额:', totalAmount);
        } catch (renderErr) {
          console.error('❌ [Invoice-OCR] 扫描件转图失败:', renderErr.message);
          return res.json({ success: false, message: '⚠️ PDF 为纯扫描件且自动转图失败，请截图后上传' });
        }
      }

      // 正则匹配"价税合计"金额
      const amountMatch = pdfText.match(/价税合计[（(]?小写[）)]?[：:]?\s*[¥￥]?\s*([\d,]+\.?\d*)/);
      const fallbackMatch = !amountMatch ? pdfText.match(/价税合计[：:]?\s*[¥￥]?\s*([\d,]+\.?\d*)/) : null;

      if (amountMatch && amountMatch[1]) {
        totalAmount = parseFloat(amountMatch[1].replace(/,/g, ''));
        console.log('✅ [Invoice-OCR] 正则(主):', amountMatch[1], '→', totalAmount);
      } else if (fallbackMatch && fallbackMatch[1]) {
        totalAmount = parseFloat(fallbackMatch[1].replace(/,/g, ''));
        console.log('✅ [Invoice-OCR] 正则(兜底):', fallbackMatch[1], '→', totalAmount);
      } else {
        // 正则失败 → LLM 文本兜底
        console.warn('⚠️ [Invoice-OCR] 正则未匹配，启用 LLM 兜底...');
        if (!DASHSCOPE_API_KEY) {
          return res.status(500).json({ success: false, error: 'AI 识别服务未配置，请联系管理员' });
        }
        try {
          const llmResult = await callAIText(
            '请从以下文本中提取发票的价税合计金额，仅返回数字。文本：' + pdfText.slice(0, 2000)
          );
          console.log('🤖 [Invoice-OCR] LLM 兜底响应:', llmResult);
          const numMatch = llmResult.match(/(\d+\.?\d*)/);
          if (!numMatch) {
            return res.status(400).json({ success: false, error: '未找到价税合计金额，请确认PDF为有效电子发票' });
          }
          totalAmount = parseFloat(numMatch[1]);
          console.log('✅ [Invoice-OCR] LLM 兜底成功:', numMatch[1], '→', totalAmount);
        } catch (llmErr) {
          console.error('❌ [Invoice-OCR] LLM 兜底也失败了:', llmErr.message);
          return res.status(400).json({ success: false, error: '未找到价税合计金额，请确认PDF为有效电子发票' });
        }
      }
    } else {
      // ══════ 图片：qwen4-max 视觉模型 ══════
      if (!DASHSCOPE_API_KEY) {
        return res.status(500).json({ success: false, error: 'AI 识别服务未配置，请联系管理员' });
      }
      const mime = req.file.mimetype || 'image/jpeg';
      const b64 = req.file.buffer.toString('base64');
      totalAmount = await extractInvoiceAmountFromImage(b64, mime);
    }

    console.log('✅ [Invoice-OCR] 最终金额:', totalAmount);
    res.json({ success: true, totalAmount });
  } catch (err) {
    console.error('❌ [Invoice-OCR] 调用失败:', err.message);
    if (err.response) {
      console.error('   HTTP 状态:', err.response.status);
      console.error('   响应体:', JSON.stringify(err.response.data || {}).slice(0, 1000));
    }
    res.status(500).json({ success: false, error: '发票识别失败: ' + (err.response?.data?.message || err.message) });
  }
});

// ══════════════════════════════════════════════════════════════
// v16.9: 通用 OCR 核心 — 文本/图片双模式 + 可自定义 Prompt
// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
// v16.11.2: Anti-Hallucination 工具
// ══════════════════════════════════════════════════════════════
const HALLUCINATION_GUARD = `你是一个严谨的 OCR 识别工具。请提取图片中的内容。
【极其重要】如果图片模糊、字迹不清，或者图片中不存在用户要求的字段，你必须严格返回【未识别】。
绝对禁止凭空捏造、猜测或使用常识补全任何公司名称、金额、手机号、日期！`;

async function callVisionStrict(dataUri, prompt) {
  const fullPrompt = HALLUCINATION_GUARD + '\n\n用户要求提取的字段：' + prompt;
  console.log('🔒 [Anti-Hallu] 低温度 + 严格 Prompt');
  const response = await retryRequest(() => axios.post(
    DASHSCOPE_VISION_URL,
    {
      model: 'qwen4-max',
      input: { messages: [{ role: 'user', content: [{ image: dataUri }, { text: fullPrompt }] }] },
      parameters: { temperature: 0.1 },
    },
    { headers: { 'Authorization': `Bearer ${DASHSCOPE_API_KEY}`, 'Content-Type': 'application/json' }, timeout: 60000 }
  ));
  const oc = response.data?.output?.choices?.[0]?.message?.content;
  if (!oc) throw new Error('AI 模型返回数据异常');
  return typeof oc === 'string' ? oc : Array.isArray(oc) ? oc.map(c => c.text || '').join('') : '';
}

function halluGuard(text) {
  // v16.11.2: 检测幻觉 — 如果模型返回的全是编造数据（非"未识别"且明显不合理），降级为提示
  if (!text || text.trim().length < 5) return '图片识别失败：模型返回为空。请确认图片清晰度。';
  // 如果所有字段都是"未识别"或全部相同，说明图片确实模糊
  const lines = text.split('\n').filter(l => l.trim());
  const unrecognizedCount = lines.filter(l => l.includes('未识别') || l.includes('无法识别')).length;
  if (unrecognizedCount >= lines.length * 0.7) {
    return text + '\n\n⚠️ 提示：大量字段无法识别，图片可能过于模糊。建议使用更高清的原件重新上传。';
  }
  return text;
}

async function ocrExtract(reqFile, prompt) {
  if (!prompt) throw new Error('缺少提取指令 (prompt)');
  if (!DASHSCOPE_API_KEY) throw new Error('AI 识别服务未配置');

  const ext = path.extname(reqFile.originalname).toLowerCase();
  const isPdf = ext === '.pdf';
  console.log(`🔍 [OCR核心] 文件: ${reqFile.originalname} (${(reqFile.size / 1024).toFixed(1)}KB)${isPdf ? ' [PDF]' : ' [图片]'}`);

  if (isPdf) {
    console.log('📄 [OCR核心] 后端提取 PDF 文本...');
    let pdfText;
    try {
      pdfText = await extractPdfText(reqFile.buffer);
    } catch (pdfErr) {
      throw new Error('PDF 解析失败: ' + pdfErr.message);
    }
    console.log('✅ [OCR核心] PDF 文本提取成功，长度:', pdfText.length, '字符');

    if (pdfText.length < 20) {
      // v16.11: 扫描件 PDF → 自动渲染为 JPG → 视觉模型兜底
      console.warn('⚠️ [OCR核心] 文本过短（<20字符），触发扫描件转图兜底...');
      try {
        const pngBuffer = await renderPdfPageToJpg(reqFile.buffer, 1);
        const b64 = pngBuffer.toString('base64');
        const dataUri = `data:image/png;base64,${b64}`;
        console.log('⏳ [OCR核心] 扫描件 PDF → 调用视觉模型（低温度+严格约束）...');
        const response = await callVisionStrict(dataUri, prompt);
        return halluGuard(response);
      } catch (renderErr) {
        console.error('❌ [OCR核心] 扫描件转图失败:', renderErr.message);
        throw new Error('PDF 为纯扫描件，且自动转图失败（' + renderErr.message + '）。请尝试截图后上传图片格式。');
      }
    }

    const fullPrompt = prompt + '\n\n以下是要识别的内容：\n' + pdfText.slice(0, 8000);
    console.log('⏳ [OCR核心] 调用文本 LLM...');
    return await callAIText(fullPrompt);
  } else {
    const mime = reqFile.mimetype || 'image/jpeg';
    const b64 = reqFile.buffer.toString('base64');
    const dataUri = `data:${mime};base64,${b64}`;
    console.log('⏳ [OCR核心] 调用视觉模型（低温度+严格约束）...');
    const result = await callVisionStrict(dataUri, prompt);
    return halluGuard(result);
  }
}

// ══════════════════════════════════════════════════════════════
// POST /api/ocr/extract — 通用 OCR 端点（v16.9）
// FormData: file + prompt  或  JSON: { text, prompt }
// ══════════════════════════════════════════════════════════════
app.post('/api/ocr/extract', authMiddleware, requirePermission('can_access_invoice'), (req, res, next) => {
  if (req.is('multipart/form-data')) {
    console.log('📥 [OCR通用] FormData 模式');
    if (!invoiceUpload) return res.status(500).json({ success: false, error: 'multer 未初始化' });
    try {
      invoiceUpload.single('file')(req, res, (err) => {
        if (err) {
          if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, error: '文件过大：图片最大 10MB，PDF 最大 20MB' });
          return res.status(400).json({ success: false, error: err.message });
        }
        next();
      });
    } catch (syncErr) {
      return res.status(500).json({ success: false, error: 'multer 异常: ' + syncErr.message });
    }
  } else {
    next();
  }
}, enforceUploadSizeLimit, async (req, res) => {
  try {
    const prompt = req.body?.prompt || req.body?.prompt_;
    if (!prompt) return res.status(400).json({ success: false, error: '请提供识别指令 (prompt)' });

    let resultText;

    if (req.file) {
      // ══ 文件上传模式：PDF 后端提取 / 图片 Base64 ══
      resultText = await ocrExtract(req.file, prompt);
    } else if (req.body?.text) {
      // ══ 纯文本模式：前端已提取文本 ══
      console.log('📝 [OCR通用] 文本模式，长度:', req.body.text.length);
      const fullPrompt = prompt + '\n\n以下是要识别的内容：\n' + req.body.text.slice(0, 8000);
      resultText = await callAIText(fullPrompt);
    } else if (req.body?.image) {
      // ══ Base64 图片模式 ══
      const dataUri = `data:${req.body.mimeType || 'image/jpeg'};base64,${req.body.image}`;
      console.log('📷 [OCR通用] Base64 图片模式，长度:', req.body.image.length);
      resultText = await callVisionStrict(dataUri, prompt);
      resultText = halluGuard(resultText);
    } else {
      return res.status(400).json({ success: false, error: '请上传文件或提供文本/图片数据' });
    }

    console.log('✅ [OCR通用] 识别完成，结果长度:', resultText?.length || 0);
    res.json({ success: true, data: { text: resultText } });
  } catch (err) {
    console.error('❌ [OCR通用] 失败:', err.message);
    res.status(500).json({ success: false, error: err.message || '识别失败' });
  }
});

// ══════════════════════════════════════════════════════════════
// POST /api/finance/invoice-ocr — v16.9: 委托至 ocrExtract 核心
// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
// POST /api/finance/invoice-ocr — v16.9: 委托至 ocrExtract 核心
// ══════════════════════════════════════════════════════════════
const INVOICE_PROMPT = `你是一个专业的财务发票识别助手。请提取以下发票的所有关键信息，按格式输出纯文本：
发票代码：...
发票号码：...
开票日期：...
校验码：...
购买方名称：...
购买方纳税人识别号：...
销售方名称：...
销售方纳税人识别号：...
金额（不含税）：...
税率：...
税额：...
价税合计（大写）：...
价税合计（小写）：...
备注：...

规则：
1. 只输出能识别到的字段，识别不到的字段输出"未识别"
2. 不要输出任何解释、前缀或后缀文字
3. 金额保留两位小数
4. 如无发票信息，输出"未检测到有效发票"`;

app.post('/api/finance/invoice-ocr', authMiddleware, requirePermission('can_access_invoice'), invoiceUpload.single('file'), enforceUploadSizeLimit, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: '请上传发票文件' });
    console.log(`🧾 [Invoice-OCR] 委托通用核心: ${req.file.originalname} (${(req.file.size / 1024).toFixed(1)}KB)`);
    const resultText = await ocrExtract(req.file, INVOICE_PROMPT);
    res.json({ success: true, data: { text: resultText } });
  } catch (err) {
    console.error('❌ [Invoice-OCR] 失败:', err.message);
    res.status(500).json({ success: false, error: err.message || '发票识别失败' });
  }
});

// ============================================================
// 定时任务：每月1号凌晨 00:00 清零本月新进人数
// ============================================================
cron.schedule('0 0 1 * *', async () => {
  console.log('📋 定时任务：每月1号清零本月新进人数');
  try {
    const { error: upsertError } = await supabase
      .from('system_config')
      .upsert({ key: 'monthly_new_employee_count', value: 0, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (upsertError) {
      console.error('❌ 本月新进人数清零失败:', upsertError.message);
    } else {
      console.log('✅ 本月新进人数清零成功');
    }
  } catch (err) {
    console.error('❌ 定时任务异常 - 本月新进人数清零失败:', err.message);
  }
});

// ============================================================
// v20.11.3：每日风险分析工作流（节点化 + 防重叠锁 + 北京时间）
// ============================================================
let isDailyWorkflowRunning = false;
let isInspectionRunning = false;

/**
 * 节点 1：全量任务风险分析
 * 逐个任务调用 AI，单条失败不会阻断后续任务。
 */
async function nodeAnalyzeAllTasks() {
  console.log('[Workflow Node] 1/5 开始：全量任务风险分析');
  let successCount = 0;
  let failCount = 0;

  try {
    const { data: tasks, error } = await supabase
      .from('tasks')
      .select('id');
    if (error) throw error;

    const taskList = tasks || [];
    console.log(`📋 任务系统分析：共 ${taskList.length} 个任务需要分析`);

    for (const task of taskList) {
      try {
        const { data: taskDetail } = await supabase
          .from('tasks')
          .select('*')
          .eq('id', task.id)
          .single();

        if (!taskDetail) {
          failCount++;
          console.warn(`⚠️ 任务 ${task.id} 不存在，跳过`);
          continue;
        }

        const { data: milestones } = await supabase
          .from('task_milestones')
          .select('*')
          .eq('task_id', task.id);
        taskDetail.milestones = milestones;

        const result = await callRiskAnalysis(taskDetail);

        const { error: updateError } = await supabase
          .from('tasks')
          .update({
            risk_score: result.riskScore,
            '风险等级': result.riskLevel,
            risk_alerts: result.riskAlerts,
            risk_analysis_updated_at: new Date().toISOString()
          })
          .eq('id', task.id);
        if (updateError) throw updateError;

        successCount++;
        console.log(`✅ 任务 ${task.id} 分析完成，风险等级: ${result.riskLevel}`);
        await new Promise(resolve => setTimeout(resolve, 1500)); // 延迟1.5秒，避免 429 限流
      } catch (err) {
        failCount++;
        console.error(`❌ 任务 ${task.id} 分析失败:`, err.message);
      }
    }
  } catch (err) {
    console.error('❌ [Workflow Node] 任务系统分析阶段失败:', err);
  }

  console.log(`✅ [Workflow Node] 1/5 完成：成功 ${successCount}，失败 ${failCount}`);
  return { successCount, failCount };
}

/**
 * 节点 2：进行中项目 AI 风险分析
 * v20.27.0：查询收窄为「项目状态 = 进行中」（仍排除已删除），
 * 返回本次分析汇总 + highRiskProjects 完整快照（供节点 5 记录巡检结果）。
 */
async function nodeAnalyzeAllProjects() {
  console.log('[Workflow Node] 2/5 开始：进行中项目 AI 风险分析');
  let totalProjects = 0;
  let successCount = 0;
  let failCount = 0;
  const highRiskProjects = [];

  try {
    const { data: projects, error } = await supabase
      .from('projects')
      .select('id, 项目名称, 项目负责人, 当前进度')
      .neq('项目状态', '已删除')
      .eq('项目状态', '进行中');
    if (error) throw error;

    const projectList = projects || [];
    totalProjects = projectList.length;
    console.log(`📋 项目系统分析：共 ${totalProjects} 个进行中项目需要分析`);

    for (let i = 0; i < projectList.length; i++) {
      const project = projectList[i];
      const index = i + 1;

      try {
        const result = await triggerProjectAIAnalysis(project.id);
        if (result?.skipped) {
          failCount++;
          console.warn(`⏭️ 项目分析 (${index}/${totalProjects}): projectId=${project.id} → ${result.reason || 'in-flight'}，跳过`);
        } else if (result.success && result.data) {
          successCount++;
          const ai = result.data;
          console.log(`🤖 项目分析 (${index}/${totalProjects}): projectId=${project.id} → 风险等级: ${ai.riskLevel}`);

          if (ai.riskLevel === '高风险' || ai.riskLevel === '极高风险') {
            const riskAlerts = Array.isArray(ai.riskAlerts) ? ai.riskAlerts : [];
            highRiskProjects.push({
              id: project.id,
              name: project['项目名称'] || `项目 #${project.id}`,
              projectLeader: project['项目负责人'] || '',
              progress: Number(project['当前进度']) || 0,
              riskLevel: ai.riskLevel,
              riskScore: ai.riskScore ?? 0,
              riskAlertsFirst: riskAlerts[0] || '',
              analysisSummary: ai.analysisSummary || '',
            });
          }
        } else {
          failCount++;
          console.warn(`⚠️ 项目分析 (${index}/${totalProjects}): projectId=${project.id} → 失败: ${result.error || '未知错误'}`);
        }
      } catch (err) {
        failCount++;
        console.error(`❌ 项目分析 (${index}/${totalProjects}): projectId=${project.id} → 异常: ${err.message}`);
      }

      if (i < projectList.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
    }
  } catch (err) {
    console.error('❌ [Workflow Node] 项目系统分析阶段失败:', err);
  }

  console.log(`✅ [Workflow Node] 2/5 完成：共 ${totalProjects} 个，成功 ${successCount}，失败 ${failCount}，高风险 ${highRiskProjects.length}`);
  return {
    total: totalProjects,
    succeeded: successCount,
    failed: failCount,
    highRiskProjects,
  };
}

/**
 * 节点 3：刷新整体风险指数与项目健康度
 */
async function nodeUpdateOverallIndexes() {
  console.log('[Workflow Node] 3/5 开始：刷新整体风险指数与项目健康度');

  try {
    await updateOverallRiskIndex();
    await updateOverallProjectHealth();
    console.log('✅ [Workflow Node] 3/5 完成：整体指数已刷新');
    return { success: true };
  } catch (err) {
    console.error('❌ [Workflow Node] 整体指数刷新失败:', err);
    return { success: false, error: err.message };
  }
}

// ============================================================
// 节点 4：生成《今日集团核心态势简报》
// ============================================================
let isDailyBriefGenerating = false;

function parseProjectAiResult(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? raw : null;
}

async function collectDailyBriefStats() {
  const [projectsRes, tasksRes, analysisRes] = await Promise.all([
    supabase.from('projects').select('*').neq('项目状态', '已删除'),
    supabase.from('tasks').select('*'),
    supabase
      .from('project_analysis_data')
      .select('id, project_id, analysis_date, gross_profit_rate')
      .eq('analysis_type', PROJECT_ANALYSIS_TYPE)
      .order('analysis_date', { ascending: false })
      .order('id', { ascending: false }),
  ]);

  if (projectsRes.error) throw projectsRes.error;
  if (tasksRes.error) {
    console.warn('⚠️ 简报统计：读取任务失败:', tasksRes.error.message);
  }
  if (analysisRes.error) {
    console.warn('⚠️ 简报统计：读取项目分析快照失败:', analysisRes.error.message);
  }

  const projects = projectsRes.data || [];
  const tasks = tasksRes.data || [];
  const analysisRows = analysisRes.data || [];

  const projectMap = new Map(
    projects.map((project) => [project.id, project]),
  );

  // 项目状态统计 & 高风险项目
  let inProgressProjects = 0;
  const highRiskProjectList = [];
  for (const project of projects) {
    const status = project['项目状态'] || '';
    if (status === '进行中') inProgressProjects += 1;

    const ai = parseProjectAiResult(project.ai_analysis_result);
    const riskLevel = ai?.riskLevel || '';
    if (riskLevel === '高风险' || riskLevel === '极高风险') {
      highRiskProjectList.push({
        name: project['项目名称'] || `项目 #${project.id}`,
        riskLevel,
      });
    }
  }

  // 取每个项目最新一条分析快照，计算整体预估利润（与 /api/stats/projects-overview 口径一致）
  const latestAnalysisMap = new Map();
  for (const row of analysisRows) {
    if (!latestAnalysisMap.has(row.project_id)) {
      latestAnalysisMap.set(row.project_id, row);
    }
  }

  let profitWeightedSum = 0;
  let profitWeightSum = 0;
  for (const project of projects) {
    const analysis = latestAnalysisMap.get(project.id);
    const rawRate = analysis?.gross_profit_rate;
    if (rawRate === null || rawRate === undefined) continue;
    const rate = Number(rawRate);
    const contractAmount = parseFloat(project['合同金额']);
    if (
      Number.isFinite(rate) &&
      Number.isFinite(contractAmount) &&
      contractAmount > 0
    ) {
      profitWeightedSum += rate * contractAmount;
      profitWeightSum += contractAmount;
    }
  }
  const estimatedProfitYuan =
    profitWeightSum > 0 ? profitWeightedSum / 100 : 0;
  const estimatedProfitWan =
    Math.round((estimatedProfitYuan / 10000) * 10) / 10;

  // 高风险任务
  const highRiskTaskList = tasks.filter((task) => {
    const level = task['风险等级'] || task.risk_level || '';
    return level === '高风险' || level === '极高风险';
  });
  const riskiestTask = [...highRiskTaskList].sort(
    (a, b) => Number(b.risk_score || 0) - Number(a.risk_score || 0),
  )[0];

  const riskiestTaskLabel = riskiestTask
    ? (() => {
        const taskName =
          riskiestTask['任务名称'] ||
          riskiestTask.task_name ||
          riskiestTask.name ||
          `任务 #${riskiestTask.id}`;
        const projectName =
          riskiestTask['所属项目'] ||
          projectMap.get(riskiestTask.project_id)?.['项目名称'] ||
          '';
        return projectName ? `${taskName}（${projectName}）` : taskName;
      })()
    : '';

  const riskiestProject =
    highRiskProjectList.find((item) => item.riskLevel === '极高风险') ||
    highRiskProjectList[0] ||
    null;

  return {
    totalProjects: projects.length,
    inProgressProjects,
    estimatedProfitWan,
    highRiskTasks: highRiskTaskList.length,
    highRiskProjects: highRiskProjectList.length,
    riskiestProjectName: riskiestProject?.name || '',
    riskiestTaskName: riskiestTaskLabel,
  };
}

async function nodeGenerateDailyBrief() {
  if (isDailyBriefGenerating) {
    return { success: false, error: '简报正在生成中，请稍候' };
  }

  isDailyBriefGenerating = true;
  console.log('[Workflow Node] 4/5 开始：生成《今日集团核心态势简报》');

  try {
    const stats = await collectDailyBriefStats();

    const prompt = `你是一名集团 CEO 的高级参谋。请根据以下数据，写一段 150 字左右的《今日集团核心态势简报》。
要求：
1. 风格精炼、犀利，直接指出问题。
2. 格式必须包含：【整体态势】（一句话总结）、【核心风险】（指出哪个项目或任务最危险）、【CEO 建议】（一句话行动指南）。
数据如下：项目总数 ${stats.totalProjects} 个，进行中 ${stats.inProgressProjects} 个，预估利润 ${stats.estimatedProfitWan} 万，高风险任务 ${stats.highRiskTasks} 个，高风险项目 ${stats.highRiskProjects} 个。${
      stats.riskiestProjectName
        ? `\n当前风险最高的项目：${stats.riskiestProjectName}。`
        : ''
    }${
      stats.riskiestTaskName
        ? `\n当前风险最高的任务：${stats.riskiestTaskName}。`
        : ''
    }
绝对禁止凭空捏造数据，所有分析必须基于以上提供的数据。`;

    const rawContent = await callAIText(prompt);
    const content = String(rawContent || '')
      .replace(/^```(?:markdown|text)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    if (!content) {
      throw new Error('AI 未返回简报内容');
    }

    const generatedAt = new Date().toISOString();
    const { error } = await supabase.from('system_config').upsert(
      {
        key: 'daily_brief',
        value: { content, generatedAt },
        updated_at: generatedAt,
      },
      { onConflict: 'key' },
    );

    if (error) throw error;

    console.log(
      `✅ [Workflow Node] 4/5 完成：简报已生成（${content.length} 字）`,
    );
    return { success: true, content, generatedAt, stats };
  } catch (err) {
    console.error('❌ [Workflow Node] 生成每日简报失败:', err);
    return { success: false, error: err.message };
  } finally {
    isDailyBriefGenerating = false;
  }
}

/** 北京日期 YYYY-MM-DD（用于巡检记录 date / 同日去重） */
function getBeijingDateString(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const pick = (type) => parts.find((part) => part.type === type)?.value || '';
    return `${pick('year')}-${pick('month')}-${pick('day')}`;
  } catch {
    return getLocalDateString(date);
  }
}

async function readInspectionLastRun() {
  try {
    const { data, error } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'inspection_last_run')
      .maybeSingle();
    if (error) {
      console.warn('⚠️ 读取 inspection_last_run 失败:', error.message);
      return null;
    }
    let value = data?.value;
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        value = null;
      }
    }
    return value && typeof value === 'object' ? value : null;
  } catch (err) {
    console.warn('⚠️ 读取 inspection_last_run 异常:', err?.message || err);
    return null;
  }
}

/**
 * 节点 5：记录巡检结果到 system_config.inspection_last_run
 * v20.27.0：不再调用钉钉 webhook（自研系统替代钉钉），同日去重避免手动触发覆盖 cron 记录。
 */
async function nodeRecordInspectionResult(summary, options = {}) {
  console.log('[Workflow Node] 5/5 开始：记录巡检结果');
  const source = options.source || summary?.source || 'cron';
  const inspectionKey = 'inspection_last_run';
  const today = getBeijingDateString();
  const runAt = new Date().toISOString();
  const projectsSummary = summary?.projects || {};
  const highRiskProjects = Array.isArray(projectsSummary.highRiskProjects)
    ? projectsSummary.highRiskProjects
    : [];
  const startedAtMs = summary?.startedAt ? Date.parse(summary.startedAt) : NaN;
  const durationMs = Number.isFinite(startedAtMs)
    ? Math.max(0, Date.now() - startedAtMs)
    : 0;

  try {
    const existing = await readInspectionLastRun();
    if (existing && existing.date === today) {
      // cron 记录优先：同一天已有 manual 记录时允许 cron 覆盖；其余同日运行直接跳过写入
      const allowCronOverwriteManual = existing.source === 'manual' && source === 'cron';
      if (!allowCronOverwriteManual) {
        const existingCount = Number(existing.highRiskCount);
        const fallbackCount = Array.isArray(existing.highRiskProjects)
          ? existing.highRiskProjects.length
          : 0;
        console.log(`📋 巡检结果同日已存在（date=${today}, source=${existing.source}），跳过重复写入`);
        return {
          success: true,
          skipped: true,
          highRiskCount: Number.isFinite(existingCount) ? existingCount : fallbackCount,
          inspectionKey,
        };
      }
    }

    const value = {
      date: today,
      runAt,
      totalProjects: Number(projectsSummary.total) || 0,
      succeeded: Number(projectsSummary.succeeded) || 0,
      failed: Number(projectsSummary.failed) || 0,
      highRiskCount: highRiskProjects.length,
      highRiskProjects,
      durationMs,
      source,
    };

    const { error } = await supabase.from('system_config').upsert(
      {
        key: inspectionKey,
        value,
        updated_at: runAt,
      },
      { onConflict: 'key' },
    );
    if (error) throw error;

    console.log(`✅ [Workflow Node] 5/5 完成：巡检结果已记录（date=${today}, source=${source}, 高风险=${highRiskProjects.length}, durationMs=${durationMs}）`);
    return {
      success: true,
      skipped: false,
      highRiskCount: highRiskProjects.length,
      inspectionKey,
    };
  } catch (err) {
    console.error('❌ [Workflow Node] 记录巡检结果失败:', err);
    return {
      success: false,
      error: err.message,
      highRiskCount: highRiskProjects.length,
      inspectionKey,
    };
  }
}

/**
 * 每日风险分析总调度：按顺序串行执行 5 个节点
 */
async function runDailyRiskWorkflow(options = {}) {
  const source = options.source || 'cron';
  if (isDailyWorkflowRunning || isInspectionRunning) {
    console.warn('⚠️ [Workflow] 上一次每日风险分析/巡检仍在运行，本次跳过');
    return { success: false, skipped: true, reason: 'running' };
  }

  isDailyWorkflowRunning = true;
  const startedAt = new Date().toISOString();
  const summary = {
    startedAt,
    source,
    tasks: null,
    projects: null,
    overall: null,
    brief: null,
    inspection: null,
    success: false,
  };

  try {
    summary.tasks = await nodeAnalyzeAllTasks();
    summary.projects = await nodeAnalyzeAllProjects();
    summary.overall = await nodeUpdateOverallIndexes();
    // v20.14.0：整体指数刷新后生成今日核心态势简报
    summary.brief = await nodeGenerateDailyBrief();
    summary.inspection = await nodeRecordInspectionResult(summary, { source });
    summary.success = true;
  } catch (err) {
    summary.error = err.message;
    console.error('❌ [Workflow] 每日风险分析工作流异常:', err);
  } finally {
    summary.finishedAt = new Date().toISOString();
    isDailyWorkflowRunning = false;
    console.log('✅ [Workflow] 每日风险分析工作流结束:', JSON.stringify(summary));
  }
  return summary;
}

/**
 * 仅项目巡检：节点 2（进行中项目 AI 分析）+ 节点 5（记录巡检结果）
 * 用于 POST /api/inspection/run 默认 scope='projects'
 */
async function runProjectsOnlyInspection(options = {}) {
  const source = options.source || 'manual';
  if (isDailyWorkflowRunning || isInspectionRunning) {
    console.warn('⚠️ [Inspection] 已有每日工作流/项目巡检在运行，本次跳过');
    return { success: false, skipped: true, reason: 'running' };
  }

  isInspectionRunning = true;
  const startedAt = new Date().toISOString();
  const summary = {
    startedAt,
    source,
    tasks: null,
    projects: null,
    overall: null,
    brief: null,
    inspection: null,
    success: false,
  };

  try {
    summary.projects = await nodeAnalyzeAllProjects();
    summary.inspection = await nodeRecordInspectionResult(summary, { source });
    summary.success = true;
  } catch (err) {
    summary.error = err.message;
    console.error('❌ [Inspection] 项目巡检异常:', err);
  } finally {
    summary.finishedAt = new Date().toISOString();
    isInspectionRunning = false;
    console.log('✅ [Inspection] 项目巡检结束:', JSON.stringify(summary));
  }
  return summary;
}

// ============================================================
// 定时任务：每天北京时间 08:30 触发全量风险分析工作流
// ============================================================
cron.schedule(
  '30 8 * * *',
  async () => {
    console.log('⏰ 定时任务启动：全量风险分析');
    await runDailyRiskWorkflow({ source: 'cron' });
  },
  { scheduled: true, timezone: 'Asia/Shanghai', noOverlap: true },
);

// ============================================================
// 周报提交提醒（每周五 16:00）
// ============================================================
cron.schedule('0 16 * * 5', async () => {
  console.log('⏰ 定时任务启动：周报提交提醒');
  try {
    // 获取所有在施项目（排除已删除和已结项）
    const { data: projects, error } = await supabase
      .from('projects')
      .select('id, 项目名称, 项目负责人, 实际项目负责人')
      .in('项目状态', ['进行中', '暂停', '规划中']);

    if (error) throw error;

    if (!projects || projects.length === 0) {
      console.log('📋 没有在施项目，跳过提醒');
      return;
    }

    // 构建消息
    const projectList = projects.map(p => {
      const leader = p['实际项目负责人'] || p['项目负责人'] || '未指定';
      return `- **${p['项目名称']}**（负责人：${leader}）`;
    }).join('\n');

    const message = `## 📋 周报提交提醒

各位项目负责人，请于今日下班前提交本周项目周报。

**在施项目列表：**
${projectList}

**提交入口：** [点击进入项目管理后台](https://dashboard.senyuzixun.com/project-manager)

⏰ 提醒时间：${new Date().toLocaleString('zh-CN')}`;

    await sendDingTalkMessage(message);
    console.log('✅ 周报提醒已发送');
  } catch (err) {
    console.error('❌ 周报提醒定时任务失败:', err);
  }
});

// ══════════════════════════════════════════════════════════════
// v20.7.0: 大屏实时聚合数据（底部跑马灯 + 合同全景滚动表）
// ══════════════════════════════════════════════════════════════

const DASHBOARD_FEED_MOCK = {
  risk: [
    {
      id: 'risk-mock-001',
      type: 'risk',
      label: '实时风险预警',
      text: '天津博苑高性能制卡材料项目进度滞后 18%，请项目负责人 24 小时内反馈纠偏计划。',
      time: '08:42',
      level: 'high',
      source: 'mock',
    },
    {
      id: 'risk-mock-002',
      type: 'risk',
      label: '实时风险预警',
      text: '3 个项目回款率低于 50%，资金盘压力上升，请经营部门重点关注。',
      time: '10:28',
      level: 'medium',
      source: 'mock',
    },
    {
      id: 'risk-mock-003',
      type: 'risk',
      label: '实时风险预警',
      text: '2 个高风险任务已超过计划结束时间仍未完成，请责任人今日内更新进展。',
      time: '11:16',
      level: 'high',
      source: 'mock',
    },
  ],
  notice: [
    {
      id: 'notice-mock-001',
      type: 'notice',
      label: '工作台公告',
      text: '关于 2026 年财务核算的通知：请各部门于 12 月 20 日前完成费用归集、发票补录与凭证归档。',
      time: '09:10',
      source: 'mock',
    },
    {
      id: 'notice-mock-002',
      type: 'notice',
      label: '工作台公告',
      text: '2026 年度项目档案归档检查将于下周启动，请各项目负责人提前完成资料自查。',
      time: '11:02',
      source: 'mock',
    },
    {
      id: 'notice-mock-003',
      type: 'notice',
      label: '工作台公告',
      text: '第四季度安全生产与廉洁从业培训报名已开放，请各部门于本周五前完成报名。',
      time: '11:40',
      source: 'mock',
    },
  ],
  news: [
    {
      id: 'news-mock-001',
      type: 'news',
      label: '森宇官网新闻',
      text: '集团中标天津滨海高新区 2026 年度全过程工程咨询项目，合同额 1,200 万元。',
      time: '10:05',
      source: 'mock',
    },
    {
      id: 'news-mock-002',
      type: 'news',
      label: '森宇官网新闻',
      text: '森宇集团获评天津市工程咨询行业信用评价 AAA 级，连续三年保持行业前列。',
      time: '11:36',
      source: 'mock',
    },
    {
      id: 'news-mock-003',
      type: 'news',
      label: '森宇官网新闻',
      text: '集团召开 2026 年度经营工作会，明确“稳增长、提质量、控风险”年度主线。',
      time: '12:08',
      source: 'mock',
    },
  ],
};

function isMissingDashboardRelation(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|Could not find the table|schema cache/i.test(message)
  );
}

/** 大屏时间统一格式：MM-DD HH:mm（北京时间） */
function formatDashboardFeedTime(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16);
  try {
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(date)
      .reduce((acc, part) => {
        acc[part.type] = part.value;
        return acc;
      }, {});
    return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  } catch {
    return date.toISOString().slice(5, 16).replace('T', ' ');
  }
}

/** 真实数据不足 3 条时，用业务 Mock 补齐，保证大屏三类播报始终完整 */
function padDashboardFeedItems(realItems, mockItems) {
  const result = [];
  const usedIds = new Set();

  for (const item of realItems || []) {
    if (result.length >= 3) break;
    if (!item || !item.id || usedIds.has(item.id)) continue;
    usedIds.add(item.id);
    result.push(item);
  }

  for (const item of mockItems || []) {
    if (result.length >= 3) break;
    const fallback = { ...item, id: `${item.id}-fallback` };
    if (usedIds.has(fallback.id)) continue;
    usedIds.add(fallback.id);
    result.push(fallback);
  }

  return result;
}

/** 最新高风险预警：优先取 tasks 高风险任务 + projects AI 高风险快照 */
async function loadDashboardRiskFeed() {
  const items = [];

  try {
    const { data: tasks, error } = await supabase
      .from('tasks')
      .select('id, 任务名称, 所属项目, 责任人, 风险等级, "当前进度(%)", created_at')
      .in('风险等级', ['高风险', '极高风险'])
      .order('created_at', { ascending: false })
      .limit(10);

    if (error) {
      console.warn('⚠️ [DashboardFeed] 查询高风险任务失败:', error.message);
    } else {
      for (const task of tasks || []) {
        const level = task['风险等级'] || '高风险';
        items.push({
          id: `risk-task-${task.id}`,
          type: 'risk',
          label: '实时风险预警',
          text: `${task['任务名称'] || '未命名任务'}：风险等级 ${level}，当前进度 ${
            Number(task['当前进度(%)']) || 0
          }%${task['所属项目'] ? `，所属项目「${task['所属项目']}」` : ''}${
            task['责任人'] ? `，责任人 ${task['责任人']}` : ''
          }，请及时跟进。`,
          time: formatDashboardFeedTime(task.created_at),
          level: level === '极高风险' ? 'high' : 'medium',
          timestamp: task.created_at || null,
          source: 'db',
          // v20.8.1：跑马灯下钻 — 关联任务
          entityType: 'task',
          entityId: task.id,
        });
      }
    }
  } catch (err) {
    console.warn('⚠️ [DashboardFeed] 高风险任务聚合异常:', err?.message || err);
  }

  try {
    const { data: projects, error } = await supabase
      .from('projects')
      .select('id, 项目名称, ai_analysis_result')
      .neq('项目状态', '已删除')
      .order('id', { ascending: false })
      .limit(100);

    if (error) {
      console.warn('⚠️ [DashboardFeed] 查询项目风险快照失败:', error.message);
    } else {
      for (const project of projects || []) {
        const ai = project.ai_analysis_result;
        if (!ai || typeof ai !== 'object') continue;

        const level = ai.riskLevel || '';
        if (level !== '高风险' && level !== '极高风险') continue;

        const alert =
          (Array.isArray(ai.riskAlerts) && ai.riskAlerts[0]) ||
          ai.analysisSummary ||
          `项目风险等级为${level}`;

        const timestamp = ai.analyzedAt || ai.updatedAt || null;
        items.push({
          id: `risk-project-${project.id}`,
          type: 'risk',
          label: '实时风险预警',
          text: `${project['项目名称'] || '未命名项目'}：${alert}`,
          time: formatDashboardFeedTime(timestamp),
          level: level === '极高风险' ? 'high' : 'medium',
          timestamp,
          source: 'db',
          // v20.8.1：跑马灯下钻 — 关联项目
          entityType: 'project',
          entityId: project.id,
        });
      }
    }
  } catch (err) {
    console.warn('⚠️ [DashboardFeed] 项目风险聚合异常:', err?.message || err);
  }

  items.sort(
    (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0),
  );

  return items.slice(0, 3).map(({ timestamp, ...item }) => ({
    ...item,
    time: item.time || '实时',
  }));
}

/**
 * 最新工作台公告
 * 数据源优先级：
 * 1. announcements 表（预留扩展点，可用 ANNOUNCEMENTS_TABLE 覆盖表名）
 * 2. system_config.global_announcement（当前已存在的真实公告配置）
 * 3. 业务 Mock（由调用方补齐）
 */
async function loadDashboardNoticeFeed() {
  const tableName = process.env.ANNOUNCEMENTS_TABLE || 'announcements';

  try {
    const { data, error } = await supabase
      .from(tableName)
      .select('*')
      .order('created_at', { ascending: false })
      .limit(3);

    if (error) {
      if (!isMissingDashboardRelation(error)) {
        console.warn(`⚠️ [DashboardFeed] 查询 ${tableName} 失败:`, error.message);
      }
    } else if (Array.isArray(data) && data.length > 0) {
      return data
        .map((row, index) => {
          const title = row.title || row.notice_title || row.subject || '';
          const content = row.content || row.body || row.notice_content || '';
          return {
            id: `notice-table-${row.id ?? index}`,
            type: 'notice',
            label: '工作台公告',
            text: content ? (title ? `${title}：${content}` : content) : title,
            time: formatDashboardFeedTime(
              row.published_at || row.created_at || row.updated_at,
            ),
            source: 'db',
          };
        })
        .filter((item) => item.text)
        .slice(0, 3);
    }
  } catch (err) {
    console.warn('⚠️ [DashboardFeed] announcements 表聚合异常:', err?.message || err);
  }

  try {
    const { data, error } = await supabase
      .from('system_config')
      .select('value')
      .eq('key', 'global_announcement')
      .maybeSingle();

    if (error) {
      console.warn('⚠️ [DashboardFeed] 查询公告配置失败:', error.message);
    } else if (data?.value) {
      const list = Array.isArray(data.value)
        ? data.value
        : [{ id: 1, title: String(data.value), date: new Date().toISOString() }];

      return list
        .slice(0, 3)
        .map((item, index) => ({
          id: `notice-config-${item.id ?? index}`,
          type: 'notice',
          label: '工作台公告',
          text: item.title || item.content || String(item || ''),
          time:
            formatDashboardFeedTime(item.date || item.published_at || item.created_at) ||
            '今日',
          source: 'db',
        }))
        .filter((item) => item.text);
    }
  } catch (err) {
    console.warn('⚠️ [DashboardFeed] 公告配置聚合异常:', err?.message || err);
  }

  return [];
}

/**
 * 最新森宇官网新闻
 *
 * 当前按需求使用符合业务逻辑的 Mock 抓取结果。
 * 扩展点：后续接入官网 RSS / 爬虫时，在此函数内替换为真实请求与解析，
 * 保持返回结构 { id, type, label, text, time } 不变即可。
 */
async function loadDashboardNewsFeed() {
  return DASHBOARD_FEED_MOCK.news.map((item) => ({ ...item }));
}

function interleaveDashboardFeed(risk, notice, news) {
  const merged = [];
  const max = Math.max(risk.length, notice.length, news.length);
  for (let i = 0; i < max; i += 1) {
    if (risk[i]) merged.push(risk[i]);
    if (notice[i]) merged.push(notice[i]);
    if (news[i]) merged.push(news[i]);
  }
  return merged;
}

// GET /api/dashboard/realtime-feed — 底部跑马灯实时聚合
app.get('/api/dashboard/realtime-feed', authMiddleware, requireNonGuest, async (req, res) => {
  try {
    const [realRisk, realNotice, realNews] = await Promise.all([
      loadDashboardRiskFeed(),
      loadDashboardNoticeFeed(),
      loadDashboardNewsFeed(),
    ]);

    const risk = padDashboardFeedItems(realRisk, DASHBOARD_FEED_MOCK.risk);
    const notice = padDashboardFeedItems(realNotice, DASHBOARD_FEED_MOCK.notice);
    const news = padDashboardFeedItems(realNews, DASHBOARD_FEED_MOCK.news);

    const data = interleaveDashboardFeed(risk, notice, news);

    console.log(
      `📡 [DashboardFeed] 风险 ${risk.filter((i) => i.source === 'db').length} 条真实 / ` +
        `公告 ${notice.filter((i) => i.source === 'db').length} 条真实 / ` +
        `新闻 ${news.length} 条`,
    );

    res.json({
      success: true,
      data,
      meta: {
        generatedAt: new Date().toISOString(),
        counts: { risk: risk.length, notice: notice.length, news: news.length },
      },
    });
  } catch (err) {
    console.error('❌ [DashboardFeed] 聚合实时播报失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

function getContractHealth(status) {
  const text = String(status || '');
  if (!text) return '关注';
  if (/履行中|执行中|进行中|正常|有效|生效|完成|已结清|已归档/.test(text)) return '健康';
  if (/终止|解除|违约|风险|逾期|异常/.test(text)) return '风险';
  return '关注';
}

// GET /api/dashboard/contracts-panorama — 2026 年金额 TOP20 合同全景
app.get('/api/dashboard/contracts-panorama', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) {
      return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    }

    const requestedYear = Number(req.query.year) || 2026;
    const selectFields =
      'id, contract_code, contract_name, client_name, amount_total, amount_contract, amount_original, project_area, status, sign_date, contract_year';

    const orderOptions = { ascending: false, nullsFirst: false };

    // 1) 优先按 contract_year 精确匹配
    let { data, error } = await supabase
      .from('contracts')
      .select(selectFields)
      .eq('contract_year', requestedYear)
      .order('amount_total', orderOptions)
      .limit(20);

    if (error) throw error;

    let matchedYear = requestedYear;
    let fallbackReason = null;

    // 2) contract_year 未回填时，按签约日期兜底
    if (!Array.isArray(data) || data.length === 0) {
      const startDate = `${requestedYear}-01-01`;
      const endDate = `${requestedYear}-12-31`;
      const fallback = await supabase
        .from('contracts')
        .select(selectFields)
        .gte('sign_date', startDate)
        .lte('sign_date', endDate)
        .order('amount_total', orderOptions)
        .limit(20);

      if (fallback.error) throw fallback.error;
      data = fallback.data || [];
      fallbackReason = 'sign_date';
    }

    // 3) 该年度仍无数据时，退回全量金额 TOP20，并标记年份未命中
    if (!Array.isArray(data) || data.length === 0) {
      const fallback = await supabase
        .from('contracts')
        .select(selectFields)
        .order('amount_total', orderOptions)
        .limit(20);

      if (fallback.error) throw fallback.error;
      data = fallback.data || [];
      matchedYear = null;
      fallbackReason = 'all-years';
    }

    const rows = (data || []).map((row) => {
      const rawAmount = Number(
        row.amount_total ?? row.amount_contract ?? row.amount_original ?? 0,
      );
      const amountWan = Number.isFinite(rawAmount)
        ? Math.round((rawAmount / 10000) * 100) / 100
        : 0;

      return {
        id: row.id,
        clientName: row.client_name || '未填写甲方',
        contractName: row.contract_name || row.contract_code || `合同 ${row.id}`,
        contractAmountWan: amountWan,
        district: row.project_area || '未标注区域',
        projectStatus: row.status || '状态未知',
        health: getContractHealth(row.status),
        signDate: row.sign_date || null,
        contractYear: row.contract_year ?? null,
      };
    });

    const amountTotalWan =
      Math.round(rows.reduce((sum, row) => sum + row.contractAmountWan, 0) * 100) /
      100;

    console.log(
      `📑 [DashboardFeed] 合同全景 year=${requestedYear} → ${rows.length} 条` +
        `${fallbackReason ? `（兜底：${fallbackReason}）` : ''}`,
    );

    res.json({
      success: true,
      data: rows,
      meta: {
        requestedYear,
        year: matchedYear,
        count: rows.length,
        amountTotalWan,
        fallbackReason,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('❌ [DashboardFeed] 合同全景查询失败:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// v17.2: 合同台账 API（contracts / receivables / payables / supplements）
// ══════════════════════════════════════════════════════════════

// GET /api/contracts/years — 获取所有去重合同年份
// 用 SQL DISTINCT 在 DB 层去重，不拉全表数据到 Node.js
app.get('/api/contracts/years', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    const { data, error } = await supabase
      .from('contracts')
      .select('contract_year')
      .not('contract_year', 'is', null);

    if (error) throw error;

    // DB 层 SELECT DISTINCT 无法直接用 supabase-js，用 Set 在内存去重（size ≤ 唯一年份数，远小于 3619 行）
    const years = [...new Set((data || []).map(r => r.contract_year).filter(Boolean))].sort((a, b) => b - a);
    res.json({ success: true, data: years });
  } catch (err) {
    console.error('❌ 获取合同年份失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/contracts/search?keyword=&limit=20 — 远程搜索（Combobox 用）
app.get('/api/contracts/search', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    const keyword = (req.query.keyword || '').trim();
    const limit = Math.min(parseInt(req.query.limit) || 20, 50);

    if (!keyword) {
      return res.json({ success: true, data: [] });
    }

    const kw = keyword.replace(/%/g, '\\%').replace(/_/g, '\\_');
    const { data, error } = await supabase
      .from('contracts')
      .select('id, contract_code, contract_name, client_name')
      .or(`contract_name.ilike.%${kw}%,contract_code.ilike.%${kw}%,client_name.ilike.%${kw}%`)
      .order('sign_date', { ascending: false })
      .limit(limit);

    if (error) throw error;

    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 搜索合同失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/contracts — 分页列表
app.get('/api/contracts', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);
    const year = parseInt(req.query.year) || null;
    const keyword = (req.query.keyword || '').trim();
    const offset = (page - 1) * limit;

    let query = supabase
      .from('contracts')
      .select('id, contract_code, contract_name, client_name, amount_total, sign_date, contract_year', { count: 'exact' });

    if (year) {
      query = query.eq('contract_year', year);
    }
    if (keyword) {
      const kw = keyword.replace(/%/g, '\\%').replace(/_/g, '\\_');
      query = query.or(`contract_name.ilike.%${kw}%,contract_code.ilike.%${kw}%,client_name.ilike.%${kw}%`);
    }

    query = query.order('sign_date', { ascending: false }).range(offset, offset + limit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    console.log(`📑 GET /api/contracts page=${page} limit=${limit} year=${year || '-'} keyword="${keyword}" → ${data?.length || 0} rows, total=${count}`);
    res.json({ success: true, data: data || [], total: count || 0 });
  } catch (err) {
    console.error('❌ 获取合同列表失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/contracts/:id — 合同详情（含补充协议）
app.get('/api/contracts/:id', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, error: '无效的合同 ID' });
    }

    const { data: contract, error } = await supabase
      .from('contracts')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '合同不存在' });
      }
      throw error;
    }

    // 一并查询补充协议
    const { data: supplements, error: suppErr } = await supabase
      .from('contract_supplements')
      .select('*')
      .eq('contract_id', id)
      .order('sign_date', { ascending: false });

    if (suppErr) {
      console.warn(`⚠️ 查询补充协议失败: ${suppErr.message}`);
    }

    console.log(`📑 GET /api/contracts/${id} — ${contract.contract_name}`);
    res.json({
      success: true,
      data: contract,
      supplements: supplements || [],
    });
  } catch (err) {
    console.error('❌ 获取合同详情失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/contracts/:id/receivables — 应收款子表全量
app.get('/api/contracts/:id/receivables', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, error: '无效的合同 ID' });
    }

    const { data, error } = await supabase
      .from('contract_receivables')
      .select('*')
      .eq('contract_id', id)
      .order('invoice_date', { ascending: false });

    if (error) throw error;

    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 获取应收款失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/contracts/:id/payables — 应付款子表全量
app.get('/api/contracts/:id/payables', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, error: '无效的合同 ID' });
    }

    const { data, error } = await supabase
      .from('contract_payables')
      .select('*')
      .eq('contract_id', id)
      .order('id', { ascending: true });

    if (error) throw error;

    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 获取应付款失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════
// v17.3: 合同 CRUD API
// ══════════════════════════════════════════════════════════════

// POST /api/contracts — 创建合同
app.post('/api/contracts', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const { contract_name, contract_code } = req.body;
    if (!contract_name) {
      return res.status(400).json({ success: false, error: '合同名称不能为空' });
    }
    const record = {};
    const allowedCols = [
      'contract_name','contract_code','contract_full_code','total_word_data','total_sequence',
      'contract_year','client_name','party_b','party_b_manager','party_a_manager',
      'cooperating_unit','sign_date','receive_date','effective_date','expire_date',
      'validity_period','status','settle_status','payment_type',
      'investment_nature','service_categories','project_domain','project_category',
      'project_scale','project_area','contract_department','contract_type','contract_mode',
      'amount_original','amount_total','amount_contract','investment_amount',
      'amount_management','amount_supervision','amount_tech','amount_bidding','amount_cost','amount_appraisal',
      'service_content','payment_terms','settlement_terms','key_terms',
      'keywords','remarks','attachment_urls','creator',
    ];
    for (const col of allowedCols) {
      if (req.body[col] !== undefined) record[col] = req.body[col];
    }
    const { data, error } = await supabase.from('contracts').insert(record).select().single();
    if (error) throw error;
    console.log(`✅ 合同已创建 id=${data.id} ${data.contract_code}`);
    res.status(201).json({ success: true, data });
  } catch (err) {
    console.error('❌ 创建合同失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/contracts/:id — 更新合同
app.put('/api/contracts/:id', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ success: false, error: '无效 ID' });
    const record = {};
    const allowedCols = [
      'contract_name','contract_code','contract_full_code','total_word_data','total_sequence',
      'contract_year','client_name','party_b','party_b_manager','party_a_manager',
      'cooperating_unit','sign_date','receive_date','effective_date','expire_date',
      'validity_period','status','settle_status','payment_type',
      'investment_nature','service_categories','project_domain','project_category',
      'project_scale','project_area','contract_department','contract_type','contract_mode',
      'amount_original','amount_total','amount_contract','investment_amount',
      'amount_management','amount_supervision','amount_tech','amount_bidding','amount_cost','amount_appraisal',
      'service_content','payment_terms','settlement_terms','key_terms',
      'keywords','remarks','attachment_urls','creator',
    ];
    for (const col of allowedCols) {
      if (req.body[col] !== undefined) record[col] = req.body[col];
    }
    const { data, error } = await supabase.from('contracts').update(record).eq('id', id).select().single();
    if (error) throw error;
    console.log(`✅ 合同已更新 id=${id}`);
    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ 更新合同失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/contracts/:id — 删除合同（CASCADE 清理子表）
app.delete('/api/contracts/:id', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ success: false, error: '无效 ID' });
    const { error } = await supabase.from('contracts').delete().eq('id', id);
    if (error) throw error;
    console.log(`🗑️ 合同已删除 id=${id}`);
    res.json({ success: true, message: '合同已删除' });
  } catch (err) {
    console.error('❌ 删除合同失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/contracts/:id/receivables — 新增应收记录
app.post('/api/contracts/:id/receivables', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const contract_id = parseInt(req.params.id);
    if (isNaN(contract_id)) return res.status(400).json({ success: false, error: '无效 ID' });
    const record = { contract_id };
    const cols = ['invoice_date','invoice_content','invoice_info','invoice_amount','receive_date','receive_amount','client_name','department','business_line','remark'];
    for (const c of cols) { if (req.body[c] !== undefined) record[c] = req.body[c]; }
    const { data, error } = await supabase.from('contract_receivables').insert(record).select().single();
    if (error) throw error;
    res.status(201).json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增应收失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/contracts/:id/payables — 新增应付记录
app.post('/api/contracts/:id/payables', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const contract_id = parseInt(req.params.id);
    if (isNaN(contract_id)) return res.status(400).json({ success: false, error: '无效 ID' });
    const record = { contract_id };
    const cols = ['payment_item','invoice_content','invoice_info','payment_condition','payment_ratio','expected_payment_date','amount','paid_amount','remain_amount'];
    for (const c of cols) { if (req.body[c] !== undefined) record[c] = req.body[c]; }
    const { data, error } = await supabase.from('contract_payables').insert(record).select().single();
    if (error) throw error;
    res.status(201).json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增应付失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/contracts/:id/supplements — 新增补充协议
app.post('/api/contracts/:id/supplements', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const contract_id = parseInt(req.params.id);
    if (isNaN(contract_id)) return res.status(400).json({ success: false, error: '无效 ID' });
    const record = { contract_id };
    const cols = ['supplement_name','project_name','contract_code','client_name','total_investment','scale','validity_period','amount','sign_date','business_line','remark'];
    for (const c of cols) { if (req.body[c] !== undefined) record[c] = req.body[c]; }
    const { data, error } = await supabase.from('contract_supplements').insert(record).select().single();
    if (error) throw error;
    res.status(201).json({ success: true, data });
  } catch (err) {
    console.error('❌ 新增补充协议失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/contracts/:id/receivables/:subId — 修改应收记录
app.put('/api/contracts/:id/receivables/:subId', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const subId = parseInt(req.params.subId);
    if (isNaN(subId)) return res.status(400).json({ success: false, error: '无效子记录 ID' });
    const record = {};
    const cols = ['invoice_date','invoice_content','invoice_info','invoice_amount','receive_date','receive_amount','client_name','department','business_line','remark'];
    for (const c of cols) { if (req.body[c] !== undefined) record[c] = req.body[c]; }
    const { data, error } = await supabase.from('contract_receivables').update(record).eq('id', subId).select().single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) { console.error('❌ 修改应收失败:', err.message); res.status(500).json({ success: false, error: err.message }); }
});

// DELETE /api/contracts/:id/receivables/:subId — 删除应收记录
app.delete('/api/contracts/:id/receivables/:subId', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const subId = parseInt(req.params.subId);
    if (isNaN(subId)) return res.status(400).json({ success: false, error: '无效子记录 ID' });
    const { error } = await supabase.from('contract_receivables').delete().eq('id', subId);
    if (error) throw error;
    res.json({ success: true, message: '已删除' });
  } catch (err) { console.error('❌ 删除应收失败:', err.message); res.status(500).json({ success: false, error: err.message }); }
});

// PUT /api/contracts/:id/payables/:subId — 修改应付记录
app.put('/api/contracts/:id/payables/:subId', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const subId = parseInt(req.params.subId);
    if (isNaN(subId)) return res.status(400).json({ success: false, error: '无效子记录 ID' });
    const record = {};
    const cols = ['payment_item','invoice_content','invoice_info','payment_condition','payment_ratio','expected_payment_date','amount','paid_amount','remain_amount'];
    for (const c of cols) { if (req.body[c] !== undefined) record[c] = req.body[c]; }
    const { data, error } = await supabase.from('contract_payables').update(record).eq('id', subId).select().single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) { console.error('❌ 修改应付失败:', err.message); res.status(500).json({ success: false, error: err.message }); }
});

// DELETE /api/contracts/:id/payables/:subId — 删除应付记录
app.delete('/api/contracts/:id/payables/:subId', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const subId = parseInt(req.params.subId);
    if (isNaN(subId)) return res.status(400).json({ success: false, error: '无效子记录 ID' });
    const { error } = await supabase.from('contract_payables').delete().eq('id', subId);
    if (error) throw error;
    res.json({ success: true, message: '已删除' });
  } catch (err) { console.error('❌ 删除应付失败:', err.message); res.status(500).json({ success: false, error: err.message }); }
});

// PUT /api/contracts/:id/supplements/:subId — 修改补充协议
app.put('/api/contracts/:id/supplements/:subId', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const subId = parseInt(req.params.subId);
    if (isNaN(subId)) return res.status(400).json({ success: false, error: '无效子记录 ID' });
    const record = {};
    const cols = ['supplement_name','project_name','contract_code','client_name','total_investment','scale','validity_period','amount','sign_date','business_line','remark'];
    for (const c of cols) { if (req.body[c] !== undefined) record[c] = req.body[c]; }
    const { data, error } = await supabase.from('contract_supplements').update(record).eq('id', subId).select().single();
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) { console.error('❌ 修改补充协议失败:', err.message); res.status(500).json({ success: false, error: err.message }); }
});

// DELETE /api/contracts/:id/supplements/:subId — 删除补充协议
app.delete('/api/contracts/:id/supplements/:subId', authMiddleware, requirePermission('can_edit_contract'), async (req, res) => {
  try {
    if (!canEditContract(req)) return res.status(403).json({ success: false, error: '无权限编辑合同台账' });
    const subId = parseInt(req.params.subId);
    if (isNaN(subId)) return res.status(400).json({ success: false, error: '无效子记录 ID' });
    const { error } = await supabase.from('contract_supplements').delete().eq('id', subId);
    if (error) throw error;
    res.json({ success: true, message: '已删除' });
  } catch (err) { console.error('❌ 删除补充协议失败:', err.message); res.status(500).json({ success: false, error: err.message }); }
});

// GET /api/contracts/:id/file-fees — 文件费记录
app.get('/api/contracts/:id/file-fees', authMiddleware, requirePermission('can_view_contract'), async (req, res) => {
  try {
    if (!canViewContract(req)) return res.status(403).json({ success: false, error: '无权限查看合同台账' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ success: false, error: '无效 ID' });
    // 先查合同编号
    const { data: contract } = await supabase.from('contracts').select('contract_code').eq('id', id).single();
    if (!contract) return res.status(404).json({ success: false, error: '合同不存在' });
    const { data, error } = await supabase.from('contract_file_fees').select('*').eq('contract_code', contract.contract_code).order('invoice_date', { ascending: false });
    if (error) throw error;
    res.json({ success: true, data: data || [] });
  } catch (err) { console.error('❌ 获取文件费失败:', err.message); res.status(500).json({ success: false, error: err.message }); }
});

// ══════════════════════════════════════════════════════════════
// v18.1: 人员与权限管理 API（仅 super_admin / sys_admin 可访问）
// ══════════════════════════════════════════════════════════════

// v18.5.2: 模块管理员可见的最小用户字段集合
// 禁止返回 role / status / user_id / union_id / can_admin_* 等敏感字段。
const MODULE_ADMIN_USER_SELECT =
  'id, name, department, can_view_contract, can_edit_contract, can_view_kb, can_edit_kb';

/** 按模块管理员可见字段裁剪单个用户对象（用于 PUT 响应） */
function pickModuleAdminUserFields(user) {
  if (!user) return user;
  return {
    id: user.id,
    name: user.name,
    department: user.department,
    can_view_contract: user.can_view_contract,
    can_edit_contract: user.can_edit_contract,
    can_view_kb: user.can_view_kb,
    can_edit_kb: user.can_edit_kb,
  };
}

// GET /api/sys-users — 获取用户列表，支持 keyword 搜索
// v18.5.2: 超级管理员返回完整字段；模块管理员只返回人员展示/授权所需的最小字段，
//          绝不返回 role / status / user_id / can_admin_* 等敏感信息。
app.get('/api/sys-users', authMiddleware, async (req, res) => {
  try {
    if (!canManageUsers(req)) {
      return res.status(403).json({ success: false, error: '仅超级管理员或模块管理员可访问' });
    }

    const isSuperAdminUser = req.user.role === 'super_admin';
    const keyword = (req.query.keyword || '').trim();

    let query = supabase
      .from('sys_users')
      .select(isSuperAdminUser ? '*' : MODULE_ADMIN_USER_SELECT)
      .order('id', { ascending: true });

    if (keyword) {
      const kw = keyword.replace(/%/g, '\\%').replace(/_/g, '\\_');
      query = query.or(`name.ilike.%${kw}%,department.ilike.%${kw}%`);
    }

    const { data, error } = await query;
    if (error) throw error;

    console.log(
      `👥 GET /api/sys-users keyword="${keyword}" → ${(data || []).length} rows` +
      ` | viewer=${req.user.name || req.user.user_id || '?'} role=${req.user.role}` +
      ` | fields=${isSuperAdminUser ? 'FULL' : 'MODULE_ADMIN_LIMITED'}`
    );
    res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('❌ 获取用户列表失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/sys-users/:id — 修改用户权限（含审计日志）
app.put('/api/sys-users/:id', authMiddleware, requireSuperAdmin, async (req, res) => {
  try {
    if (!canManageUsers(req)) {
      return res.status(403).json({ success: false, error: '仅超级管理员或模块管理员可访问' });
    }

    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, error: '无效的用户 ID' });
    }

    // 先查出旧值（用于审计日志）
    const { data: oldUser, error: fetchErr } = await supabase
      .from('sys_users')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchErr) {
      if (fetchErr.code === 'PGRST116') {
        return res.status(404).json({ success: false, error: '用户不存在' });
      }
      throw fetchErr;
    }

    // 允许更新的字段白名单（v18.5 增加使用权限字段）
    const allowedFields = [
      'role', 'status',
      'can_view_contract', 'can_edit_contract',
      'can_view_kb', 'can_edit_kb',
      'can_access_print', 'can_access_invoice',
      'can_admin_contract', 'can_admin_kb',
      'can_admin_basic_data',
      'department', 'position',
    ];
    const record = {};
    const changes = [];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined && req.body[field] !== oldUser[field]) {
        record[field] = req.body[field];
        changes.push(`${field}: "${oldUser[field]}" → "${req.body[field]}"`);
      }
    }

    if (Object.keys(record).length === 0) {
      // v18.5.2: 模块管理员不得通过「无变更」响应拿到完整用户行
      return res.json({
        success: true,
        message: '无变更',
        data: isSuperAdmin(req) ? oldUser : pickModuleAdminUserFields(oldUser),
      });
    }

    // v18.3 防越权：模块管理员只能修改自己模块对应的权限字段
    const permittedFields = getAllowedUpdateFields(req);
    const forbiddenFields = Object.keys(record).filter((f) => !permittedFields.includes(f));
    if (forbiddenFields.length > 0) {
      console.warn(`⛔ 越权修改被拒绝: role=${req.user.role} 尝试修改 ${forbiddenFields.join(', ')}`);
      return res.status(403).json({
        success: false,
        error: `无权修改字段: ${forbiddenFields.join(', ')}`,
      });
    }

    // ═══ v18.6: 同名双号同步 — 钉钉普通号 / 企业专属号 ═══
    // 例：孙静 ↔ 孙静（企业）。大部分员工只有一个号，查不到就安静跳过。
    const rawName = (oldUser.name || '').trim();
    const enterpriseMatch = rawName.match(/^(.*?)[（(]企业[）)]$/);
    const siblingName = enterpriseMatch
      ? enterpriseMatch[1].trim()
      : `${rawName}（企业）`;

    let siblingUser = null;
    if (rawName && siblingName) {
      try {
        const { data: siblingRows, error: siblingErr } = await supabase
          .from('sys_users')
          .select('id, name, user_id')
          .eq('name', siblingName)
          .neq('id', id);

        if (siblingErr) {
          console.warn('⚠️ 同名账号查询失败（跳过同步）:', siblingErr.message);
        } else if (siblingRows && siblingRows.length > 0) {
          // 必须 user_id 不同，避免误同步到同一账号
          siblingUser = siblingRows.find(
            (row) => String(row.user_id || '') !== String(oldUser.user_id || '')
          ) || null;
        }
      } catch (e) {
        console.warn('⚠️ 同名账号查询异常（跳过同步）:', e.message);
      }
    }

    // 更新 sys_users 表
    const { data: updated, error: updateErr } = await supabase
      .from('sys_users')
      .update(record)
      .eq('id', id)
      .select()
      .single();

    if (updateErr) throw updateErr;

    // 核心逻辑：把同样的权限变更同步到同名关联账号（失败不影响主流程）
    let syncedSibling = null;
    if (siblingUser) {
      const { error: syncErr } = await supabase
        .from('sys_users')
        .update(record)
        .eq('id', siblingUser.id);

      if (syncErr) {
        console.warn(
          `⚠️ 同名账号权限同步失败（非致命）: ${siblingUser.name}(${siblingUser.id}) —`,
          syncErr.message
        );
      } else {
        syncedSibling = {
          id: siblingUser.id,
          name: siblingUser.name,
          user_id: siblingUser.user_id,
        };
        console.log(
          `🔗 已同步权限到同名账号: ${siblingUser.name}(${siblingUser.id}) ← ${oldUser.name}(${id}) | ${changes.join('; ')}`
        );
      }
    }

    // 写入审计日志（字段严格对齐 sys_audit_logs 表结构）
    // 表字段: user_id / union_id / name / action / target_type / target_id / detail(JSONB) / ip_address
    const operatorId = req.user.user_id || req.user.userId || req.user.openId || '';
    const operatorName = req.user.name || '';
    const auditEntry = {
      user_id: operatorId,                 // 操作人 ID
      name: operatorName,                  // 操作人姓名
      action: '修改人员权限',
      target_type: 'sys_users',
      target_id: String(id),               // 被修改人 ID
      detail: {
        target_name: oldUser.name,         // 被修改人姓名
        changes,                           // 变更内容数组
        ...(syncedSibling ? { synced_to: syncedSibling } : {}), // 同名账号同步记录
      },
      ip_address: req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '',
      created_at: new Date().toISOString(),
    };

    // Supabase 的 insert 不会 reject，必须显式检查返回的 error
    supabase.from('sys_audit_logs').insert(auditEntry).then(
      ({ error: auditErr }) => {
        if (auditErr) {
          console.warn('⚠️ 审计日志写入失败（非致命）:', auditErr.message);
          return;
        }
        console.log(`📝 审计日志已写入: ${operatorName}(${operatorId}) 修改了 ${oldUser.name}(${id}) 的权限 → ${changes.join('; ')}`);
      },
      (e) => console.warn('⚠️ 审计日志写入失败（非致命）:', e.message)
    );

    console.log(`✅ 权限已更新: ${oldUser.name} | ${changes.join('; ')} | 操作人: ${req.user.name}`);

    // v18.5.2: 模块管理员只拿到最小字段，避免 PUT 响应泄露 role/status/user_id
    const responseData = isSuperAdmin(req)
      ? updated
      : pickModuleAdminUserFields(updated);

    const responseSyncedTo = syncedSibling
      ? (isSuperAdmin(req)
          ? syncedSibling
          : { id: syncedSibling.id, name: syncedSibling.name })
      : null;

    res.json({
      success: true,
      data: responseData,
      changes,
      synced_to: responseSyncedTo,
    });
  } catch (err) {
    console.error('❌ 修改用户权限失败:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 每天凌晨 2:00 全量同步项目数据到钉钉 AI 表格
// ============================================================
cron.schedule('0 2 * * *', async () => {
  console.log('⏰ 定时任务启动：全量同步项目数据到钉钉 AI 表格');
  await syncAllProjectsToAITable();
});

// ============================================================
// v20.31.7：每天北京时间 03:15 清理过期会议缓存（TTL 48 小时）
// ============================================================
cron.schedule(
  '15 3 * * *',
  async () => {
    console.log('⏰ 定时任务启动：清理过期会议缓存');
    await cleanupExpiredMeetings();
  },
  { scheduled: true, timezone: 'Asia/Shanghai' },
);

// ══════════════════════════════════════════════════════════════
// v16.8.4: 全局错误处理器（必须放在所有路由之后）
// 任何未捕获异常至少打印日志，绝不静默吞掉
// ══════════════════════════════════════════════════════════════
app.use((err, req, res, next) => {
  console.error('❌ [全局错误] 路由:', req.method, req.url);
  console.error('❌ [全局错误] 消息:', err.message);
  console.error('❌ [全局错误] 类型:', err.name, '| code:', err.code);
  console.error('❌ [全局错误] Content-Type:', req.headers['content-type']);
  console.error('❌ [全局错误] 堆栈:', err.stack);
  if (res.headersSent) return next(err);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      success: false,
      error: '文件过大：图片最大 10MB，PDF/文档最大 20MB',
    });
  }
  res.status(err.status || err.statusCode || 500).json({
    success: false,
    error: err.message || '服务器内部错误',
    detail: { code: err.code, type: err.name },
  });
});

// ============================================================
// v20.15.0：所有路由与错误处理注册完成后再启动监听
// ============================================================
httpServer.listen(PORT, () => {
  console.log(`🚀 服务器运行在端口 ${PORT}`);
  console.log(`🔔 WebSocket 实时通知: ws://localhost:${PORT}/ws`);
  console.log(`✅ 钉钉 AppKey: ${DINGTALK_APP_KEY.slice(0, 8)}...`);
});