// ═══════════════════════════════════════════════════════════════
//  migrate-rbac-data.js — 钉钉通讯录 → sys_users 表 数据迁移
//  用法: node server/migrate-rbac-data.js
//  前提: 已在 Supabase SQL Editor 执行 migrate-v5-rbac.sql 建表
// ═══════════════════════════════════════════════════════════════
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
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

// ── 2. CSV 文件路径 ──
const csvPath = path.join(__dirname, 'data', '公司通讯录.csv');
if (!fs.existsSync(csvPath)) {
  console.error(`❌ 文件不存在: ${csvPath}`);
  console.error('   请将「公司通讯录.csv」放入 server/data/ 目录');
  process.exit(1);
}
console.log(`📁 CSV: ${csvPath}`);
console.log(`   大小: ${(fs.statSync(csvPath).size / 1024).toFixed(1)} KB`);

// ── 3. 读取并解析 CSV（5 列：姓名,部门,职务/岗位,userId,标记）──
function parseCSV(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  // 去掉 BOM
  const clean = content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content;
  const lines = clean.split(/\r?\n/).filter(line => line.trim() !== '');

  if (lines.length < 2) {
    console.error('❌ CSV 至少需要表头+1行');
    process.exit(1);
  }

  // 解析表头
  const headers = lines[0].split(',').map(h => h.replace(/^"|"$/g, '').trim());
  console.log(`📋 表头(${headers.length} 列): ${headers.join(' | ')}`);

  // 列索引映射（按位置，与表头名无关）
  // CSV 列序: [0]姓名 [1]部门 [2]职务/岗位 [3]userId [4]标记
  const records = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // 手撕 CSV（字段可能被双引号包裹）
    const parts = [];
    let current = '';
    let inQuote = false;
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === '"') {
        inQuote = !inQuote;
      } else if (ch === ',' && !inQuote) {
        parts.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    parts.push(current.trim());

    // 去除所有字段的首尾双引号
    const cleanParts = parts.map(p => p.replace(/^"|"$/g, ''));

    if (cleanParts.length >= 4) {
      records.push({
        name:       cleanParts[0],
        department: cleanParts[1] || null,
        position:   cleanParts[2] || null,
        user_id:    cleanParts[3],
        tag:        cleanParts[4] || null,  // 分类标记（高管/部门负责人/市场部）
        union_id:   null,                     // 此 CSV 无 unionId，后续可手动补填
      });
    }
  }

  console.log(`📊 解析到 ${records.length} 条记录`);
  return records;
}

// ── 4. 自动赋权规则引擎 ──
const BLACKLIST_NAMES = ['云康利'];

const POSITION_KEYWORDS_EXECUTIVE = [
  '总裁', '董事长', '副总', '总经理', '总监', '副主任'
];

const DEPARTMENT_MARKET = '市场开拓与经营部';

function assignRole(record) {
  const { name, department, position } = record;
  const dept = (department || '');
  const pos = (position || '');

  // ═══ 步骤 0：黑名单强制隔离（最高优先级）═══
  if (BLACKLIST_NAMES.some(bn => name === bn)) {
    return {
      role: 'guest',
      status: 'inactive',
      can_view_contract: false,
      can_edit_contract: false,
      reason: '黑名单人员',
    };
  }

  // ═══ 步骤 1：超级管理员【赵莘】═══
  if (name && name.includes('赵莘')) {
    return {
      role: 'super_admin',
      status: 'active',
      can_view_contract: true,
      can_edit_contract: true,
      reason: '超级管理员（赵莘）',
    };
  }

  // ═══ 步骤 2：市场开拓与经营部 = 可编辑 ═══
  if (dept.includes(DEPARTMENT_MARKET)) {
    return {
      role: 'user',
      status: 'active',
      can_view_contract: true,
      can_edit_contract: true,
      reason: `部门: ${dept}`,
    };
  }

  // ═══ 步骤 3：高管 = 只读 ═══
  if (POSITION_KEYWORDS_EXECUTIVE.some(kw => pos.includes(kw))) {
    return {
      role: 'user',
      status: 'active',
      can_view_contract: true,
      can_edit_contract: false,
      reason: `高管: ${pos}`,
    };
  }

  // ═══ 步骤 4：部门负责人/部长/专业主管 = 只读 ═══
  if (pos.includes('部门负责人') || pos.includes('部长') || pos.includes('专业主管')) {
    return {
      role: 'user',
      status: 'active',
      can_view_contract: true,
      can_edit_contract: false,
      reason: `部门负责人: ${pos}`,
    };
  }

  // ═══ 步骤 5：默认 = 访客（禁登）═══
  return {
    role: 'guest',
    status: 'inactive',
    can_view_contract: false,
    can_edit_contract: false,
    reason: '默认（待管理员手动赋权）',
  };
}

