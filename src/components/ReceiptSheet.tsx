import { useEffect, useState } from 'react';
import type { Receipt } from '../types';
import { useLang } from '../state/store';
import { audit } from '../lib/audit';
import { moneyForLang, STATION } from '../data/seed';
import { FIELD_META, translate, type StringKey } from '../i18n/strings';

function fmtBytes(n: number): string {
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function rectText(r: { x: number; y: number; width: number; height: number } | null): string {
  if (!r) return '—';
  return `x${r.x} y${r.y} w${r.width} h${r.height}`;
}

function fieldLabel(lang: 'zh' | 'ar', key: string): string {
  const meta = FIELD_META.find((f) => f.key === key);
  if (!meta) return key;
  return lang === 'ar' ? meta.arLabel : translate(lang, meta.zhKey as StringKey);
}

export default function ReceiptSheet({
  receipt,
  onBack,
}: {
  receipt: Receipt;
  onBack: () => void;
}) {
  const { lang, t } = useLang();
  // 订阅审计单例：细节字体晚到后，回执中的资源量与“到达后布局”会实时补全，
  // 保证用户在字体到达后打印时，回执保留完整审计数据。
  const [, setTick] = useState(0);
  useEffect(() => audit.subscribe(() => setTick((v) => v + 1)), []);
  const report = audit.getReport();
  const fb = report.entries.fallback;
  const dt = report.entries.detail;
  const ctaShift = dt.shift ?? fb.shift;
  const shiftOk = ctaShift ? ctaShift.maxAbs <= 6 : null;

  const handlePrint = () => {
    window.print();
  };

  const handleExport = () => {
    const payload = { ...receipt, fontAudit: audit.getReport() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${receipt.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fieldName = (key: string) => fieldLabel(lang, key);

  return (
    <div className="receipt-page">
      <div className="receipt-actions no-print">
        <button type="button" className="btn btn-primary btn-lg" data-testid="print-receipt" onClick={handlePrint}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7v-7z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {t('receipt.print')}
        </button>
        <button type="button" className="btn btn-outline btn-lg" data-testid="export-receipt" onClick={handleExport}>
          {t('receipt.export')}
        </button>
        <button type="button" className="btn btn-ghost btn-lg" data-testid="receipt-back" onClick={onBack}>
          {t('receipt.back')}
        </button>
      </div>

      <article className="print-sheet" id="print-sheet" data-testid="receipt-sheet" data-receipt-id={receipt.id} data-lang={receipt.lang}>
        <header className="receipt-head">
          <h1>{t('receipt.title')}</h1>
          <div className="r-sub">{t('receipt.subtitle')}</div>
        </header>

        <div className="receipt-meta">
          <div className="meta-item">
            <span className="meta-k">{t('receipt.id')}：</span>
            <span className="meta-v" data-testid="receipt-id">{receipt.id}</span>
          </div>
          <div className="meta-item">
            <span className="meta-k">{t('receipt.time')}：</span>
            <span className="meta-v">{new Date(receipt.createdAtMs).toLocaleString(lang === 'ar' ? 'ar-EG' : 'zh-CN', { hour12: false })}</span>
          </div>
          <div className="meta-item">
            <span className="meta-k">{t('receipt.lang')}：</span>
            <span className="meta-v">
              <span className="receipt-lang-tag" data-testid="receipt-lang">{receipt.lang === 'ar' ? t('receipt.langAr') : t('receipt.langZh')}</span>
              <span className="rect-code" style={{ marginInlineStart: 6 }}>
                {receipt.lang.toUpperCase()}
              </span>
            </span>
          </div>
          <div className="meta-item">
            <span className="meta-k">{t('receipt.station')}：</span>
            <span className="meta-v">{receipt.lang === 'ar' ? STATION.ar : STATION.zh}</span>
          </div>
          <div className="meta-item">
            <span className="meta-k">{t('receipt.customer')}：</span>
            <span className="meta-v" data-testid="receipt-customer">{receipt.customerName || '—'}</span>
          </div>
          <div className="meta-item">
            <span className="meta-k">{t('receipt.phone')}：</span>
            <span className="meta-v" data-testid="receipt-phone">{receipt.customerPhone || '—'}</span>
          </div>
        </div>

        {/* 一、两车费用并列 */}
        <section className="r-section">
          <h2>{t('receipt.sectionVehicles')}</h2>
          <table className="r-table" data-testid="receipt-vehicles-table">
            <thead>
              <tr>
                <th>{t('receipt.col.vehicle')}</th>
                <th>{t('customer.card.cabinet')}</th>
                <th className="num">{t('customer.card.deposit')}</th>
                <th className="num">{t('customer.card.fee')}</th>
              </tr>
            </thead>
            <tbody>
              {receipt.vehicles.map((v) => (
                <tr key={v.id} data-testid={`receipt-vehicle-${v.id}`}>
                  <td className="vehicle-cell">
                    <div>{receipt.lang === 'ar' ? v.nameAr : v.name}</div>
                    <div className="muted small rect-code">{v.id} · {v.plate}</div>
                  </td>
                  <td className="rect-code" style={{ fontWeight: 800 }}>{v.cabinetNo}</td>
                  <td className="num" data-testid={`receipt-deposit-${v.id}`} data-amount={v.deposit}>
                    {moneyForLang(v.deposit, receipt.lang)}
                  </td>
                  <td className="num" data-testid={`receipt-fee-${v.id}`} data-amount={v.usageFee}>
                    {moneyForLang(v.usageFee, receipt.lang)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="r-totals">
            <div className="totals-box">
              <div className="totals-row">
                <span>{t('receipt.depositTotal')}</span>
                <span className="rect-code" data-testid="receipt-deposit-total">{moneyForLang(receipt.totals.deposit, receipt.lang)}</span>
              </div>
              <div className="totals-row">
                <span>{t('receipt.usageTotal')}</span>
                <span className="rect-code" data-testid="receipt-usage-total">{moneyForLang(receipt.totals.usage, receipt.lang)}</span>
              </div>
              <div className="totals-row grand">
                <span>{t('receipt.grand')}</span>
                <span className="rect-code" data-testid="receipt-grand-total">{moneyForLang(receipt.totals.grand, receipt.lang)}</span>
              </div>
            </div>
          </div>
        </section>

        {/* 二、交错核对记录 */}
        <section className="r-section">
          <h2>{t('receipt.sectionChecks')}</h2>
          <table className="r-table" data-testid="receipt-checks-table">
            <thead>
              <tr>
                <th className="num" style={{ width: 44 }}>{t('receipt.col.order')}</th>
                <th>{t('receipt.col.vehicle')}</th>
                <th>{t('receipt.col.field')}</th>
                <th className="num" style={{ width: 90 }}>{t('receipt.col.at')}</th>
              </tr>
            </thead>
            <tbody>
              {receipt.checks.map((c) => (
                <tr key={`${c.vehicleId}-${c.field}-${c.order}`} data-testid={`receipt-check-row-${c.order}`}>
                  <td className="num rect-code">{c.order}</td>
                  <td className="rect-code">{c.vehicleId}</td>
                  <td>{fieldName(c.field)}</td>
                  <td className="num rect-code">{c.atMs.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* 三、字体 / 资源 / 布局审计 */}
        <section className="r-section" data-testid="receipt-audit">
          <h2>{t('receipt.sectionAudit')}</h2>
          <p className="small muted" style={{ marginBottom: 8 }}>{t('receipt.audit.liveNote')}</p>

          <div className="audit-grid">
            <div className="audit-card" data-testid="audit-entry-fallback">
              <h4>{t('receipt.audit.entryFallback')}</h4>
              <div className="audit-kv"><span className="k">{t('receipt.audit.total')}</span><span className="v" data-testid="fb-total-bytes">{fb.totalTransferBytes} B（{fmtBytes(fb.totalTransferBytes)}）</span></div>
              <div className="audit-kv"><span className="k">{t('receipt.audit.fontTotal')}</span><span className="v">{fb.fontBytes} B（{fmtBytes(fb.fontBytes)}）</span></div>
              <div className="audit-kv"><span className="k">资源条数</span><span className="v">{fb.resources.length}</span></div>
              <div className="audit-kv"><span className="k">{t('receipt.audit.layoutBefore')}</span><span className="v rect-code">{rectText(fb.ctaBeforeFont)}</span></div>
              <div className="audit-kv"><span className="k">{t('receipt.audit.layoutAfter')}</span><span className="v rect-code">{rectText(fb.ctaAfterFont)}</span></div>
              <div className="audit-kv">
                <span className="k">{t('receipt.audit.shift')}</span>
                <span className={`v ${fb.shift && fb.shift.maxAbs <= 6 ? 'shift-ok' : 'shift-bad'}`} data-testid="fb-shift">
                  {fb.shift ? `(${fb.shift.dx}, ${fb.shift.dy}, ${fb.shift.dw}, ${fb.shift.dh}) / ${fb.shift.maxAbs}px` : '—'}
                </span>
              </div>
            </div>

            <div className="audit-card" data-testid="audit-entry-detail">
              <h4>{t('receipt.audit.entryDetail')}</h4>
              <div className="audit-kv"><span className="k">{t('receipt.audit.total')}</span><span className="v" data-testid="dt-total-bytes">{dt.totalTransferBytes} B（{fmtBytes(dt.totalTransferBytes)}）</span></div>
              <div className="audit-kv"><span className="k">{t('receipt.audit.fontTotal')}</span><span className="v">{dt.fontBytes} B（{fmtBytes(dt.fontBytes)}）</span></div>
              <div className="audit-kv"><span className="k">资源条数</span><span className="v">{dt.resources.length}</span></div>
              <div className="audit-kv"><span className="k">{t('receipt.audit.layoutBefore')}</span><span className="v rect-code">{rectText(dt.ctaBeforeFont)}</span></div>
              <div className="audit-kv"><span className="k">{t('receipt.audit.layoutAfter')}</span><span className="v rect-code">{rectText(dt.ctaAfterFont)}</span></div>
              <div className="audit-kv">
                <span className="k">{t('receipt.audit.shift')}</span>
                <span className={`v ${dt.shift && dt.shift.maxAbs <= 6 ? 'shift-ok' : 'shift-bad'}`} data-testid="dt-shift">
                  {dt.shift ? `(${dt.shift.dx}, ${dt.shift.dy}, ${dt.shift.dw}, ${dt.shift.dh}) / ${dt.shift.maxAbs}px` : '—'}
                </span>
              </div>
            </div>
          </div>

          <table className="r-table" style={{ marginTop: 10 }} data-testid="audit-resource-table">
            <thead>
              <tr>
                <th>{t('receipt.audit.resource')}</th>
                <th>{t('receipt.audit.kind')}</th>
                <th className="num">{t('receipt.audit.transfer')}</th>
                <th className="num">{t('receipt.audit.decoded')}</th>
              </tr>
            </thead>
            <tbody>
              {report.resources.length === 0 && (
                <tr><td colSpan={4} className="muted">{t('receipt.audit.noResources')}</td></tr>
              )}
              {report.resources.map((r) => (
                <tr key={`${r.url}-${r.startTime}`} data-testid={`audit-resource-${r.kind}`}>
                  <td className="rect-code" style={{ wordBreak: 'break-all' }}>{r.file}</td>
                  <td>{r.kind}</td>
                  <td className="num rect-code">{r.transferSize}</td>
                  <td className="num rect-code">{r.decodedBodySize}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <table className="r-table" style={{ marginTop: 10 }} data-testid="audit-landmark-table">
            <thead>
              <tr>
                <th>元素</th>
                <th>{t('receipt.audit.layoutBefore')}</th>
                <th>{t('receipt.audit.layoutAfter')}</th>
              </tr>
            </thead>
            <tbody>
              {report.landmarkRects.map((l) => (
                <tr key={l.id}>
                  <td className="rect-code">{l.id}</td>
                  <td className="rect-code">{rectText(l.before)}</td>
                  <td className="rect-code">{rectText(l.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="audit-kv" style={{ marginTop: 8 }}>
            <span className="k">{t('receipt.audit.printStatus')}</span>
            <span className="v" data-testid="receipt-print-status">
              {report.printCalls > 0 ? t('receipt.audit.printDone', { n: report.printCalls }) : t('receipt.audit.printPending')}
            </span>
          </div>
          <div className="audit-kv">
            <span className="k">首办标记 cta-interactive</span>
            <span className="v rect-code">{report.marks['cta-interactive'] != null ? `${report.marks['cta-interactive']} ms` : '—'}</span>
          </div>
          <div className="audit-kv">
            <span className="k">正式说明标记 formal-readable</span>
            <span className="v rect-code">{report.marks['formal-readable'] != null ? `${report.marks['formal-readable']} ms` : '—'}</span>
          </div>
          <div className="audit-kv">
            <span className="k">细节字体到达 detail-font-ready</span>
            <span className="v rect-code">{report.marks['detail-font-ready'] != null ? `${report.marks['detail-font-ready']} ms` : report.detailFont.status}</span>
          </div>
          {shiftOk !== null && (
            <div style={{ marginTop: 8 }}>
              <span className={`badge ${shiftOk ? 'released' : 'rejected'}`} data-testid="cta-shift-verdict">
                {shiftOk ? `✓ ${t('receipt.audit.pass')}` : `✗ ${t('receipt.audit.fail')}`}（{ctaShift?.maxAbs}px）
              </span>
            </div>
          )}
        </section>

        <p className="small muted" style={{ textAlign: 'center', marginTop: 4 }}>{t('receipt.handoverHint')}</p>

        <div className="r-sign">
          <div className="sign-line">{t('nav.customer')} / {receipt.customerName || '—'}</div>
          <div className="sign-line">{t('nav.staff')}：__________</div>
          <div className="sign-line">{t('nav.dispatcher')}：__________</div>
        </div>
        <div className="receipt-foot-note">
          {t('common.demoNote')} · {receipt.id} · {new Date(receipt.createdAtMs).toISOString()}
        </div>
      </article>
    </div>
  );
}
