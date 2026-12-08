import {
  GitBranch,
  LayoutDashboard,
  LogOut,
  Map,
  Maximize2,
  Minimize2,
} from 'lucide-react';

export type DashboardCenterMode = 'project' | 'task';

interface DashboardHeaderProps {
  isKioskMode: boolean;
  mode: DashboardCenterMode;
  onModeChange: (mode: DashboardCenterMode) => void;
  timeText: string;
  employeeCount: number;
  userName?: string | null;
  onEnterKiosk: () => void;
  onExitKiosk: () => void;
  onOpenOverview: () => void;
  onLogout: () => void;
}

const LOGO_URL =
  'https://dt-beebot-prod.oss-cn-zhangjiakou.aliyuncs.com/dingtalk_prod_media/20260511/14/22/34/468053ed-51e7-4f77-ab5b-f0c6e1cdd6ee/%E6%A3%AE%E5%AE%87logo-1.jpg';

export default function DashboardHeader({
  isKioskMode,
  mode,
  onModeChange,
  timeText,
  employeeCount,
  userName,
  onEnterKiosk,
  onExitKiosk,
  onOpenOverview,
  onLogout,
}: DashboardHeaderProps) {
  return (
    <header
      className={`relative z-30 flex shrink-0 items-center justify-between gap-3 border-b border-cyan-500/20 bg-slate-950/45 px-3 backdrop-blur-md md:px-5 ${
        isKioskMode ? 'h-14' : 'h-[72px]'
      }`}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />

      {/* 左：Logo + 标题 */}
      <div className="relative z-10 flex min-w-0 flex-1 items-center gap-2.5">
        <img
          src={LOGO_URL}
          alt="森宇集团 Logo"
          className={`${isKioskMode ? 'h-8' : 'h-9'} w-auto shrink-0 rounded-lg`}
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
        {!isKioskMode && (
          <h1 className="truncate bg-gradient-to-r from-blue-600 via-cyan-400 to-cyan-200 bg-clip-text text-lg font-bold text-transparent drop-shadow-[0_0_12px_rgba(0,242,255,0.25)] md:text-2xl">
            森宇集团·项目作战管控指挥大屏
          </h1>
        )}
        {isKioskMode && (
          <span className="hidden truncate text-sm font-semibold tracking-[0.18em] text-cyan-300/80 lg:block">
            SENYU COMMAND CENTER
          </span>
        )}
      </div>

      {/* 中：项目总览 / 任务总览（绝对居中 + 最高层级，避免被右侧挤压） */}
      <div className="pointer-events-auto absolute left-1/2 top-1/2 z-50 hidden -translate-x-1/2 -translate-y-1/2 items-center rounded-full border-2 border-cyan-400/45 bg-slate-950/95 p-1.5 shadow-[0_0_40px_rgba(34,211,238,0.38)] ring-1 ring-cyan-300/20 backdrop-blur-xl md:flex">
        <button
          type="button"
          onClick={() => onModeChange('project')}
          aria-pressed={mode === 'project'}
          className={`flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-all duration-300 ${
            mode === 'project'
              ? 'bg-gradient-to-r from-cyan-500/35 via-cyan-400/20 to-blue-500/25 text-cyan-100 shadow-[0_0_24px_rgba(34,211,238,0.45)] ring-1 ring-cyan-300/50'
              : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
          }`}
        >
          <Map size={16} />
          项目总览
        </button>
        <button
          type="button"
          onClick={() => onModeChange('task')}
          aria-pressed={mode === 'task'}
          className={`flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-all duration-300 ${
            mode === 'task'
              ? 'bg-gradient-to-r from-violet-500/35 via-violet-400/20 to-cyan-500/25 text-violet-100 shadow-[0_0_24px_rgba(167,139,250,0.45)] ring-1 ring-violet-300/50'
              : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
          }`}
        >
          <GitBranch size={16} />
          任务总览
        </button>
      </div>

      {/* 右：时间 / 人数 / 操作 */}
      <div className="relative z-10 flex shrink-0 items-center gap-1.5 md:gap-2.5">
        {!isKioskMode && userName && (
          <span className="hidden text-sm font-medium text-cyan-300 lg:inline">
            👤 {userName}
          </span>
        )}

        <span className="hidden whitespace-nowrap text-sm font-semibold tracking-wider text-cyan-300 drop-shadow-[0_0_10px_rgba(0,242,255,0.35)] sm:inline">
          {timeText}
        </span>

        <span className="hidden items-center gap-1 whitespace-nowrap text-xs font-medium text-cyan-300 lg:flex">
          👥 在职人数：{employeeCount} 人
        </span>

        {isKioskMode ? (
          <button
            type="button"
            onClick={onExitKiosk}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-slate-900/70 px-2.5 py-1.5 text-xs text-cyan-300 transition-colors hover:bg-cyan-500/10"
            title="退出全屏（Esc）"
          >
            <Minimize2 size={14} />
            退出全屏
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onEnterKiosk}
              className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 px-2.5 py-1.5 text-xs text-cyan-300 transition-colors hover:bg-cyan-500/10"
              title="隐藏所有外壳，全屏投屏展示（Esc 退出）"
            >
              <Maximize2 size={14} />
              全屏展示
            </button>

            <button
              type="button"
              onClick={onOpenOverview}
              className="hidden items-center gap-1.5 rounded-lg border border-amber-500/30 px-2.5 py-1.5 text-xs text-amber-400 transition-colors hover:bg-amber-500/10 2xl:flex"
            >
              📊 经营总看板
            </button>

            <a
              href="/project-manager"
              className="hidden items-center gap-1.5 rounded-lg border border-blue-500/30 px-2.5 py-1.5 text-xs text-blue-400 transition-colors hover:bg-blue-500/10 2xl:flex"
            >
              <LayoutDashboard size={13} />
              员工工作台
            </a>

            {userName && (
              <button
                type="button"
                onClick={onLogout}
                className="hidden items-center gap-1.5 rounded-lg border border-red-500/30 px-2.5 py-1.5 text-xs text-red-400 transition-colors hover:bg-red-500/10 2xl:flex"
              >
                <LogOut size={13} />
                退出登录
              </button>
            )}
          </>
        )}
      </div>
    </header>
  );
}
