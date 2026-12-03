// ═══════════════════════════════════════════════════════════════
//  fix-no-contract.js — 补录「无合同收入业绩」到 contracts 表
//  用法: node server/fix-no-contract.js
//  前提: server/data/无合同收入业绩.xlsx 已就位
// ═══════════════════════════════════════════════════════════════
const path = require('path');
const fs   = require('fs');
const dotenv = require('dotenv');
const XLSX = require('xlsx');
const { createClient } = require('@supabase/supabase-js');

// ── 1. 加载 .env ──
const envPath = path.join(__dirname, '.env');
const envResult = dotenv.config({ path: envPath });
if (envResult.error) {
  console.error('❌ 加载 .env 失败:', envResult.error.message);
  process.exit(1);
}
console.log('✅ .env 加载成功');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.error('❌ 缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
const supabase = createClient(supabaseUrl, supabaseKey);
console.log(`✅ Supabase 已连接 (key=${supabaseKey.slice(0, 12)}...)`);

// ── 2. 工具函数（从 migrate-excel-contracts.js 精简复用）──
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();

function cleanAmount(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return raw;
  const s = String(raw).trim();
  const cleaned = s.replace(/[,，￥¥\s]/g, '');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function cleanTags(raw) {
  if (!raw || (typeof raw === 'string' && raw.trim() === '')) return [];
  if (Array.isArray(raw)) return raw.map(s => String(s).trim()).filter(Boolean);
  const s = String(raw).trim();
  return s.split(/[;；,，、]/).map(t => t.trim()).filter(Boolean);
}

function cleanDate(raw) {
  if (!raw && raw !== 0) return null;
  if (typeof raw === 'number') {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const jsDate = new Date(excelEpoch.getTime() + raw * 86400000);
    return jsDate.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (!s || s === '/' || s === '-') return null;
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(s)) {
    const parts = s.split(/[-/]/);
    return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
  }
  const m = s.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return s.slice(0, 10);
}

function cleanText(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s === '' ? null : s;
}

// ── 3. 列名映射（复用主表映射）──
const MAIN_COLUMN_MAP = {
  '合同名称(必填)':                   'contract_name',
  '合同编号':                         'contract_code',
  '合同总编号':                       'contract_full_code',
  '总字数据':                         'total_word_data',
  '总顺序号':                         'total_sequence',
  '合同年份':                         'contract_year',
  '合同甲方':                         'client_name',
  '合同乙方':                         'party_b',
  '乙方负责人':                       'party_b_manager',
  '甲方负责人':                       'party_a_manager',
  '合作单位':                         'cooperating_unit',
  '签订日期':                         'sign_date',
  '合同接收日期':                     'receive_date',
  '合同生效日期':                     'effective_date',
  '合同结束日期':                     'expire_date',
  '有效期':                           'validity_period',
  '合同状态(必填)':                   'status',
  '是否结清(必填)':                   'settle_status',
  '合同收付类型(必填)':               'payment_type',
  '投资性质':                         'investment_nature',
  '服务类别':                         'service_categories',
  '项目领域':                         'project_domain',
  '项目类别':                         'project_category',
  '项目规模':                         'project_scale',
  '工程所属区域':                     'project_area',
  '合同签订部门/项目部':               'contract_department',
  '合同类型':                         'contract_type',
  '合同模式':                         'contract_mode',
  '框架合同金额（元）':               'amount_original',
  '最终合同金额 含补充协议（元）':     'amount_total',
  '合同金额（元）':                   'amount_contract',
  '投资额（元）':                     'investment_amount',
  '合同包含：项目管理（元）':         'amount_management',
  '合同包含：监理（元）':             'amount_supervision',
  '合同包含：技术咨询（元）':         'amount_tech',
  '合同包含：招标代理（元）':         'amount_bidding',
  '合同包含：造价咨询（元）':         'amount_cost',
  '合同包含：鉴定（元）':             'amount_appraisal',
  '合同约定服务内容':                 'service_content',
  '支付条款':                         'payment_terms',
  '结算条款':                         'settlement_terms',
  '关键条款':                         'key_terms',
  '备注':                             'remarks',
  '创建人':                           'creator',
  '合同附件':                         'attachment_urls',
};

const AMOUNT_FIELDS = new Set([
  'amount_original', 'amount_total', 'amount_contract', 'investment_amount',
  'amount_management', 'amount_supervision', 'amount_tech',
  'amount_bidding', 'amount_cost', 'amount_appraisal',
  'invoice_amount', 'receive_amount',
]);

const JSONB_FIELDS = new Set([
  'investment_nature', 'service_categories', 'project_domain', 'project_category',
]);

// ── 4. 简单 Excel 读取（从 migrate-excel-contracts.js 精简）──
function readSimpleExcel(filePath, columnMap, label) {
  console.log(`\n📋 [${label}] 读取: ${path.basename(filePath)} (${(fs.statSync(filePath).size / 1024).toFixed(1)} KB)`);

  const wb = XLSX.readFile(filePath);
  const sheetName = wb.SheetNames[0];
  console.log(`   Sheet: "${sheetName}"`);

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1 });
  if (!rows || rows.length < 2) {
    console.error('   ❌ 至少需要表头+1行');
    return [];
  }

  // 跳过脏表头
  let headerRowIndex = 0;
  const firstRow = rows[0].map(h => (h !== null && h !== undefined ? String(h) : ''));
  const isDirty = firstRow.some(h =>
    h.includes('F0000') || h.includes('CreatedBy') || h.includes('CreatorId') ||
    h.includes('ObjectId') || h.includes('InstanceId') || /^[A-Z]\d{6,}/.test(h)
  );
  if (isDirty) { console.log('   ⚠️ 脏表头，跳过第1行'); headerRowIndex = 1; }

  const headers = rows[headerRowIndex].map(h => (h !== null && h !== undefined ? String(h).trim() : ''));
  console.log(`   表头: ${headers.filter(h => h).slice(0, 6).join(' | ')}...`);

  const colIdx = {};
  for (const [excelName, dbName] of Object.entries(columnMap)) {
    const nk = norm(excelName);
    const exact = headers.findIndex(h => norm(h) === nk);
    if (exact >= 0) { colIdx[dbName] = exact; continue; }
    const fuzzy = headers.findIndex(h => norm(h).includes(nk));
    if (fuzzy >= 0) { colIdx[dbName] = fuzzy; console.log(`   ⚠️ 模糊匹配: "${excelName}" → "${headers[fuzzy]}"`); continue; }
    console.warn(`   ⚠️ 未找到: "${excelName}"`);
  }

  const dataRows = rows.slice(headerRowIndex + 1).filter(row =>
    row && row.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== '')
  );
  console.log(`   数据行: ${dataRows.length}`);

  return dataRows.map((row, rowIdx) => {
    const rec = { _rowIdx: rowIdx + 1 + headerRowIndex + 1 };
    for (const [dbName, ci] of Object.entries(colIdx)) {
      const raw = row[ci];
      if (AMOUNT_FIELDS.has(dbName) || dbName === 'invoice_amount' || dbName === 'receive_amount')
        rec[dbName] = cleanAmount(raw);
      else if (dbName.includes('date') || dbName === 'sign_date' || dbName === 'effective_date' || dbName === 'expire_date')
        rec[dbName] = cleanDate(raw);
      else if (JSONB_FIELDS.has(dbName))
        rec[dbName] = cleanTags(raw);
      else if (dbName === 'contract_year') {
        const y = parseInt(String(raw || '').trim(), 10);
        rec[dbName] = isNaN(y) ? null : y;
      } else
        rec[dbName] = cleanText(raw);
    }
    return rec;
  });
}

