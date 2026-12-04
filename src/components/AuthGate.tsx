import { useState, useEffect, createContext, useContext, type ReactNode } from 'react';

// ============================================================
// AuthGate — 登录守卫组件 (v18.0 RBAC)
//
// 1. URL 带 ?test_bypass=1 → 跳过钉钉登录，注入测试用户（临时后门）
// 2. 本地开发环境 → 注入 mock 用户（super_admin）
// 3. 挂载后调用 GET /api/dingtalk/me 检测登录态
// 4. 已登录 → 通过 UserContext 提供用户信息（含 RBAC 字段），渲染 children
// 5. 未登录 → 显示「钉钉登录」按钮，跳转钉钉 OAuth 授权页
// 6. 检测中 → 全屏 loading spinner
// 7. 网络异常 → 显示重试按钮，保留登录态（不清除 Cookie）
// 8. 401/403/role 缺失 → 清除 Cookie 并自动重载页面
// 9. role === 'guest' → 显示"无权限"页面
// ============================================================

const APP_ID = import.meta.env.VITE_DINGTALK_APP_ID as string;
const currentPath =
  window.location.pathname === '/' && !window.location.search.includes('code')
    ? ''
    : window.location.pathname;
const REDIRECT = window.location.origin + currentPath;

interface AuthGateProps {
  children: ReactNode;
  loginError?: string | null;
}

/** 后端 /api/dingtalk/me 返回的用户信息 (v18.0 RBAC) */
export interface UserInfo {
  id: number;
  userId: string;
  user_id: string;
  name: string;
  department: string | null;
  position: string | null;
  role: string;              // 'super_admin' | 'sys_admin' | 'user' | 'guest'
  can_view_contract: boolean;
  can_edit_contract: boolean;
  /** v18.5 使用权限 */
  can_view_kb?: boolean;
  can_edit_kb?: boolean;
  can_access_print?: boolean;
  can_access_invoice?: boolean;
  /** 模块管理员标记 */
  can_admin_contract?: boolean;
  can_admin_print?: boolean;
  can_admin_kb?: boolean;
  can_admin_invoice?: boolean;
  /** v18.8 基础数据管理（在职人数），仅超级管理员可授予 */
  can_admin_basic_data?: boolean;
  loginTime?: number;
}

// ── 用户上下文 ──
const UserContext = createContext<UserInfo | null>(null);

/** 在 AuthGate 内部使用，获取当前登录用户信息 */
export function useAuthUser(): UserInfo | null {
  return useContext(UserContext);
}

