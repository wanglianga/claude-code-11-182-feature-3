import { useEffect, useState } from 'react';
import { useLang } from '../state/store';
import { translateShift, type ShiftKey } from './shiftStrings';
import { backToMain, parseHashRoute, type HashRoute } from './api';
import { ShiftProvider } from './ShiftContext';
import ShiftHome from './pages/ShiftHome';
import DriverLogin from './pages/DriverLogin';
import DriverPage from './pages/DriverPage';
import DeskPage from './pages/DeskPage';
import PrintSlipPage from './pages/PrintSlipPage';
import CopyDraftPage from './pages/CopyDraftPage';

/** 监听 hashchange 的路由 hook。 */
export function useHashRoute(): HashRoute {
  const [route, setRoute] = useState<HashRoute>(() => parseHashRoute());
  useEffect(() => {
    const onChange = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

function ShiftHeader() {
  const { lang, setLang } = useLang();
  const t = (k: ShiftKey) => translateShift(lang, k);
  return (
    <header className="app-header shift-header shift-no-print">
      <div className="container header-inner">
        <div className="brand">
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
          <div className="brand-text">
            <div className="brand-name" data-testid="shift-brand">{t('shift.brand')}</div>
            <div className="brand-sub">{t('shift.tagline')}</div>
          </div>
        </div>
        <div className="header-actions">
          <div className="lang-switch" role="group" aria-label="Language" data-testid="shift-lang-switch">
            <button
              type="button"
              data-testid="shift-lang-zh"
              aria-pressed={lang === 'zh'}
              onClick={() => setLang('zh')}
            >
              中文
            </button>
            <button
              type="button"
              data-testid="shift-lang-ar"
              aria-pressed={lang === 'ar'}
              onClick={() => setLang('ar')}
            >
              العربية
            </button>
          </div>
          <button type="button" className="header-link ghost" data-testid="shift-back-main" onClick={backToMain}>
            <span className="label-text">{t('shift.backMain')}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function ShiftRoutes() {
  const route = useHashRoute();
  const seg = route.segments;
  // /shift/print/:id 与 /shift/copy/:id 是独立凭证页，不套站点头部，保证打印联独立。
  const standalone = seg[1] === 'print' || seg[1] === 'copy';

  let page: React.ReactNode;
  if (seg[1] === 'login') page = <DriverLogin />;
  else if (seg[1] === 'driver') page = <DriverPage />;
  else if (seg[1] === 'desk') page = <DeskPage />;
  else if (seg[1] === 'print' && seg[2]) page = <PrintSlipPage slipId={seg[2]} cap={route.query.get('cap')} />;
  else if (seg[1] === 'copy' && seg[2]) page = <CopyDraftPage copyId={seg[2]} cap={route.query.get('cap')} />;
  else page = <ShiftHome />;

  return (
    <div className={`shift-app${standalone ? ' shift-standalone' : ''}`} data-testid="shift-app" data-route={route.pathname}>
      {!standalone && <ShiftHeader />}
      {page}
    </div>
  );
}

export default function ShiftApp() {
  return (
    <ShiftProvider>
      <ShiftRoutes />
    </ShiftProvider>
  );
}
