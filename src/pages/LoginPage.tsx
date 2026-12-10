import { useState, type FormEvent } from 'react';
import { useLang, useSession } from '../state/store';

export default function LoginPage({ onBack }: { onBack: () => void }) {
  const { t } = useLang();
  const { login, loginQuick } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const ok = login(username, password);
    if (!ok) setError(true);
  };

  return (
    <main className="login-page">
      <div className="card login-card" data-testid="login-page">
        <div className="login-logo" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 64 64" fill="none">
            <path
              d="M14 38l4.5-11.5A6 6 0 0 1 24.1 23h15.8a6 6 0 0 1 5.6 3.5L50 38v10a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-2H20v2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2V38zm6.2 0h23.6l-3-7.2a2 2 0 0 0-1.9-1.3H25.1a2 2 0 0 0-1.9 1.3l-3 7.2z"
              fill="#fff"
            />
            <circle cx="23" cy="40" r="3.4" fill="#ffd166" />
            <circle cx="41" cy="40" r="3.4" fill="#ffd166" />
          </svg>
        </div>
        <h1>{t('login.title')}</h1>
        <p className="sub">{t('login.subtitle')}</p>

        <form className="login-form" onSubmit={submit} noValidate>
          {error && (
            <div className="login-error" data-testid="login-error" role="alert">
              {t('login.error')}
            </div>
          )}
          <label>
            <span className="field-label">{t('login.username')}</span>
            <input
              className="input"
              data-testid="login-username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError(false);
              }}
              autoComplete="username"
              placeholder="staff01 / dispatch01"
            />
          </label>
          <label>
            <span className="field-label">{t('login.password')}</span>
            <input
              className="input"
              type="password"
              data-testid="login-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(false);
              }}
              autoComplete="current-password"
              placeholder="staff1234 / disp1234"
            />
          </label>
          <button type="submit" className="btn btn-primary btn-lg btn-block" data-testid="login-submit">
            {t('login.submit')}
          </button>
        </form>

        <div className="quick-login">
          <button
            type="button"
            className="btn btn-outline"
            data-testid="quick-login-staff"
            onClick={() => loginQuick('staff')}
          >
            {t('login.quickStaff')}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            data-testid="quick-login-dispatch"
            onClick={() => loginQuick('dispatcher')}
          >
            {t('login.quickDispatch')}
          </button>
        </div>

        <div className="login-hint">
          {t('login.customerHint')}
          <br />
          <button type="button" className="btn btn-ghost" style={{ marginTop: 10, minHeight: 40 }} data-testid="login-back" onClick={onBack}>
            ← {t('login.back')}
          </button>
        </div>
      </div>
    </main>
  );
}
