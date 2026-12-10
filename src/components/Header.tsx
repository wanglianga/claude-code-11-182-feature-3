import { useLang, useSession } from '../state/store';

function CarMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 64 64" fill="none">
        <path
          d="M14 38l4.5-11.5A6 6 0 0 1 24.1 23h15.8a6 6 0 0 1 5.6 3.5L50 38v10a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-2H20v2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2V38zm6.2 0h23.6l-3-7.2a2 2 0 0 0-1.9-1.3H25.1a2 2 0 0 0-1.9 1.3l-3 7.2z"
          fill="#fff"
        />
        <circle cx="23" cy="40" r="3.4" fill="#ffd166" />
        <circle cx="41" cy="40" r="3.4" fill="#ffd166" />
      </svg>
    </span>
  );
}

export default function Header({ onStaffEntry }: { onStaffEntry: () => void }) {
  const { lang, setLang, t } = useLang();
  const { session, logout } = useSession();

  return (
    <header className="app-header">
      <div className="container header-inner">
        <div className="brand">
          <CarMark />
          <div className="brand-text">
            <div className="brand-name" data-testid="station-name">
              {lang === 'ar' ? t('app.stationAr') : t('app.station')}
            </div>
            <div className="brand-sub">{t('app.tagline')}</div>
          </div>
        </div>
        <div className="header-actions">
          <div className="lang-switch" role="group" aria-label={t('lang.label')} data-testid="lang-switch">
            <button
              type="button"
              data-testid="lang-toggle-zh"
              aria-pressed={lang === 'zh'}
              onClick={() => setLang('zh')}
              lang="zh-CN"
            >
              中文
            </button>
            <button
              type="button"
              data-testid="lang-toggle-ar"
              aria-pressed={lang === 'ar'}
              onClick={() => setLang('ar')}
              lang="ar"
            >
              العربية
            </button>
          </div>
          <button
            type="button"
            className="header-link shift-entry"
            data-testid="open-shift"
            onClick={() => {
              window.location.hash = '#/shift';
            }}
            title={t('nav.shift')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M7 7h11l-3-3M17 17H6l3 3"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="label-text">{t('nav.shift')}</span>
          </button>
          {session ? (
            <>
              <span className="session-chip" data-testid="session-chip">
                {session.displayName}
              </span>
              <button type="button" className="header-link ghost" data-testid="logout" onClick={logout}>
                {t('nav.logout')}
              </button>
            </>
          ) : (
            <button type="button" className="header-link" data-testid="open-staff-login" onClick={onStaffEntry}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 2l8 4v6c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V6l8-4z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="label-text">{t('nav.staffEntry')}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
