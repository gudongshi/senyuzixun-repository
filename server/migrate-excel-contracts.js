// ═══════════════════════════════════════════════════════════════
//  migrate-excel-contracts.js — 森宇合同台账 数据迁移 v5（三源）
//  用法: node server/migrate-excel-contracts.js
//  数据源:
//    ① server/data/合同档案.xlsx      — 主合同数据（氚云大平表含子表）
//    ② server/data/文件费记录.xlsx     — 独立文件费明细
//    ③ server/data/无合同收入业绩.xlsx — 无合同编号收入业绩
//  特性: 空格归一化匹配 / UPSERT 防翻倍 / 主表+子表 / 三阶段导入
// ═══════════════════════════════════════════════════════════════
const path = require('path');
const fs = require('fs');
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
console.log(`✅ Supabase 客户端已创建 (key=${supabaseKey.slice(0, 12)}...)`);

// ── 2. Excel 文件路径 ──
const EXCEL_DIR = path.join(__dirname, 'data');
const EXCEL_FILE = process.argv[2] || null;

function findExcelFile() {
  if (EXCEL_FILE) {
    const p = path.isAbsolute(EXCEL_FILE) ? EXCEL_FILE : path.join(EXCEL_DIR, EXCEL_FILE);
    if (fs.existsSync(p)) return p;
    console.error(`❌ 指定文件不存在: ${p}`);
    process.exit(1);
  }
  if (!fs.existsSync(EXCEL_DIR)) {
    console.error(`❌ 目录不存在: ${EXCEL_DIR}`);
    process.exit(1);
  }
  const files = fs.readdirSync(EXCEL_DIR).filter(f => f.endsWith('.xlsx') && !f.startsWith('~$'));
  if (files.length === 0) {
    console.error(`❌ ${EXCEL_DIR} 下未找到 .xlsx 文件`);
    process.exit(1);
  }
  if (files.length > 1) console.warn(`⚠️ 发现 ${files.length} 个 Excel，使用: ${files[0]}`);
  return path.join(EXCEL_DIR, files[0]);
}

// ── 3. Excel 列名映射（完整氚云字段） ──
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

const RECEIVABLE_COLUMN_MAP = {
  '应收款项.开票日期':               'invoice_date',
  '应收款项.开票内容':               'invoice_content',
  '应收款项.开票信息（项目名称）':   'invoice_info',
  '应收款项.开票金额（元）':         'invoice_amount',
  '应收款项.收款日期':               'receive_date',
  '应收款项.收款金额（元）':         'receive_amount',
  '应收款项.委托方':                 'client_name',
  '应收款项.开票/进款 所属部门':     'department',
  '应收款项.开票/进款 所属业务':     'business_line',
  '应收款项.应收备注':               'remark',
};

const SUPPLEMENT_COLUMN_MAP = {
  '变更、补充协议.合同名称':         'supplement_name',
  '变更、补充协议.工程名称':         'project_name',
  '变更、补充协议.合同编码':         'contract_code',
  '变更、补充协议.委托方':           'client_name',
  '变更、补充协议.总投资（万元）':   'total_investment',
  '变更、补充协议.规模':             'scale',
  '变更、补充协议.合同有效期':       'validity_period',
  '变更、补充协议.合同金额（元）':   'amount',
  '变更、补充协议.签订日期（必填）': 'sign_date',
  '变更、补充协议.所属业务（必填）': 'business_line',
  '变更、补充协议.备注':             'remark',
};

const PAYABLE_COLUMN_MAP = {
  '应付款项.应付款项':       'payment_item',
  '应付款项.开票内容':       'invoice_content',
  '应付款项.开票信息':       'invoice_info',
  '应付款项.付款条件':       'payment_condition',
  '应付款项.付款比例':       'payment_ratio',
  '应付款项.预计付款日期':   'expected_payment_date',
  '应付款项.应付金额（元）': 'amount',
  '应付款项.已付金额（元）': 'paid_amount',
  '应付款项.剩余金额（元）': 'remain_amount',
};