export function AuthGate({ children, loginError }: AuthGateProps) {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [networkRetry, setNetworkRetry] = useState(false); // 网络异常时允许重试
  const [retryCount, setRetryCount] = useState(0);          // 重试计数器，变化时触发 useEffect 重新执行

  useEffect(() => {
    let cancelled = false;

    // v11.4: 本地开发环境 — 先尝试真实登录，失败则注入 Mock 用户
    const useDevMock = () => {
      if (!import.meta.env.DEV) return false;
      console.log('🔧 [DEV] 启用本地 Mock 用户（超级管理员）');
      document.cookie = 'token=dev-mock-token;path=/;SameSite=Lax';
      setUser({
        id: 0,
        userId: 'dev',
        user_id: 'dev',
        name: '赵莘(本地测试)',
        department: null,
        position: null,
        role: 'super_admin',
        can_view_contract: true,
        can_edit_contract: true,
        can_view_kb: true,
        can_edit_kb: true,
        can_access_print: true,
        can_access_invoice: true,
        can_admin_contract: true,
        can_admin_print: true,
        can_admin_kb: true,
        can_admin_invoice: true,
        can_admin_basic_data: true,
        loginTime: Date.now(),
      });
      setLoading(false);
      return true;
    };

    // 清除本地无效 Cookie（不刷新页面）
    const clearAuthCookies = (reason: string) => {
      console.warn('🗑️ [AuthGate] 清除无效 Cookie:', reason);
      document.cookie = 'token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
      document.cookie = 'token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=' + window.location.hostname;
    };

    // 仅用于「旧版 token」场景：清除后刷新一次。
    // 刷新后已无 Cookie → /api/dingtalk/me 返回 401 → 走登录页，不会死循环。
    const reloadOnceForLegacyToken = (reason: string) => {
      if (cancelled) return;
      clearAuthCookies(reason);
      console.warn('🔄 [AuthGate] 旧版凭证已清除，刷新一次以重新登录');
      setTimeout(() => { if (!cancelled) window.location.reload(); }, 150);
    };

    const checkSession = () => {
      setNetworkRetry(false);

      fetch('/api/dingtalk/me')
        .then((r) => {
          // ═══ 401/403：未登录或凭证失效 ═══
          if (!cancelled && (r.status === 401 || r.status === 403)) {
            // ⚠️ 绝对禁止在这里 reload：无 Token 时刷新后仍 401，会造成无限重载死循环
            clearAuthCookies(`HTTP ${r.status}`);

            // 本地开发环境优先恢复免登录 Mock
            if (useDevMock()) return null;

            // Mock 不可用 → 停止 loading，展示钉钉登录按钮
            console.warn('🚪 [AuthGate] 未登录 → 展示钉钉登录页');
            setLoading(false);
            setError('未登录');
            return null; // 中断后续处理
          }
          // 200 或其他状态码 → 继续解析响应体
          return r.json().catch(() => null);
        })
        .then((data) => {
          if (cancelled) return;

          // 401/403 分支或解析失败时 data 为 null
          if (data === null) return;

          if (data && data.success) {
            const u = data.user;
            // v18.0: 检查是否为新版 RBAC token（旧 token 无 role 或 role 为 undefined）
            if (u.role === undefined || u.role === null) {
              // 旧版 token：清 Cookie 后只刷新一次（刷新后无 Cookie → 401 → 登录页）
              console.warn('🗑️ [AuthGate] 旧版 token 检测（role 字段缺失）→ 清除并刷新一次');
              reloadOnceForLegacyToken('旧版 token（无 role 字段）');
              return;
            }
            setUser({
              id: u.id || 0,
              userId: u.userId || '',
              user_id: u.user_id || '',
              name: u.name || '',
              department: u.department || null,
              position: u.position || null,
              role: u.role || 'guest',
              can_view_contract: u.can_view_contract || false,
              can_edit_contract: u.can_edit_contract || false,
              can_view_kb: u.can_view_kb === true,
              can_edit_kb: u.can_edit_kb === true,
              can_access_print: u.can_access_print === true,
              can_access_invoice: u.can_access_invoice === true,
              can_admin_contract: u.can_admin_contract === true,
              can_admin_print: u.can_admin_print === true,
              can_admin_kb: u.can_admin_kb === true,
              can_admin_invoice: u.can_admin_invoice === true,
              can_admin_basic_data: u.can_admin_basic_data === true,
              loginTime: u.loginTime,
            });
          } else if (data && !data.success) {
            // 后端明确返回失败（但不是 401/403，通常不会到这里）
            // 同样禁止 reload，避免后端持续返回失败时形成刷新死循环
            console.warn('🗑️ [AuthGate] 后端返回失败:', data.error);
            clearAuthCookies(data.error || '未登录');
            if (useDevMock()) return;
            setLoading(false);
            setError(data.error || '未登录');
          } else if (!useDevMock()) {
            // data 为 null（JSON 解析失败，但 HTTP 不是 401/403）
            setError('响应异常，请重试');
            setNetworkRetry(true);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          // ═══ 网络超时/断网/跨域 → 保留登录态，显示重试 ═══
          console.warn('🌐 [AuthGate] 网络异常（保留 Cookie，允许重试）:', err.message);
          if (!useDevMock()) {
            setError('网络异常，请检查网络连接后重试');
            setNetworkRetry(true);
            setLoading(false); // 停止 spinner，展示重试 UI
          }
        })
        .finally(() => {
          if (!cancelled && !networkRetry) setLoading(false);
        });
    };

    checkSession();

    return () => {
      cancelled = true;
    };
  }, [retryCount]); // 仅在首次挂载和主动重试时触发

  // ── 检测中 ──
  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="size-10 border-3 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground">正在验证登录状态…</p>
        </div>
      </div>
    );
  }

  // ── 已登录 → 透传 children（通过 Context 提供用户信息）──
  if (user) {
    // v18.0: RBAC — guest 用户无任何权限
    if (user.role === 'guest') {
      return (
        <div className="flex items-center justify-center h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
          <div className="flex flex-col items-center gap-6 p-10 bg-white rounded-2xl shadow-lg max-w-sm w-full mx-4 text-center">
            <div className="size-16 rounded-full bg-red-100 flex items-center justify-center">
              <span className="text-3xl">🚫</span>
            </div>
            <h2 className="text-xl font-bold text-gray-800">无访问权限</h2>
            <p className="text-sm text-gray-500">
              您没有访问任何模块的权限，请联系管理员开通。
            </p>
            <p className="text-xs text-gray-400">
              当前用户：{user.name}
            </p>
          </div>
        </div>
      );
    }

    return (
      <UserContext.Provider value={user}>
        {children}
      </UserContext.Provider>
    );
  }

  // ── 未登录 → 登录页 ──
  const displayError = loginError || error;

  const urlParams = new URLSearchParams(window.location.search);
  const codeFromUrl = urlParams.get('code');

  const loginUrl =
    `https://login.dingtalk.com/oauth2/auth` +
    `?redirect_uri=${encodeURIComponent(REDIRECT)}` +
    `&response_type=code` +
    `&client_id=${encodeURIComponent(APP_ID)}` +
    `&scope=openid` +
    `&prompt=consent`;

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () => alert('已复制到剪贴板'),
      () => alert('复制失败，请手动复制')
    );
  };

  return (
    <div className="flex items-center justify-center h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
      <div className="flex flex-col items-center gap-6 p-10 bg-white rounded-2xl shadow-lg max-w-sm w-full mx-4">
        <div className="size-16 rounded-full bg-blue-500 flex items-center justify-center shadow-md">
          <svg className="size-8 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
            <polyline points="10 17 15 12 10 7" />
            <line x1="15" y1="12" x2="3" y2="12" />
          </svg>
        </div>

        <div className="text-center space-y-1">
          <h2 className="text-xl font-bold text-gray-800">森宇集团项目指挥大屏</h2>
          <p className="text-sm text-gray-500">请使用钉钉账号登录后查看</p>
        </div>

        {/* 错误提示 */}
        {displayError && (
          <div className="w-full px-3 py-2 bg-red-50 border border-red-100 rounded-lg">
            <p className="text-xs text-red-600 text-center">{displayError}</p>
          </div>
        )}

        {/* 网络异常时显示重试按钮 */}
        {networkRetry && (
          <button
            onClick={() => {
              setLoading(true);
              setError(null);
              setNetworkRetry(false);
              setRetryCount((c) => c + 1); // 递增计数器触发 useEffect 重新请求
            }}
            className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-medium transition-colors"
          >
            重新连接
          </button>
        )}

        {/* 调试信息：如果 URL 中有 code，显示出来并提供复制按钮 */}
        {codeFromUrl && (
          <div className="w-full p-3 bg-gray-50 border border-gray-200 rounded-lg text-xs">
            <p className="font-mono text-gray-700 break-all">
              <span className="font-bold">🔑 code:</span> {codeFromUrl}
            </p>
            <button
              onClick={() => copyToClipboard(codeFromUrl)}
              className="mt-2 w-full py-1 bg-gray-200 hover:bg-gray-300 rounded text-gray-800 transition"
            >
              复制 code
            </button>
            <p className="mt-2 text-gray-500">
              💡 提示：登录失败时，可复制上方的 code，然后在服务器执行 curl 命令测试后端接口。
            </p>
          </div>
        )}

        {/* 钉钉登录按钮（网络正常时显示） */}
        {!networkRetry && (
          <a
            href={loginUrl}
            className="inline-flex items-center gap-2 px-8 py-3 bg-blue-500 hover:bg-blue-600 text-white font-medium rounded-lg transition-colors shadow-md hover:shadow-lg active:scale-95"
          >
            <svg className="size-5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm3.5 5.5h-7a.75.75 0 0 0-.75.75v2.5a.75.75 0 0 0 1.5 0V9h5v6h-2.25a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 .75-.75v-7.5a.75.75 0 0 0-.75-.75z" />
            </svg>
            钉钉登录
          </a>
        )}
      </div>
    </div>
  );
}

