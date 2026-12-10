import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLang } from '../../state/store';
import { translateShift, type ShiftKey } from '../shiftStrings';
import { api, formatClock, toLocalInputValue } from '../api';
import { useShift } from '../ShiftContext';
import { DEMO_DESK } from '../directory';
import { ShiftApiError, type ShiftSlot } from '../types';

type TFunc = (k: ShiftKey, vars?: Record<string, string | number>) => string;

function DeskLogin() {
  const { lang } = useLang();
  const t = (k: ShiftKey) => translateShift(lang, k);
  const { loginDesk } = useShift();
  const [username, setUsername] = useState(DEMO_DESK.username);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await loginDesk(username.trim(), password);
    } catch (err) {
      setError(err instanceof ShiftApiError ? err.message : 'login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="shift-login-page">
      <div className="container shift-login-wrap">
        <div className="card shift-login-card" data-testid="shift-desk-login">
          <h1 data-testid="shift-desk-login-title">{t('desk.loginTitle')}</h1>
          <p className="sub muted">{t('desk.loginSubtitle')}</p>
          {error && (
            <div className="notice-banner warn" role="alert" data-testid="shift-desk-login-error">⚠ {error}</div>
          )}
          <form className="login-form" onSubmit={submit} noValidate>
            <label>
              <span className="field-label">{t('driver.username')}</span>
              <input className="input" data-testid="shift-desk-username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
            </label>
            <label>
              <span className="field-label">{t('driver.password')}</span>
              <input
                className="input"
                type="password"
                data-testid="shift-desk-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="desk1234"
              />
            </label>
            <button type="submit" className="btn btn-primary btn-lg btn-block" data-testid="shift-desk-login-submit" disabled={busy}>
              {busy ? t('common.loading') : t('driver.submit')}
            </button>
          </form>
          <button
            type="button"
            className="btn btn-outline btn-block"
            data-testid="shift-quick-desk"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await loginDesk(DEMO_DESK.username, DEMO_DESK.password);
              } catch (err) {
                setError(err instanceof ShiftApiError ? err.message : 'login failed');
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('desk.quick')}
          </button>
        </div>
      </div>
    </main>
  );
}

interface ReturnFormProps {
  slot: ShiftSlot;
  t: TFunc;
  onSubmitted: (slotId: string, late: boolean, lateMinutes: number) => void;
}

