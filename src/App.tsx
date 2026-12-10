import { useEffect, useState } from 'react';
import { LangProvider, SessionProvider, StoreProvider, useSession, useLang } from './state/store';
import Header from './components/Header';
import LoginPage from './pages/LoginPage';
import CustomerPage from './pages/CustomerPage';
import StaffPage from './pages/StaffPage';
import DispatcherPage from './pages/DispatcherPage';
import ShiftApp from './shift/ShiftApp';

function FooterNote() {
  const { t } = useLang();
  return (
    <footer className="footer-note" data-testid="footer-note">
      {t('common.demoNote')}
    </footer>
  );
}

function Shell() {
  const { session } = useSession();
  const [authView, setAuthView] = useState<'customer' | 'login'>('customer');

  let page: React.ReactNode;
  if (session?.role === 'staff') {
    page = <StaffPage />;
  } else if (session?.role === 'dispatcher') {
    page = <DispatcherPage />;
  } else if (authView === 'login') {
    page = <LoginPage onBack={() => setAuthView('customer')} />;
  } else {
    page = <CustomerPage onOpenStaff={() => setAuthView('login')} />;
  }

  return (
    <div className="app-shell">
      <Header onStaffEntry={() => setAuthView('login')} />
      {page}
      <FooterNote />
    </div>
  );
}

/**
 * 顶层路由：`#/shift...` 进入同车轮班交接模块（自带 API 状态与司机/台员会话）；
 * 其余路径保持原有顾客核对 / 站员 / 调度单页状态机不变。
 */
function RouteSwitch() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const isShift = hash.replace(/^#/, '').startsWith('/shift');
  if (isShift) return <ShiftApp />;
  return (
    <SessionProvider>
      <StoreProvider>
        <Shell />
      </StoreProvider>
    </SessionProvider>
  );
}

export default function App() {
  return (
    <LangProvider>
      <RouteSwitch />
    </LangProvider>
  );
}
