import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { PageKey } from '../components/layout/Sidebar';

/**
 * v20.11.2：全局 AI 助手需要跨页面执行动作。
 * ProjectManager 只负责“工作台内部页面”的渲染，pendingAiAction 用于把
 * OPEN_PROJECT / OPEN_TASK 从全局 AI 球转交给已挂载的 ProjectManager。
 */
export type AiPendingAction =
  | { type: 'openProject'; project: any }
  | { type: 'openTask'; task: any };

interface AppNavigationContextValue {
  activePage: PageKey;
  navigateTo: (page: PageKey) => void;
  pendingAiAction: AiPendingAction | null;
  setPendingAiAction: (action: AiPendingAction | null) => void;
}

const AppNavigationContext = createContext<AppNavigationContextValue | null>(
  null,
);

export function AppNavigationProvider({ children }: { children: ReactNode }) {
  // ---- 侧边栏导航（F5 刷新保持当前页）----
  const [activePage, setActivePage] = useState<PageKey>(() => {
    const saved = sessionStorage.getItem('activePage');
    console.log('🔄 [Router] 初始化读取 sessionStorage:', saved);
    return (saved as PageKey) || 'home';
  });

  const navigateTo = useCallback((page: PageKey) => {
    // v16.5: 上传中拦截 — 全局标记 + 确认弹窗
    if ((window as any).__isUploading) {
      const confirmed = window.confirm(
        '⚠️ 文件正在上传中，切换页面会导致上传中断，是否确定离开？',
      );
      if (!confirmed) return;
      (window as any).__isUploading = false;
    }
    console.log('🔄 [Router] 导航到:', page);
    sessionStorage.setItem('activePage', page);
    setActivePage(page);
  }, []);

  const [pendingAiAction, setPendingAiAction] =
    useState<AiPendingAction | null>(null);

  const value = useMemo<AppNavigationContextValue>(
    () => ({
      activePage,
      navigateTo,
      pendingAiAction,
      setPendingAiAction,
    }),
    [activePage, navigateTo, pendingAiAction],
  );

  return (
    <AppNavigationContext.Provider value={value}>
      {children}
    </AppNavigationContext.Provider>
  );
}

export function useAppNavigation() {
  const ctx = useContext(AppNavigationContext);
  if (!ctx) {
    throw new Error('useAppNavigation 必须在 AppNavigationProvider 内使用');
  }
  return ctx;
}
