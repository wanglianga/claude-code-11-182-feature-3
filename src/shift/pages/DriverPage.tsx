import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../../state/store';
import { translateShift, type ShiftKey } from '../shiftStrings';
import { api, formatClock, navigate } from '../api';
import { useShift } from '../ShiftContext';
import RichDoc from '../components/RichDoc';
import { buildStandaloneCopyHtml, richHtmlToPlainText, sanitizeRichHtml, writeRichClipboard } from '../sanitize';
import { ShiftApiError, type CopyDraft, type InstructionResponse, type ShiftSlot } from '../types';

type TFunc = (k: ShiftKey, vars?: Record<string, string | number>) => string;

function slotState(slot: ShiftSlot, now: number): { key: string; testid: string; cls: string } {
  if (slot.actualReturn) {
    return { key: slot.actualReturn.late ? 'returned-late' : 'returned', testid: `shift-slot-state-${slot.id}`, cls: 'released' };
  }
  if (slot.instructionState === 'withdrawn') return { key: 'withdrawn', testid: `shift-slot-state-${slot.id}`, cls: 'rejected' };
  if (slot.instructionState === 'pending_redelivery') return { key: 'pending', testid: `shift-slot-state-${slot.id}`, cls: 'confirmed' };
  if (now < slot.startMs) return { key: 'upcoming', testid: `shift-slot-state-${slot.id}`, cls: 'handed_over' };
  if (now > slot.endMs) return { key: 'overdue', testid: `shift-slot-state-${slot.id}`, cls: 'confirmed' };
  return { key: 'active-now', testid: `shift-slot-state-${slot.id}`, cls: 'released' };
}

function stateLabel(t: TFunc, slot: ShiftSlot, now: number): string {
  const st = slotState(slot, now).key;
  if (st === 'returned-late') return t('slot.late', { n: slot.actualReturn?.lateMinutes ?? 0 });
  if (st === 'returned') return t('slot.returned');
  if (st === 'withdrawn') return t('slot.state.withdrawn');
  if (st === 'pending') return t('slot.state.pending');
  if (st === 'upcoming') return t('desk.upcoming');
  if (st === 'overdue') return t('desk.overdue');
  return t('desk.inProgress');
}