const FILE_FEE_COLUMN_MAP = {
  '文件费.合同编码':         'contract_code',
  '文件费.公司名称':         'company_name',
  '文件费.开票信息':         'invoice_info',
  '文件费.开票日期':         'invoice_date',
  '文件费.开票金额':         'invoice_amount',
  '文件费.到账日期':         'receive_date',
  '文件费.到账金额':         'receive_amount',
  '文件费.备注':             'remark',
  '文件费.创建人':           'creator',
  '文件费.所属业务':         'business_line',
  '文件费.所属部门':         'department',
};

// ★ 独立 Excel「文件费记录.xlsx」的列映射（列名不含"文件费."前缀）
const FILE_FEE_STANDALONE_MAP = {
  '合同编号':               'contract_code',
  '公司名称':               'company_name',
  '开票信息':               'invoice_info',
  '开票日期':               'invoice_date',
  '开票金额':               'invoice_amount',
  '到账日期':               'receive_date',
  '到账金额':               'receive_amount',
  '备注及钉钉流水号':       'remark',
  '创建人':                 'creator',
  '开票/进款所属业务':       'business_line',
  '开票/进款所属部门':       'department',
};

// 金额字段集合
const AMOUNT_FIELDS = new Set([
  'amount_original', 'amount_total', 'amount_contract', 'investment_amount',
  'amount_management', 'amount_supervision', 'amount_tech',
  'amount_bidding', 'amount_cost', 'amount_appraisal',
  'invoice_amount', 'receive_amount',
  'amount', 'paid_amount', 'remain_amount', 'total_investment',
]);

// JSONB 多选标签字段
const JSONB_FIELDS = new Set([
  'investment_nature', 'service_categories', 'project_domain', 'project_category',
]);

// ── 4. 工具函数 ──
// 空格归一化：将多个连续空白字符压缩为单个空格（用于列名模糊匹配）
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
  if (!s || s === '/' || s === '-' || s === '/') return null;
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

function hasReceivableData(row) { return row.invoice_date || row.invoice_amount || row.receive_date || row.receive_amount; }
function hasSupplementData(row) { return row.supplement_name || row.amount || row.sign_date; }
function hasPayableData(row)    { return row.payment_item || row.amount || row.paid_amount; }
function hasFileFeeData(row)    { return row.invoice_date || row.invoice_amount || row.receive_amount; }

