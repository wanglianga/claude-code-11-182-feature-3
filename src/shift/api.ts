/** 轮班模块 API 客户端：会话令牌持久化、fetch 封装与哈希路由辅助。 */
import type {
  CopyDraft,
  InstructionResponse,
  PrintSlip,
  ShiftSession,
  ShiftState,
} from './types';
import { ShiftApiError } from './types';

const SESSION_KEY = 'shift-auth-v1';

export function loadSession(): ShiftSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as ShiftSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: ShiftSession | null): void {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** 显式凭证（cap 链接场景不需要会话） */
  token?: string | null;
  /** 跳过鉴权头 */
  anonymous?: boolean;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const session = loadSession();
  const token = opts.token !== undefined ? opts.token : session?.token;
  if (!opts.anonymous && token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`/api/shift${path}`, {
    method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string };
    throw new ShiftApiError(res.status, d.error || 'HTTP_ERROR', d.message || `请求失败（${res.status}）`);
  }
  return data as T;
}

/* ---------------- 鉴权 / 状态 ---------------- */

export const api = {
  driverLogin: (username: string, password: string) =>
    request<ShiftSession>('/driver-login', { method: 'POST', body: { username, password }, anonymous: true }),
  deskLogin: (username: string, password: string) =>
    request<ShiftSession>('/desk-login', { method: 'POST', body: { username, password }, anonymous: true }),
  getState: () => request<{ state: ShiftState }>('/state'),
  getInstruction: (slotId: string) =>
    request<InstructionResponse>(`/instruction?slotId=${encodeURIComponent(slotId)}`),

  confirmReturn: (body: {
    slotId: string;
    actualAtMs?: number;
    keyReturned: boolean;
    conditionConfirmed: boolean;
    note?: string;
  }) => request<{ ok: boolean; state: ShiftState }>('/return', { body }),

  approveCorrection: (body: { rawHtml: string; title?: string; note?: string }) =>
    request<{ ok: boolean; version: { id: string }; publishedTo: string[]; state: ShiftState }>('/correction', { body }),

  withdraw: (slotId: string) => request<{ ok: boolean; state: ShiftState }>('/withdraw', { body: { slotId } }),
  requestRedelivery: (slotId: string) =>
    request<{ ok: boolean; state: ShiftState }>('/redelivery-request', { body: { slotId } }),
  redeliver: (slotId: string) => request<{ ok: boolean; state: ShiftState }>('/redeliver', { body: { slotId } }),
  reobtain: (slotId: string) => request<{ ok: boolean }>('/reobtain', { body: { slotId } }),

  issueSlip: (body: { slotId: string; snapshotHtml: string; text: string }) =>
    request<{ ok: boolean; slip: PrintSlip }>('/slips', { body }),
  markSlipPrinted: (slipId: string, cap?: string) =>
    request<{ ok: boolean; printCount: number }>(`/slips/${encodeURIComponent(slipId)}/printed`, {
      body: { cap: cap || '' },
      anonymous: true,
    }),
  getSlip: (slipId: string, cap?: string | null) =>
    request<{ slip: PrintSlip }>(`/slips/${encodeURIComponent(slipId)}${cap ? `?cap=${encodeURIComponent(cap)}` : ''}`, {
      anonymous: !cap ? false : true,
    }),

  createCopy: (body: { slotId: string; html: string; text: string }) =>
    request<{ ok: boolean; copy: CopyDraft }>('/copies', { body }),
  getCopy: (copyId: string, cap?: string | null) =>
    request<{ copy: CopyDraft }>(`/copies/${encodeURIComponent(copyId)}${cap ? `?cap=${encodeURIComponent(cap)}` : ''}`, {
      anonymous: !!cap,
    }),

  reset: () => request<{ ok: boolean; seededAtMs: number }>('/reset', { method: 'POST', body: {}, anonymous: true }),
};

/* ---------------- 哈希路由 ---------------- */

export interface HashRoute {
  /** 去掉前导 # 后的路径，如 /shift/print/SLIP-001 */
  pathname: string;
  segments: string[];
  query: URLSearchParams;
}

export function parseHashRoute(hash?: string): HashRoute {
  const raw = (hash ?? window.location.hash).replace(/^#/, '');
  const qIndex = raw.indexOf('?');
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const pathname = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  return {
    pathname,
    segments: pathname.split('/').filter(Boolean),
    query: new URLSearchParams(queryPart),
  };
}

/** 跳转轮班模块内部哈希路由（触发 hashchange，由 ShiftApp 路由响应）。 */
export function navigate(hashPath: string): void {
  const target = hashPath.startsWith('#') ? hashPath : `#${hashPath.startsWith('/') ? hashPath : `/${hashPath}`}`;
  if (window.location.hash === target) {
    // 同路由重复点击时强制刷新由组件 key/状态处理；这里派发一次事件兜底
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

/** 回到主应用（整页加载，保留 ?lang= 等查询参数）。 */
export function backToMain(): void {
  window.location.href = `${window.location.pathname}${window.location.search}`;
}

/** datetime-local 输入框值（本地时区 YYYY-MM-DDTHH:mm）。 */
export function toLocalInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateTime(ms: number, lang: 'zh' | 'ar'): string {
  try {
    return new Date(ms).toLocaleString(lang === 'ar' ? 'ar-EG' : 'zh-CN', { hour12: false });
  } catch {
    return new Date(ms).toISOString();
  }
}

export function formatClock(ms: number, lang: 'zh' | 'ar'): string {
  try {
    return new Date(ms).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}
