import { pinyin } from 'pinyin-pro';

/**
 * v20.20.1：pinyin-pro 统一封装
 * 供 ApproverSelect / OA 审批人员选择 / 审批角色管理成员搜索复用
 */

const syllablesCache = new Map<string, string[]>();
const fullPinyinCache = new Map<string, string>();
const initialsCache = new Map<string, string>();

/** 把 pinyin-pro 的返回（数组/字符串）统一成数组 */
export function pinyinSyllables(name: string): string[] {
  const input = String(name || '').trim();
  if (!input) return [];
  const cached = syllablesCache.get(input);
  if (cached) return cached;

  let list: string[] = [];
  try {
    const raw = pinyin(input, {
      toneType: 'none',
      type: 'array',
    }) as unknown;
    list = Array.isArray(raw) ? raw.map((item) => String(item || '')) : String(raw).split(/\s+/);
  } catch {
    list = [];
  }
  syllablesCache.set(input, list);
  return list;
}

function onlyLetters(value: string): string {
  return String(value || '').replace(/[^a-zA-Z0-9]/g, '');
}

/** 姓名全拼：张三 → zhangsan */
export function fullPinyin(name: string): string {
  const input = String(name || '').trim();
  if (!input) return '';
  const cached = fullPinyinCache.get(input);
  if (cached !== undefined) return cached;
  const result = pinyinSyllables(input)
    .map(onlyLetters)
    .filter(Boolean)
    .join('')
    .toLowerCase();
  fullPinyinCache.set(input, result);
  return result;
}

/**
 * 姓名首字母：张三 → zs；赵莘（企业）→ zsqy
 * 优先使用 pinyin-pro 的 pattern: 'first'，失败时从全拼音节兜底。
 */
export function initials(name: string): string {
  const input = String(name || '').trim();
  if (!input) return '';
  const cached = initialsCache.get(input);
  if (cached !== undefined) return cached;

  let result = '';
  try {
    const raw = pinyin(input, {
      pattern: 'first',
      toneType: 'none',
      type: 'array',
    }) as unknown;
    const list = Array.isArray(raw) ? raw : String(raw).split(/\s+/);
    result = list
      .map((item) => onlyLetters(String(item || '')))
      .filter(Boolean)
      .map((item) => item.charAt(0))
      .join('')
      .toLowerCase();
  } catch {
    result = '';
  }

  if (!result) {
    result = pinyinSyllables(input)
      .map(onlyLetters)
      .filter(Boolean)
      .map((item) => item.charAt(0))
      .join('')
      .toLowerCase();
  }
  initialsCache.set(input, result);
  return result;
}

/**
 * 通用字段匹配：文本字段 + 指定字段的全拼/首字母
 * token 之间为 AND 关系，支持多词搜索。
 */
export function matchesPinyinKeyword(
  keyword: string,
  textFields: Array<string | number | null | undefined>,
  pinyinSourceFields: Array<string | null | undefined> = [],
): boolean {
  const tokens = String(keyword || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const parts = textFields.map((value) => String(value ?? ''));
  for (const source of pinyinSourceFields) {
    const name = String(source ?? '');
    if (!name) continue;
    parts.push(fullPinyin(name), initials(name));
  }
  const haystack = parts.join(' ').toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export interface PinyinSearchablePerson {
  name?: string | null;
  department?: string | null;
  position?: string | null;
  userId?: string | null;
  id?: string | number | null;
}

/** 人员搜索：姓名 / 部门 / 职位 / ID / 全拼 / 首字母 */
export function matchesPersonKeyword(
  person: PinyinSearchablePerson,
  keyword: string,
): boolean {
  const idPart = person.id !== undefined && person.id !== null ? String(person.id) : '';
  return matchesPinyinKeyword(
    keyword,
    [person.name, person.department, person.position, person.userId, idPart],
    [person.name],
  );
}
