import { useEffect, useMemo, useRef, useState } from 'react';
import { pinyin } from 'pinyin-pro';
import { toast } from 'sonner';
import {
  Check,
  ChevronDown,
  Loader2,
  Plus,
  Search,
  Trash2,
  UserCheck,
} from 'lucide-react';

export type ApproverSource = 'admin' | 'project_leader' | 'user';

export interface ApproverOption {
  id: string;
  userId: string;
  name: string;
  department: string;
  position: string;
  role: string;
  source: ApproverSource;
}

/** 多级审批链里的一项（id 为空表示尚未选择） */
export interface ChainSelection {
  id: string;
  name?: string;
}

const SOURCE_META: Record<
  ApproverSource,
  { label: string; className: string }
> = {
  project_leader: {
    label: '项目负责人',
    className: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  },
  admin: {
    label: '管理员',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  user: {
    label: '员工',
    className: 'bg-slate-50 text-slate-600 border-slate-200',
  },
};

/** 把 pinyin-pro 的返回（数组/字符串）统一成数组 */
function pinyinSyllables(name: string): string[] {
  const input = String(name || '').trim();
  if (!input) return [];

  try {
    const raw = pinyin(input, {
      toneType: 'none',
      type: 'array',
    }) as unknown;

    const list = Array.isArray(raw)
      ? raw
      : String(raw).split(/\s+/);
    return list.map((item) => String(item || ''));
  } catch {
    return [];
  }
}

function onlyLetters(value: string): string {
  return String(value || '').replace(/[^a-zA-Z0-9]/g, '');
}

/** 姓名全拼：张三 → zhangsan */
function fullPinyin(name: string): string {
  return pinyinSyllables(name)
    .map(onlyLetters)
    .filter(Boolean)
    .join('')
    .toLowerCase();
}

/**
 * 姓名首字母：张三 → zs；赵莘（企业）→ zsqy
 * 优先使用 pinyin-pro 的 pattern: 'first'，失败时从全拼音节兜底，
 * 保证输入 zs 一定能命中张三。
 */
function initials(name: string): string {
  const input = String(name || '').trim();
  if (!input) return '';

  try {
    const raw = pinyin(input, {
      pattern: 'first',
      toneType: 'none',
      type: 'array',
    }) as unknown;

    const list = Array.isArray(raw) ? raw : String(raw).split(/\s+/);
    const direct = list
      .map((item) => onlyLetters(String(item || '')))
      .filter(Boolean)
      .map((item) => item.charAt(0))
      .join('');

    if (direct) return direct.toLowerCase();
  } catch {
    // 继续走兜底
  }

  return pinyinSyllables(name)
    .map(onlyLetters)
    .filter(Boolean)
    .map((item) => item.charAt(0))
    .join('')
    .toLowerCase();
}

/** 姓名 / 部门 / 职位 / 全拼 / 首字母统一搜索 */
function matchesKeyword(option: ApproverOption, keyword: string): boolean {
  const tokens = keyword
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = [
    option.name,
    option.department,
    option.position,
    option.userId,
    fullPinyin(option.name),
    initials(option.name),
  ]
    .join(' ')
    .toLowerCase();

  return tokens.every((token) => haystack.includes(token));
}

/** 统一的审批人数据源：GET /api/weekly-reports/approvers */
function useApproverOptions(projectId?: number, enabled = true) {
  const [options, setOptions] = useState<ApproverOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const loadApprovers = async () => {
      setLoading(true);
      setError(null);
      try {
        const query = projectId ? `?projectId=${projectId}` : '';
        const resp = await fetch(`/api/weekly-reports/approvers${query}`);
        const json = await resp.json();
        if (!resp.ok || !json.success) {
          throw new Error(json.error || '获取审批人失败');
        }
        if (!cancelled) setOptions(json.data || []);
      } catch (err: any) {
        if (!cancelled) {
          setOptions([]);
          setError(err.message || '获取审批人失败');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadApprovers();
    return () => {
      cancelled = true;
    };
  }, [projectId, enabled]);

  return { options, loading, error };
}

// ============================================================
// 单选审批人（保留给旧表单 / 单级审批）
// ============================================================
export default function ApproverSelect({
  projectId,
  value,
  onChange,
  disabled = false,
  options: externalOptions,
  loading: externalLoading,
  error: externalError,
  excludeIds = [],
  placeholder = '请选择审批人',
  testId = 'approver-select',
}: {
  projectId?: number;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  options?: ApproverOption[];
  loading?: boolean;
  error?: string | null;
  /** 已被其它审批级选中的人员，不在下拉里重复展示 */
  excludeIds?: string[];
  placeholder?: string;
  testId?: string;
}) {
  const isControlled = externalOptions !== undefined;
  const internal = useApproverOptions(projectId, !isControlled);

  const options = isControlled ? externalOptions || [] : internal.options;
  const loading = isControlled ? Boolean(externalLoading) : internal.loading;
  const error = isControlled ? externalError ?? null : internal.error;

  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // 点击外部关闭
  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // 展开后聚焦搜索框
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const selected = options.find((option) => String(option.id) === String(value));

  const available = useMemo(() => {
    const excluded = new Set(excludeIds.map(String));
    return options.filter(
      (option) =>
        String(option.id) === String(value) || !excluded.has(String(option.id)),
    );
  }, [options, excludeIds, value]);

  const filtered = useMemo(() => {
    const kw = keyword.trim();
    if (!kw) return available;
    return available.filter((option) => matchesKeyword(option, kw));
  }, [available, keyword]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid={testId}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center gap-2 px-3 py-2.5 bg-white border border-slate-300 rounded-lg text-base text-left focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-colors disabled:bg-slate-50 disabled:cursor-not-allowed"
      >
        <UserCheck className="size-4 text-slate-400 shrink-0" />
        <span
          className={`flex-1 truncate ${
            selected ? 'text-slate-900' : 'text-slate-400'
          }`}
        >
          {selected ? selected.name : loading ? '加载审批人...' : placeholder}
        </span>
        {loading ? (
          <Loader2 className="size-4 text-slate-400 animate-spin shrink-0" />
        ) : (
          <ChevronDown
            className={`size-4 text-slate-400 shrink-0 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        )}
      </button>

      {open && !disabled && (
        <div className="absolute z-30 mt-1 w-full border border-slate-200 rounded-xl bg-white shadow-lg overflow-hidden">
          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                ref={searchRef}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="姓名 / 拼音全拼 / 首字母（如 zs）"
                className="w-full pl-8 pr-2 py-1.5 text-sm border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto">
            {error ? (
              <p className="px-3 py-4 text-xs text-red-500">{error}</p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-4 text-xs text-slate-400">
                未找到匹配的审批人
              </p>
            ) : (
              filtered.map((option) => {
                const active = String(option.id) === String(value);
                const meta = SOURCE_META[option.source] || SOURCE_META.user;
                return (
                  <button
                    type="button"
                    key={option.id}
                    data-testid={`${testId}-option`}
                    onClick={() => {
                      onChange(String(option.id));
                      setOpen(false);
                      setKeyword('');
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-blue-50 transition-colors ${
                      active ? 'bg-blue-50/70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {option.name}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {option.department || '未设置部门'}
                        {option.position ? ` · ${option.position}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                      {active && <Check className="size-4 text-blue-600" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 多级自定义审批链：第一级 → 第二级 → 第三级 …
// ============================================================
export function ApprovalChainSelect({
  projectId,
  value,
  onChange,
  disabled = false,
}: {
  projectId: number;
  value: ChainSelection[];
  onChange: (next: ChainSelection[]) => void;
  disabled?: boolean;
}) {
  const { options, loading, error } = useApproverOptions(projectId, !disabled);

  const optionName = (id: string) =>
    options.find((option) => String(option.id) === String(id))?.name || '';

  const handleSelect = (index: number, id: string) => {
    if (!id) {
      const next = value.map((node, i) =>
        i === index ? { id: '', name: '' } : node,
      );
      onChange(next);
      return;
    }

    const duplicated = value.some(
      (node, i) => i !== index && String(node.id) === String(id),
    );
    if (duplicated) {
      toast.error('该审批人已在审批流程中，请勿重复选择');
      return;
    }

    const next = value.map((node, i) =>
      i === index
        ? { id: String(id), name: optionName(String(id)) || node.name || '' }
        : node,
    );
    onChange(next);
  };

  const addLevel = () => {
    onChange([...value, { id: '', name: '' }]);
  };

  const removeLevel = (index: number) => {
    if (value.length <= 1) {
      toast.error('审批流程至少需要保留一级审批人');
      return;
    }
    onChange(value.filter((_, i) => i !== index));
  };

  if (disabled) {
    return (
      <div className="space-y-1.5" data-testid="approval-chain-readonly">
        {value.map((node, index) => (
          <div
            key={`${node.id}-${index}`}
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
              {index + 1}
            </span>
            <span className="font-medium">
              {node.name || optionName(node.id) || `审批人 #${node.id}`}
            </span>
            <span className="text-xs text-slate-400">第 {index + 1} 级</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid="approval-chain-select">
      {value.map((node, index) => {
        const otherIds = value
          .filter((_, i) => i !== index)
          .map((item) => item.id)
          .filter(Boolean);

        return (
          <div
            key={`level-${index}`}
            data-testid={`approval-chain-row-${index}`}
            className="flex items-start gap-2"
          >
            <span className="mt-2 flex size-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <ApproverSelect
                projectId={projectId}
                value={node.id}
                onChange={(id) => handleSelect(index, id)}
                options={options}
                loading={loading}
                error={error}
                excludeIds={otherIds}
                placeholder={`请选择第 ${index + 1} 级审批人`}
                testId={`approval-chain-select-${index}`}
              />
            </div>
            <button
              type="button"
              onClick={() => removeLevel(index)}
              data-testid={`approval-chain-remove-${index}`}
              className="mt-1.5 p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
              title="移除该级审批人"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <p className="text-[11px] text-slate-500">
          {value.some((node) => node.id)
            ? `审批顺序：${value
                .map(
                  (node, index) =>
                    node.name || optionName(node.id) || `第${index + 1}级`,
                )
                .join(' → ')}`
            : '按顺序添加审批人，前一级通过后自动流转到下一级'}
        </p>
        <button
          type="button"
          onClick={addLevel}
          data-testid="approval-chain-add"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-medium hover:bg-blue-100 transition-colors"
        >
          <Plus className="size-3.5" />
          添加审批人
        </button>
      </div>
    </div>
  );
}