// ── 5. 读取 Excel（自动跳过脏表头） ──
function readExcel(filePath) {
  console.log(`\n📋 正在读取 Excel: ${filePath}`);
  console.log(`   文件大小: ${(fs.statSync(filePath).size / 1024 / 1024).toFixed(2)} MB`);

  const wb = XLSX.readFile(filePath);
  const sheetName = wb.SheetNames[0];
  console.log(`📋 Sheet: "${sheetName}"`);

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1 });
  if (!rows || rows.length < 2) { console.error('❌ Excel 至少需要表头+1行'); process.exit(1); }

  // ═══ 自动跳过脏表头 ═══
  let headerRowIndex = 0;
  const firstRow = rows[0].map(h => (h !== null && h !== undefined ? String(h) : ''));
  const isDirty = firstRow.some(h =>
    h.includes('F0000') || h.includes('CreatedBy') || h.includes('CreatorId') ||
    h.includes('ObjectId') || h.includes('InstanceId') || /^[A-Z]\d{6,}/.test(h)
  );

  if (isDirty) {
    console.log('⚠️  检测到脏表头（第 1 行为系统字段），自动跳过，使用第 2 行作为表头');
    headerRowIndex = 1;
    if (rows.length < 3) { console.error('❌ 跳过脏表头后无数据行'); process.exit(1); }
  }

  const headers = rows[headerRowIndex].map(h => (h !== null && h !== undefined ? String(h).trim() : ''));
  console.log(`📋 表头行 ${headerRowIndex + 1} (${headers.length} 列):`);
  console.log(`   ${headers.filter(h => h).slice(0, 10).join(' | ')}${headers.filter(h => h).length > 10 ? ' ...' : ''}`);

  // 列索引映射（含空格归一化：将多个空白字符压缩为单个空格后匹配）
  function findColumnIndex(map, label) {
    const idx = {};
    console.log(`\n📋 ${label}列映射:`);
    for (const [excelName, dbName] of Object.entries(map)) {
      const normKey = norm(excelName);
      const exact = headers.findIndex(h => norm(h) === normKey);
      if (exact >= 0) { idx[dbName] = exact; continue; }
      const fuzzy = headers.findIndex(h => norm(h).includes(normKey));
      if (fuzzy >= 0) { idx[dbName] = fuzzy; console.log(`   ⚠️ 模糊: "${excelName}" → "${headers[fuzzy]}"`); continue; }
      console.warn(`   ⚠️ 未找到: "${excelName}" — 该字段将为空`);
    }
    return idx;
  }

  const mainIdx = findColumnIndex(MAIN_COLUMN_MAP, '主表');
  const receivableIdx = findColumnIndex(RECEIVABLE_COLUMN_MAP, '应收');
  const supplementIdx = findColumnIndex(SUPPLEMENT_COLUMN_MAP, '补充协议');
  const payableIdx = findColumnIndex(PAYABLE_COLUMN_MAP, '应付');
  const fileFeeIdx = findColumnIndex(FILE_FEE_COLUMN_MAP, '文件费');

  // 解析数据行
  const dataRows = rows.slice(headerRowIndex + 1).filter(row =>
    row && row.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== '')
  );
  console.log(`\n📊 原始数据行: ${dataRows.length}`);

  const records = dataRows.map((row, rowIdx) => {
    function extract(idxMap) {
      const rec = {};
      for (const [dbName, colIdx] of Object.entries(idxMap)) {
        const raw = row[colIdx];
        rec[dbName] = raw !== null && raw !== undefined ? raw : null;
      }
      return rec;
    }
    return {
      _rowIdx: rowIdx + 1 + headerRowIndex + 1,
      main: extract(mainIdx),
      receivable: extract(receivableIdx),
      supplement: extract(supplementIdx),
      payable: extract(payableIdx),
      fileFee: extract(fileFeeIdx),
    };
  });

  const valid = records.filter(r => r.main.contract_code);
  if (valid.length === 0) { console.error('❌ 未找到有效合同编号'); process.exit(1); }
  console.log(`✅ 有效记录（有合同编号）: ${valid.length} 条`);
  return valid;
}

// ── 6. 清洗数据 ──
function cleanRecord(record) {
  const { main, receivable, supplement, payable, fileFee } = record;
  const cleaned = {};

  for (const [key, value] of Object.entries(main)) {
    if (AMOUNT_FIELDS.has(key)) cleaned[key] = cleanAmount(value);
    else if (JSONB_FIELDS.has(key)) cleaned[key] = cleanTags(value);
    else if (key.includes('date') || key === 'sign_date' || key === 'receive_date' ||
             key === 'effective_date' || key === 'expire_date' || key === 'expected_payment_date')
      cleaned[key] = cleanDate(value);
    else if (key === 'contract_year') {
      const y = parseInt(String(value || '').trim(), 10);
      cleaned[key] = isNaN(y) ? null : y;
    } else if (key === 'attachment_urls') {
      const raw = cleanText(value);
      cleaned[key] = raw ? [raw] : [];
    } else cleaned[key] = cleanText(value);
  }

  function cleanSub(obj) {
    const c = {};
    for (const [key, value] of Object.entries(obj)) {
      if (AMOUNT_FIELDS.has(key)) c[key] = cleanAmount(value);
      else if (key.includes('date') || key === 'expected_payment_date') c[key] = cleanDate(value);
      else c[key] = cleanText(value);
    }
    return c;
  }

  return {
    ...record,
    main: cleaned,
    receivable: hasReceivableData(receivable) ? cleanSub(receivable) : null,
    supplement: hasSupplementData(supplement) ? cleanSub(supplement) : null,
    payable: hasPayableData(payable) ? cleanSub(payable) : null,
    fileFee: hasFileFeeData(fileFee) ? cleanSub(fileFee) : null,
  };
}

