import { useState } from 'react';
import type { HandoverRecord, Receipt, VehicleHandover, ConditionItem } from '../types';
import { useLang, useStore, useSession } from '../state/store';
import { CONDITION_ITEMS, type StringKey } from '../i18n/strings';
import { moneyForLang } from '../data/seed';
import StatusBadge from '../components/StatusBadge';

function HandoverPanel({ receipt, onSubmit }: { receipt: Receipt; onSubmit: (record: HandoverRecord) => void }) {
  const { t, lang } = useLang();
  const { session } = useSession();
  const [keyCount, setKeyCount] = useState(receipt.vehicles.length);
  const [cars, setCars] = useState<VehicleHandover[]>(() =>
    receipt.vehicles.map((v) => ({
      vehicleId: v.id,
      keyHanded: false,
      keyTag: `KEY-${v.cabinetNo}`,
      damageNote: '',
      condition: CONDITION_ITEMS.map((c) => ({ key: c.key, state: 'ok' as const })),
    })),
  );
  const [error, setError] = useState('');

  const patchCar = (idx: number, patch: Partial<VehicleHandover>) => {
    setCars((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };
  const setCondition = (carIdx: number, key: string, state: ConditionItem['state']) => {
    setCars((prev) =>
      prev.map((c, i) =>
        i === carIdx
          ? { ...c, condition: c.condition.map((it) => (it.key === key ? { ...it, state } : it)) }
          : c,
      ),
    );
  };
  const allOk = (carIdx: number) => {
    setCars((prev) => prev.map((c, i) => (i === carIdx ? { ...c, condition: c.condition.map((it) => ({ ...it, state: 'ok' as const })) } : c)));
  };

  const submit = () => {
    if (cars.some((c) => !c.keyHanded)) {
      setError(lang === 'ar' ? 'يرجى تأكيد تسليم المفاتيح لكل مركبة' : '请逐车勾选“钥匙已交付”后再提交');
      return;
    }
    const record: HandoverRecord = {
      staffUsername: session?.username ?? 'staff01',
      staffName: session?.displayName ?? '站员',
      atMs: Date.now(),
      atIso: new Date().toISOString(),
      keyCount: Number(keyCount) || cars.length,
      vehicles: cars,
    };
    onSubmit(record);
  };

  return (
    <div className="card detail-panel" data-testid="staff-handover-panel">
      <div>
        <div className="detail-meta-grid">
          <div><div className="dm-k">{t('receipt.id')}</div><div className="dm-v rect-code">{receipt.id}</div></div>
          <div><div className="dm-k">{t('receipt.lang')}</div><div className="dm-v">{receipt.lang === 'ar' ? t('receipt.langAr') : t('receipt.langZh')}</div></div>
          <div><div className="dm-k">{t('receipt.customer')}</div><div className="dm-v">{receipt.customerName || '—'}</div></div>
          <div><div className="dm-k">{t('receipt.phone')}</div><div className="dm-v rect-code">{receipt.customerPhone || '—'}</div></div>
        </div>
        <div className="table-scroll">
          <table className="r-table" style={{ marginTop: 12 }} data-testid="staff-receipt-amounts">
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
          </table>
        </div>
      </div>

      <section>
        <h2 className="section-title"><span className="num">🔑</span>{t('staff.keysTitle')}</h2>
        <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <label style={{ width: 150, flex: 'none' }}>
            <span className="field-label">{t('staff.keyCount')}</span>
            <input className="input" type="number" min={1} max={20} data-testid="key-count" value={keyCount} onChange={(e) => setKeyCount(Number(e.target.value))} />
          </label>
          <label className="switch-check" style={{ minHeight: 44, flex: '1 1 220px' }}>
            <input type="checkbox" checked={cars.every((c) => c.keyHanded)} data-testid="keyhand-all"
              onChange={(e) => setCars((prev) => prev.map((c) => ({ ...c, keyHanded: e.target.checked })))} />
            <span>{t('staff.keyHanded')}（{receipt.vehicles.length}）</span>
          </label>
        </div>
      </section>

      {receipt.vehicles.map((v, idx) => {
        const car = cars[idx];
        return (
          <section className="vehicle-handover-card" key={v.id} data-testid={`handover-car-${v.id}`}>
            <div className="vhc-head">
              <div className="vhc-title">
                {t('staff.perVehicle', { id: v.id, cabinet: v.cabinetNo })}
                <span className="muted small" style={{ marginInlineStart: 8 }}>{lang === 'ar' ? v.nameAr : v.name}</span>
              </div>
              <button type="button" className="btn btn-ghost" style={{ minHeight: 36, paddingInline: 12, fontSize: 12.5 }} data-testid={`allok-${v.id}`} onClick={() => allOk(idx)}>
                ✓ {t('staff.conditionAllOk')}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="switch-check" style={{ margin: 0, minHeight: 40 }}>
                <input type="checkbox" data-testid={`keyhand-${v.id}`} checked={car.keyHanded} onChange={(e) => patchCar(idx, { keyHanded: e.target.checked })} />
                <span>{t('staff.keyHanded')}</span>
              </label>
              <label>
                <span className="field-label">{t('staff.keyTag')}</span>
                <input className="input" data-testid={`keytag-${v.id}`} value={car.keyTag} onChange={(e) => patchCar(idx, { keyTag: e.target.value })} />
              </label>
            </div>

            <div>
              <div className="field-label">{t('staff.conditionTitle')}</div>
              <div className="condition-grid">
                {CONDITION_ITEMS.map((item) => {
                  const current = car.condition.find((c) => c.key === item.key)?.state ?? 'ok';
                  const label = lang === 'ar' ? item.ar : item.zh;
                  return (
                    <div className="condition-row" key={item.key} data-testid={`condition-${v.id}-${item.key}`}>
                      <span>{label}</span>
                      <span className="seg-state" role="group" aria-label={label}>
                        {(['ok', 'issue', 'na'] as const).map((state) => (
                          <button
                            key={state}
                            type="button"
                            data-state={state}
                            data-testid={`cond-${v.id}-${item.key}-${state}`}
                            aria-pressed={current === state}
                            onClick={() => setCondition(idx, item.key, state)}
                          >
                            {t(`staff.state.${state}` as StringKey)}
                          </button>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <label>
              <span className="field-label">{t('staff.damageNote')}</span>
              <textarea className="textarea" data-testid={`damage-${v.id}`} value={car.damageNote} onChange={(e) => patchCar(idx, { damageNote: e.target.value })} placeholder={lang === 'ar' ? 'ملاحظات الأضرار…' : '如无异常可留空；有划痕/损伤请描述位置与程度'} />
            </label>
          </section>
        );
      })}

      {error && <div className="notice-banner warn" role="alert" data-testid="staff-form-error">⚠ {error}</div>}
      <div className="action-row">
        <button type="button" className="btn btn-primary btn-lg" data-testid="submit-handover" onClick={submit}>
          {t('staff.submit')}
        </button>
      </div>
    </div>
  );
}

export default function StaffPage() {
  const { t } = useLang();
  const { receipts, submitHandover } = useStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState<string | null>(null);

  const queue = receipts.filter((r) => r.status === 'confirmed');
  const selected = queue.find((r) => r.id === selectedId) ?? queue[0];
  const submittedReceipt = justSubmitted ? receipts.find((r) => r.id === justSubmitted) : null;

  return (
    <main className="work-page">
      <div className="container">
        <div className="work-head">
          <h1 data-testid="staff-title">{t('staff.title')}</h1>
          <p>{t('staff.subtitle')}</p>
        </div>

        {submittedReceipt && submittedReceipt.status === 'handed_over' && (
          <div className="notice-banner ok" data-testid="staff-submitted" style={{ marginBottom: 14 }}>
            ✓ {t('staff.submitted')}（{submittedReceipt.id}）
            <button type="button" className="btn btn-ghost" style={{ marginInlineStart: 'auto', minHeight: 34, paddingInline: 12 }} onClick={() => setJustSubmitted(null)}>
              {t('staff.back')}
            </button>
          </div>
        )}

        <div className="work-grid">
          <aside>
            <h2 className="section-title" style={{ marginBottom: 10 }}><span className="num">1</span>{t('staff.queueTitle')}（{queue.length}）</h2>
            <div className="queue-list" data-testid="staff-queue">
              {queue.length === 0 && <div className="queue-empty" data-testid="staff-queue-empty">{t('staff.empty')}</div>}
              {queue.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="queue-item"
                  data-testid="staff-queue-item"
                  data-id={r.id}
                  aria-current={selected?.id === r.id}
                  onClick={() => { setSelectedId(r.id); setJustSubmitted(null); }}
                >
                  <span className="qi-top">
                    <span className="qi-id">{r.id}</span>
                    <StatusBadge status={r.status} />
                  </span>
                  <span className="qi-meta">
                    <span>{r.lang === 'ar' ? t('receipt.langAr') : t('receipt.langZh')}</span>
                    <span>{r.customerName || '—'}</span>
                    <span className="rect-code">{r.vehicles.map((v) => v.cabinetNo).join(' / ')}</span>
                    <span className="rect-code">¥{r.totals.grand.toFixed(2)}</span>
                  </span>
                </button>
              ))}
            </div>
          </aside>

          <section>
            {selected ? (
              <HandoverPanel
                key={selected.id}
                receipt={selected}
                onSubmit={(record) => {
                  submitHandover(selected.id, record);
                  setJustSubmitted(selected.id);
                }}
              />
            ) : (
              <div className="card queue-empty" style={{ minHeight: 200, display: 'grid', placeItems: 'center' }}>
                {t('staff.empty')}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
