import { audit } from './audit';

/**
 * 阿拉伯字体加载策略：
 * - 备用字体 StationFallbackArabic（Noto Sans Arabic 阿拉伯文子集，覆盖完整阿拉伯区块）
 *   在阿语会话首帧后立即通过 CSS @font-face + FontLoading API 加载，保证无豆腐块；
 * - 细节字体 StationDetailArabic（Noto Kufi Arabic，文件保留完整 arabic unicode-range，
 *   含当前页未使用字符）按设计延迟 DETAIL_DELAY_MS 调度，模拟“晚到的细节字体”；
 * - 中文会话绝不调用本模块，CSS 中阿语 @font-face 带 unicode-range，中文/拉丁字符不触发请求。
 */

export const DETAIL_FONT_DELAY_MS = 2200;
export const FALLBACK_FAMILY = 'StationFallbackArabic';
export const DETAIL_FAMILY = 'StationDetailArabic';

let detailStarted = false;
let detailPromise: Promise<void> | null = null;
let fallbackStarted = false;

export async function ensureFallbackArabic(): Promise<void> {
  if (fallbackStarted) return;
  fallbackStarted = true;
  audit.setLang('ar');
  audit.setFallbackPhase('loading');
  try {
    await Promise.all([
      document.fonts.load('400 16px "StationFallbackArabic"', 'مراجعة بيانات المركبة والتأمين'),
      document.fonts.load('700 16px "StationFallbackArabic"', 'تأكيد وطباعة الإيصال'),
    ]);
    await document.fonts.ready;
    audit.setFallbackPhase('ready');
    audit.mark('fallback-font-ready');
  } catch {
    // 系统字体栈（Tahoma / Noto Sans Arabic / Unifont）仍保证字形完整
    audit.setFallbackPhase('ready');
  }
}

export function scheduleDetailFont(): void {
  if (detailStarted) return;
  detailStarted = true;
  audit.detailFont.delayMs = DETAIL_FONT_DELAY_MS;
  audit.setDetailPhase('waiting');
  window.setTimeout(() => {
    void loadDetailFont().catch(() => undefined);
  }, DETAIL_FONT_DELAY_MS);
}

export function loadDetailFont(): Promise<void> {
  if (detailPromise) return detailPromise;
  audit.setDetailPhase('loading');
  detailPromise = (async () => {
    const faces = [
      new FontFace(DETAIL_FAMILY, 'url(/fonts/arabic-detail-400.woff2) format("woff2")', {
        weight: '400',
        style: 'normal',
        display: 'swap',
      }),
      new FontFace(DETAIL_FAMILY, 'url(/fonts/arabic-detail-700.woff2) format("woff2")', {
        weight: '700',
        style: 'normal',
        display: 'swap',
      }),
    ];
    await Promise.all(faces.map((f) => f.load()));
    faces.forEach((f) => document.fonts.add(f));
    await Promise.all([
      document.fonts.load('400 16px "StationDetailArabic"', 'مراجعة بيانات المركبتين'),
      document.fonts.load('700 16px "StationDetailArabic"', 'تأكيد وطباعة الإيصال'),
    ]);
    await document.fonts.ready;
    audit.setDetailPhase('ready');
    audit.mark('detail-font-ready');
  })();
  detailPromise.catch(() => {
    audit.setDetailPhase('timeout');
  });
  return detailPromise;
}

/** 入口二（等待细节字体）在点击确认时调用；带超时兜底，绝不阻塞业务过久。 */
export async function ensureDetailFontReady(timeoutMs = 12000): Promise<void> {
  scheduleDetailFont();
  if (audit.detailFont.status === 'ready') return;
  await Promise.race([
    loadDetailFont().catch(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

/** 阿语顾客页挂载时调用；中文页调用 markChineseSession 即可。 */
export function initArabicSession(): void {
  void ensureFallbackArabic();
  scheduleDetailFont();
}

export function initChineseSession(): void {
  audit.setLang('zh');
  audit.detailFont.status = 'skipped-zh';
  audit.fallbackFont.status = 'skipped-zh';
}