// ── 7. 去重 ──
function deduplicateContracts(records) {
  const map = new Map();
  for (const r of records) {
    const code = r.main.contract_code;
    if (!code) continue;
    if (map.has(code)) {
      const existing = map.get(code);
      const merged = { ...existing.main };
      for (const [key, value] of Object.entries(r.main)) {
        if (value !== null && value !== undefined && value !== '' && value !== 0 &&
            !(Array.isArray(value) && value.length === 0)) merged[key] = value;
      }
      map.set(code, { ...r, main: merged });
    } else map.set(code, r);
  }
  return Array.from(map.values());
}

// ── 8. 安全导入（UPSERT 方案：按 contract_code 唯一键 upsert，不执行全表 DELETE）──
async function safeImport(contracts) {
  console.log(`\n========================================`);
  console.log(`  开始安全导入 ${contracts.length} 份合同 (UPSERT)`);
  console.log(`  策略: 主表 upsert(contract_code) + 子表逐合同清理重导`);
  console.log(`  安全性: 单合同失败不影响其他合同，旧数据不会被全量清除`);
  console.log(`========================================\n`);

  let mainInserted = 0, mainUpdated = 0, mainFailed = 0;
  let recInserted = 0, suppInserted = 0, payInserted = 0, feeInserted = 0;

  // 预查已有合同编号（仅用于日志区分新建/更新）
  const { data: existingList } = await supabase.from('contracts').select('contract_code');
  const existingCodes = new Set((existingList || []).map(c => c.contract_code));

  for (let i = 0; i < contracts.length; i++) {
    const { main, receivable, supplement, payable, fileFee } = contracts[i];
    const code = main.contract_code;
    const existed = existingCodes.has(code);
    console.log(`\n[${i + 1}/${contracts.length}] ${code} — ${main.contract_name || '（无名称）'}${existed ? ' [已存在→更新]' : ''}`);

    // ═══ 主表：按 contract_code UPSERT ═══
    let contractId;
    try {
      const { data, error } = await supabase
        .from('contracts')
        .upsert(main, { onConflict: 'contract_code' })
        .select('id')
        .single();

      if (error) { console.error(`   ❌ 主表 upsert 失败: ${error.message}`); mainFailed++; continue; }
      contractId = data.id;
      if (existed) {
        console.log(`   🔄 主表已更新 id=${contractId}`);
        mainUpdated++;
      } else {
        console.log(`   ✅ 主表新建 id=${contractId}`);
        mainInserted++;
      }
    } catch (e) { console.error(`   ❌ 主表异常: ${e.message}`); mainFailed++; continue; }

    // ═══ 子表：逐合同清理后导入（失败仅影响当前合同）═══
    // 应收款
    if (receivable) {
      try {
        await supabase.from('contract_receivables').delete().eq('contract_id', contractId);
        const { error } = await supabase.from('contract_receivables').insert({ ...receivable, contract_id: contractId });
        if (error) console.error(`   ⚠️ 应收款失败: ${error.message}`);
        else { console.log(`   ✅ 应收款`); recInserted++; }
      } catch (e) { console.error(`   ⚠️ 应收款异常: ${e.message}`); }
    }

    // 补充协议
    if (supplement) {
      try {
        await supabase.from('contract_supplements').delete().eq('contract_id', contractId);
        const { error } = await supabase.from('contract_supplements').insert({ ...supplement, contract_id: contractId });
        if (error) console.error(`   ⚠️ 补充协议失败: ${error.message}`);
        else { console.log(`   ✅ 补充协议`); suppInserted++; }
      } catch (e) { console.error(`   ⚠️ 补充协议异常: ${e.message}`); }
    }

    // 应付款
    if (payable) {
      try {
        await supabase.from('contract_payables').delete().eq('contract_id', contractId);
        const { error } = await supabase.from('contract_payables').insert({ ...payable, contract_id: contractId });
        if (error) console.error(`   ⚠️ 应付款失败: ${error.message}`);
        else { console.log(`   ✅ 应付款`); payInserted++; }
      } catch (e) { console.error(`   ⚠️ 应付款异常: ${e.message}`); }
    }

    // 文件费
    if (fileFee) {
      try {
        await supabase.from('contract_file_fees').delete().eq('contract_code', code);
        const { error } = await supabase.from('contract_file_fees').insert(fileFee);
        if (error) console.error(`   ⚠️ 文件费失败: ${error.message}`);
        else { console.log(`   ✅ 文件费`); feeInserted++; }
      } catch (e) { console.error(`   ⚠️ 文件费异常: ${e.message}`); }
    }
  }

  return { mainInserted, mainUpdated, mainFailed, recInserted, suppInserted, payInserted, feeInserted };
}