// ── 5. 核心：导入无合同收入业绩 ──
async function importNoContractRevenue(filePath) {
  console.log(`\n${'─'.repeat(50)}`);
  console.log(`  📎 导入: 无合同收入业绩 → contracts`);
  console.log(`${'─'.repeat(50)}`);

  const NO_CONTRACT_MAP = {
    ...MAIN_COLUMN_MAP,
    '数据ID': 'data_id',
  };

  const records = readSimpleExcel(filePath, NO_CONTRACT_MAP, '无合同收入');
  if (records.length === 0) {
    console.log('   ⚠️ 无有效数据，跳过');
    return { inserted: 0, updated: 0, failed: 0 };
  }

  const { data: existingList } = await supabase.from('contracts').select('contract_code');
  const existingCodes = new Set((existingList || []).map(c => c.contract_code));

  let inserted = 0, updated = 0, failed = 0;
  const timestamp = Date.now();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const rowNum = rec._rowIdx;
    delete rec._rowIdx;

    // 合同编号优先级：数据ID > 合同编号列 > 自动生成
    if (!rec.contract_code && rec.data_id) {
      rec.contract_code = String(rec.data_id).trim();
    }
    if (!rec.contract_code) {
      rec.contract_code = `无合同-${timestamp}-${String(i + 1).padStart(3, '0')}`;
      console.log(`   🏷️  第 ${rowNum} 行: 自动生成 "${rec.contract_code}"`);
    }
    delete rec.data_id;

    const code = rec.contract_code;
    const existed = existingCodes.has(code);

    try {
      const { error } = await supabase
        .from('contracts')
        .upsert(rec, { onConflict: 'contract_code' });

      if (error) {
        console.error(`   ❌ 无合同收入 [${i+1}/${records.length}] ${code} → contracts 失败: ${error.message}`);
        failed++;
      } else if (existed) {
        console.log(`   📄 无合同收入 [${i+1}/${records.length}] ${code} → contracts 已更新`);
        updated++;
      } else {
        console.log(`   📄 无合同收入 [${i+1}/${records.length}] ${code} → contracts 新插入`);
        inserted++;
        existingCodes.add(code);
      }
    } catch (e) {
      console.error(`   ❌ 无合同收入 [${i+1}/${records.length}] ${code} 异常: ${e.message}`);
      failed++;
    }
  }

  return { inserted, updated, failed };
}

// ── 6. 主流程 ──
(async () => {
  const filePath = path.join(__dirname, 'data', '无合同收入业绩.xlsx');

  if (!fs.existsSync(filePath)) {
    console.error(`\n❌ 文件不存在: ${filePath}`);
    console.error('   请将 Excel 重命名为「无合同收入业绩.xlsx」并放入 server/data/ 目录');
    process.exit(1);
  }

  const startTime = Date.now();
  const result = await importNoContractRevenue(filePath);

  const { count: mc } = await supabase.from('contracts').select('*', { count: 'exact', head: true });
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log(`\n${'='.repeat(50)}`);
  console.log(`  ✅ 补录完成 (${elapsed}s)`);
  console.log(`  无合同收入: 新增 ${result.inserted} | 更新 ${result.updated} | 失败 ${result.failed}`);
  console.log(`  contracts 总记录: ${mc}`);
  console.log(`${'='.repeat(50)}\n`);
})();