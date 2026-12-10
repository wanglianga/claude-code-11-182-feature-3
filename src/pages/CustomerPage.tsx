import { useEffect, useRef, useState } from 'react';
import type { EntryMode, Receipt, Vehicle, VehicleFieldKey } from '../types';
import { useLang, useStore, nextReceiptId } from '../state/store';
import { VEHICLES, STATION, moneyForLang } from '../data/seed';
import { audit } from '../lib/audit';
import { initArabicSession, initChineseSession, ensureDetailFontReady } from '../lib/fonts';
import { type StringKey } from '../i18n/strings';
import ReceiptSheet from '../components/ReceiptSheet';

type TFunc = (key: StringKey, vars?: Record<string, string | number>) => string;

type CheckMap = Record<string, { order: number; atMs: number }>;
const checkKey = (vehicleId: string, field: VehicleFieldKey) => `${vehicleId}__${field}`;

function CheckIcon({ checked }: { checked: boolean }) {
  return (
    <span className="check-box" aria-hidden="true">
      {checked && (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
          <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

function VehicleCard({
  vehicle,
  lang,
  t,
  checkedMap,
  onToggle,
}: {
  vehicle: Vehicle;
  lang: 'zh' | 'ar';
  t: TFunc;
  checkedMap: CheckMap;
  onToggle: (vehicleId: string, field: VehicleFieldKey) => void;
}) {
  const fields: VehicleFieldKey[] = ['vehicle', 'cabinet', 'deposit', 'fee'];
  const doneCount = fields.filter((f) => checkKey(vehicle.id, f) in checkedMap).length;
  const complete = doneCount === 4;
  const displayName = lang === 'ar' ? vehicle.nameAr : vehicle.name;

  return (
    <section className={`vehicle-card${complete ? ' is-complete' : ''}`} data-testid={`vehicle-card-${vehicle.id}`} aria-label={displayName}>
      <div className="vehicle-card-head">
        <span className="vehicle-index" aria-hidden="true">{vehicle.id === 'VH-101' ? 'A' : 'B'}</span>
        <div className="vehicle-name">{displayName}</div>
        <div className="vehicle-plate rect-code">{vehicle.id} · {vehicle.plate}</div>
      </div>
      <div className="vehicle-body">
        <div className="info-row cabinet" data-testid={`cabinet-${vehicle.id}`}>
          <span className="k">{t('customer.card.cabinet')}</span>
          <span className="v rect-code">{vehicle.cabinetNo}</span>
        </div>
        <div className="info-row money" data-testid={`deposit-${vehicle.id}`} data-amount={vehicle.deposit}>
          <span className="k">{t('customer.card.deposit')}</span>
          <span className="v">{moneyForLang(vehicle.deposit, lang)}</span>
        </div>
        <div className="info-row fee" data-testid={`fee-${vehicle.id}`} data-amount={vehicle.usageFee}>
          <span className="k">{t('customer.card.fee')}</span>
          <span className="v">{moneyForLang(vehicle.usageFee, lang)}</span>
          <span className="rate-text">{lang === 'ar' ? vehicle.rateTextAr : vehicle.rateText}</span>
        </div>

        <div className="check-list" role="group" aria-label={t('customer.compareTitle')}>
          {fields.map((field) => {
            const key = checkKey(vehicle.id, field);
            const checked = key in checkedMap;
            const order = checkedMap[key]?.order;
            return (
              <button
                key={field}
                type="button"
                className="check-btn"
                data-testid={`check-${vehicle.id}-${field}`}
                aria-pressed={checked}
                onClick={() => onToggle(vehicle.id, field)}
              >
                <CheckIcon checked={checked} />
                <span className="check-label">{t(`customer.field.${field}` as StringKey)}</span>
                {checked ? <span className="check-order">#{order}</span> : <span className="check-order">{t('customer.field.tap')}</span>}
              </button>
            );
          })}
        </div>
        <div className="vehicle-foot" data-testid={`vehicle-progress-${vehicle.id}`}>
          {t('customer.card.checkedCount', { n: doneCount })}
        </div>
      </div>
    </section>
  );
}

export default function CustomerPage({ onOpenStaff }: { onOpenStaff: () => void }) {
  const { lang, t } = useLang();
  const { receipts, addReceipt } = useStore();

  const [checkedMap, setCheckedMap] = useState<CheckMap>({});
  const [mode, setMode] = useState<EntryMode>('fallback');
  const [stage, setStage] = useState<'check' | 'receipt'>('check');
  const [current, setCurrent] = useState<Receipt | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [, setAuditTick] = useState(0);
  const orderRef = useRef(0);
  const busyRef = useRef(false);

  // 审计订阅：字体阶段/资源到达时刷新阶段提示与回执审计表
  useEffect(() => audit.subscribe(() => setAuditTick((v) => v + 1)), []);

  // 冷启动关键标记 + 布局采样
  useEffect(() => {
    audit.startSampling(12000);
    const raf = requestAnimationFrame(() => {
      audit.mark('cta-interactive');
      audit.mark('formal-readable');
      audit.captureLandmarks('before');
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  // 语言切换时加载/跳过阿拉伯专用字体
  useEffect(() => {
    if (lang === 'ar') initArabicSession();
    else initChineseSession();
  }, [lang]);

  const report = audit.getReport();
  const doneCount = Object.keys(checkedMap).length;
  const totalFields = VEHICLES.length * 4;

  const toggleCheck = (vehicleId: string, field: VehicleFieldKey) => {
    const key = checkKey(vehicleId, field);
    setCheckedMap((prev) => {
      const next = { ...prev };
      if (key in next) {
        delete next[key];
      } else {
        orderRef.current += 1;
        next[key] = { order: orderRef.current, atMs: Math.round(performance.now() * 100) / 100 };
      }
      return next;
    });
  };

  const doConfirm = async (force: boolean) => {
    if (busyRef.current) return;
    if (!force && doneCount < totalFields) {
      setModalOpen(true);
      return;
    }
    busyRef.current = true;
    audit.mark('confirm-click');
    if (mode === 'detail') {
      setWaiting(true);
      await ensureDetailFontReady(12000);
      setWaiting(false);
    }
    const checks = Object.entries(checkedMap)
      .map(([key, val]) => {
        const [vehicleId, field] = key.split('__');
        return { vehicleId, field: field as VehicleFieldKey, order: val.order, atMs: val.atMs };
      })
      .sort((a, b) => a.order - b.order);

    const deposit = VEHICLES.reduce((s, v) => s + v.deposit, 0);
    const usage = VEHICLES.reduce((s, v) => s + v.usageFee, 0);
    const receipt: Receipt = {
      id: nextReceiptId(receipts),
      createdAtIso: new Date().toISOString(),
      createdAtMs: Date.now(),
      lang,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      stationName: STATION.zh,
      stationNameAr: STATION.ar,
      vehicles: VEHICLES,
      checks,
      entryMode: mode,
      totals: { deposit, usage, grand: deposit + usage },
      status: 'confirmed',
    };
    addReceipt(receipt);
    setCurrent(receipt);
    setStage('receipt');
    setModalOpen(false);
    busyRef.current = false;
    window.scrollTo({ top: 0 });
  };

  const fontPhase =
    lang === 'zh'
      ? { dot: 'skip', text: t('font.phase.skippedZh'), testid: 'font-phase-zh' }
      : report.detailFont.status === 'ready'
        ? { dot: 'ok', text: t('font.phase.detailReady'), testid: 'font-phase-ready' }
        : report.detailFont.status === 'loading'
          ? { dot: 'loading', text: t('font.phase.detailLoading'), testid: 'font-phase-loading' }
          : report.detailFont.status === 'waiting'
            ? { dot: 'wait', text: t('font.phase.detailWaiting'), testid: 'font-phase-waiting' }
            : { dot: 'wait', text: t('font.phase.fallbackLoading'), testid: 'font-phase-fallback' };

  // 回执以全屏覆盖层呈现；核对页（含固定确认入口）保持挂载，
  // 这样细节字体晚到切换时，确认入口矩形仍可被持续采样比对。
  return (
    <>
    <main className="customer-page">
      <div className="phone-column">
        <section className="customer-hero">
          <span className="eyebrow" data-testid="customer-eyebrow">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
            {t('customer.eyebrow')}
          </span>
          <h1 className="customer-title" data-testid="customer-title">{t('customer.title')}</h1>
        </section>

        {/* 正式说明：冷开后需在 2.5s 内可读（首帧即随 React 渲染，备用字形保证完整） */}
        <section className="formal-notice" data-testid="formal-instructions" aria-label={t('customer.formalNotice')}>
          <div className="notice-head">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
              <path d="M12 11v5M12 7.5v.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
            {lang === 'ar' ? 'بيان رسمي' : '正式说明'}
          </div>
          {t('customer.formalNotice')}
        </section>

        {/* 顾客信息（选填） */}
        <section className="card" style={{ margin: '14px 16px 0' }} data-testid="customer-info">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label>
              <span className="field-label">{t('receipt.customer')}</span>
              <input
                className="input"
                data-testid="customer-name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={lang === 'ar' ? 'الاسم' : '姓名（选填）'}
                autoComplete="name"
              />
            </label>
            <label>
              <span className="field-label">{t('receipt.phone')}</span>
              <input
                className="input"
                data-testid="customer-phone"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={lang === 'ar' ? 'الهاتف' : '手机号（选填）'}
                inputMode="tel"
                autoComplete="tel"
              />
            </label>
          </div>
        </section>

        {/* 进度 */}
        <div className="progress-strip" data-testid="progress-strip">
          <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={totalFields} aria-valuenow={doneCount}>
            <div className="progress-fill" style={{ width: `${(doneCount / totalFields) * 100}%` }} />
          </div>
          <div className="progress-text" data-testid="progress-text">
            {doneCount === totalFields ? t('customer.allChecked') : t('customer.progressDone', { done: doneCount, total: totalFields })}
          </div>
        </div>

        {/* 两辆车并列 */}
        <section className="compare-section">
          <div style={{ margin: '0 2px 8px' }}>
            <h2 className="section-title" data-testid="compare-title">
              <span className="num" aria-hidden="true">⇄</span>
              {t('customer.compareTitle')}
            </h2>
            <p className="small muted" style={{ marginTop: 4 }}>{t('customer.compareHint')}</p>
          </div>
          <div className="compare-grid" data-testid="vehicle-comparison">
            {VEHICLES.map((v) => (
              <VehicleCard
                key={v.id}
                vehicle={v}
                lang={lang}
                t={t}
                checkedMap={checkedMap}
                onToggle={toggleCheck}
              />
            ))}
          </div>
        </section>

        {/* 两种确认入口 / 字体策略 */}
        <section className="card font-strategy" data-testid="font-strategy">
          <h2 className="section-title">
            <span className="num" aria-hidden="true">Aa</span>
            {t('font.title')}
          </h2>
          <div className="strategy-options" role="radiogroup" aria-label={t('font.title')}>
            <button
              type="button"
              className="strategy-option"
              data-testid="entry-mode-fallback"
              role="radio"
              aria-checked={mode === 'fallback'}
              aria-pressed={mode === 'fallback'}
              onClick={() => setMode('fallback')}
            >
              <span className="so-title">
                <span className="so-radio" aria-hidden="true" />
                {t('font.modeFallback')}
              </span>
              <span className="so-desc">{t('font.modeFallbackDesc')}</span>
            </button>
            <button
              type="button"
              className="strategy-option"
              data-testid="entry-mode-detail"
              role="radio"
              aria-checked={mode === 'detail'}
              aria-pressed={mode === 'detail'}
              onClick={() => setMode('detail')}
            >
              <span className="so-title">
                <span className="so-radio" aria-hidden="true" />
                {t('font.modeDetail')}
              </span>
              <span className="so-desc">{t('font.modeDetailDesc')}</span>
            </button>
          </div>
          <div className="font-phase" data-testid={fontPhase.testid} data-phase={report.detailFont.status}>
            <span className={`phase-dot ${fontPhase.dot}`} aria-hidden="true" />
            <span>{fontPhase.text}</span>
          </div>
          <p className="audit-hint">{t('font.resourceHint')}</p>
        </section>

        {/* 站员入口在移动端也提供一个次级入口（顶栏已有，这里方便顾客转交前查看流程） */}
        <div style={{ margin: '14px 16px 0', textAlign: 'center' }}>
          <button type="button" className="btn btn-ghost" data-testid="customer-staff-entry" onClick={onOpenStaff}>
            {t('nav.staffEntry')}
          </button>
        </div>
      </div>

      {/* 固定确认底栏：高度与位置锁定，字体到达前后位移 ≤ 6px */}
      <div className="confirm-bar" data-testid="confirm-bar">
        <div className="confirm-bar-inner">
          <button
            type="button"
            className="cta-btn"
            data-testid="confirm-entry"
            data-mode={mode}
            data-state={waiting ? 'waiting' : 'ready'}
            onClick={() => void doConfirm(false)}
            aria-busy={waiting}
          >
            {waiting ? <span className="cta-spinner" aria-hidden="true" /> : (
              <svg className="cta-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            <span>{waiting ? t('cta.waitingDetail') : t('cta.confirm')}</span>
          </button>
        </div>
      </div>

      {/* 未核对完确认弹窗 */}
      {modalOpen && (
        <div className="modal-overlay" data-testid="incomplete-modal">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <h3 id="modal-title">{t('cta.incompleteTitle')}</h3>
            <p>{t('cta.incompleteBody', { n: totalFields - doneCount })}</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" data-testid="modal-cancel" onClick={() => setModalOpen(false)}>
                {t('cta.backToCheck')}
              </button>
              <button type="button" className="btn btn-amber" data-testid="modal-confirm-anyway" onClick={() => void doConfirm(true)}>
                {t('cta.continueAnyway')}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
      {stage === 'receipt' && current && (
        <div className="receipt-overlay" data-testid="receipt-overlay" role="dialog" aria-modal="true">
          <ReceiptSheet receipt={current} onBack={() => setStage('check')} />
        </div>
      )}
    </>
  );
}
