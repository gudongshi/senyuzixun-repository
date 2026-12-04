/**
 * API fetch interceptor — automatically injects Authorization header.
 *
 * Usage:
 *   import { apiFetch } from '../lib/api';
 *   const res = await apiFetch('/api/contacts/employees/search?query=foo');
 *
 * Or use the global fetch patch (called once in src/index.tsx):
 *   import { patchFetch } from '../lib/api';
 *   patchFetch();  // after this, all fetch('/api/...') calls carry the token automatically
 */

import { getToken } from './auth';

/** 将相对路径拼接上 Vite BASE_URL，绝对 URL 原样返回 */
function resolveUrl(url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}${url.startsWith('/') ? url : '/' + url}`;
}

/**
 * Fetch wrapper that automatically injects the Authorization header.
 * Drop-in replacement for `fetch` — accepts the same arguments.
 */
export async function apiFetch(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = getToken();
  if (token) {
    options = {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.headers as Record<string, string> | undefined),
      },
    };
  }
  url = resolveUrl(url);
  return fetch(url, options);
}

/**
 * Patches the global `fetch` so that any request whose URL starts with `/api/`
 * automatically receives the Authorization header and BASE_URL prefix.
 * Call this once at app startup.
 *
 * Example (src/index.tsx):
 *   import { patchFetch } from './lib/api';
 *   patchFetch();
 */
export function patchFetch(): void {
  const _originalFetch = window.fetch.bind(window);
  window.fetch = async function (
    input: RequestInfo | URL,
    init: RequestInit = {}
  ): Promise<Response> {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const isApiCall = url.startsWith('/api/') || url.startsWith('./api/');
    if (isApiCall) {
      const token = getToken();
      if (token && !(init.headers && (init.headers as Record<string, string>)['Authorization'])) {
        init = {
          ...init,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(init.headers as Record<string, string> | undefined),
          },
        };
      }

      // ✅ 根据 input 类型，分别处理 resolveUrl
      const resolvedInput: RequestInfo | URL =
        typeof input === 'string'
          ? resolveUrl(input)
          : input instanceof URL
          ? new URL(resolveUrl(input.href))
          : new Request(resolveUrl(input.url), input); // Request 对象：用原 Request 作为 init 基础

      return _originalFetch(resolvedInput, init);
    }

    return _originalFetch(input, init);
  };
}

// ══════════════════════════════════════════════════════════════
// v18.1: 人员与权限管理 API
// ══════════════════════════════════════════════════════════════

/** sys_users 表的用户记录 */
export interface SysUser {
  id: number;
  user_id: string;
  union_id: string | null;
  name: string;
  department: string | null;
  position: string | null;
  role: 'super_admin' | 'sys_admin' | 'user' | 'guest';
  status: 'active' | 'inactive';
  can_view_contract: boolean;
  can_edit_contract: boolean;
  /** v18.5 使用权限 */
  can_view_kb: boolean;
  can_edit_kb: boolean;
  can_access_print: boolean;
  can_access_invoice: boolean;
  /** 模块管理员标记（打印/发票已无管理员概念，保留字段兼容旧数据） */
  can_admin_contract: boolean;
  can_admin_print: boolean;
  can_admin_kb: boolean;
  can_admin_invoice: boolean;
  /** v18.8 基础数据管理（修改在职人数等），仅超级管理员可授予 */
  can_admin_basic_data?: boolean;
  created_at?: string;
  updated_at?: string;
}

/** 获取全员列表，支持按姓名/部门搜索 */
export async function fetchSysUsers(keyword?: string): Promise<SysUser[]> {
  const params = new URLSearchParams();
  if (keyword && keyword.trim()) {
    params.set('keyword', keyword.trim());
  }
  const qs = params.toString();
  const url = `/api/sys-users${qs ? '?' + qs : ''}`;

  const resp = await apiFetch(url);
  const body = await resp.json();
  if (!resp.ok || !body.success) {
    throw new Error(body.error || `获取用户列表失败 (${resp.status})`);
  }
  return body.data as SysUser[];
}

/** 修改用户权限字段 */
export async function updateSysUser(
  id: number,
  data: Partial<
    Pick<
      SysUser,
      | 'role'
      | 'status'
      | 'can_view_contract'
      | 'can_edit_contract'
      | 'can_view_kb'
      | 'can_edit_kb'
      | 'can_access_print'
      | 'can_access_invoice'
      | 'can_admin_contract'
      | 'can_admin_print'
      | 'can_admin_kb'
      | 'can_admin_invoice'
      | 'can_admin_basic_data'
      | 'department'
      | 'position'
    >
  >
): Promise<{ success: boolean; data?: SysUser; changes?: string[]; message?: string }> {
  const resp = await apiFetch(`/api/sys-users/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const body = await resp.json();
  if (!resp.ok || !body.success) {
    throw new Error(body.error || `修改用户权限失败 (${resp.status})`);
  }
  return body;
}