// ── 独立 Hook：供不需要 AuthGate 包裹的组件使用 ──
export function useCurrentUser() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    // 清除本地无效 Cookie（不刷新页面）
    const clearAuthCookies = (reason: string) => {
      console.warn('🗑️ [useCurrentUser] 清除无效 Cookie:', reason);
      document.cookie = 'token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    };

    // 仅旧版 token 场景刷新一次；刷新后无 Cookie → 401 → 不再重载
    const reloadOnceForLegacyToken = (reason: string) => {
      if (cancelled) return;
      clearAuthCookies(reason);
      console.warn('🔄 [useCurrentUser] 旧版凭证已清除，刷新一次以重新登录');
      setTimeout(() => { if (!cancelled) window.location.reload(); }, 150);
    };

    fetch('/api/dingtalk/me')
      .then((r) => {
        if (cancelled) return null;
        // 401/403：清除 Cookie 后停止等待，展示登录页（严禁 reload，防止无限刷新）
        if (r.status === 401 || r.status === 403) {
          clearAuthCookies(`HTTP ${r.status}`);
          return null;
        }
        return r.json().catch(() => null);
      })
      .then((d) => {
        if (cancelled || d === null) return;
        if (d.success) {
          const u = d.user;
          if (u.role === undefined || u.role === null) {
            reloadOnceForLegacyToken('旧版 token（无 role 字段）');
            return;
          }
          setUser({
            id: u.id || 0,
            userId: u.userId || '',
            user_id: u.user_id || '',
            name: u.name || '',
            department: u.department || null,
            position: u.position || null,
            role: u.role || 'guest',
            can_view_contract: u.can_view_contract || false,
            can_edit_contract: u.can_edit_contract || false,
            can_view_kb: u.can_view_kb === true,
            can_edit_kb: u.can_edit_kb === true,
            can_access_print: u.can_access_print === true,
            can_access_invoice: u.can_access_invoice === true,
            can_admin_contract: u.can_admin_contract === true,
            can_admin_print: u.can_admin_print === true,
            can_admin_kb: u.can_admin_kb === true,
            can_admin_invoice: u.can_admin_invoice === true,
            can_admin_basic_data: u.can_admin_basic_data === true,
            loginTime: u.loginTime,
          });
        }
      })
      .catch(() => {
        // 网络异常 → 静默，不清除 Cookie，不重载
        if (!cancelled) console.warn('🌐 [useCurrentUser] 网络异常，静默跳过');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { user, loading };
}