import { useEffect, useState } from 'react';
import { useLang } from '../../state/store';
import { translateShift, type ShiftKey } from '../shiftStrings';
import { api, formatDateTime, navigate } from '../api';
import RichDoc from '../components/RichDoc';
import { ShiftApiError, type PrintSlip } from '../types';

type LoadState =
  | { phase: 'loading' }
  | { phase: 'denied'; message: string }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; slip: PrintSlip };

export default function PrintSlipPage({ slipId, cap }: { slipId: string; cap: string | null }) {
  const { lang } = useLang();
  const t = (k: ShiftKey, vars?: Record<string, string | number>) => translateShift(lang, k, vars);
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  const [printCount, setPrintCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .getSlip(slipId, cap)
      .then((r) => {
        if (!cancelled) setState({ phase: 'ready', slip: r.slip });
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ShiftApiError && (e.status === 403 || e.status === 401)) {
          setState({ phase: 'denied', message: e.message });
        } else if (e instanceof ShiftApiError && e.status === 404) {
          setState({ phase: 'denied', message: e.message });
        } else {
          setState({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slipId, cap]);

  const handlePrint = () => {
    window.print();
    setPrintCount((n) => n + 1);
    api.markSlipPrinted(slipId, cap || undefined).catch(() => {
      /* 计数失败不影响打印 */
    });
  };

  if (state.phase === 'loading') {
    return (
      <main className="shift-standalone-page" data-testid="shift-print-page">
        <div className="card shift-standalone-message" data-testid="shift-print-loading">{t('print.loading')}</div>
      </main>
    );
  }

  if (state.phase === 'denied') {
    return (
      <main className="shift-standalone-page" data-testid="shift-print-page">
        <div className="card shift-denied" data-testid="shift-print-denied" role="alert">
          <div className="shift-denied-icon" aria-hidden="true">🔒</div>
          <h1>{t('print.denied')}</h1>
          <p>{t('print.deniedBody')}</p>
          <p className="small muted">{state.message}</p>
          <button type="button" className="btn btn-primary" data-testid="shift-print-denied-back" onClick={() => navigate('/shift')}>
            {t('shift.backMain')}
          </button>
        </div>
      </main>
    );
  }

  if (state.phase === 'error') {
    return (
      <main className="shift-standalone-page" data-testid="shift-print-page">
        <div className="card shift-denied" data-testid="shift-print-error" role="alert">
          <h1>{t('instruction.loadError')}</h1>
          <p>{state.message}</p>
          <button type="button" className="btn btn-outline" onClick={() => window.location.reload()}>{t('common.retry')}</button>
        </div>
      </main>
    );
  }

  const slip = state.slip;
  const pc = printCount || slip.printCount;

  return (
    <main className="shift-standalone-page" data-testid="shift-print-page">
      <div className="shift-standalone-bar no-print shift-no-print">
        <button type="button" className="btn btn-ghost" data-testid="shift-print-back" onClick={() => window.history.back()}>
          ← {t('print.back')}
        </button>
        <button type="button" className="btn btn-primary btn-lg" data-testid="shift-print-button" onClick={handlePrint}>
          🖨️ {t('print.print')}
        </button>
        <span className="small muted" data-testid="shift-slip-print-status">
          {pc > 0 ? t('print.printed', { n: pc }) : ''}
        </span>
      </div>

      <article
        className="shift-print-sheet print-sheet"
        id="shift-print-sheet"
        data-testid="shift-print-sheet"
        data-slip-id={slip.id}
        data-version-id={slip.versionId}
        data-hash={slip.contentHash}
        data-driver-id={slip.driverId}
        data-slot-id={slip.slotId}
      >
        <header className="sps-head">
          <div className="sps-station">{lang === 'ar' ? slip.stationAr : slip.stationZh}</div>
          <h1 data-testid="shift-slip-title">{t('print.title')}</h1>
          <div className="sps-sub">{t('print.subtitle')}</div>
        </header>

        <div className="sps-scope" data-testid="shift-slip-scope">
          🔒 {t('print.scope', { slot: `${slip.slotCode} ${slip.slotTitleZh}`, name: slip.driverName, badge: slip.driverBadge })}
        </div>

        <div className="sps-meta-grid">
          <div className="sps-meta-item">
            <span className="k">{t('print.id')}</span>
            <span className="v rect-code" data-testid="shift-slip-id">{slip.id}</span>
          </div>
          <div className="sps-meta-item">
            <span className="k">{t('slot.code')}</span>
            <span className="v rect-code" data-testid="shift-slip-slot">{slip.slotCode} · {slip.slotTitleZh}</span>
          </div>
          <div className="sps-meta-item">
            <span className="k">{t('slot.time')}</span>
            <span className="v rect-code" data-testid="shift-slip-time">
              {formatDateTime(slip.slotStartMs, lang)} ~ {formatDateTime(slip.slotEndMs, lang)}
            </span>
          </div>
          <div className="sps-meta-item">
            <span className="k">{t('slot.driver')}</span>
            <span className="v" data-testid="shift-slip-driver" data-name={slip.driverName} data-badge={slip.driverBadge}>
              {slip.driverName} <span className="rect-code">[{slip.driverBadge}]</span> · {slip.driverPhoneMask}
            </span>
          </div>
          <div className="sps-meta-item">
            <span className="k">车辆 / 柜号</span>
            <span className="v rect-code">{slip.vehiclePlate} · {slip.vehicleId} · {slip.vehicleCabinet} / {slip.vehicleKeyTag}</span>
          </div>
          <div className="sps-meta-item">
            <span className="k">{t('print.issuedAt')}</span>
            <span className="v rect-code" data-testid="shift-slip-issued">{formatDateTime(slip.issuedAtMs, lang)}</span>
          </div>
          <div className="sps-meta-item">
            <span className="k">{t('print.version')}</span>
            <span className="v rect-code" data-testid="shift-slip-version">{slip.versionId}（{slip.versionTitle}）</span>
          </div>
          <div className="sps-meta-item sps-hash-item">
            <span className="k">{t('print.hash')}</span>
            <span className="v rect-code" data-testid="shift-slip-hash">{slip.contentHash}</span>
          </div>
        </div>

        <section className="sps-body" data-testid="shift-slip-body">
          <RichDoc html={slip.snapshotHtml} />
        </section>

        <p className="sps-evidence" data-testid="shift-slip-evidence">📌 {t('print.evidenceNote')}</p>

        <div className="sps-sign">
          <div className="sign-line">{t('print.signCurrent')}：{slip.driverName}（{slip.driverBadge}）__________</div>
          <div className="sign-line">{t('print.signNext')}：__________</div>
          <div className="sign-line">{t('print.signDesk')}：{slip.issuedBy} __________</div>
        </div>
        <div className="sps-foot">
          {t('common.demoNote')} · {slip.id} · {slip.contentHash.slice(0, 16)}
        </div>
      </article>
    </main>
  );
}
