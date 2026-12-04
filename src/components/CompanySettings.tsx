import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Building2, RefreshCw, Save, Loader2, RotateCcw, AlertTriangle } from 'lucide-react';
import { useAuthUser } from './AuthGate';

/**
 * 基础数据配置（员工工作台 → 系统设置）
 * - 仅 super_admin 或被授予 can_admin_basic_data 的人员可渲染与修改
 * - 大屏端只读展示，通过 60s 轮询自动同步
 */
export default function CompanySettings() {
  const user = useAuthUser();
  const isAdmin = user?.role === 'super_admin' || user?.can_admin_basic_data === true;

  const [count, setCount] = useState('');
  const [newCount, setNewCount] = useState('');
  const [source, setSource] = useState<'manual' | 'dingtalk' | 'unknown'>('unknown');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState('');

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const resp = await fetch('/api/stats/employee-count');
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '读取在职人数失败');
      const d = result.data || {};
      setCount(String(d.count ?? 0));
      setNewCount(String(d.newCount ?? 0));
      setSource(d.source === 'manual' ? 'manual' : 'dingtalk');
    } catch (err: any) {
      toast.error(err?.message || '读取在职人数失败');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const numCount = Number(count);
    const numNewCount = Number(newCount || 0);

    if (!Number.isInteger(numCount) || numCount < 0) {
      toast.error('在职人数必须是非负整数');
      return;
    }
    if (!Number.isInteger(numNewCount) || numNewCount < 0) {
      toast.error('本月新进人数必须是非负整数');
      return;
    }

    setSaving(true);
    try {
      const resp = await fetch('/api/stats/employee-count', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: numCount, newCount: numNewCount }),
      });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '保存失败');

      toast.success('在职人数已更新，大屏将在 1 分钟内自动同步');
      setLastSavedAt(new Date().toLocaleString('zh-CN'));
      await load();
    } catch (err: any) {
      toast.error(err?.message || '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  /** 显式恢复钉钉自动统计：count=0 时后端会删除手动配置 */
  const handleRestoreAuto = async () => {
    setResetting(true);
    try {
      const resp = await fetch('/api/stats/employee-count', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 0, newCount: 0 }),
      });
      const result = await resp.json();
      if (!resp.ok || !result.success) throw new Error(result.error || '恢复失败');

      toast.success('已恢复为钉钉通讯录自动统计');
      setLastSavedAt(new Date().toLocaleString('zh-CN'));
      setResetConfirmOpen(false);
      await load();
    } catch (err: any) {
      toast.error(err?.message || '恢复失败，请稍后重试');
    } finally {
      setResetting(false);
    }
  };

  // 权限兜底：即使外层忘记判断，非管理员也不会看到/操作该表单
  if (!isAdmin) return null;

  return (
    <>
      <section className="saas-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
              <Building2 className="size-5 text-blue-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">基础数据配置</h2>
              <p className="text-sm text-slate-600 mt-0.5">
                公司信息与经营看板基础数据。保存后大屏端保持只读，并自动同步最新值。
              </p>
            </div>
          </div>

          <span className={`px-2.5 py-1 rounded-full border text-xs font-medium ${
            source === 'manual'
              ? 'bg-amber-50 border-amber-200 text-amber-700'
              : 'bg-blue-50 border-blue-200 text-blue-700'
          }`}>
            {source === 'manual' ? '手动设定' : '钉钉自动统计'}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="employee-count" className="block text-sm font-medium text-slate-700 mb-1.5">
              在职人数
            </label>
            <input
              id="employee-count"
              type="number"
              min={0}
              step={1}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              disabled={loading || saving || resetting}
              placeholder="请输入在职人数"
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 text-lg font-semibold
                         placeholder:text-slate-400 focus:outline-none focus:border-blue-500
                         focus:ring-1 focus:ring-blue-500/20 transition-colors disabled:bg-slate-50"
            />
            <p className="text-xs text-slate-500 mt-1.5">手动设置后，大屏将展示该数值。</p>
          </div>

          <div>
            <label htmlFor="new-employee-count" className="block text-sm font-medium text-slate-700 mb-1.5">
              本月新进人数
            </label>
            <input
              id="new-employee-count"
              type="number"
              min={0}
              step={1}
              value={newCount}
              onChange={(e) => setNewCount(e.target.value)}
              disabled={loading || saving || resetting}
              placeholder="请输入本月新进人数"
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-900 text-lg font-semibold
                         placeholder:text-slate-400 focus:outline-none focus:border-blue-500
                         focus:ring-1 focus:ring-blue-500/20 transition-colors disabled:bg-slate-50"
            />
            <p className="text-xs text-slate-500 mt-1.5">每月 1 号 00:00 由后端定时任务自动清零。</p>
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <span className="text-xs text-slate-500">
              {lastSavedAt ? `上次保存：${lastSavedAt}` : '仅影响大屏展示，不会修改钉钉通讯录数据'}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={load}
                disabled={loading || saving || resetting}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200
                           text-slate-600 text-sm hover:text-blue-600 hover:bg-blue-50 hover:border-blue-200
                           transition-colors disabled:opacity-50"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                刷新
              </button>

              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                disabled={loading || saving || resetting}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-200
                           bg-amber-50/60 text-amber-700 text-sm hover:bg-amber-100 hover:border-amber-300
                           transition-colors disabled:opacity-50"
              >
                <RotateCcw size={14} />
                恢复为钉钉自动统计
              </button>

              <button type="submit" disabled={loading || saving || resetting} className="saas-btn-primary disabled:opacity-50">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                保存配置
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* 恢复自动统计二次确认 */}
      {resetConfirmOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="恢复自动统计确认">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => { if (!resetting) setResetConfirmOpen(false); }}
          />
          <div className="relative w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl p-6">
            <div className="flex items-start gap-3">
              <div className="size-10 rounded-full bg-amber-50 flex items-center justify-center shrink-0">
                <AlertTriangle className="size-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">恢复为钉钉自动统计？</h3>
                <p className="text-sm text-slate-600 mt-1.5">
                  您确定要放弃手动设置，恢复为钉钉通讯录自动统计吗？恢复后在职人数与本月新进人数将以钉钉数据为准。
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                disabled={resetting}
                className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 text-sm hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleRestoreAuto}
                disabled={resetting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-medium
                           hover:bg-amber-700 transition-colors disabled:opacity-50"
              >
                {resetting && <Loader2 size={14} className="animate-spin" />}
                确认恢复
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
