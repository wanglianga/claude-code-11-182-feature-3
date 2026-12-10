import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  EntryMode,
  HandoverRecord,
  Lang,
  Receipt,
  ReleaseRecord,
  Session,
} from '../types';
import { ACCOUNTS, buildSeedReceipts } from '../data/seed';
import { translate, type StringKey } from '../i18n/strings';
import { audit, exposeLastReceipt } from '../lib/audit';

const LANG_KEY = 'station-lang-v1';
const SESSION_KEY = 'station-session-v1';
const STATE_KEY = 'car-station-state-v1';

function initialLang(): Lang {
  try {
    const p = new URLSearchParams(window.location.search).get('lang');
    if (p === 'ar' || p === 'zh') return p;
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'ar' || saved === 'zh') return saved;
  } catch {
    /* ignore */
  }
  return 'zh';
}

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
}

const LangContext = createContext<LangCtx | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang === 'ar' ? 'ar' : 'zh-CN';
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    root.className = `lang-${lang}`;
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* ignore */
    }
    audit.setLang(lang);
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const t = useCallback((key: StringKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangCtx {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useLang must be used within LangProvider');
  return ctx;
}

interface SessionCtx {
  session: Session | null;
  login: (username: string, password: string) => boolean;
  loginQuick: (role: 'staff' | 'dispatcher') => void;
  logout: () => void;
}

const SessionContext = createContext<SessionCtx | null>(null);

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(loadSession);

  const persist = useCallback((s: Session | null) => {
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const login = useCallback(
    (username: string, password: string) => {
      const acc = ACCOUNTS.find((a) => a.username === username.trim() && a.password === password);
      if (!acc) return false;
      const s: Session = { username: acc.username, role: acc.role, displayName: acc.displayName };
      setSession(s);
      persist(s);
      return true;
    },
    [persist],
  );

  const loginQuick = useCallback(
    (role: 'staff' | 'dispatcher') => {
      const acc = ACCOUNTS.find((a) => a.role === role)!;
      const s: Session = { username: acc.username, role: acc.role, displayName: acc.displayName };
      setSession(s);
      persist(s);
    },
    [persist],
  );

  const logout = useCallback(() => {
    setSession(null);
    persist(null);
  }, [persist]);

  const value = useMemo(() => ({ session, login, loginQuick, logout }), [session, login, loginQuick, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionCtx {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used within SessionProvider');
  return ctx;
}

interface StoreCtx {
  receipts: Receipt[];
  addReceipt: (r: Receipt) => void;
  submitHandover: (id: string, h: HandoverRecord) => void;
  decideRelease: (id: string, r: ReleaseRecord) => void;
  getReceipt: (id: string) => Receipt | undefined;
}

const StoreContext = createContext<StoreCtx | null>(null);

function loadReceipts(): Receipt[] {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Receipt[];
      if (Array.isArray(parsed) && parsed.length) return parsed;
    }
  } catch {
    /* ignore */
  }
  return buildSeedReceipts();
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [receipts, setReceipts] = useState<Receipt[]>(loadReceipts);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      // 首次把种子数据落盘，保证刷新后状态连续
      try {
        localStorage.setItem(STATE_KEY, JSON.stringify(receipts));
      } catch {
        /* ignore */
      }
    }
  }, [receipts]);

  useEffect(() => {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(receipts));
    } catch {
      /* ignore */
    }
  }, [receipts]);

  const addReceipt = useCallback((r: Receipt) => {
    setReceipts((prev) => [r, ...prev]);
    exposeLastReceipt({ ...r, fontAudit: audit.getReport() });
  }, []);

  const submitHandover = useCallback((id: string, h: HandoverRecord) => {
    setReceipts((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'handed_over', handover: h } : r)));
  }, []);

  const decideRelease = useCallback((id: string, r: ReleaseRecord) => {
    setReceipts((prev) =>
      prev.map((rec) => (rec.id === id ? { ...rec, status: r.decision === 'released' ? 'released' : 'rejected', release: r } : rec)),
    );
  }, []);

  const getReceipt = useCallback((id: string) => receipts.find((r) => r.id === id), [receipts]);

  const value = useMemo(
    () => ({ receipts, addReceipt, submitHandover, decideRelease, getReceipt }),
    [receipts, addReceipt, submitHandover, decideRelease, getReceipt],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreCtx {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}

/** 生成回执编号：RCP-YYYYMMDD-XXXX（不用随机数，用时间+自增，避免同毫秒冲突）。 */
export function nextReceiptId(existing: Receipt[]): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const seq = existing.filter((r) => r.id.startsWith(`RCP-${ymd}`)).length + 1;
  return `RCP-${ymd}-${String(seq).padStart(3, '0')}`;
}

export type { EntryMode };
