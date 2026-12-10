import { useState } from 'react';
import type { Receipt, ReleaseRecord } from '../types';
import { useLang, useStore, useSession } from '../state/store';
import { CONDITION_ITEMS } from '../i18n/strings';
import { moneyForLang } from '../data/seed';
import StatusBadge from '../components/StatusBadge';

function ReleasePanel({ receipt, onDecision }: { receipt: Receipt; onDecision: (r: ReleaseRecord) => void }) {
  const { t, lang } = useLang();
  const { session } = useSession();
  const [gate, setGate] = useState('G-03');
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const decide = (decision: 'released' | 'rejected') => {
    if (decision === 'rejected' && !reason.trim()) {
      setError(t('dispatcher.rejectReason'));
      return;
    }
    onDecision({
      dispatcherUsername: session?.username ?? 'dispatch01',
      dispatcherName: session?.displayName ?? '调度员',
      atMs: Date.now(),
      atIso: new Date().toISOString(),
      decision,
      gate: decision === 'released' ? gate.trim() || 'G-03' : '',
      note: decision === 'rejected' ? reason.trim() : note.trim(),
    });
  };

  return (
    <div className="card detail-panel" data-testid="dispatch-panel">
      <div>
        <div className="detail-meta-grid">
          <div><div className="dm-k">{t('receipt.id')}</div><div className="dm-v rect-code">{receipt.id}</div></div>
          <div><div className="dm-k">{t('receipt.lang')}</div><div className="dm-v">{receipt.lang === 'ar' ? t('receipt.langAr') : t('receipt.langZh')}</div></div>
          <div><div className="dm-k">{t('staff.title')}</div><div className="dm-v">{receipt.handover?.staffName ?? '—'}</div></div>
          <div><div className="dm-k">{t('staff.keyCount')}</div><div className="dm-v rect-code">{receipt.handover?.keyCount ?? receipt.vehicles.length}</div></div>
        </div>

        <div className="table-scroll">
          <table className="r-table" style={{ marginTop: 12 }} data-testid="dispatch-amounts">
            <thead>
              <tr><th>{t('receipt.col.vehicle')}</th><th>{t('customer.card.cabinet')}</th><th className="num">{t('customer.card.deposit')}</th><th className="num">{t('customer.card.fee')}</th></tr>
            </thead>
            <tbody>
              {receipt.vehicles.map((v) => (
                <tr key={v.id}>
                  <td className="vehicle-cell rect-code">{v.id}</td>
                  <td className="rect-code">{v.cabinetNo}</td>
                  <td className="num rect-code">{moneyForLang(v.deposit, receipt.lang)}</td>
                  <td className="num rect-code">{moneyForLang(v.usageFee, receipt.lang)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} style={{ fontWeight: 800 }}>{t('receipt.grand')}</td>
                <td className="num rect-code" colSpan={2} style={{ fontWeight: 900, color: 'var(--green-800)' }} data-testid="dispatch-grand">
                  {moneyForLang(receipt.totals.grand, receipt.lang)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {receipt.handover && (
        <section>
          <h2 className="section-title"><span className="num">🚗</span>{t('staff.conditionTitle')}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            {receipt.handover.vehicles.map((vh) => {
              const vehicle = receipt.vehicles.find((v) => v.id === vh.vehicleId);
              const issueCount = vh.condition.filter((c) => c.state === 'issue').length;
              return (
                <div className="vehicle-handover-card" key={vh.vehicleId} data-testid={`dispatch-car-${vh.vehicleId}`}>
                  <div className="vhc-head">
                    <div className="vhc-title">
                      {t('staff.perVehicle', { id: vh.vehicleId, cabinet: vehicle?.cabinetNo ?? '' })}
                    </div>
                    <span className={`badge ${issueCount > 0 ? 'rejected' : 'released'}`} data-testid={`dispatch-condition-${vh.vehicleId}`}>
                      {issueCount > 0 ? `${t('staff.state.issue')} ×${issueCount}` : `✓ ${t('staff.state.ok')}`}
                    </span>
                  </div>
                  <div className="small" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {vh.condition.map((c) => {
                      const meta = CONDITION_ITEMS.find((i) => i.key === c.key);
                      const label = lang === 'ar' ? meta?.ar : meta?.zh;
                      return (
                        <span
                          key={c.key}
                          className="badge"
                          style={{ background: c.state === 'issue' ? 'var(--danger-bg)' : c.state === 'na' ? '#f2f4f3' : 'var(--ok-bg)', color: c.state === 'issue' ? 'var(--danger)' : c.state === 'na' ? 'var(--ink-500)' : 'var(--ok)' }}
                        >
                          {label}: {c.state === 'ok' ? t('staff.state.ok') : c.state === 'issue' ? t('staff.state.issue') : t('staff.state.na')}
                        </span>
                      );
                    })}
                  </div>
                  {vh.damageNote && <p className="small" style={{ color: 'var(--warn)' }} data-testid={`dispatch-damage-${vh.vehicleId}`}>📝 {vh.damageNote}</p>}
                  <p className="small muted rect-code">{t('staff.keyTag')}：{vh.keyTag} · {vh.keyHanded ? `✓ ${t('staff.keyHanded')}` : '✗'}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="form-grid-2">
        <label>
          <span className="field-label">{t('dispatcher.gate')}</span>
          <input className="input" data-testid="gate-input" value={gate} onChange={(e) => setGate(e.target.value)} placeholder="G-03" />
        </label>
        <label>
          <span className="field-label">{t('dispatcher.note')}</span>
          <input className="input" data-testid="dispatch-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === 'ar' ? 'ملاحظة اختيارية' : '可选'} />
        </label>
      </section>

      {rejecting && (
        <label>
          <span className="field-label">{t('dispatcher.rejectReason')}</span>
          <textarea className="textarea" data-testid="reject-reason" value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} placeholder={lang === 'ar' ? 'سبب الرفض…' : '例如：车况异常项未处理'} />
        </label>
      )}
      {error && <div className="notice-banner warn" role="alert" data-testid="dispatch-error">⚠ {error}</div>}

      <div className="action-row">
        {!rejecting ? (
          <>
            <button type="button" className="btn btn-primary btn-lg" data-testid="dispatch-release" onClick={() => decide('released')}>
              ✓ {t('dispatcher.release')}
            </button>
            <button type="button" className="btn btn-danger btn-lg" data-testid="dispatch-reject" onClick={() => setRejecting(true)}>
              {t('dispatcher.reject')}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-danger btn-lg" data-testid="dispatch-confirm-reject" onClick={() => decide('rejected')}>
              {t('dispatcher.confirmReject')}
            </button>
            <button type="button" className="btn btn-ghost btn-lg" data-testid="dispatch-cancel-reject" onClick={() => { setRejecting(false); setReason(''); setError(''); }}>
              {t('common.cancel')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function DispatcherPage() {
  const { t } = useLang();
  const { receipts, decideRelease } = useStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decidedId, setDecidedId] = useState<string | null>(null);

  const queue = receipts.filter((r) => r.status === 'handed_over');
  const selected = queue.find((r) => r.id === selectedId) ?? queue[0];
  const decidedReceipt = decidedId ? receipts.find((r) => r.id === decidedId) : null;
  const counts = {
    confirmed: receipts.filter((r) => r.status === 'confirmed').length,
    handed_over: queue.length,
    released: receipts.filter((r) => r.status === 'released').length,
    rejected: receipts.filter((r) => r.status === 'rejected').length,
  };

  return (
    <main className="work-page">
      <div className="container">
        <div className="work-head">
          <h1 data-testid="dispatcher-title">{t('dispatcher.title')}</h1>
          <p>{t('dispatcher.subtitle')}</p>
        </div>

        <div className="stats-row" data-testid="dispatch-stats">
          <div className="stat-card"><div className="stat-num" data-testid="stat-confirmed">{counts.confirmed}</div><div className="stat-label">{t('status.confirmed')}</div></div>
          <div className="stat-card"><div className="stat-num" data-testid="stat-handed">{counts.handed_over}</div><div className="stat-label">{t('status.handed_over')}</div></div>
          <div className="stat-card"><div className="stat-num" data-testid="stat-released">{counts.released}</div><div className="stat-label">{t('status.released')}</div></div>
          <div className="stat-card"><div className="stat-num" data-testid="stat-rejected">{counts.rejected}</div><div className="stat-label">{t('status.rejected')}</div></div>
        </div>

        {decidedReceipt && (decidedReceipt.status === 'released' || decidedReceipt.status === 'rejected') && (
          <div className={`notice-banner ${decidedReceipt.status === 'released' ? 'ok' : 'warn'}`} data-testid="dispatch-decision-banner" style={{ marginBottom: 14 }}>
            {decidedReceipt.status === 'released'
              ? `✓ ${t('dispatcher.releaseOk', { gate: decidedReceipt.release?.gate ?? 'G-03' })}（${decidedReceipt.id}）`
              : `✗ ${t('dispatcher.decisionRejected')}（${decidedReceipt.id}）：${decidedReceipt.release?.note ?? ''}`}
            <button type="button" className="btn btn-ghost" style={{ marginInlineStart: 'auto', minHeight: 34, paddingInline: 12 }} onClick={() => setDecidedId(null)}>
              {t('dispatcher.back')}
            </button>
          </div>
        )}

        <div className="work-grid">
          <aside>
            <h2 className="section-title" style={{ marginBottom: 10 }}><span className="num">2</span>{t('dispatcher.queueTitle')}（{queue.length}）</h2>
            <div className="queue-list" data-testid="dispatch-queue">
              {queue.length === 0 && <div className="queue-empty" data-testid="dispatch-queue-empty">{t('dispatcher.empty')}</div>}
              {queue.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="queue-item"
                  data-testid="dispatch-queue-item"
                  data-id={r.id}
                  aria-current={selected?.id === r.id}
                  onClick={() => { setSelectedId(r.id); setDecidedId(null); }}
                >
                  <span className="qi-top">
                    <span className="qi-id">{r.id}</span>
                    <StatusBadge status={r.status} />
                  </span>
                  <span className="qi-meta">
                    <span>{r.handover?.staffName ?? '—'}</span>
                    <span className="rect-code">{r.vehicles.map((v) => v.cabinetNo).join(' / ')}</span>
                    <span className="rect-code">¥{r.totals.grand.toFixed(2)}</span>
                  </span>
                </button>
              ))}
            </div>
          </aside>

          <section>
            {selected ? (
              <ReleasePanel
                key={selected.id}
                receipt={selected}
                onDecision={(record) => {
                  decideRelease(selected.id, record);
                  setDecidedId(selected.id);
                }}
              />
            ) : (
              <div className="card queue-empty" style={{ minHeight: 200, display: 'grid', placeItems: 'center' }}>
                {t('dispatcher.empty')}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
