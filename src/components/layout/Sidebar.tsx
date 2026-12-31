import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard, ClipboardList, ShieldCheck, Globe, Settings,
  Menu, X, LogOut, ChevronLeft, ChevronDown, ChevronRight, Printer, BookOpen, FolderOpen, Receipt, FileText, FileSpreadsheet, Inbox, Users, HardHat,
} from 'lucide-react';

// ============================================================
// 类型
// ============================================================
export type PageKey = 'home' | 'supervision' | 'myReports' | 'reportApproval' | 'qualifications' | 'siteHub' | 'print' | 'knowledgeBase' | 'myFiles' | 'oaApproval' | 'oaFlowDesigner' | 'oaRoleManager' | 'invoiceExtractor' | 'contractExtractor' | 'contractLedger' | 'settings';

export interface NavItem {
  key: PageKey;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: string;
}

export interface NavGroup {
  key: string;
  /** 分组标题；为空表示无分组标题（工作台置顶） */
  title?: string;
  items: NavItem[];
}

const NAV_ITEM_DEFS: Record<PageKey, NavItem> = {
  home:              { key: 'home',              label: '工作台首页',     icon: LayoutDashboard },
  supervision:       { key: 'supervision',       label: '监理业务',       icon: HardHat },
  myReports:         { key: 'myReports',         label: '📄 我的周报',     icon: FileText },
  reportApproval:    { key: 'reportApproval',    label: '📥 周报审批',     icon: Inbox },
  qualifications:    { key: 'qualifications',    label: '人员资质',       icon: ShieldCheck },
  siteHub:           { key: 'siteHub',           label: '官网管理',       icon: Globe },
  print:             { key: 'print',             label: '🖨️ 打印分摊',   icon: Printer },
  knowledgeBase:     { key: 'knowledgeBase',     label: '📚 企业知识库',   icon: BookOpen },
  myFiles:           { key: 'myFiles',           label: '🗂️ 个人知识库',  icon: FolderOpen },
  oaApproval:        { key: 'oaApproval',        label: '📋 OA 审批',     icon: ClipboardList },
  oaFlowDesigner:    { key: 'oaFlowDesigner',    label: '⚙️ 审批流设计', icon: Settings },
  oaRoleManager:     { key: 'oaRoleManager',     label: '👥 审批角色管理', icon: Users },
  invoiceExtractor:  { key: 'invoiceExtractor',  label: '🧾 发票提取器',   icon: Receipt },
  contractExtractor: { key: 'contractExtractor', label: '📄 合同提取',     icon: FileText },
  contractLedger:    { key: 'contractLedger',    label: '📑 合同台账',     icon: FileSpreadsheet },
  settings:          { key: 'settings',          label: '系统设置',       icon: Settings },
};

/** v20.17.1：按业务性质分组的侧边栏菜单结构 */
export const NAV_GROUPS: NavGroup[] = [
  {
    key: 'workbench',
    items: [
      NAV_ITEM_DEFS.home,
      NAV_ITEM_DEFS.supervision,
      NAV_ITEM_DEFS.reportApproval,
    ],
  },
  {
    key: 'public',
    title: '公共服务',
    items: [
      NAV_ITEM_DEFS.qualifications,
      NAV_ITEM_DEFS.contractExtractor,
      NAV_ITEM_DEFS.invoiceExtractor,
      NAV_ITEM_DEFS.print,
    ],
  },
  {
    key: 'business',
    title: '业务管理',
    items: [
      NAV_ITEM_DEFS.contractLedger,
      NAV_ITEM_DEFS.siteHub,
      NAV_ITEM_DEFS.knowledgeBase,
      NAV_ITEM_DEFS.myFiles,
    ],
  },
  {
    key: 'admin',
    title: '行政协同',
    items: [
      NAV_ITEM_DEFS.oaApproval,
      NAV_ITEM_DEFS.myReports,
    ],
  },
  {
    key: 'system',
    title: '系统设置',
    items: [
      NAV_ITEM_DEFS.oaFlowDesigner,
      NAV_ITEM_DEFS.oaRoleManager,
      NAV_ITEM_DEFS.settings,
    ],
  },
];

/** 扁平菜单（供移动端抽屉与外部复用） */
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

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

/** 按权限过滤单个导航项 */
function isNavItemVisible(
  item: NavItem,
  userRole?: string,
  flags?: ModuleAdminFlags
): boolean {
  if (item.key === 'settings') return canAccessSettings(userRole, flags);
  if (item.key === 'oaFlowDesigner') return userRole === 'super_admin';
  if (item.key === 'oaRoleManager') return userRole === 'super_admin';
  return true;
}

