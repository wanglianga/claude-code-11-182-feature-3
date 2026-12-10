import type { EntryProfile, FontAuditReport, RectSnapshot, ResourceRow, ShiftDelta } from '../types';

/**
 * 字体与布局审计单例：
 * - 通过 ResourceTiming 采集真实传输字节（同源，transferSize 可用）；
 * - 采样确认入口与关键布局元素的 getBoundingClientRect；
 * - 记录字体阶段时间点，生成两种入口的资源量与到达前后布局；
 * - 暴露 window.__STATION_AUDIT__ 供自动化验证读取，并支持订阅驱动回执实时刷新。
 */

type Listener = () => void;

interface AuditWindow extends Window {
  __STATION_AUDIT__?: FontAuditImpl;
  __LAST_RECEIPT__?: unknown;
  __printCalls?: number;
}

const CTA_SELECTOR = '[data-testid="confirm-entry"]';
const LANDMARK_IDS = ['formal-instructions', 'vehicle-comparison', 'font-strategy', 'confirm-bar'];

function nowMs(): number {
  return performance.now();
}

function classify(url: string, initiatorType: string): ResourceRow['kind'] {
  const u = url.split('?')[0].toLowerCase();
  if (u.endsWith('.woff2') || u.endsWith('.woff') || u.endsWith('.ttf') || u.endsWith('.otf')) return 'font';
  if (u.endsWith('.js') || u.endsWith('.mjs')) return 'script';
  if (u.endsWith('.css')) return 'stylesheet';
  if (u.endsWith('.png') || u.endsWith('.jpg') || u.endsWith('.jpeg') || u.endsWith('.svg') || u.endsWith('.webp') || u.endsWith('.ico')) return 'image';
  if (initiatorType === 'navigation' || u.endsWith('/') || u.endsWith('.html')) return 'document';
  return 'other';
}

function rectOf(el: Element | null, tMs = nowMs()): RectSnapshot | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    tMs: Math.round(tMs * 100) / 100,
    x: Math.round(r.x * 100) / 100,
    y: Math.round(r.y * 100) / 100,
    width: Math.round(r.width * 100) / 100,
    height: Math.round(r.height * 100) / 100,
  };
}

export function shiftBetween(before: RectSnapshot | null, after: RectSnapshot | null): ShiftDelta | null {
  if (!before || !after) return null;
  const dx = Math.round((after.x - before.x) * 100) / 100;
  const dy = Math.round((after.y - before.y) * 100) / 100;
  const dw = Math.round((after.width - before.width) * 100) / 100;
  const dh = Math.round((after.height - before.height) * 100) / 100;
  return { dx, dy, dw, dh, maxAbs: Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dw), Math.abs(dh)) };
}

class FontAuditImpl {
  lang: 'zh' | 'ar' = 'zh';
  marks: Record<string, number> = {};
  resources: ResourceRow[] = [];
  ctaHistory: RectSnapshot[] = [];
  fallbackFont = { status: 'idle' as string, requestedAtMs: null as number | null, readyAtMs: null as number | null, files: ['/fonts/arabic-fallback-400.woff2', '/fonts/arabic-fallback-700.woff2'] };
  detailFont = {
    status: 'idle' as 'idle' | 'waiting' | 'loading' | 'ready' | 'timeout' | 'skipped-zh',
    requestedAtMs: null as number | null,
    loadedAtMs: null as number | null,
    delayMs: 1200,
    files: ['/fonts/arabic-detail-400.woff2', '/fonts/arabic-detail-700.woff2'],
  };
  printCalls = 0;
  private listeners = new Set<Listener>();
  private observer: PerformanceObserver | null = null;
  private rafId: number | null = null;
  private sampleUntil = 0;
  private ctaBaseline: RectSnapshot | null = null;
  private ctaBeforeDetail: RectSnapshot | null = null;
  private ctaAfterDetail: RectSnapshot | null = null;
  private landmarkBefore = new Map<string, RectSnapshot>();
  private landmarkAfter = new Map<string, RectSnapshot>();
  private detailReadyFired = false;