// ── 9. 数据验证关卡 ──
function validateBeforeImport(contracts) {
  console.log('\n🔒 数据验证关卡...');
  if (!contracts || contracts.length === 0) {
    console.error('❌ 验证失败：合同列表为空！已中止，旧数据未受影响。');
    process.exit(1);
  }
  let ok = 0, warn = 0;
  for (const c of contracts) {
    const m = c.main;
    if (!m.contract_code) { console.error(`❌ 验证失败：第 ${contracts.indexOf(c)+1} 行缺少 contract_code！已中止。`); process.exit(1); }
    if (!m.contract_name) { console.warn(`⚠️  第 ${contracts.indexOf(c)+1} 行 ${m.contract_code} 缺少合同名称`); warn++; }
    else ok++;
  }
  console.log(`   ✅ 验证通过：${ok} 份有效合同，${warn} 份有警告（缺少名称）`);
  console.log(`   📌 下一步将使用 UPSERT 逐合同导入（已有合同更新，新合同插入）`);
}

// ═══════════════════════════════════════════════════════════════
//  独立 Excel 解析器（用于文件费记录 / 无合同收入业绩）
// ═══════════════════════════════════════════════════════════════

/**
 * 读取一个简单结构的 Excel（单表，无子表），返回清洗后的记录数组。
 * @param {string} filePath  - Excel 文件完整路径
 * @param {object} columnMap - 列名→DB字段映射
 * @param {string} label     - 日志标签
 * @returns {Array<object>}  - 清洗后的记录数组
 */
function readSimpleExcel(filePath, columnMap, label) {
  console.log(`\n📋 [${label}] 正在读取: ${path.basename(filePath)}`);
  console.log(`   文件大小: ${(fs.statSync(filePath).size / 1024 / 1024).toFixed(2)} MB`);

  const wb = XLSX.readFile(filePath);
  const sheetName = wb.SheetNames[0];
  console.log(`   Sheet: "${sheetName}"`);

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1 });
  if (!rows || rows.length < 2) {
    console.error(`   ❌ Excel 至少需要表头+1行`);
    return [];
  }

  // 自动跳过脏表头
  let headerRowIndex = 0;
  const firstRow = rows[0].map(h => (h !== null && h !== undefined ? String(h) : ''));
  const isDirty = firstRow.some(h =>
    h.includes('F0000') || h.includes('CreatedBy') || h.includes('CreatorId') ||
    h.includes('ObjectId') || h.includes('InstanceId') || /^[A-Z]\d{6,}/.test(h)
  );
  if (isDirty) {
    console.log('   ⚠️ 检测到脏表头，自动跳过第 1 行');
    headerRowIndex = 1;
    if (rows.length < 3) { console.error('   ❌ 跳过脏表头后无数据行'); return []; }
  }

  const headers = rows[headerRowIndex].map(h => (h !== null && h !== undefined ? String(h).trim() : ''));
  console.log(`   表头(${headers.filter(h => h).length} 列): ${headers.filter(h => h).slice(0, 6).join(' | ')}...`);

  // 使用归一化空格匹配（复用全局 norm 函数）
  const colIdx = {};
  for (const [excelName, dbName] of Object.entries(columnMap)) {
    const normKey = norm(excelName);
    const exact = headers.findIndex(h => norm(h) === normKey);
    if (exact >= 0) { colIdx[dbName] = exact; continue; }
    const fuzzy = headers.findIndex(h => norm(h).includes(normKey));
    if (fuzzy >= 0) { colIdx[dbName] = fuzzy; console.log(`   ⚠️ 模糊: "${excelName}" → "${headers[fuzzy]}"`); continue; }
    console.warn(`   ⚠️ 未找到: "${excelName}" — 该字段将为空`);
  }

  // 解析数据行
  const dataRows = rows.slice(headerRowIndex + 1).filter(row =>
    row && row.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== '')
  );
  console.log(`   数据行: ${dataRows.length}`);

  const records = dataRows.map((row, rowIdx) => {
    const rec = { _rowIdx: rowIdx + 1 + headerRowIndex + 1 };
    for (const [dbName, ci] of Object.entries(colIdx)) {
      const raw = row[ci];
      if (AMOUNT_FIELDS.has(dbName) || dbName === 'invoice_amount' || dbName === 'receive_amount') {
        rec[dbName] = cleanAmount(raw);
      } else if (dbName.includes('date') || dbName === 'invoice_date' || dbName === 'receive_date' ||
                 dbName === 'sign_date' || dbName === 'effective_date' || dbName === 'expire_date') {
        rec[dbName] = cleanDate(raw);
      } else if (JSONB_FIELDS.has(dbName)) {
        rec[dbName] = cleanTags(raw);
      } else if (dbName === 'contract_year') {
        const y = parseInt(String(raw || '').trim(), 10);
        rec[dbName] = isNaN(y) ? null : y;
      } else {
        rec[dbName] = cleanText(raw);
      }
    }
    return rec;
  });

  console.log(`   ✅ 解析完成: ${records.length} 条`);
  return records;
}

