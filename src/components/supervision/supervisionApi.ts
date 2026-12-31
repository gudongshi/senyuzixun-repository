export interface SupervisionApiError extends Error {
  code?: string;
  status?: number;
}

export const SUPERVISION_MIGRATION_TEXT =
  '监理业务数据表尚未初始化，请联系管理员在 Supabase SQL Editor 执行 server/sql/supervision-v21.0.0.sql';

export async function apiRequest<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, options);
  let payload: any = null;
  try {
    payload = await res.json();
  } catch (_) {
    payload = null;
  }
  if (!res.ok || (payload && payload.success === false)) {
    const err = new Error(payload?.error || `请求失败 (${res.status})`) as SupervisionApiError;
    err.code = payload?.code;
    err.status = res.status;
    throw err;
  }
  return payload as T;
}

export function isMigrationRequiredError(err: any): boolean {
  return err?.code === 'SUPERVISION_MIGRATION_REQUIRED' || err?.status === 503;
}

export function jsonRequest(method: string, body: any): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}
