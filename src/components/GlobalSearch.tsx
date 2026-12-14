import { useEffect, useRef, useState } from 'react';
import {
  Building2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Search,
  X,
} from 'lucide-react';

export interface GlobalSearchProject {
  id: number;
  projectName: string;
  contractNumber: string;
  projectLeader: string;
  projectStatus: string;
  currentProgress: number | null;
}

export interface GlobalSearchContract {
  id: number;
  contractCode: string;
  contractName: string;
  clientName: string;
  amountTotal: number | null;
  signDate: string | null;
}

export interface GlobalSearchWeeklyReport {
  id: number;
  projectId: number;
  projectName: string;
  reportDate: string;
  reportType: string;
  createdBy: string | null;
  currentProgress: number | null;
  weeklySummary: string | null;
  approvalStatus: string | null;
  createdAt: string | null;
  [key: string]: unknown;
}

export interface GlobalSearchResults {
  projects: GlobalSearchProject[];
  contracts: GlobalSearchContract[];
  weeklyReports: GlobalSearchWeeklyReport[];
}

const EMPTY_RESULTS: GlobalSearchResults = {
  projects: [],
  contracts: [],
  weeklyReports: [],
};

/**
 * v20.13.0：工作台全局搜索
 * Ctrl/Cmd + K 聚焦，聚合展示项目、合同、周报三类结果。
 */
export default function GlobalSearch({
  onSelectProject,
  onSelectContract,
  onSelectReport,
  className = '',
}: {
  onSelectProject: (project: GlobalSearchProject) => void;
  onSelectContract: (contract: GlobalSearchContract) => void;
  onSelectReport: (report: GlobalSearchWeeklyReport) => void;
  className?: string;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResults>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Ctrl+K / Cmd+K 聚焦
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
      if (event.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  // 防抖搜索
  useEffect(() => {
    const keyword = query.trim();
    abortRef.current?.abort();

    if (!keyword) {
      setResults(EMPTY_RESULTS);
      setLoading(false);
      setError(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);

      try {
        const resp = await fetch(
          `/api/global-search?q=${encodeURIComponent(keyword)}`,
          { signal: controller.signal },
        );
        const json = await resp.json();
        if (!resp.ok || !json.success) {
          throw new Error(json.error || '搜索失败');
        }
        setResults({
          projects: json.data?.projects || [],
          contracts: json.data?.contracts || [],
          weeklyReports: json.data?.weeklyReports || [],
        });
        setOpen(true);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || '搜索失败');
        setResults(EMPTY_RESULTS);
        setOpen(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [query]);

  const total =
    results.projects.length +
    results.contracts.length +
    results.weeklyReports.length;

  const finishSelection = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        data-testid="global-search-input"
        type="text"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        placeholder="全局搜索项目 / 合同 / 周报"
        className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-20 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500/20"
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            title="清空搜索"
          >
            <X className="size-3.5" />
          </button>
        ) : (
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
            Ctrl K
          </kbd>
        )}
      </div>

      {open && query.trim() && (
        <div
          data-testid="global-search-panel"
          className="absolute left-0 top-full z-[90] mt-2 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl md:w-[420px]"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-[11px] text-slate-500">
            <span>搜索结果</span>
            {!loading && !error && <span>共 {total} 条</span>}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
                <Loader2 className="size-4 animate-spin" />
                搜索中...
              </div>
            ) : error ? (
              <div className="px-4 py-6 text-center text-sm text-red-500">
                {error}
              </div>
            ) : total === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-400">
                未找到匹配的项目、合同或周报
              </div>
            ) : (
              <>
                {results.projects.length > 0 && (
                  <div>
                    <p className="sticky top-0 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-500">
                      项目
                    </p>
                    {results.projects.map((project) => (
                      <button
                        key={`project-${project.id}`}
                        type="button"
                        data-testid="global-search-project"
                        onClick={() => {
                          onSelectProject(project);
                          finishSelection();
                        }}
                        className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-blue-50"
                      >
                        <Building2 className="mt-0.5 size-4 shrink-0 text-blue-600" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-900">
                            {project.projectName || `项目 #${project.id}`}
                          </span>
                          <span className="block truncate text-xs text-slate-500">
                            {project.contractNumber || '无合同编号'}
                            {project.projectLeader
                              ? ` · 负责人 ${project.projectLeader}`
                              : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {results.contracts.length > 0 && (
                  <div>
                    <p className="sticky top-0 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-500">
                      合同
                    </p>
                    {results.contracts.map((contract) => (
                      <button
                        key={`contract-${contract.id}`}
                        type="button"
                        data-testid="global-search-contract"
                        onClick={() => {
                          onSelectContract(contract);
                          finishSelection();
                        }}
                        className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-blue-50"
                      >
                        <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-900">
                            {contract.contractName || `合同 #${contract.id}`}
                          </span>
                          <span className="block truncate text-xs text-slate-500">
                            {contract.contractCode || '无合同编号'}
                            {contract.clientName
                              ? ` · ${contract.clientName}`
                              : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {results.weeklyReports.length > 0 && (
                  <div>
                    <p className="sticky top-0 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-500">
                      周报
                    </p>
                    {results.weeklyReports.map((report) => (
                      <button
                        key={`report-${report.id}`}
                        type="button"
                        data-testid="global-search-report"
                        onClick={() => {
                          onSelectReport(report);
                          finishSelection();
                        }}
                        className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-blue-50"
                      >
                        <FileText className="mt-0.5 size-4 shrink-0 text-cyan-600" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-900">
                            {report.projectName || `周报 #${report.id}`}
                          </span>
                          <span className="block truncate text-xs text-slate-500">
                            {String(report.reportDate || '').slice(0, 10)} ·{' '}
                            {report.reportType === 'monthly' ? '月报' : '周报'}
                            {report.createdBy
                              ? ` · ${report.createdBy}`
                              : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