// ── 独立「文件费记录.xlsx」导入 ──
async function importFileFeeStandalone(filePath) {
  console.log(`\n${'─'.repeat(50)}`);
  console.log(`  📎 开始导入: 文件费记录`);
  console.log(`${'─'.repeat(50)}`);

  const records = readSimpleExcel(filePath, FILE_FEE_STANDALONE_MAP, '文件费');
  if (records.length === 0) {
    console.log('   ⚠️ 无有效数据，跳过');
    return { inserted: 0, failed: 0 };
  }

  let inserted = 0, failed = 0;

  // 预查已有记录（按 contract_code 判断是 insert 还是 skip）
  const { data: existing } = await supabase.from('contract_file_fees').select('id, contract_code');
  const existingSet = new Set((existing || []).map(r => r.contract_code));

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const code = rec.contract_code;
    if (!code) {
      console.warn(`   ⚠️ 第 ${rec._rowIdx} 行缺少合同编号，跳过`);
      failed++;
      continue;
    }

    // 清理 _rowIdx 内部字段
    delete rec._rowIdx;

    try {
      if (existingSet.has(code)) {
        // 已有记录 → update
        const { error } = await supabase.from('contract_file_fees').update(rec).eq('contract_code', code);
        if (error) { console.error(`   ❌ 文件费 [${i+1}/${records.length}] ${code} → contract_file_fees 写入失败: ${error.message}`); failed++; }
        else { console.log(`   💰 文件费 [${i+1}/${records.length}] ${code} → contract_file_fees 已更新`); inserted++; }
      } else {
        // 新记录 → insert
        const { error } = await supabase.from('contract_file_fees').insert(rec);
        if (error) { console.error(`   ❌ 文件费 [${i+1}/${records.length}] ${code} → contract_file_fees 写入失败: ${error.message}`); failed++; }
        else { console.log(`   💰 文件费 [${i+1}/${records.length}] ${code} → contract_file_fees 已插入`); inserted++; }
        existingSet.add(code);
      }
    } catch (e) {
      console.error(`   ❌ 文件费 [${i+1}/${records.length}] ${code} 异常: ${e.message}`);
      failed++;
    }
  }

  return { inserted, failed };
}

