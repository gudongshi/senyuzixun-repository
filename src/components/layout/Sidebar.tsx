import { useState, type ReactNode } from 'react';
import {
  LayoutDashboard, ClipboardList, ShieldCheck, Globe, Settings,
  Menu, X, LogOut, ChevronLeft, Printer, BookOpen, FolderOpen, Receipt, FileText, FileSpreadsheet, Inbox,
} from 'lucide-react';

// ============================================================
// 类型
// ============================================================
export type PageKey = 'home' | 'myReports' | 'reportApproval' | 'qualifications' | 'siteHub' | 'print' | 'knowledgeBase' | 'myFiles' | 'oaApproval' | 'oaFlowDesigner' | 'invoiceExtractor' | 'contractExtractor' | 'contractLedger' | 'settings';

export interface NavItem {
  key: PageKey;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: string;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'home',        label: '工作台首页',   icon: LayoutDashboard },
  { key: 'myReports',   label: '📄 我的周报',   icon: FileText },
  { key: 'reportApproval', label: '📥 周报审批', icon: Inbox },
  { key: 'qualifications', label: '人员资质',  icon: ShieldCheck },
  { key: 'siteHub',     label: '官网管理',     icon: Globe },
  { key: 'print',       label: '🖨️ 打印分摊', icon: Printer },
  { key: 'knowledgeBase', label: '📚 企业知识库', icon: BookOpen },
  { key: 'myFiles',     label: '🗂️ 个人知识库', icon: FolderOpen },
  { key: 'oaApproval',  label: '📋 OA 审批',   icon: ClipboardList },
  { key: 'oaFlowDesigner', label: '⚙️ 审批流设计', icon: Settings },
  { key: 'invoiceExtractor', label: '🧾 发票提取器', icon: Receipt },
  { key: 'contractExtractor', label: '📄 合同提取', icon: FileText },
  { key: 'contractLedger', label: '📑 合同台账', icon: FileSpreadsheet },
  { key: 'settings',    label: '系统设置',     icon: Settings },
];

// ============================================================
// Props
// ============================================================
/** v18.5 模块管理员标记（打印/发票没有管理员概念） */
export interface ModuleAdminFlags {
  can_admin_contract?: boolean;
  can_admin_kb?: boolean;
  /** v18.8 基础数据管理（修改在职人数），仅超级管理员可授予 */
  can_admin_basic_data?: boolean;
}

interface SidebarProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  userName?: string;
  userAvatar?: string;
  /** 当前登录用户角色 */
  userRole?: string;
  /** 当前登录用户的模块管理员标记 */
  moduleAdminFlags?: ModuleAdminFlags;
  onLogout: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  /** v20.12.0：待审批周报数量角标 */
  pendingApprovalCount?: number;
}

/**
 * v18.5: 「系统设置」入口可见性
 * 超级管理员、合同模块管理员或知识库模块管理员。
 */
function canAccessSettings(
  userRole?: string,
  flags?: ModuleAdminFlags
): boolean {
  return (
    userRole === 'super_admin' ||
    flags?.can_admin_contract === true ||
    flags?.can_admin_kb === true ||
    flags?.can_admin_basic_data === true
  );
}

/** 按权限过滤导航项 */
function getVisibleNavItems(
  userRole?: string,
  flags?: ModuleAdminFlags
): NavItem[] {
  const allowed = canAccessSettings(userRole, flags);
  return NAV_ITEMS.filter((item) => item.key !== 'settings' || allowed);
}

