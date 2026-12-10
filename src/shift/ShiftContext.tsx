import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ShiftSession, ShiftState } from './types';
import { api, loadSession, saveSession } from './api';
import { ShiftApiError } from './types';

interface ShiftCtxValue {
  session: ShiftSession | null;
  state: ShiftState | null;
  loading: boolean;
  loadError: string | null;
  loginDriver: (username: string, password: string) => Promise<void>;
  loginDesk: (username: string, password: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const ShiftContext = createContext<ShiftCtxValue | null>(null);

export function ShiftProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<ShiftSession | null>(() => loadSession());
  const [state, setState] = useState<ShiftState | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const s = loadSession();
    if (!s) {
      setState(null);
      return;
    }
    setLoading(true);
    try {
      const resp = await api.getState();
      setState(resp.state);
      setLoadError(null);
    } catch (e) {
      if (e instanceof ShiftApiError && e.status === 401) {
        saveSession(null);
        setSession(null);
        setState(null);
      } else {
        setLoadError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, session?.token]);

  const loginDriver = useCallback(async (username: string, password: string) => {
    const s = await api.driverLogin(username, password);
    saveSession(s);
    setSession(s);
    const resp = await api.getState();
    setState(resp.state);
  }, []);

  const loginDesk = useCallback(async (username: string, password: string) => {
    const s = await api.deskLogin(username, password);
    saveSession(s);
    setSession(s);
    const resp = await api.getState();
    setState(resp.state);
  }, []);

  const logout = useCallback(() => {
    saveSession(null);
    setSession(null);
    setState(null);
  }, []);

  const value = useMemo(
    () => ({ session, state, loading, loadError, loginDriver, loginDesk, logout, refresh }),
    [session, state, loading, loadError, loginDriver, loginDesk, logout, refresh],
  );

  return <ShiftContext.Provider value={value}>{children}</ShiftContext.Provider>;
}

export function useShift(): ShiftCtxValue {
  const ctx = useContext(ShiftContext);
  if (!ctx) throw new Error('useShift must be used within ShiftProvider');
  return ctx;
}
