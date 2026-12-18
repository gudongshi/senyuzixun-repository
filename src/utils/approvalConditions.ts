// ============================================================
// v20.22.0 审批步骤条件分支（前端乐观求值 + 可读文本格式化）
// 与 server/oaApproval.js 的 evaluateCondition / evaluateConditions 保持同构
// ============================================================

export type ConditionOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'exists';

export interface ApprovalCondition {
  field: string;
  op: ConditionOp | string;
  value?: any;
}

export const CONDITION_OPS: ConditionOp[] = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'exists'];

export const CONDITION_OP_LABEL: Record<ConditionOp, string> = {
  eq: '等于',
  neq: '不等于',
  gt: '大于',
  gte: '大于等于',
  lt: '小于',
  lte: '小于等于',
  in: '属于（多选）',
  exists: '存在/不存在',
};

export const CONDITION_OP_SYMBOL: Record<ConditionOp, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  in: '属于',
  exists: '存在',
};

export const CONDITION_ALLOWED_OPS_BY_FIELD_TYPE: Record<string, ConditionOp[]> = {
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'exists'],
  date: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'exists'],
  select: ['eq', 'neq', 'in', 'exists'],
  text: ['eq', 'neq', 'exists'],
};

export function allowedOpsForFieldType(fieldType?: string | null): ConditionOp[] {
  return CONDITION_ALLOWED_OPS_BY_FIELD_TYPE[String(fieldType || '')] || [];
}

export function evaluateCondition(condition: any, formData?: Record<string, any> | null): boolean {
  if (!condition || typeof condition !== 'object') return false;
  const field = String(condition.field || '').trim();
  const op = String(condition.op || '').trim();
  if (!field || !(CONDITION_OPS as string[]).includes(op)) return false;

  const rawValue = formData && typeof formData === 'object' ? formData[field] : undefined;

  if (op === 'exists') {
    const wantExists = condition.value === undefined ? true : Boolean(condition.value);
    const hasValue = rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== '';
    return wantExists ? hasValue : !hasValue;
  }

  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') return false;

  if (op === 'in') {
    if (!Array.isArray(condition.value)) return false;
    return condition.value.some((v) => String(v) === String(rawValue));
  }

  const numericOps = ['gt', 'gte', 'lt', 'lte'];
  if (numericOps.includes(op)) {
    const left = Number(rawValue);
    const right = Number(condition.value);
    if (!Number.isNaN(left) && !Number.isNaN(right)) {
      if (op === 'gt') return left > right;
      if (op === 'gte') return left >= right;
      if (op === 'lt') return left < right;
      if (op === 'lte') return left <= right;
      return false;
    }
    const leftStr = String(rawValue).trim();
    const rightStr = String(condition.value ?? '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(leftStr) && /^\d{4}-\d{2}-\d{2}$/.test(rightStr)) {
      if (op === 'gt') return leftStr > rightStr;
      if (op === 'gte') return leftStr >= rightStr;
      if (op === 'lt') return leftStr < rightStr;
      if (op === 'lte') return leftStr <= rightStr;
      return false;
    }
    return false;
  }

  const leftStr = String(rawValue).trim();
  const rightStr = String(condition.value ?? '').trim();
  if (op === 'eq') return leftStr === rightStr;
  if (op === 'neq') return leftStr !== rightStr;
  return false;
}

export function evaluateConditions(conditions: any, formData?: Record<string, any> | null): boolean {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  return conditions.every((cond) => evaluateCondition(cond, formData));
}

export interface ConditionFieldMeta {
  key?: string;
  title?: string;
  type?: string;
  options?: string[];
}

/** 条件可读文本：金额 > 50000 / 类型 = 报销 / 附件存在 */
export function formatCondition(
  condition: ApprovalCondition | null | undefined,
  fieldDef?: ConditionFieldMeta | null,
): string {
  if (!condition) return '';
  const label = fieldDef?.title || condition.field || '字段';
  const op = String(condition.op || '') as ConditionOp;

  if (op === 'exists') {
    return `${label}${condition.value === false ? '不存在' : '存在'}`;
  }
  if (op === 'in') {
    const list = Array.isArray(condition.value) ? condition.value : [];
    return `${label} 属于 [${list.join('、')}]`;
  }
  const symbol = CONDITION_OP_SYMBOL[op] || op;
  return `${label} ${symbol} ${condition.value ?? ''}`;
}
