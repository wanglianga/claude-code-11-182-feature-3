import { useEffect, useState, type FormEvent } from 'react';
import { useLang } from '../../state/store';
import { translateShift, type ShiftKey } from '../shiftStrings';
import { navigate } from '../api';
import { useShift } from '../ShiftContext';
import { DEMO_DRIVERS } from '../directory';
import { ShiftApiError } from '../types';

export default function DriverLogin() {
  const { lang } = useLang();
  const t = (k: ShiftKey, vars?: Record<string, string | number>) => translateShift(lang, k, vars);
  const { session, loginDriver } = useShift();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (session?.auth.kind === 'driver') navigate('/shift/driver');
  }, [session]);

  const doLogin = async (u: string, p: string, quickId?: string) => {
    setError('');
    setBusy(quickId || 'form');
    try {
      await loginDriver(u, p);
      navigate('/shift/driver');
    } catch (e) {
      setError(e instanceof ShiftApiError ? e.message : t('driver.error'));
    } finally {
      setBusy(null);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void doLogin(username.trim(), password);
  };

  return (
    <main className="shift-login-page">
      <div className="container shift-login-wrap">
        <div className="card shift-login-card" data-testid="shift-driver-login">
          <h1 data-testid="shift-driver-login-title">{t('driver.loginTitle')}</h1>
          <p className="sub muted">{t('driver.loginSubtitle')}</p>

          {error && (
            <div className="notice-banner warn" role="alert" data-testid="shift-driver-login-error">
              ⚠ {error}
            </div>
          )}

          <form className="login-form" onSubmit={submit} noValidate>
            <label>
              <span className="field-label">{t('driver.username')}</span>
              <input
                className="input"
                data-testid="shift-driver-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="zhang.wei1 / zhang.wei2 / li.na"
              />
            </label>
            <label>
              <span className="field-label">{t('driver.password')}</span>
              <input
                className="input"
                type="password"
                data-testid="shift-driver-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="zw123456 / ln123456"
              />
            </label>
            <button type="submit" className="btn btn-primary btn-lg btn-block" data-testid="shift-driver-login-submit" disabled={busy !== null}>
              {busy === 'form' ? t('common.loading') : t('driver.submit')}
            </button>
          </form>

          <div className="shift-driver-options" role="group" aria-label={t('driver.quick')}>
            {DEMO_DRIVERS.map((d) => (
              <div
                key={d.id}
                className={`shift-driver-option${d.name === '张伟' ? ' same-name' : ''}`}
                data-testid={`shift-driver-option-${d.id}`}
                data-name={d.name}
                data-badge={d.badge}
              >
                <div className="sdo-head">
                  <span className="sdo-name" data-testid={`shift-driver-name-${d.id}`}>{d.name}</span>
                  <span className="badge handed_over rect-code" data-testid={`shift-driver-badge-${d.id}`}>{d.badge}</span>
                </div>
                <div className="sdo-meta small muted rect-code">{d.username} · {d.phoneMask}</div>
                <div className="sdo-team small">{d.team}</div>
                <div className="sdo-note small muted">{d.note}</div>
                <button
                  type="button"
                  className="btn btn-outline btn-block"
                  data-testid={`shift-quick-driver-${d.id}`}
                  disabled={busy !== null}
                  onClick={() => void doLogin(d.username, d.password, d.id)}
                >
                  {busy === d.id ? t('common.loading') : t('driver.quick')}
                </button>
              </div>
            ))}
          </div>

          <button type="button" className="btn btn-ghost" data-testid="shift-driver-login-back" onClick={() => navigate('/shift')}>
            ← {t('driver.backHome')}
          </button>
        </div>
      </div>
    </main>
  );
}
