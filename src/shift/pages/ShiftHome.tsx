import { useLang } from '../../state/store';
import { translateShift, type ShiftKey } from '../shiftStrings';
import { navigate } from '../api';

function ShieldIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2l8 4v6c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V6l8-4z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function ShiftHome() {
  const { lang } = useLang();
  const t = (k: ShiftKey) => translateShift(lang, k);

  return (
    <main className="shift-home-page">
      <div className="container">
        <section className="shift-hero card" data-testid="shift-home">
          <span className="shift-eyebrow" data-testid="shift-home-eyebrow">
            <ShieldIcon />
            {lang === 'ar' ? 'مناوبة آمنة' : '同车轮换 · 授权交接'}
          </span>
          <h1 data-testid="shift-home-title">{t('shift.home.title')}</h1>
          <p className="shift-lead">{t('shift.home.lead')}</p>
          <div className="shift-home-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              data-testid="shift-go-driver-login"
              onClick={() => navigate('/shift/login')}
            >
              {t('shift.home.driverEntry')}
            </button>
            <button
              type="button"
              className="btn btn-outline btn-lg"
              data-testid="shift-go-desk"
              onClick={() => navigate('/shift/desk')}
            >
              {t('shift.home.deskEntry')}
            </button>
          </div>
        </section>

        <div className="shift-home-grid">
          <section className="card shift-entry-card" data-testid="shift-home-driver-card">
            <h2>👤 {t('shift.home.driverEntry')}</h2>
            <p className="muted small">{t('shift.home.driverDesc')}</p>
            <ul className="shift-fact-list">
              <li>张伟（工号 ZW-0101）· 第 1 时段 · 早班</li>
              <li>张伟（工号 ZW-0202）· 第 2 时段 · 中班现任</li>
              <li>李娜（工号 LN-0303）· 第 3 时段 · 晚班</li>
            </ul>
            <button type="button" className="btn btn-outline btn-block" data-testid="shift-home-driver-cta" onClick={() => navigate('/shift/login')}>
              {t('driver.loginTitle')}
            </button>
          </section>

          <section className="card shift-entry-card" data-testid="shift-home-desk-card">
            <h2>🏁 {t('shift.home.deskEntry')}</h2>
            <p className="muted small">{t('shift.home.deskDesc')}</p>
            <ul className="shift-fact-list">
              <li>三段时段轮替计划（S1 / S2 / S3，同一车辆 RT-7788）</li>
              <li>前段迟到交还确认只改原时段</li>
              <li>车况更正版本化：已打印联快照不变，后续时段用新稿</li>
              <li>撤回 → 驾驶人等待 → 台员重新交付</li>
            </ul>
            <button type="button" className="btn btn-outline btn-block" data-testid="shift-home-desk-cta" onClick={() => navigate('/shift/desk')}>
              {t('desk.loginTitle')}
            </button>
          </section>

          <section className="card shift-entry-card shift-security-card" data-testid="shift-home-security">
            <h2>🔒 {t('shift.home.security')}</h2>
            <p className="muted small">{t('shift.home.securityBody')}</p>
          </section>
        </div>
        <p className="shift-demo-note">{t('common.demoNote')}</p>
      </div>
    </main>
  );
}
