import { useEffect, useMemo, useRef, useState } from 'react';
import { pinyin } from 'pinyin-pro';
import {
  Check,
  ChevronDown,
  Loader2,
  Search,
  UserCheck,
} from 'lucide-react';

export interface ApproverOption {
  id: string;
  userId: string;
  name: string;
  department: string;
  position: string;
  role: string;
  source: 'admin' | 'project_leader';
}

/** 姓名全拼：张三 → zhangsan */
function fullPinyin(name: string) {
  return pinyin(name, { toneType: 'none', type: 'array' })
    .join('')
    .toLowerCase();
}

/** 姓名首字母：张三 → zs */
function initials(name: string) {
  return pinyin(name, {
    pattern: 'first',
    toneType: 'none',
    type: 'array',
  })
    .join('')
    .toLowerCase();
}

export default function ApproverSelect({
  projectId,
  value,
  onChange,
  disabled = false,
}: {
  projectId: number;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [options, setOptions] = useState<ApproverOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');

  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // 拉取当前项目的可审批人员（管理员 + 项目负责人）
  useEffect(() => {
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
  }, [projectId]);

  // 点击外部关闭
  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (
        rootRef.current &&
        !rootRef.current.contains(event.target as Node)
      ) {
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

  const selected = options.find(option => String(option.id) === String(value));

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return options;

    return options.filter(option => {
      const name = (option.name || '').toLowerCase();
      return (
        name.includes(kw) ||
        fullPinyin(option.name).includes(kw) ||
        initials(option.name).includes(kw) ||
        (option.department || '').toLowerCase().includes(kw)
      );
    });
  }, [options, keyword]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="approver-select"
        disabled={disabled}
        onClick={() => setOpen(prev => !prev)}
        className="w-full flex items-center gap-2 px-3 py-2.5 bg-white border border-slate-300 rounded-lg text-base text-left focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-colors disabled:bg-slate-50 disabled:cursor-not-allowed"
      >
        <UserCheck className="size-4 text-slate-400 shrink-0" />
        <span
          className={`flex-1 truncate ${
            selected ? 'text-slate-900' : 'text-slate-400'
          }`}
        >
          {selected
            ? selected.name
            : loading
              ? '加载审批人...'
              : '请选择审批人'}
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
        <div className="mt-1 border border-slate-200 rounded-xl bg-white shadow-lg overflow-hidden">
          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                ref={searchRef}
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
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
              filtered.map(option => {
                const active = String(option.id) === String(value);
                return (
                  <button
                    type="button"
                    key={option.id}
                    data-testid="approver-option"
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
                        className={`px-1.5 py-0.5 rounded border text-[10px] ${
                          option.source === 'project_leader'
                            ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}
                      >
                        {option.source === 'project_leader'
                          ? '项目负责人'
                          : '管理员'}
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