export default function DriverPage() {
  const { lang } = useLang();
  const t = useCallback((k: ShiftKey, vars?: Record<string, string | number>) => translateShift(lang, k, vars), [lang]);
  const { session, state, loading, logout, refresh } = useShift();

  // 选中时段来自哈希查询，保证刷新 / 打开复制稿返回后仍可定位
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.hash.split('?')[1] || '');
    return q.get('slot');
  });
  useEffect(() => {
    const onHash = () => {
      const q = new URLSearchParams(window.location.hash.split('?')[1] || '');
      setSelectedId(q.get('slot'));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const [instruction, setInstruction] = useState<InstructionResponse | null>(null);
  const [instLoading, setInstLoading] = useState(false);
  const [instError, setInstError] = useState<string | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyOk, setCopyOk] = useState<{ clipboard: boolean; copy: CopyDraft } | null>(null);
  const [copyError, setCopyError] = useState('');
  const [reobtainDenied, setReobtainDenied] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const pollRef = useRef<number | null>(null);

  const authDriver = session?.auth.kind === 'driver' ? session.auth : null;

  useEffect(() => {
    if (!session) navigate('/shift/login');
    if (session && session.auth.kind !== 'driver') navigate('/shift/desk');
  }, [session]);

  const mySlots = useMemo(
    () => (state && authDriver ? state.slots.filter((s) => s.driverId === authDriver.id) : []),
    [state, authDriver],
  );
  const selected = useMemo(() => mySlots.find((s) => s.id === selectedId) ?? null, [mySlots, selectedId]);
  const foreignSlot = useMemo(
    () => (selectedId && !selected && state ? state.slots.find((s) => s.id === selectedId) ?? null : null),
    [state, selected, selectedId],
  );

  // 时钟与等待轮询
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const waiting = selected?.instructionState === 'pending_redelivery';
  useEffect(() => {
    if (waiting) {
      pollRef.current = window.setInterval(() => void refresh(), 1500);
      return () => {
        if (pollRef.current) window.clearInterval(pollRef.current);
      };
    }
    return undefined;
  }, [waiting, refresh]);

  // 加载本人授权时段的当前说明原文（结束 / 撤回 / 等待状态不请求正文）
  useEffect(() => {
    if (!selected || selected.actualReturn || selected.instructionState !== 'active') {
      setInstruction(null);
      setInstError(null);
      return;
    }
    let cancelled = false;
    setInstLoading(true);
    setInstError(null);
    setInstruction(null);
    api
      .getInstruction(selected.id)
      .then((d) => {
        if (!cancelled) setInstruction(d);
      })
      .catch((e) => {
        if (!cancelled) setInstError(e instanceof ShiftApiError ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setInstLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected?.id, selected?.activeVersionId, selected?.instructionState, selected?.actualReturn]);

  const openSlot = (id: string) => navigate(`/shift/driver?slot=${id}`);

  const handleCopy = async () => {
    if (!selected || !instruction) return;
    setCopyBusy(true);
    setCopyOk(null);
    setCopyError('');
    try {
      const raw = instruction.version.rawHtml ?? '';
      const safeHtml = sanitizeRichHtml(raw);
      const text = richHtmlToPlainText(safeHtml);
      const standalone = buildStandaloneCopyHtml({
        title: `${t('copy.title')} · ${selected.id}`,
        metaLines: [
          `${t('shift.brand')}`,
          `${t('print.id')} ${selected.id}`,
          `${t('instruction.version')} ${instruction.version.id}`,
          `${t('slot.driver')} ${authDriver?.name}（${authDriver?.badge}）`,
        ],
        bodyHtml: safeHtml,
      });
      const clipboard = await writeRichClipboard(standalone, text);
      const resp = await api.createCopy({ slotId: selected.id, html: safeHtml, text });
      setCopyOk({ clipboard, copy: resp.copy });
    } catch (e) {
      setCopyError(e instanceof ShiftApiError ? e.message : t('instruction.copyFail'));
    } finally {
      setCopyBusy(false);
    }
  };

  const handlePrintSlip = async () => {
    if (!selected || !instruction) return;
    setActionBusy(true);
    try {
      const raw = instruction.version.rawHtml ?? '';
      const snapshotHtml = sanitizeRichHtml(raw);
      const text = richHtmlToPlainText(snapshotHtml);
      const resp = await api.issueSlip({ slotId: selected.id, snapshotHtml, text });
      navigate(`/shift/print/${resp.slip.id}?cap=${resp.slip.cap}`);
    } catch (e) {
      setInstError(e instanceof ShiftApiError ? e.message : String(e));
      setActionBusy(false);
    }
  };

  const handleReobtain = async () => {
    if (!selected) return;
    setActionBusy(true);
    setReobtainDenied('');
    try {
      await api.reobtain(selected.id);
    } catch (e) {
      setReobtainDenied(e instanceof ShiftApiError ? e.message : t('ended.reobtainDenied'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestRedelivery = async () => {
    if (!selected) return;
    setActionBusy(true);
    try {
      await api.requestRedelivery(selected.id);
      await refresh();
    } catch (e) {
      setInstError(e instanceof ShiftApiError ? e.message : String(e));
    } finally {
      setActionBusy(false);
    }
  };

  if (!session || !authDriver) {
    return (
      <main className="shift-login-page">
        <div className="container">
          <div className="card shift-login-card" style={{ textAlign: 'center' }}>
            <p>{t('common.loading')}</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="shift-driver-page" data-testid="shift-driver-page">
      <div className="container">
        <div className="shift-page-head">
          <div>
            <h1 data-testid="shift-driver-title">{t('driver.mySlots', { n: mySlots.length })}</h1>
            <div className="shift-identity" data-testid="shift-driver-identity">
              <span className="shift-identity-name">{authDriver.name}</span>
              <span className="badge handed_over rect-code">{authDriver.badge}</span>
              <span className="muted small">{state?.drivers.find((d) => d.id === authDriver.id)?.team ?? ''}</span>
            </div>
          </div>
          <div className="shift-head-actions">
            <button type="button" className="btn btn-ghost" data-testid="shift-driver-refresh" onClick={() => void refresh()}>
              ↻ {t('driver.refresh')}
            </button>
            <button type="button" className="btn btn-outline" data-testid="shift-driver-logout" onClick={logout}>
              {t('driver.logout')}
            </button>
          </div>
        </div>

        <p className="shift-scope-note" data-testid="shift-scope-note">🔒 {t('driver.scopeNote')}</p>

        {loading && !state && <div className="card shift-loading">{t('common.loading')}</div>}

        {state && (
          <div className="shift-driver-grid">
            <aside className="shift-slot-list" data-testid="shift-slot-list" aria-label={t('driver.mySlots', { n: mySlots.length })}>
              {mySlots.length === 0 && <div className="card queue-empty" data-testid="shift-driver-empty">{t('driver.noSlots')}</div>}
              {mySlots.map((s) => {
                const st = slotState(s, now);
                const active = selectedId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`shift-slot-card${active ? ' is-active' : ''}`}
                    data-testid={`shift-slot-card-${s.id}`}
                    data-slot-id={s.id}
                    aria-current={active}
                    onClick={() => openSlot(s.id)}
                  >
                    <span className="ssc-top">
                      <span className="ssc-code rect-code">{s.code}</span>
                      <span className={`badge ${st.cls}`} data-state={st.key} data-testid={`shift-slot-state-${s.id}`}>
                        {stateLabel(t, s, now)}
                      </span>
                    </span>
                    <span className="ssc-title">{lang === 'ar' ? s.titleAr : s.titleZh}</span>
                    <span className="ssc-time rect-code">
                      {formatClock(s.startMs, lang)} – {formatClock(s.endMs, lang)}
                    </span>
                    <span className="ssc-cta" data-testid={`shift-open-slot-${s.id}`}>
                      {t('driver.open')} →
                    </span>
                  </button>
                );
              })}
            </aside>

            <section className="shift-slot-panel">
              {!selected && !foreignSlot && (
                <div className="card shift-panel-placeholder" data-testid="shift-panel-placeholder">
                  <div className="shift-placeholder-icon" aria-hidden="true">🗝️</div>
                  <p>{t('driver.open')}</p>
                </div>
              )}

              {/* 访问他人时段（含同名另一记录）→ 授权拒绝 */}
              {foreignSlot && (
                <div className="card shift-denied" data-testid="shift-denied" role="alert">
                  <div className="shift-denied-icon" aria-hidden="true">🚫</div>
                  <h2>{t('denied.title')}</h2>
                  <p>{t('denied.body')}</p>
                  <div className="shift-denied-meta">
                    <span className="rect-code">requested slot: {foreignSlot.id}</span>
                    <span>{t('slot.driver')}：{state?.drivers.find((d) => d.id === foreignSlot.driverId)?.name}（{state?.drivers.find((d) => d.id === foreignSlot.driverId)?.badge}）</span>
                  </div>
                  <button type="button" className="btn btn-primary" data-testid="shift-denied-back" onClick={() => navigate('/shift/driver')}>
                    {t('denied.back')}
                  </button>
                </div>
              )}

              {selected && selected.actualReturn && (
                <div className="card shift-ended-panel" data-testid="shift-slot-ended">
                  <h2>🏁 {t('ended.title')}</h2>
                  <p>{t('ended.body')}</p>
                  <div className="shift-ended-meta">
                    <div><span className="muted">{t('slot.time')}：</span><span className="rect-code">{selected.id} · {formatClock(selected.startMs, lang)}–{formatClock(selected.endMs, lang)}</span></div>
                    <div>
                      <span className="muted">{t('slot.returned')}：</span>
                      <span data-testid="shift-ended-return-time">{new Date(selected.actualReturn.atMs).toLocaleString(lang === 'ar' ? 'ar-EG' : 'zh-CN', { hour12: false })}</span>
                      {selected.actualReturn.late && (
                        <span className="badge rejected" style={{ marginInlineStart: 8 }} data-testid="shift-ended-late">
                          {t('slot.late', { n: selected.actualReturn.lateMinutes })}
                        </span>
                      )}
                    </div>
                  </div>
                  {reobtainDenied ? (
                    <div className="notice-banner warn" role="alert" data-testid="shift-reobtain-denied">
                      ⚠ {reobtainDenied}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline"
                      data-testid="shift-request-reobtain"
                      disabled={actionBusy}
                      onClick={() => void handleReobtain()}
                    >
                      {actionBusy ? t('common.loading') : t('ended.reobtain')}
                    </button>
                  )}
                </div>
              )}

              {selected && !selected.actualReturn && selected.instructionState === 'withdrawn' && (
                <div className="card shift-withdrawn-panel" data-testid="shift-withdrawn">
                  <h2>📕 {t('withdrawn.title')}</h2>
                  <p>{t('withdrawn.body')}</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    data-testid="shift-request-redelivery"
                    disabled={actionBusy}
                    onClick={() => void handleRequestRedelivery()}
                  >
                    {actionBusy ? t('common.loading') : t('withdrawn.request')}
                  </button>
                </div>
              )}

              {selected && !selected.actualReturn && selected.instructionState === 'pending_redelivery' && (
                <div className="card shift-waiting-panel" data-testid="shift-redelivery-waiting" data-waiting="true">
                  <div className="cta-spinner shift-waiting-spinner" aria-hidden="true" />
                  <h2>{t('waiting.title')}</h2>
                  <p>{t('waiting.body')}</p>
                  <div className="shift-waiting-text">{t('waiting.spinner')}</div>
                </div>
              )}

              {selected && !selected.actualReturn && selected.instructionState === 'active' && (
                <div className="card shift-instruction-card" data-testid="shift-instruction" data-slot-id={selected.id} data-version-id={instruction?.version.id ?? selected.activeVersionId}>
                  <div className="shift-inst-head">
                    <h2>{t('instruction.title')}</h2>
                    {instruction && (
                      <span className="badge released" data-testid="shift-version-badge" data-version={instruction.version.id}>
                        {t('instruction.version')} {instruction.version.id}
                      </span>
                    )}
                  </div>

                  {selected.redelivery?.status === 'delivered' && (
                    <div className="notice-banner ok" data-testid="shift-redelivered">✓ {t('redelivered.badge')}（{selected.redelivery.versionId}）</div>
                  )}

                  {instLoading && <div className="shift-loading" data-testid="shift-instruction-loading">{t('instruction.loading')}</div>}
                  {instError && (
                    <div className="notice-banner warn" role="alert" data-testid="shift-instruction-error">⚠ {t('instruction.loadError')}：{instError}</div>
                  )}

                  {instruction && (
                    <>
                      <div className="shift-inst-meta small muted">
                        <span>{t('instruction.source')}：{instruction.version.approvedBy}</span>
                        <span>·</span>
                        <span>{instruction.version.title}</span>
                      </div>
                      <RichDoc html={instruction.version.rawHtml ?? ''} />

                      <div className="shift-inst-actions no-print">
                        <button
                          type="button"
                          className="btn btn-primary"
                          data-testid="shift-copy-instruction"
                          disabled={copyBusy}
                          onClick={() => void handleCopy()}
                        >
                          {copyBusy ? t('instruction.copying') : `📋 ${t('instruction.copy')}`}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          data-testid="shift-print-slip"
                          disabled={actionBusy || copyBusy}
                          onClick={() => void handlePrintSlip()}
                        >
                          🖨️ {t('instruction.printSlip')}
                        </button>
                      </div>
                      <p className="small muted shift-print-hint">{t('instruction.printHint')}</p>

                      {copyOk && (
                        <div className="notice-banner ok shift-copy-status" data-testid="shift-copy-ok">
                          <span>✓ {copyOk.clipboard ? t('instruction.copyOk') : t('instruction.copyClipboardOnly')}</span>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            data-testid="shift-open-copy-draft"
                            onClick={() => navigate(`/shift/copy/${copyOk.copy.id}?cap=${copyOk.copy.cap ?? ''}`)}
                          >
                            {t('instruction.openCopy')} →
                          </button>
                        </div>
                      )}
                      {copyError && (
                        <div className="notice-banner warn" role="alert" data-testid="shift-copy-error">⚠ {copyError}</div>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