  constructor() {
    if (typeof window !== 'undefined') {
      (window as AuditWindow).__STATION_AUDIT__ = this;
      this.installPrintHook();
      this.startResourceObserver();
      this.collectBufferedResources();
    }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  mark(name: string): void {
    if (this.marks[name] == null) {
      this.marks[name] = Math.round(performance.now() * 100) / 100;
      this.emit();
    }
  }

  setLang(lang: 'zh' | 'ar'): void {
    this.lang = lang;
    if (lang === 'zh') {
      this.detailFont.status = 'skipped-zh';
      this.fallbackFont.status = 'skipped-zh';
    }
    this.emit();
  }

  private installPrintHook(): void {
    const w = window as AuditWindow;
    w.__printCalls = 0;
    const original = window.print.bind(window);
    window.print = () => {
      this.printCalls += 1;
      w.__printCalls = this.printCalls;
      this.mark(`print-${this.printCalls}`);
      this.emit();
      // 自动化验证环境注入了自己的桩；真实浏览器中调用原生打印。
      if ((window as unknown as { __STATION_PRINT_STUB__?: boolean }).__STATION_PRINT_STUB__) return;
      try {
        original();
      } catch {
        /* 无头环境可能无打印对话框，忽略 */
      }
    };
  }

  private startResourceObserver(): void {
    try {
      this.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) this.ingest(entry as PerformanceResourceTiming);
        this.emit();
      });
      this.observer.observe({ entryTypes: ['resource'] });
    } catch {
      /* 老浏览器无 PerformanceObserver 时退回缓冲读取 */
    }
  }

  private collectBufferedResources(): void {
    for (const entry of performance.getEntriesByType('resource')) {
      this.ingest(entry as PerformanceResourceTiming);
    }
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav) {
      this.ingestNavigation(nav);
    }
  }

  private ingestNavigation(nav: PerformanceNavigationTiming): void {
    if (this.resources.some((r) => r.kind === 'document')) return;
    this.resources.push({
      url: location.href,
      file: location.pathname || '/',
      kind: 'document',
      initiatorType: 'navigation',
      startTime: 0,
      duration: Math.round(nav.duration * 100) / 100,
      transferSize: nav.transferSize || 0,
      encodedBodySize: nav.encodedBodySize || 0,
      decodedBodySize: nav.decodedBodySize || 0,
    });
  }

  private ingest(e: PerformanceResourceTiming): void {
    if (this.resources.some((r) => r.url === e.name && r.startTime === Math.round(e.startTime * 100) / 100)) return;
    const row: ResourceRow = {
      url: e.name,
      file: e.name.split('/').pop()?.split('?')[0] || e.name,
      kind: classify(e.name, e.initiatorType),
      initiatorType: e.initiatorType,
      startTime: Math.round(e.startTime * 100) / 100,
      duration: Math.round(e.duration * 100) / 100,
      transferSize: e.transferSize || 0,
      encodedBodySize: e.encodedBodySize || 0,
      decodedBodySize: e.decodedBodySize || 0,
    };
    this.resources.push(row);
    if (row.kind === 'font') {
      if (row.file.startsWith('arabic-fallback') && this.fallbackFont.readyAtMs == null) {
        this.fallbackFont.readyAtMs = row.startTime + row.duration;
        this.fallbackFont.status = 'ready';
      }
      if (row.file.startsWith('arabic-detail') && this.detailFont.loadedAtMs == null) {
        this.detailFont.loadedAtMs = row.startTime + row.duration;
      }
    }
  }

  /** 开始一段时间的 rAF 矩形采样，覆盖字体切换窗口。 */
  startSampling(durationMs = 9000): void {
    this.sampleUntil = nowMs() + durationMs;
    const tick = () => {
      this.sampleCta();
      if (nowMs() < this.sampleUntil) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
        this.sampleCta();
      }
    };
    if (this.rafId == null) this.rafId = requestAnimationFrame(tick);
  }

  private sampleCta(): void {
    const el = document.querySelector(CTA_SELECTOR);
    const snap = rectOf(el);
    if (!snap) return;
    const last = this.ctaHistory[this.ctaHistory.length - 1];
    if (!last || Math.abs(last.x - snap.x) > 0.01 || Math.abs(last.y - snap.y) > 0.01 || Math.abs(last.width - snap.width) > 0.01 || Math.abs(last.height - snap.height) > 0.01) {
      this.ctaHistory.push(snap);
      if (this.ctaHistory.length > 240) this.ctaHistory.shift();
    }
    if (!this.ctaBaseline) this.ctaBaseline = snap;
    if (this.detailFont.status !== 'ready' && !this.ctaBeforeDetail) {
      this.ctaBeforeDetail = snap;
    }
    if (this.detailReadyFired) {
      this.ctaAfterDetail = snap;
    }
  }

  captureLandmarks(phase: 'before' | 'after'): void {
    for (const id of LANDMARK_IDS) {
      const el = document.querySelector(`[data-testid="${id}"]`);
      const snap = rectOf(el);
      if (!snap) continue;
      if (phase === 'before') this.landmarkBefore.set(id, snap);
      else this.landmarkAfter.set(id, snap);
    }
    this.emit();
  }

  setFallbackPhase(status: 'loading' | 'ready'): void {
    this.fallbackFont.status = status;
    if (status === 'loading' && this.fallbackFont.requestedAtMs == null) this.fallbackFont.requestedAtMs = nowMs();
    if (status === 'ready' && this.fallbackFont.readyAtMs == null) this.fallbackFont.readyAtMs = nowMs();
    this.emit();
  }

  setDetailPhase(status: FontAuditImpl['detailFont']['status']): void {
    this.detailFont.status = status;
    if (status === 'waiting' && this.detailFont.requestedAtMs == null) this.detailFont.requestedAtMs = nowMs();
    if (status === 'loading' && this.detailFont.requestedAtMs == null) this.detailFont.requestedAtMs = nowMs();
    if (status === 'ready') {
      this.detailFont.loadedAtMs = this.detailFont.loadedAtMs ?? nowMs();
      this.detailReadyFired = true;
      // 两帧后记录字体切换后的稳定布局
      requestAnimationFrame(() => requestAnimationFrame(() => {
        this.sampleCta();
        this.captureLandmarks('after');
        this.emit();
      }));
    }
    this.emit();
  }

  ctaNow(): RectSnapshot | null {
    return rectOf(document.querySelector(CTA_SELECTOR));
  }

  private resourcesUpTo(tMs: number, opts: { excludeDetailFont?: boolean } = {}): ResourceRow[] {
    return this.resources
      .filter((r) => r.startTime <= tMs + 5)
      .filter((r) => !(opts.excludeDetailFont && r.kind === 'font' && r.file.startsWith('arabic-detail')))
      .slice()
      .sort((a, b) => a.startTime - b.startTime);
  }

  private profile(mode: 'fallback' | 'detail', confirmAt: number | null): EntryProfile {
    const confirmT = confirmAt ?? this.marks['confirm-click'] ?? nowMs();
    const isDetail = mode === 'detail';
    const resources = this.resourcesUpTo(confirmT + (isDetail ? 5000 : 5), { excludeDetailFont: !isDetail });
    // 入口一（备用即办）即使确认时细节字体尚未完成，也把“已实际传输”的字体计入可见资源；
    // 入口二（等待细节）则要求细节字体文件已在资源表中。
    const fontRows = this.resources.filter((r) => r.kind === 'font');
    const detailBytes = fontRows.filter((r) => r.file.startsWith('arabic-detail')).reduce((s, r) => s + r.transferSize, 0);
    const fallbackBytes = fontRows.filter((r) => r.file.startsWith('arabic-fallback')).reduce((s, r) => s + r.transferSize, 0);
    const total = resources.reduce((s, r) => s + r.transferSize, 0);
    const ctaBaseline = this.ctaBaseline;
    const ctaBefore = this.ctaBeforeDetail ?? ctaBaseline;
    const ctaAfter = this.ctaAfterDetail ?? (this.detailReadyFired ? this.ctaNow() : null);
    return {
      mode,
      labelKey: mode === 'fallback' ? 'receipt.audit.entryFallback' : 'receipt.audit.entryDetail',
      actionableAtMs: this.marks['cta-interactive'] ?? null,
      confirmClickedAtMs: this.marks['confirm-click'] ?? null,
      resources: isDetail
        ? this.resources.slice().sort((a, b) => a.startTime - b.startTime)
        : resources,
      totalTransferBytes: isDetail ? this.resources.reduce((s, r) => s + r.transferSize, 0) : total,
      fontBytes: isDetail ? fontRows.reduce((s, r) => s + r.transferSize, 0) : fallbackBytes,
      ctaBaseline,
      ctaBeforeFont: ctaBefore,
      ctaAfterFont: ctaAfter,
      shift: shiftBetween(ctaBefore, ctaAfter),
    };
  }

  /** 生成完整审计报告（回执与验证脚本共用）。 */
  getReport(confirmAtMs: number | null = null): FontAuditReport {
    return {
      lang: this.lang,
      marks: { ...this.marks },
      resources: this.resources.slice().sort((a, b) => a.startTime - b.startTime),
      ctaHistory: this.ctaHistory.slice(),
      fallbackFont: { ...this.fallbackFont, files: [...this.fallbackFont.files] },
      detailFont: { ...this.detailFont, files: [...this.detailFont.files] },
      entries: {
        fallback: this.profile('fallback', confirmAtMs),
        detail: this.profile('detail', confirmAtMs),
      },
      landmarkRects: LANDMARK_IDS.map((id) => ({
        id,
        before: this.landmarkBefore.get(id) ?? null,
        after: this.landmarkAfter.get(id) ?? null,
      })),
      printCalls: this.printCalls,
      generatedAtMs: Math.round(nowMs() * 100) / 100,
    };
  }
}

export const audit = new FontAuditImpl();

/** 在浏览器控制台/验证脚本中可直接读取。 */
export function exposeLastReceipt(receipt: unknown): void {
  (window as AuditWindow).__LAST_RECEIPT__ = receipt;
}