// ============================================================
// 组件
// ============================================================
export default function Sidebar({
  activePage,
  onNavigate,
  userName,
  userAvatar,
  userRole,
  moduleAdminFlags,
  onLogout,
  collapsed,
  onToggleCollapse,
  pendingApprovalCount = 0,
}: SidebarProps) {
  const visibleItems = getVisibleNavItems(userRole, moduleAdminFlags);

  return (
    <>
      {/* ── 桌面端侧边栏 ── */}
      <aside
        className={`
          hidden lg:flex flex-col fixed inset-y-0 left-0 z-40
          bg-white border-r border-slate-200
          transition-all duration-300 ease-in-out
          ${collapsed ? 'w-[72px]' : 'w-[240px]'}
        `}
      >
        {/* Logo 区域 */}
        <div className={`
          flex items-center h-16 px-4 border-b border-slate-100 shrink-0
          ${collapsed ? 'justify-center' : 'gap-3'}
        `}>
          {!collapsed && (
            <img
              src="/logo.png"
              alt="森宇集团"
              className="h-8 object-contain"
            />
          )}
          {collapsed && (
            <div className="size-9 rounded-lg bg-slate-900 flex items-center justify-center text-white text-xs font-bold">
              SY
            </div>
          )}
        </div>

        {/* 导航菜单 */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleItems.map((item) => {
            const isActive = activePage === item.key;
            const badge =
              item.key === 'reportApproval' && pendingApprovalCount > 0
                ? String(pendingApprovalCount)
                : item.badge;
            return (
              <button
                key={item.key}
                onClick={() => onNavigate(item.key)}
                className={`
                  w-full flex items-center rounded-xl text-sm font-medium
                  transition-all duration-200
                  ${collapsed ? 'justify-center px-0 py-3' : 'px-3 py-2.5 gap-3'}
                  ${isActive
                    ? 'bg-blue-50 text-blue-700 shadow-sm border-l-2 border-blue-600'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }
                `}
                title={collapsed ? item.label : undefined}
              >
                <item.icon size={20} className={isActive ? 'text-blue-600' : 'text-slate-400'} />
                {!collapsed && (
                  <>
                    <span className="flex-1 text-left truncate">{item.label}</span>
                    {badge && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-600 font-semibold">
                        {badge}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>

        {/* 底部：折叠按钮 + 用户 + 登出 */}
        <div className="border-t border-slate-100 p-3 space-y-2 shrink-0">
          {/* 底部：版本号
              ⚠️ 发版纪律：每次大的发版任务，必须顺手递增这里的版本号，
                 并保持与 package.json / README 等对外版本号一致。 */}
          <div className="text-[10px] text-slate-400 text-center pb-1">System v20.17.0</div>

          {/* 折叠切换 */}
          <button
            onClick={onToggleCollapse}
            className="w-full flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-50 transition-colors"
            title={collapsed ? '展开侧边栏' : '折叠侧边栏'}
          >
            <ChevronLeft size={18} className={`transition-transform duration-300 ${collapsed ? 'rotate-180' : ''}`} />
          </button>

          {!collapsed && userName && (
            <div className="flex items-center gap-2.5 px-2 py-1.5">
              <div className="size-7 rounded-full bg-gradient-to-br from-slate-600 to-slate-800 flex items-center justify-center text-white text-xs font-bold shrink-0">
                {userName.charAt(0) || '?'}
              </div>
              <span className="text-xs text-slate-600 truncate flex-1">{userName}</span>
            </div>
          )}

          <button
            onClick={onLogout}
            className={`
              w-full flex items-center rounded-lg text-sm text-slate-400
              hover:text-red-500 hover:bg-red-50 transition-colors
              ${collapsed ? 'justify-center py-2.5' : 'px-3 py-2 gap-2.5'}
            `}
            title="登出"
          >
            <LogOut size={17} />
            {!collapsed && <span>登出</span>}
          </button>
        </div>
      </aside>

      {/* ── 移动端汉堡菜单按钮 ── */}
      <MobileSidebar
        activePage={activePage}
        onNavigate={onNavigate}
        userName={userName}
        userAvatar={userAvatar}
        userRole={userRole}
        moduleAdminFlags={moduleAdminFlags}
        onLogout={onLogout}
        pendingApprovalCount={pendingApprovalCount}
      />
    </>
  );
}

// ============================================================
// 移动端：汉堡按钮 + 滑出抽屉
// ============================================================
function MobileSidebar({
  activePage,
  onNavigate,
  userName,
  userAvatar,
  userRole,
  moduleAdminFlags,
  onLogout,
  pendingApprovalCount = 0,
}: Omit<SidebarProps, 'collapsed' | 'onToggleCollapse'>) {
  const [open, setOpen] = useState(false);
  const visibleItems = getVisibleNavItems(userRole, moduleAdminFlags);

  return (
    <>
      {/* 汉堡按钮 — 固定左上角 */}
      <button
        onClick={() => setOpen(true)}
        className="lg:hidden fixed top-3 left-3 z-50 p-2 rounded-lg bg-white border border-slate-200 shadow-sm text-slate-600 hover:text-slate-900 transition-colors"
        aria-label="打开菜单"
      >
        <Menu size={20} />
      </button>

      {/* 遮罩 */}
      {open && (
        <div
          className="lg:hidden fixed inset-0 bg-black/40 backdrop-blur-sm z-50"
          onClick={() => setOpen(false)}
        />
      )}

      {/* 抽屉 */}
      <aside
        className={`
          lg:hidden fixed inset-y-0 left-0 z-50 w-[260px] bg-white border-r border-slate-200
          shadow-2xl transform transition-transform duration-300 ease-in-out
          ${open ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Logo */}
        <div className="flex items-center justify-between h-16 px-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="森宇集团"
              className="h-8 object-contain"
            />
          </div>
          <button
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        {/* 导航 */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleItems.map((item) => {
            const isActive = activePage === item.key;
            const badge =
              item.key === 'reportApproval' && pendingApprovalCount > 0
                ? String(pendingApprovalCount)
                : item.badge;
            return (
              <button
                key={item.key}
                onClick={() => { onNavigate(item.key); setOpen(false); }}
                className={`
                  w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium
                  transition-all duration-200
                  ${isActive
                    ? 'bg-blue-50 text-blue-700 shadow-sm border-l-2 border-blue-600'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }
                `}
              >
                <item.icon size={20} className={isActive ? 'text-blue-600' : 'text-slate-400'} />
                <span className="flex-1 text-left">{item.label}</span>
                {badge && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-600 font-semibold">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* 用户 + 登出 */}
        <div className="border-t border-slate-100 p-4 space-y-3">
          {userName && (
            <div className="flex items-center gap-2.5">
              <div className="size-7 rounded-full bg-gradient-to-br from-slate-600 to-slate-800 flex items-center justify-center text-white text-xs font-bold">
                {userName.charAt(0) || '?'}
              </div>
              <span className="text-sm text-slate-700">{userName}</span>
            </div>
          )}
          <button
            onClick={onLogout}
            className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-slate-500 hover:text-red-500 hover:bg-red-50 transition-colors w-full"
          >
            <LogOut size={17} />
            <span>登出</span>
          </button>
        </div>
      </aside>
    </>
  );
}