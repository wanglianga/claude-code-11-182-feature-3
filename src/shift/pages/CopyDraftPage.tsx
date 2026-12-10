import { useEffect, useState } from 'react';
import { useLang } from '../../state/store';
import { translateShift, type ShiftKey } from '../shiftStrings';
import { api, formatDateTime, navigate } from '../api';
import RichDoc from '../components/RichDoc';
import { ShiftApiError, type CopyDraft } from '../types';

type LoadState =
  | { phase: 'loading' }
  | { phase: 'denied'; message: string }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; copy: CopyDraft };

export default function CopyDraftPage({ copyId, cap }: { copyId: string; cap: string | null }) {
  const { lang } = useLang();
  const t = (k: ShiftKey, vars?: Record<string, string | number>) => translateShift(lang, k, vars);
  const [state, setState] = useState<LoadState>({ phase: 'loading' });

  useEffect(() => {
    let cancelled = false;
    api
      .getCopy(copyId, cap)
      .then((r) => {
        if (!cancelled) setState({ phase: 'ready', copy: r.copy });
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ShiftApiError && (e.status === 403 || e.status === 401 || e.status === 404)) {
          setState({ phase: 'denied', message: e.message });
        } else {
          setState({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [copyId, cap]);

  if (state.phase === 'loading') {
    return (
      <main className="shift-standalone-page" data-testid="shift-copy-page">
        <div className="card shift-standalone-message" data-testid="shift-copy-loading">{t('common.loading')}</div>
      </main>
    );
  }

  if (state.phase === 'denied') {
    return (
      <main className="shift-standalone-page" data-testid="shift-copy-page">
        <div className="card shift-denied" data-testid="shift-copy-denied" role="alert">
          <div className="shift-denied-icon" aria-hidden="true">🔒</div>
          <h1>{t('copy.denied')}</h1>
          <p>{t('copy.deniedBody')}</p>
          <p className="small muted">{state.message}</p>
          <button type="button" className="btn btn-primary" data-testid="shift-copy-denied-back" onClick={() => navigate('/shift')}>
            {t('shift.backMain')}
          </button>
        </div>
      </main>
    );
  }

  if (state.phase === 'error') {
    return (
      <main className="shift-standalone-page" data-testid="shift-copy-page">
        <div className="card shift-denied" data-testid="shift-copy-error" role="alert">
          <h1>{t('instruction.loadError')}</h1>
          <p>{state.message}</p>
        </div>
      </main>
    );
  }

  const copy = state.copy;
  return (
    <main className="shift-standalone-page" data-testid="shift-copy-page">
      <div className="shift-standalone-bar no-print shift-no-print">
        <button type="button" className="btn btn-ghost" data-testid="shift-copy-back" onClick={() => navigate('/shift/driver')}>
          ← {t('copy.back')}
        </button>
      </div>

      <article className="shift-copy-sheet" data-testid="shift-copy-draft" data-copy-id={copy.id} data-version-id={copy.versionId}>
        <header className="scs-head">
          <h1 data-testid="shift-copy-title">{t('copy.title')}</h1>
          <div className="notice-banner" data-testid="shift-copy-banner">📄 {t('copy.banner')}</div>
          <div className="scs-meta small muted rect-code" data-testid="shift-copy-meta">
            {t('copy.meta', { id: copy.id, version: copy.versionId, time: formatDateTime(copy.createdAtMs, lang) })}
          </div>
        </header>
        <section className="scs-body" data-testid="shift-copy-body">
          <RichDoc html={copy.html} />
        </section>
        <div className="sps-foot">{t('common.demoNote')} · {copy.id}</div>
      </article>
    </main>
  );
}