// ── 独立「无合同收入业绩.xlsx」导入 ──
async function importNoContractRevenue(filePath) {
  console.log(`\n${'─'.repeat(50)}`);
  console.log(`  📎 开始导入: 无合同收入业绩`);
  console.log(`${'─'.repeat(50)}`);

  // 复用主表映射 + 数据ID 字段
  const NO_CONTRACT_MAP = {
    ...MAIN_COLUMN_MAP,
    '数据ID': 'data_id',
  };

  const records = readSimpleExcel(filePath, NO_CONTRACT_MAP, '无合同收入');
  if (records.length === 0) {
    console.log('   ⚠️ 无有效数据，跳过');
    return { inserted: 0, updated: 0, failed: 0 };
  }

  // 预查已有合同
  const { data: existingList } = await supabase.from('contracts').select('contract_code');
  const existingCodes = new Set((existingList || []).map(c => c.contract_code));

  let inserted = 0, updated = 0, failed = 0;
  const timestamp = Date.now();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const rowNum = rec._rowIdx;
    delete rec._rowIdx;

    // 自动生成合同编号（优先级：数据ID > 合同编号 > 自动生成）
    if (!rec.contract_code && rec.data_id) {
      rec.contract_code = String(rec.data_id).trim();
    }
    if (!rec.contract_code) {
      rec.contract_code = `无合同-${timestamp}-${String(i + 1).padStart(3, '0')}`;
      console.log(`   🏷️  第 ${rowNum} 行: 自动生成合同编号 "${rec.contract_code}"`);
    }

    // 清理临时字段
    delete rec.data_id;

    const code = rec.contract_code;
    const existed = existingCodes.has(code);

    try {
      const { error } = await supabase
        .from('contracts')
        .upsert(rec, { onConflict: 'contract_code' });

      if (error) {
        console.error(`   ❌ 无合同收入 [${i+1}/${records.length}] ${code} → contracts 写入失败: ${error.message}`);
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

// ── 10. 主流程 ──
async function main() {
  console.log('========================================');
  console.log('  森宇合同台账 v5 → 数据库迁移（三源）');
  console.log('  migrate-excel-contracts.js');
  console.log('========================================');
  console.log('\n🛡️  安全机制：');
  console.log('   1. 先完整解析 Excel → 清洗 → 去重（纯内存操作）');
  console.log('   2. 通过数据验证关卡（至少要有合同编号）');
  console.log('   3. 只有验证通过后，才执行数据库写入');
  console.log('   4. 使用 UPSERT 逐合同导入（已有合同更新，新合同插入）');
  console.log('   5. 单合同失败不影响其他合同');
  console.log('\n📂 数据源（请将以下文件放入 server/data/ 目录）：');
  console.log('   ① 合同档案.xlsx          — 主合同数据（必须）');
  console.log('   ② 文件费记录.xlsx         — 文件费明细（可选）');
  console.log('   ③ 无合同收入业绩.xlsx     — 无合同编号收入（可选）');

  const startTime = Date.now();

  // ═══ 阶段一：合同档案主表 ═══
  const contractExcel = path.join(EXCEL_DIR, '合同档案.xlsx');
  let totalMainInserted = 0, totalMainUpdated = 0, totalMainFailed = 0;
  let totalRecInserted = 0, totalSuppInserted = 0, totalPayInserted = 0, totalFeeInserted = 0;

  if (fs.existsSync(contractExcel)) {
    console.log(`\n${'═'.repeat(50)}`);
    console.log('  阶段一：合同档案主表');
    console.log(`${'═'.repeat(50)}`);

    try {
      const rawRecords = readExcel(contractExcel);

      console.log('\n🧹 清洗数据...');
      const cleaned = rawRecords.map(cleanRecord);

      console.log('\n🔍 按合同编号去重...');
      const unique = deduplicateContracts(cleaned);
      console.log(`   去重后: ${unique.length} 份（原始行: ${rawRecords.length}）`);

      validateBeforeImport(unique);

      const result = await safeImport(unique);
      totalMainInserted = result.mainInserted;
      totalMainUpdated = result.mainUpdated;
      totalMainFailed = result.mainFailed;
      totalRecInserted = result.recInserted;
      totalSuppInserted = result.suppInserted;
      totalPayInserted = result.payInserted;
      totalFeeInserted = result.feeInserted;
    } catch (err) {
      console.error(`\n❌ 阶段一失败: ${err.message}`);
      console.error(err.stack);
      // 主表失败是致命错误
      console.log('\n⚠️ 主合同导入失败，仍会尝试导入文件费和无合同收入...');
    }
  } else {
    console.log(`\n⚠️ 未找到 合同档案.xlsx（${contractExcel}），跳过主表导入`);
  }

  // ═══ 阶段二：文件费记录（独立 Excel）═══
  const fileFeeExcel = path.join(EXCEL_DIR, '文件费记录.xlsx');
  let fileFeeInserted = 0, fileFeeFailed = 0;

  if (fs.existsSync(fileFeeExcel)) {
    console.log(`\n${'═'.repeat(50)}`);
    console.log('  阶段二：文件费记录（独立 Excel）');
    console.log(`${'═'.repeat(50)}`);
    try {
      const ffResult = await importFileFeeStandalone(fileFeeExcel);
      fileFeeInserted = ffResult.inserted;
      fileFeeFailed = ffResult.failed;
    } catch (err) {
      console.error(`\n❌ 阶段二失败: ${err.message}`);
      console.error(err.stack);
    }
  } else {
    console.log(`\n⚠️ 未找到 文件费记录.xlsx（${fileFeeExcel}），跳过`);
  }

  // ═══ 阶段三：无合同收入业绩（独立 Excel）═══
  const noContractExcel = path.join(EXCEL_DIR, '无合同收入业绩.xlsx');
  let ncInserted = 0, ncUpdated = 0, ncFailed = 0;

  if (fs.existsSync(noContractExcel)) {
    console.log(`\n${'═'.repeat(50)}`);
    console.log('  阶段三：无合同收入业绩（独立 Excel）');
    console.log(`${'═'.repeat(50)}`);
    try {
      const ncResult = await importNoContractRevenue(noContractExcel);
      ncInserted = ncResult.inserted;
      ncUpdated = ncResult.updated;
      ncFailed = ncResult.failed;
    } catch (err) {
      console.error(`\n❌ 阶段三失败: ${err.message}`);
      console.error(err.stack);
    }
  } else {
    console.log(`\n⚠️ 未找到 无合同收入业绩.xlsx（${noContractExcel}），跳过`);
  }

  // ═══ 最终汇总 ═══
  // 校验
  const { count: mc } = await supabase.from('contracts').select('*', { count: 'exact', head: true });
  const { count: rc } = await supabase.from('contract_receivables').select('*', { count: 'exact', head: true });
  const { count: sc } = await supabase.from('contract_supplements').select('*', { count: 'exact', head: true });
  const { count: pc } = await supabase.from('contract_payables').select('*', { count: 'exact', head: true });
  const { count: fc } = await supabase.from('contract_file_fees').select('*', { count: 'exact', head: true });

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ✅ 全部导入完成 (${elapsed}s)`);
  console.log(`${'='.repeat(60)}`);
  console.log(`  ── 合同档案主表 ──`);
  console.log(`    合同: 新增 ${totalMainInserted} | 更新 ${totalMainUpdated} | 失败 ${totalMainFailed}`);
  console.log(`    应收款: ${totalRecInserted} | 补充协议: ${totalSuppInserted} | 应付款: ${totalPayInserted} | 文件费(内嵌): ${totalFeeInserted}`);
  console.log(`  ── 文件费记录（独立）──`);
  console.log(`    文件费: 成功 ${fileFeeInserted} | 失败 ${fileFeeFailed}`);
  console.log(`  ── 无合同收入业绩 ──`);
  console.log(`    合同: 新增 ${ncInserted} | 更新 ${ncUpdated} | 失败 ${ncFailed}`);
  console.log(`  ── DB 总记录数 ──`);
  console.log(`    contracts=${mc}, receivables=${rc}, supplements=${sc}, payables=${pc}, file_fees=${fc}`);
  console.log(`${'='.repeat(60)}\n`);
}

main();