function ReturnForm({ slot, t, onSubmitted }: ReturnFormProps) {
  const { lang } = useLang();
  const langZh = lang === 'zh';
  const [timeValue, setTimeValue] = useState(() => toLocalInputValue(Date.now()));
  const [ keyReturned, setKeyReturned ] = useState(false);
  const [conditionConfirmed, setConditionConfirmed] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    if (!keyReturned || !conditionConfirmed) {
      setError(langZh ? '请先勾选钥匙归还与车况复核两项确认' : 'يرجى تأكيد إرجاع المفاتيح ومراجعة حالة المركبة');
      return;
    }
    setBusy(true);
    try {
      const actualAtMs = timeValue ? new Date(timeValue).getTime() : Date.now();
      const resp = await api.confirmReturn({ slotId: slot.id, actualAtMs, keyReturned, conditionConfirmed, note });
      const updated = resp.state.slots.find((s) => s.id === slot.id);
      onSubmitted(slot.id, !!updated?.actualReturn?.late, updated?.actualReturn?.lateMinutes ?? 0);
    } catch (e) {
      setError(e instanceof ShiftApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="shift-return-form" data-testid={`shift-return-form-${slot.id}`}>
      <div className="srf-grid">
        <label className="srf-time">
          <span className="field-label">{t('desk.returnTime')}</span>
          <input
            type="datetime-local"
            className="input"
            data-testid={`shift-return-time-${slot.id}`}
            value={timeValue}
            onChange={(e) => setTimeValue(e.target.value)}
          />
        </label>
        <label className="switch-check srf-check">
          <input
            type="checkbox"
            data-testid={`shift-return-key-${slot.id}`}
            checked={keyReturned}
            onChange={(e) => setKeyReturned(e.target.checked)}
          />
          <span>{t('desk.returnKey')}</span>
        </label>
        <label className="switch-check srf-check">
          <input
            type="checkbox"
            data-testid={`shift-return-condition-${slot.id}`}
            checked={conditionConfirmed}
            onChange={(e) => setConditionConfirmed(e.target.checked)}
          />
          <span>{t('desk.returnCondition')}</span>
        </label>
        <label className="srf-note">
          <span className="field-label">{t('desk.returnNote')}</span>
          <input className="input" data-testid={`shift-return-note-${slot.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={langZh ? '如：钥匙已放回 K-31-08' : ''} />
        </label>
      </div>
      {error && <div className="login-error" role="alert" data-testid={`shift-return-error-${slot.id}`}>{error}</div>}
      <button
        type="button"
        className="btn btn-primary"
        data-testid={`shift-return-submit-${slot.id}`}
        disabled={busy}
        onClick={() => void submit()}
      >
        {busy ? t('common.loading') : t('desk.returnSubmit')}
      </button>
    </div>
  );
}

export default function DeskPage() {
  const { lang } = useLang();
  const t = useCallback((k: ShiftKey, vars?: Record<string, string | number>) => translateShift(lang, k, vars), [lang]);
  const { session, state, logout, refresh } = useShift();
  const [draft, setDraft] = useState('');
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [correctionMsg, setCorrectionMsg] = useState<{ version: string; slots: string } | null>(null);
  const [correctionError, setCorrectionError] = useState('');
  const [returnMsg, setReturnMsg] = useState<{ slot: string; late: boolean; minutes: number } | null>(null);
  const [slotMsg, setSlotMsg] = useState<{ testid: string; text: string } | null>(null);
  const [slotBusy, setSlotBusy] = useState<string | null>(null);

  // 跨会话状态（驾驶人申请重新交付等）每 2.5s 同步一次
  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (state?.templates?.correctionHtml && !draft) setDraft(state.templates.correctionHtml);
  }, [state?.templates?.correctionHtml, draft]);

  if (!session || session.auth.kind !== 'desk') return <DeskLogin />;

  const driverOf = (id: string) => state?.drivers.find((d) => d.id === id);

  const handleReturned = (slotId: string, late: boolean, minutes: number) => {
    setReturnMsg({ slot: slotId, late, minutes });
    void refresh();
  };

  const handleCorrection = async () => {
    setCorrectionBusy(true);
    setCorrectionError('');
    setCorrectionMsg(null);
    try {
      const resp = await api.approveCorrection({ rawHtml: draft });
      setCorrectionMsg({ version: resp.version.id, slots: resp.publishedTo.join('、') || '（无符合条件时段）' });
      await refresh();
    } catch (e) {
      setCorrectionError(e instanceof ShiftApiError ? e.message : String(e));
    } finally {
      setCorrectionBusy(false);
    }
  };

  const handleSlotAction = async (slotId: string, action: 'withdraw' | 'redeliver') => {
    setSlotBusy(slotId + action);
    setSlotMsg(null);
    try {
      if (action === 'withdraw') {
        await api.withdraw(slotId);
        setSlotMsg({ testid: 'shift-withdraw-ok', text: t('desk.withdrawOk', { slot: slotId }) });
      } else {
        const resp = await api.redeliver(slotId);
        setSlotMsg({ testid: 'shift-redeliver-ok', text: t('desk.redeliverOk', { slot: slotId, version: resp.state.slots.find((s) => s.id === slotId)?.redelivery?.versionId ?? '' }) });
      }
      await refresh();
    } catch (e) {
      setSlotMsg({ testid: 'shift-slot-action-error', text: e instanceof ShiftApiError ? e.message : String(e) });
    } finally {
      setSlotBusy(null);
    }
  };

  const deskStateLabel = (s: ShiftSlot): { text: string; cls: string; key: string } => {
    if (s.actualReturn) {
      return s.actualReturn.late
        ? { text: t('slot.late', { n: s.actualReturn.lateMinutes }), cls: 'rejected', key: 'late' }
        : { text: t('slot.onTime'), cls: 'released', key: 'returned' };
    }
    if (s.instructionState === 'withdrawn') return { text: t('slot.state.withdrawn'), cls: 'rejected', key: 'withdrawn' };
    if (s.instructionState === 'pending_redelivery') return { text: t('slot.state.pending'), cls: 'confirmed', key: 'pending' };
    const now = Date.now();
    if (now < s.startMs) return { text: t('desk.upcoming'), cls: 'handed_over', key: 'upcoming' };
    if (now > s.endMs) return { text: t('desk.overdue'), cls: 'confirmed', key: 'overdue' };
    return { text: t('desk.inProgress'), cls: 'released', key: 'active' };
  };

  return (
    <main className="shift-desk-page" data-testid="shift-desk-page">
      <div className="container">
        <div className="shift-page-head">
          <div>
            <h1 data-testid="shift-desk-title">{t('desk.title')}</h1>
            <p className="muted small">{t('desk.subtitle')}</p>
          </div>
          <div className="shift-head-actions">
            <span className="session-chip" data-testid="shift-desk-identity">{session.auth.name} · {session.auth.badge}</span>
            <button type="button" className="btn btn-outline" data-testid="shift-desk-logout" onClick={logout}>{t('desk.logout')}</button>
          </div>
        </div>

        {returnMsg && (
          <div className="notice-banner ok" data-testid="shift-return-ok" data-slot={returnMsg.slot} data-late={returnMsg.late ? 'true' : 'false'} style={{ marginBottom: 12 }}>
            ✓ {t('desk.returnOk', { slot: returnMsg.slot, late: returnMsg.late ? t('slot.late', { n: returnMsg.minutes }) : t('slot.onTime') })}
          </div>
        )}
        {slotMsg && (
          <div className={`notice-banner ${slotMsg.testid.includes('error') ? 'warn' : 'ok'}`} role="status" data-testid={slotMsg.testid} style={{ marginBottom: 12 }}>
            {slotMsg.testid.includes('error') ? '⚠ ' : '✓ '}{slotMsg.text}
          </div>
        )}

        {/* 轮替计划 */}
        <section className="card shift-plan-card" data-testid="shift-plan">
          <h2 className="section-title"><span className="num">1</span>{t('desk.planTitle')}</h2>
          <div className="table-scroll">
            <table className="r-table shift-plan-table">
              <thead>
                <tr>
                  <th>{t('slot.code')}</th>
                  <th>{t('slot.time')}</th>
                  <th>{t('slot.driver')}（{t('slot.badge')}）</th>
                  <th>{t('desk.rowState')}</th>
                  <th>{t('desk.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {state?.slots.map((s) => {
                  const d = driverOf(s.driverId);
                  const st = deskStateLabel(s);
                  return (
                    <tr key={s.id} data-testid={`shift-slot-row-${s.id}`} data-slot-id={s.id}>
                      <td>
                        <div className="rect-code" style={{ fontWeight: 800 }}>{s.code}</div>
                        <div className="small">{lang === 'ar' ? s.titleAr : s.titleZh}</div>
                      </td>
                      <td className="rect-code small" data-testid={`shift-slot-time-${s.id}`}>
                        {new Date(s.startMs).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'zh-CN', { month: '2-digit', day: '2-digit' })}
                        {' '}{formatClock(s.startMs, lang)}–{formatClock(s.endMs, lang)}
                      </td>
                      <td>
                        <div className="shift-driver-cell" data-testid={`shift-slot-driver-${s.id}`} data-name={d?.name} data-badge={d?.badge}>
                          <span className="shift-driver-name">{d?.name}</span>
                          <span className="badge handed_over rect-code">{d?.badge}</span>
                          <span className="small muted">{d?.team}</span>
                          <span className="small muted rect-code">{d?.username}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${st.cls}`} data-state={st.key} data-testid={`shift-desk-state-${s.id}`}>{st.text}</span>
                        {s.actualReturn && (
                          <div className="small muted rect-code" data-testid={`shift-return-info-${s.id}`}>
                            {new Date(s.actualReturn.atMs).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}
                            {s.actualReturn.late ? ` · +${s.actualReturn.lateMinutes}min` : ''}
                          </div>
                        )}
                        {s.redelivery?.status === 'waiting' && <div className="small" style={{ color: 'var(--warn)' }}>⏳ {t('waiting.title')}</div>}
                      </td>
                      <td>
                        <div className="shift-row-actions">
                          {!s.actualReturn && s.instructionState === 'active' && (
                            <button type="button" className="btn btn-ghost" data-testid={`shift-withdraw-${s.id}`} disabled={slotBusy !== null} onClick={() => void handleSlotAction(s.id, 'withdraw')}>
                              📕 {t('desk.withdraw')}
                            </button>
                          )}
                          {!s.actualReturn && s.instructionState !== 'active' && (
                            <button type="button" className="btn btn-primary" data-testid={`shift-redeliver-${s.id}`} disabled={slotBusy !== null} onClick={() => void handleSlotAction(s.id, 'redeliver')}>
                              🔁 {t('desk.redeliver')}
                            </button>
                          )}
                          {s.actualReturn && <span className="small muted">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <div className="shift-desk-grid">
          {/* 实际交还 */}
          <section className="card" data-testid="shift-return-section">
            <h2 className="section-title" style={{ marginBottom: 10 }}><span className="num">2</span>{t('desk.returnTitle')}</h2>
            <p className="small muted" style={{ marginBottom: 10 }}>
              {lang === 'zh'
                ? '前段（S1）的迟到交还确认只写入 S1 原时段；S2/S3 的计划与状态不受影响。'
                : 'يؤكد تسليم الفترة السابقة المتأخر الفترة الأصلية S1 فقط دون تغيير S2/S3.'}
            </p>
            <div className="shift-return-list">
              {state?.slots.map((s) =>
                s.actualReturn ? (
                  <div className="shift-return-done" key={s.id} data-testid={`shift-return-done-${s.id}`}>
                    ✓ {s.id} · {t('slot.returned')}{s.actualReturn.late ? `（${t('slot.late', { n: s.actualReturn.lateMinutes })}）` : ''}
                  </div>
                ) : (
                  <ReturnForm key={s.id} slot={s} t={t} onSubmitted={handleReturned} />
                ),
              )}
            </div>
          </section>

          <div className="shift-desk-right">
            {/* 车况更正 */}
            <section className="card shift-correction-card" data-testid="shift-correction-card">
              <h2 className="section-title" style={{ marginBottom: 8 }}><span className="num">3</span>{t('desk.correctionTitle')}</h2>
              <p className="small muted" style={{ marginBottom: 10 }}>{t('desk.correctionHint')}</p>
              <label>
                <span className="field-label">{t('desk.correctionDraft')}</span>
                <textarea className="textarea shift-correction-input" data-testid="shift-correction-html" rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} />
              </label>
              {correctionError && <div className="login-error" role="alert" data-testid="shift-correction-error">{correctionError}</div>}
              {correctionMsg && (
                <div className="notice-banner ok" data-testid="shift-correction-ok">
                  ✓ {t('desk.correctionOk', { version: correctionMsg.version, slots: correctionMsg.slots })}
                </div>
              )}
              <button type="button" className="btn btn-primary btn-block" data-testid="shift-approve-correction" disabled={correctionBusy || !draft.trim()} onClick={() => void handleCorrection()}>
                {correctionBusy ? t('common.loading') : t('desk.approveCorrection')}
              </button>
            </section>

            {/* 事件流 */}
            <section className="card shift-events-card" data-testid="shift-event-log">
              <h2 className="section-title" style={{ marginBottom: 8 }}><span className="num">4</span>{t('desk.eventsTitle')}</h2>
              <ul className="shift-event-list">
                {[...(state?.events ?? [])].reverse().slice(0, 14).map((ev) => (
                  <li key={ev.id} data-testid={`shift-event-${ev.id}`}>
                    <span className="sel-dot" aria-hidden="true" />
                    <div>
                      <div className="sel-type rect-code">{ev.type}{ev.slotId ? ` · ${ev.slotId}` : ''}</div>
                      <div className="small muted">{ev.detail}</div>
                      <div className="small muted rect-code">{new Date(ev.atMs).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'zh-CN', { hour12: false })} · {ev.byName}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
        <p className="shift-demo-note">{t('common.demoNote')}</p>
      </div>
    </main>
  );
}
