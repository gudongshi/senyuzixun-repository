/**
 * 生成大屏地图 Mock 数据
 *
 * 数据来源：Supabase `contracts` 表 contract_year = 2026 的合同记录
 * 只读 contracts，不写 projects，不写任何业务表。
 *
 * 输出：src/mock/mapData.json
 *
 * 运行：
 *   node server/scripts/generate-map-mock.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(SERVER_DIR, '..');
const OUT_FILE = path.join(ROOT_DIR, 'src', 'mock', 'mapData.json');

dotenv.config({ path: path.join(SERVER_DIR, '.env'), quiet: true });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY/SUPABASE_ANON_KEY');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// 天津市 16 个区的基础坐标（区中心附近，用于 Mock 点位）
const DISTRICTS = [
  { name: '和平区', center: [117.2147, 39.1171], lngJitter: 0.035, latJitter: 0.025 },
  { name: '河东区', center: [117.2516, 39.1283], lngJitter: 0.045, latJitter: 0.03 },
  { name: '河西区', center: [117.2234, 39.1096], lngJitter: 0.04, latJitter: 0.03 },
  { name: '南开区', center: [117.1507, 39.1382], lngJitter: 0.05, latJitter: 0.035 },
  { name: '河北区', center: [117.1968, 39.1484], lngJitter: 0.04, latJitter: 0.03 },
  { name: '红桥区', center: [117.1515, 39.1673], lngJitter: 0.035, latJitter: 0.025 },
  { name: '东丽区', center: [117.3136, 39.0865], lngJitter: 0.09, latJitter: 0.07 },
  { name: '西青区', center: [117.0088, 39.1411], lngJitter: 0.11, latJitter: 0.09 },
  { name: '津南区', center: [117.3574, 38.9379], lngJitter: 0.11, latJitter: 0.09 },
  { name: '北辰区', center: [117.1357, 39.2248], lngJitter: 0.12, latJitter: 0.09 },
  { name: '武清区', center: [117.0444, 39.3841], lngJitter: 0.13, latJitter: 0.10 },
  { name: '宝坻区', center: [117.3097, 39.7174], lngJitter: 0.13, latJitter: 0.11 },
  { name: '滨海新区', center: [117.6542, 39.0261], lngJitter: 0.28, latJitter: 0.22 },
  { name: '宁河区', center: [117.8265, 39.3302], lngJitter: 0.12, latJitter: 0.10 },
  { name: '静海区', center: [116.9745, 38.9474], lngJitter: 0.13, latJitter: 0.11 },
  { name: '蓟州区', center: [117.4074, 40.0458], lngJitter: 0.12, latJitter: 0.12 },
];

const DISTRICT_ALIASES = [
  { district: '滨海新区', keywords: ['滨海', '高新区', '华苑', '渤龙湖', '海洋科技园', '空港', '保税区', '开发区', '生态城', '东疆', '临港'] },
  { district: '和平区', keywords: ['和平区', '和平'] },
  { district: '河东区', keywords: ['河东区', '河东'] },
  { district: '河西区', keywords: ['河西区', '河西'] },
  { district: '南开区', keywords: ['南开区', '南开'] },
  { district: '河北区', keywords: ['河北区', '河北'] },
  { district: '红桥区', keywords: ['红桥区', '红桥'] },
  { district: '东丽区', keywords: ['东丽区', '东丽'] },
  { district: '西青区', keywords: ['西青区', '西青'] },
  { district: '津南区', keywords: ['津南区', '津南'] },
  { district: '北辰区', keywords: ['北辰区', '北辰'] },
  { district: '武清区', keywords: ['武清区', '武清'] },
  { district: '宝坻区', keywords: ['宝坻区', '宝坻'] },
  { district: '宁河区', keywords: ['宁河区', '宁河'] },
  { district: '静海区', keywords: ['静海区', '静海'] },
  { district: '蓟州区', keywords: ['蓟州区', '蓟州', '蓟县'] },
];

const STATUS_WEIGHTS = [
  { value: '进行中', weight: 62 },
  { value: '已结项', weight: 18 },
  { value: '筹备中', weight: 12 },
  { value: '暂停', weight: 8 },
];

function hashString(value) {
  let hash = 2166136261;
  const text = String(value ?? '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(random, options) {
  const total = options.reduce((sum, item) => sum + item.weight, 0);
  let cursor = random() * total;
  for (const item of options) {
    cursor -= item.weight;
    if (cursor <= 0) return item.value;
  }
  return options[options.length - 1].value;
}

function detectDistrict(contract) {
  const haystack = [
    contract.client_name,
    contract.contract_name,
    ...(Array.isArray(contract.service_categories) ? contract.service_categories : []),
  ]
    .filter(Boolean)
    .join(' ');

  for (const alias of DISTRICT_ALIASES) {
    if (alias.keywords.some((keyword) => haystack.includes(keyword))) {
      return alias.district;
    }
  }

  // 没有明显区域信息时，用合同 id 做确定性兜底，保证每次生成一致
  const index = hashString(contract.id) % DISTRICTS.length;
  return DISTRICTS[index].name;
}

function buildHealth(random, status) {
  let health;
  let healthScore;
  let progress;

  if (status === '已结项') {
    health = '健康';
    healthScore = 92 + Math.floor(random() * 8);
    progress = 100;
  } else if (status === '暂停') {
    health = random() < 0.8 ? '风险' : '关注';
    healthScore = health === '风险'
      ? 25 + Math.floor(random() * 28)
      : 60 + Math.floor(random() * 15);
    progress = 15 + Math.floor(random() * 45);
  } else if (status === '筹备中') {
    const roll = random();
    health = roll < 0.35 ? '健康' : roll < 0.9 ? '关注' : '风险';
    healthScore = health === '健康'
      ? 80 + Math.floor(random() * 15)
      : health === '关注'
        ? 60 + Math.floor(random() * 18)
        : 30 + Math.floor(random() * 25);
    progress = Math.floor(random() * 16);
  } else {
    const roll = random();
    health = roll < 0.55 ? '健康' : roll < 0.87 ? '关注' : '风险';
    healthScore = health === '健康'
      ? 80 + Math.floor(random() * 18)
      : health === '关注'
        ? 60 + Math.floor(random() * 18)
        : 25 + Math.floor(random() * 32);
    progress = 25 + Math.floor(random() * 70);
  }

  return { health, healthScore, progress: Math.min(100, progress) };
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function main() {
  const { data, error } = await supabase
    .from('contracts')
    .select('id, contract_name, client_name, amount_total, amount_original, sign_date, service_categories')
    .eq('contract_year', 2026)
    .gt('amount_total', 0)
    .order('amount_total', { ascending: false })
    .limit(80);

  if (error) {
    console.error('查询 2026 合同失败:', error.message);
    process.exit(1);
  }

  const contracts = (data || [])
    .filter((item) => item.client_name && item.contract_name)
    .slice(0, 48);

  if (contracts.length === 0) {
    console.error('没有可用的 2026 合同数据，未生成文件');
    process.exit(1);
  }

  const districtIndex = new Map(DISTRICTS.map((item) => [item.name, item]));
  const districtCounter = {};

  const points = contracts.map((contract, index) => {
    const random = mulberry32(hashString(`senyu-map-${contract.id}`));
    const districtName = detectDistrict(contract);
    const district = districtIndex.get(districtName) || DISTRICTS[0];
    districtCounter[districtName] = (districtCounter[districtName] || 0) + 1;

    const status = pickWeighted(random, STATUS_WEIGHTS);
    const { health, healthScore, progress } = buildHealth(random, status);
    const amount = Number(contract.amount_total || contract.amount_original || 0);

    const lng = round(district.center[0] + (random() - 0.5) * 2 * district.lngJitter, 6);
    const lat = round(district.center[1] + (random() - 0.5) * 2 * district.latJitter, 6);

    return {
      id: `mock-${contract.id}`,
      contractId: contract.id,
      clientName: contract.client_name,
      contractName: contract.contract_name,
      contractAmount: amount,
      contractAmountWan: round(amount / 10000, 1),
      signDate: contract.sign_date || null,
      projectAddress: `天津市${districtName} · ${contract.contract_name}`,
      addressSource: 'derived-from-contract-district',
      district: districtName,
      lng,
      lat,
      projectStatus: status,
      health,
      healthScore,
      progress,
      rank: index + 1,
    };
  });

  const amountTotal = points.reduce((sum, item) => sum + item.contractAmount, 0);
  const output = {
    generatedAt: new Date().toISOString(),
    source: 'contracts.contract_year=2026 (read-only)',
    sourceTable: 'contracts',
    count: points.length,
    amountTotal,
    amountTotalWan: round(amountTotal / 10000, 1),
    disclaimer: '仅用于大屏 Mock 展示；项目状态/健康度为随机生成，不回写 projects 表。',
    districts: districtCounter,
    data: points,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  console.log(`✅ 已生成 ${OUT_FILE}`);
  console.log(`   合同条数: ${points.length}`);
  console.log(`   合同总额: ${output.amountTotalWan} 万元`);
  console.log(`   区域分布: ${JSON.stringify(districtCounter)}`);
}

main().catch((err) => {
  console.error('生成失败:', err?.message || err);
  process.exit(1);
});