// ── 5. 主流程 ──
async function main() {
  console.log('========================================');
  console.log('  钉钉通讯录 → sys_users RBAC 迁移');
  console.log('  migrate-rbac-data.js');
  console.log('========================================\n');

  const records = parseCSV(csvPath);

  // 预查已有记录（用于日志区分）
  const { data: existingList } = await supabase.from('sys_users').select('user_id, union_id');
  const existingUserIds = new Set((existingList || []).map(r => r.user_id));
  const existingUnionIds = new Set((existingList || []).map(r => r.union_id).filter(Boolean));

  let inserted = 0, updated = 0, skipped = 0;
  const stats = { super_admin: 0, user: 0, guest: 0, active: 0, inactive: 0, blacklisted: 0 };

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const { role, status, can_view_contract, can_edit_contract, reason } = assignRole(rec);

    const row = {
      user_id: rec.user_id,
      union_id: rec.union_id || null,
      name: rec.name,
      department: rec.department || null,
      position: rec.position || null,
      role,
      status,
      can_view_contract,
      can_edit_contract,
    };

    const exists = existingUserIds.has(rec.user_id) ||
                   (rec.union_id && existingUnionIds.has(rec.union_id));

    try {
      const { error } = await supabase
        .from('sys_users')
        .upsert(row, { onConflict: 'user_id' });

      if (error) {
        console.error(`   ❌ [${i+1}/${records.length}] ${rec.name} 写入失败: ${error.message}`);
        skipped++;
        continue;
      }

      const label = exists ? '🔄 更新' : '✅ 新插入';
      console.log(`   ${label} [${i+1}/${records.length}] ${rec.name} → role=${role} status=${status} (${reason})`);

      if (exists) updated++; else inserted++;
      stats[role] = (stats[role] || 0) + 1;
      stats[status] = (stats[status] || 0) + 1;
      if (BLACKLIST_NAMES.includes(rec.name)) stats.blacklisted++;

    } catch (e) {
      console.error(`   ❌ [${i+1}/${records.length}] ${rec.name} 异常: ${e.message}`);
      skipped++;
    }
  }

  // ── 汇总 ──
  const { count: total } = await supabase.from('sys_users').select('*', { count: 'exact', head: true });

  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ✅ 迁移完成`);
  console.log(`${'='.repeat(60)}`);
  console.log(`  新插入: ${inserted} | 更新: ${updated} | 失败: ${skipped}`);
  console.log(`  ── 角色分布 ──`);
  console.log(`  super_admin: ${stats.super_admin || 0}`);
  console.log(`  user:        ${stats.user || 0}`);
  console.log(`  guest:       ${stats.guest || 0}`);
  console.log(`  ── 状态分布 ──`);
  console.log(`  active:      ${stats.active || 0}`);
  console.log(`  inactive:    ${stats.inactive || 0}`);
  console.log(`  ── 黑名单 ──`);
  console.log(`  已隔离:      ${stats.blacklisted || 0}`);
  console.log(`  ── DB 总记录 ──`);
  console.log(`  sys_users:   ${total}`);
  console.log(`${'='.repeat(60)}\n`);
}

main();