/** 按权限过滤导航分组（空分组自动隐藏） */
function getVisibleNavGroups(
  userRole?: string,
  flags?: ModuleAdminFlags
): NavGroup[] {
  return NAV_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => isNavItemVisible(item, userRole, flags)),
    }))
    .filter((group) => group.items.length > 0);
}

/** 按权限过滤导航项（移动端保持平铺） */
function getVisibleNavItems(
  userRole?: string,
  flags?: ModuleAdminFlags
): NavItem[] {
  return getVisibleNavGroups(userRole, flags).flatMap((group) => group.items);
}

// ============================================================
// v20.17.2：分组折叠状态（localStorage 持久化）
// ============================================================
const GROUP_STORAGE_KEY = 'senyu-sidebar-groups-v1';

function createDefaultExpandedGroups(): Record<string, boolean> {
  const state: Record<string, boolean> = {};
  for (const group of NAV_GROUPS) {
    state[group.key] = group.key === 'workbench';
  }
  return state;
}

function readExpandedGroups(): Record<string, boolean> {
  const state = createDefaultExpandedGroups();
  if (typeof window === 'undefined') return state;
  try {
    const raw = window.localStorage.getItem(GROUP_STORAGE_KEY);
    if (!raw) return state;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const group of NAV_GROUPS) {
        if (typeof parsed[group.key] === 'boolean') {
          state[group.key] = parsed[group.key];
        }
      }
    }
  } catch {
    // localStorage 不可用或内容损坏时回退默认状态
  }
  return state;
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
  const visibleGroups = getVisibleNavGroups(userRole, moduleAdminFlags);

  // v20.17.2：分组展开/收起状态（默认仅「工作台」分组展开）
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(readExpandedGroups);

  // 持久化到 localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(expandedGroups));
    } catch {
      // 忽略隐私模式 / 配额异常
    }
  }, [expandedGroups]);

  // 当前页面所在分组自动展开，避免选中项藏在收起的菜单里
  const activeGroupKey = visibleGroups.find((group) =>
    group.items.some((item) => item.key === activePage)
  )?.key;

  useEffect(() => {
    if (!activeGroupKey) return;
    setExpandedGroups((prev) => (
      prev[activeGroupKey] ? prev : { ...prev, [activeGroupKey]: true }
    ));
  }, [activeGroupKey, activePage]);

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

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

        {/* 导航菜单（v20.17.2：按业务性质分组 + 可折叠 Accordion） */}
        <nav className="flex-1 px-3 py-4 overflow-y-auto">
          {visibleGroups.map((group, groupIndex) => {
            const isExpanded = Boolean(expandedGroups[group.key]);
            // 窄边栏折叠 / 无标题的工作台分组：始终保持原有展示行为
            const showItems = collapsed || !group.title || isExpanded;
            return (
              <div
                key={group.key}
                data-testid={`nav-group-${group.key}`}
                className={groupIndex > 0 ? 'mt-3' : ''}
              >
                {group.title && (
                  collapsed ? (
                    groupIndex > 0 && <div className="mx-2 mb-2 border-t border-slate-100" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.key)}
                      aria-expanded={isExpanded}
                      data-testid={`nav-group-toggle-${group.key}`}
                      className="w-full flex items-center justify-between px-3 py-1.5 mb-1 rounded-lg
                                 text-[11px] font-medium text-slate-400 hover:text-slate-600 hover:bg-slate-50
                                 transition-colors select-none"
                    >
                      <span className="truncate">{group.title}</span>
                      {isExpanded
                        ? <ChevronDown size={13} className="shrink-0" />
                        : <ChevronRight size={13} className="shrink-0" />}
                    </button>
                  )
                )}
                {showItems && (
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const isActive = activePage === item.key;
                      const badge =
                        item.key === 'reportApproval' && pendingApprovalCount > 0
                          ? String(pendingApprovalCount)
                          : item.badge;
                      return (
                        <button
                          key={item.key}
                          data-testid={`nav-item-${item.key}`}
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
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* 底部：折叠按钮 + 用户 + 登出 */}
        <div className="border-t border-slate-100 p-3 space-y-2 shrink-0">
          {/* 底部：版本号
              ⚠️ 发版纪律：每次大的发版任务，必须顺手递增这里的版本号，
                 并保持与 package.json / README 等对外版本号一致。 */}
          <div className="text-[10px] text-slate-400 text-center pb-1">System v21.0.5</div>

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