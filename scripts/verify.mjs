#!/usr/bin/env node
/**
 * 冷启动性能 + 中阿双语 + 全链路 + 字体布局审计验证。
 *
 * 复现题目条件：390×844 Chromium、3 Mbps（375000 B/s）、120ms 往返延迟、
 * 每场景全新上下文 + 禁用缓存（冷开）。
 *
 * 运行：npm run verify（会先 npm run build）；或先构建后 node scripts/verify.mjs。
 * 可选：BASE_URL=http://127.0.0.1:8080 复用已启动的服务器（如 docker compose）。
 * 产物：reports/verification-report.json|md、reports/receipt-*.json|pdf、截图。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_DIR = path.join(ROOT, 'reports');
mkdirSync(REPORT_DIR, { recursive: true });

const VIEWPORT = { width: 390, height: 844 };
const THROTTLE = { downloadThroughput: 3_000_000 / 8, uploadThroughput: 3_000_000 / 8, latency: 120 };
const LIMITS = { actionableMs: 1200, readableMs: 2500, shiftPx: 6 };
const SEQ = [
  ['VH-101', 'vehicle'],
  ['VH-202', 'cabinet'],
  ['VH-101', 'deposit'],
  ['VH-202', 'fee'],
  ['VH-101', 'cabinet'],
  ['VH-202', 'vehicle'],
  ['VH-101', 'fee'],
  ['VH-202', 'deposit'],
];
const EXPECTED_AMOUNTS = {
  'VH-101': { deposit: 500, usageFee: 48, cabinetNo: 'L-07-12' },
  'VH-202': { deposit: 800, usageFee: 64, cabinetNo: 'L-12-08' },
};

const checks = [];
const artifacts = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: !!pass, detail: String(detail) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function artifact(file) {
  const p = path.join(REPORT_DIR, file);
  artifacts.push({ file, exists: existsSync(p), bytes: existsSync(p) ? statSync(p).size : 0 });
}

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    /* fall through to global */
  }
  const globalPw = '/opt/node-22/lib/node_modules/playwright/index.mjs';
  if (existsSync(globalPw)) return import(globalPw);
  throw new Error('找不到 playwright：请在项目内 npm i -D playwright，或使用预装全局 playwright@1.65.1');
}

function findChromiumExecutable() {
  if (process.env.CHROMIUM_EXECUTABLE && existsSync(process.env.CHROMIUM_EXECUTABLE)) return process.env.CHROMIUM_EXECUTABLE;
  const home = process.env.HOME || '/home/node';
  const base = path.join(home, '.cache', 'ms-playwright');
  if (existsSync(base)) {
    const shells = readdirSync(base)
      .filter((d) => d.startsWith('chromium_headless_shell-'))
      .sort()
      .reverse();
    for (const d of shells) {
      for (const rel of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']) {
        const p = path.join(base, d, rel);
        if (existsSync(p)) return p;
      }
    }
    const chromes = readdirSync(base)
      .filter((d) => d.startsWith('chromium-') && !d.includes('headless'))
      .sort()
      .reverse();
    for (const d of chromes) {
      const p = path.join(base, d, 'chrome-linux64', 'chrome');
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const port = Number(process.env.VERIFY_PORT || 8099);
    const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
    child.stderr.on('data', (d) => process.stderr.write(`[server-err] ${d}`));
    const deadline = Date.now() + 20000;
    const tick = async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/health`);
        if (r.ok) return resolve({ child, base: `http://127.0.0.1:${port}` });
      } catch {
        /* not up yet */
      }
      if (Date.now() > deadline) return reject(new Error('server did not start'));
      setTimeout(tick, 200);
    };
    tick();
  });
}

async function newScenarioContext(browser, { throttle = true } = {}) {
  // 题目条件为 390×844 CSS 视口的 Chromium；使用标准 viewport 模拟。
  // 注意：本机 chrome-headless-shell 1255 在 deviceScaleFactor:2 + isMobile 组合下
  // 会出现设备指标漂移（innerWidth 变为 602）导致点击坐标错位，故不启用 dsf/移动模拟。
  const context = await browser.newContext({
    viewport: VIEWPORT,
    locale: 'zh-CN',
  });
  await context.addInitScript(() => {
    window.__printCalls = 0;
    window.print = function () {
      window.__printCalls += 1;
      window.dispatchEvent(new Event('station:print'));
    };
    window.__STATION_PRINT_STUB__ = true;
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (throttle) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      downloadThroughput: THROTTLE.downloadThroughput,
      uploadThroughput: THROTTLE.uploadThroughput,
      latency: THROTTLE.latency,
    });
  }
  const requests = [];
  const pageErrors = [];
  page.on('request', (req) => {
    const u = req.url();
    requests.push({ url: u, type: req.resourceType(), method: req.method() });
  });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return { context, page, cdp, requests, pageErrors };
}

const ctaRect = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="confirm-entry"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x * 100) / 100, y: Math.round(r.y * 100) / 100, width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 };
  });

/** 回执在固定覆盖层内滚动：分别截取顶部与字体/资源审计区的干净视口图。 */
async function captureReceiptViews(page, label) {
  await page.evaluate(() => {
    const o = document.querySelector('.receipt-overlay');
    if (o) o.scrollTop = 0;
  });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-receipt-top.png`) });
  artifact(`${label}-receipt-top.png`);
  await page.evaluate(() => {
    document.querySelector('[data-testid="receipt-audit"]')?.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-receipt-audit.png`) });
  artifact(`${label}-receipt-audit.png`);
}

const getAudit = (page) => page.evaluate(() => window.__STATION_AUDIT__?.getReport() ?? null);
const getLastReceipt = (page) =>
  page.evaluate(() => {
    const r = window.__LAST_RECEIPT__;
    if (!r) return null;
    return { ...r, fontAudit: window.__STATION_AUDIT__ ? window.__STATION_AUDIT__.getReport() : r.fontAudit };
  });
const printCalls = (page) => page.evaluate(() => window.__STATION_AUDIT__?.printCalls ?? window.__printCalls ?? 0);

/** 先把目标滚动到视口中央（避开 sticky 顶栏），再点击，降低移动端命中抖动。 */
async function clickCentered(page, selector) {
  await page
    .evaluate((s) => {
      const el = document.querySelector(s);
      if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
    }, selector)
    .catch(() => {});
  await page.waitForTimeout(120);
  await page.click(selector, { timeout: 15000 });
}

async function interleavedChecks(page) {
  for (let i = 0; i < SEQ.length; i += 1) {
    const [vid, field] = SEQ[i];
    await page.click(`[data-testid="check-${vid}-${field}"]`);
    await page.waitForTimeout(45);
  }
}

async function savePdfOrShot(page, cdp, baseName) {
  const pdfPath = path.join(REPORT_DIR, `${baseName}.pdf`);
  try {
    await page.emulateMedia({ media: 'print' });
    await page.pdf({
      path: pdfPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' },
    });
    await page.emulateMedia({ media: 'screen' });
    artifact(`${baseName}.pdf`);
    return 'pdf';
  } catch (e) {
    try {
      const { data } = await cdp.send('Page.printToPDF', {
        printBackground: true,
        paperWidth: 8.27,
        paperHeight: 11.69,
        marginTop: 0.4,
        marginBottom: 0.4,
        marginLeft: 0.4,
        marginRight: 0.4,
      });
      writeFileSync(pdfPath, Buffer.from(data, 'base64'));
      await page.emulateMedia({ media: 'screen' });
      artifact(`${baseName}.pdf`);
      return 'cdp-pdf';
    } catch (e2) {
      await page.screenshot({ path: path.join(REPORT_DIR, `${baseName}.png`), fullPage: true });
      artifact(`${baseName}.png`);
      return `screenshot-fallback: ${String(e2.message).slice(0, 120)}`;
    }
  }
}

async function walkStaffAndDispatch(page, receiptId, label) {
  // 回执以覆盖层呈现；先关闭覆盖层回到核对页，顶栏站员入口才可点击
  const backBtn = page.locator('[data-testid="receipt-back"]');
  if (await backBtn.count()) {
    await backBtn.first().click({ timeout: 8000 }).catch(() => {});
    await page.waitForSelector('[data-testid="confirm-entry"]', { timeout: 8000 });
    await page.waitForTimeout(200);
  }
  // 站员登录 -> 交接 -> 提交
  await page.click('[data-testid="open-staff-login"]');
  await page.waitForSelector('[data-testid="login-page"]', { timeout: 8000 });
  await page.click('[data-testid="quick-login-staff"]');
  await page.waitForSelector('[data-testid="staff-title"]', { timeout: 8000 });
  await page.waitForSelector(`[data-testid="staff-queue-item"][data-id="${receiptId}"]`, { timeout: 8000 });
  for (const vid of Object.keys(EXPECTED_AMOUNTS)) {
    await clickCentered(page, `[data-testid="keyhand-${vid}"]`);
    await clickCentered(page, `[data-testid="allok-${vid}"]`);
  }
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-staff.png`) });
  artifact(`${label}-staff.png`);
  await clickCentered(page, '[data-testid="submit-handover"]');
  await page.waitForSelector('[data-testid="staff-submitted"]', { timeout: 8000 });
  const afterHandover = await page.evaluate((id) => {
    const all = JSON.parse(localStorage.getItem('car-station-state-v1') || '[]');
    return all.find((r) => r.id === id)?.status;
  }, receiptId);
  check(`${label} 站员交钥匙与车况后状态=handed_over`, afterHandover === 'handed_over', `status=${afterHandover}`);

  // 调度员登录 -> 放行
  await clickCentered(page, '[data-testid="logout"]');
  await page.waitForSelector('[data-testid="login-page"]', { timeout: 8000 });
  await page.click('[data-testid="quick-login-dispatch"]');
  await page.waitForSelector('[data-testid="dispatcher-title"]', { timeout: 8000 });
  await page.waitForSelector(`[data-testid="dispatch-queue-item"][data-id="${receiptId}"]`, { timeout: 8000 });
  await page.fill('[data-testid="gate-input"]', 'G-07');
  await page.fill('[data-testid="dispatch-note"]', '核对金额与车况一致，放行');
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-dispatch-before.png`) });
  artifact(`${label}-dispatch-before.png`);
  await clickCentered(page, '[data-testid="dispatch-release"]');
  await page.waitForSelector('[data-testid="dispatch-decision-banner"]', { timeout: 8000 });
  await page.waitForTimeout(300);
  const afterRelease = await page.evaluate((id) => {
    const all = JSON.parse(localStorage.getItem('car-station-state-v1') || '[]');
    const r = all.find((x) => x.id === id);
    return { status: r?.status, gate: r?.release?.gate };
  }, receiptId);
  check(`${label} 调度员放行后状态=released 且闸口记录`, afterRelease.status === 'released' && afterRelease.gate === 'G-07', JSON.stringify(afterRelease));
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-dispatch-released.png`) });
  artifact(`${label}-dispatch-released.png`);
}

async function scenarioZh(browser, base) {
  console.log('\n=== 场景 1：中文冷开（390×844 / 3Mbps / 120ms）===');
  const sc = await newScenarioContext(browser);
  const { page, context, requests, pageErrors } = sc;
  const url = `${base}/?lang=zh`;
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('[data-testid="confirm-entry"]', { timeout: 15000 });
  await page.waitForTimeout(300);
  const audit0 = await getAudit(page);
  const marks = audit0?.marks ?? {};
  check('中文 首次可办 ≤ 1200ms', marks['cta-interactive'] != null && marks['cta-interactive'] <= LIMITS.actionableMs, `cta-interactive=${marks['cta-interactive']}ms`);
  check('中文 正式说明可读 ≤ 2500ms', marks['formal-readable'] != null && marks['formal-readable'] <= LIMITS.readableMs, `formal-readable=${marks['formal-readable']}ms`);

  const arabicFontReqs = requests.filter((r) => /\.woff2?(\?|$)/i.test(r.url) || /\/fonts\/arabic/i.test(r.url));
  check('中文会话不请求阿拉伯专用字体', arabicFontReqs.length === 0, arabicFontReqs.map((r) => r.url.replace(base, '')).join(', ') || '无任何字体请求');

  await page.fill('[data-testid="customer-name"]', '林晓');
  await page.fill('[data-testid="customer-phone"]', '13800000001');
  await interleavedChecks(page);

  const pressedFallback = await page.getAttribute('[data-testid="entry-mode-fallback"]', 'aria-pressed');
  check('中文 默认入口为备用字形即办', pressedFallback === 'true', `aria-pressed=${pressedFallback}`);
  await page.click('[data-testid="entry-mode-fallback"]');

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(REPORT_DIR, 'zh-customer.png') });
  artifact('zh-customer.png');

  const rectBefore = await ctaRect(page);
  await page.click('[data-testid="confirm-entry"]');
  await page.waitForSelector('[data-testid="receipt-sheet"]', { timeout: 10000 });
  await page.waitForTimeout(400);
  const receipt = await getLastReceipt(page);
  writeFileSync(path.join(REPORT_DIR, 'receipt-zh.json'), JSON.stringify(receipt, null, 2));
  artifact('receipt-zh.json');

  check('中文 回执确认语言=zh', receipt?.lang === 'zh', receipt?.lang);
  const amtOk = receipt?.vehicles?.every((v) => {
    const e = EXPECTED_AMOUNTS[v.id];
    return e && v.deposit === e.deposit && v.usageFee === e.usageFee && v.cabinetNo === e.cabinetNo;
  });
  check('中文 回执保留两车押金/使用费/柜号金额', !!amtOk, JSON.stringify(receipt?.vehicles?.map((v) => ({ id: v.id, d: v.deposit, f: v.usageFee, c: v.cabinetNo }))));
  check('中文 回执合计 押金1300/使用112/总计1412', receipt?.totals?.deposit === 1300 && receipt?.totals?.usage === 112 && receipt?.totals?.grand === 1412, JSON.stringify(receipt?.totals));
  const orderPattern = receipt?.checks?.map((c) => (c.vehicleId === 'VH-101' ? 'A' : 'B')).join('');
  check('中文 交错核对 8 项且顺序为 A/B 交替', receipt?.checks?.length === 8 && orderPattern === 'ABABABAB', `pattern=${orderPattern} len=${receipt?.checks?.length}`);

  await page.click('[data-testid="print-receipt"]');
  await page.waitForTimeout(200);
  const pc = await printCalls(page);
  check('中文 点击打印触发 window.print', pc >= 1, `printCalls=${pc}`);
  const pdfMode = await savePdfOrShot(page, sc.cdp, 'receipt-zh');
  check('中文 核对确认单导出 PDF/截图产物', pdfMode === 'pdf' || pdfMode === 'cdp-pdf', pdfMode);
  await captureReceiptViews(page, 'zh');

  await walkStaffAndDispatch(page, receipt.id, 'zh');
  check('中文场景无页面运行时错误', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
  await context.close();
  return { receiptId: receipt?.id, marks, requestCount: requests.length };
}

async function scenarioArEntry(browser, base, mode) {
  const label = mode === 'fallback' ? 'ar-fallback' : 'ar-detail';
  const title = mode === 'fallback' ? '阿语 · 入口一（备用字形即办）' : '阿语 · 入口二（等待细节字体）';
  console.log(`\n=== 场景：${title}（冷开 + 节流）===`);
  const sc = await newScenarioContext(browser);
  const { page, context, requests, pageErrors } = sc;
  await page.goto(`${base}/?lang=ar`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('[data-testid="confirm-entry"]', { timeout: 15000 });
  await page.waitForTimeout(250);
  const audit0 = await getAudit(page);
  const marks = audit0?.marks ?? {};
  check(`${label} 首次可办 ≤ 1200ms`, marks['cta-interactive'] != null && marks['cta-interactive'] <= LIMITS.actionableMs, `cta-interactive=${marks['cta-interactive']}ms`);
  check(`${label} 正式说明可读 ≤ 2500ms`, marks['formal-readable'] != null && marks['formal-readable'] <= LIMITS.readableMs, `formal-readable=${marks['formal-readable']}ms`);
  const dir = await page.evaluate(() => document.documentElement.dir);
  check(`${label} 阿语会话 dir=rtl`, dir === 'rtl', `dir=${dir}`);

  // 备用字体必须实际请求且就绪
  await page.waitForFunction(() => window.__STATION_AUDIT__?.fallbackFont?.status === 'ready', null, { timeout: 10000 }).catch(() => {});
  const auditFb = await getAudit(page);
  const fbReqs = requests.filter((r) => r.url.includes('arabic-fallback'));
  check(`${label} 备用阿拉伯字体已请求并就绪（完整字形）`, fbReqs.length >= 2 && auditFb?.fallbackFont?.status === 'ready', `reqs=${fbReqs.length} status=${auditFb?.fallbackFont?.status}`);

  // 选择入口
  await page.click(`[data-testid="entry-mode-${mode}"]`);
  const pressed = await page.getAttribute(`[data-testid="entry-mode-${mode}"]`, 'aria-pressed');
  check(`${label} 入口选择生效`, pressed === 'true', `aria-pressed=${pressed}`);

  await interleavedChecks(page);
  await page.fill('[data-testid="customer-name"]', mode === 'fallback' ? 'أحمد محمد' : 'فاطمة علي');
  await page.fill('[data-testid="customer-phone"]', '13900000002');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-customer.png`) });
  artifact(`${label}-customer.png`);

  const rectEarly = await ctaRect(page);
  let waitingObserved = false;
  const confirmPromise = page.click('[data-testid="confirm-entry"]');
  if (mode === 'detail') {
    try {
      await page.waitForSelector('[data-testid="confirm-entry"][data-state="waiting"]', { timeout: 3000 });
      waitingObserved = true;
    } catch {
      waitingObserved = false; // 字体可能已提前到达
    }
  }
  await confirmPromise;
  await page.waitForSelector('[data-testid="receipt-sheet"]', { timeout: 20000 });
  await page.waitForTimeout(300);

  const receipt = await getLastReceipt(page);
  writeFileSync(path.join(REPORT_DIR, `receipt-${label}.json`), JSON.stringify(receipt, null, 2));
  artifact(`receipt-${label}.json`);
  check(`${label} 回执确认语言=ar`, receipt?.lang === 'ar', `lang=${receipt?.lang}`);
  const amtOk = receipt?.vehicles?.every((v) => EXPECTED_AMOUNTS[v.id] && v.deposit === EXPECTED_AMOUNTS[v.id].deposit && v.usageFee === EXPECTED_AMOUNTS[v.id].usageFee);
  check(`${label} 回执金额保留（500/48 与 800/64）`, !!amtOk, JSON.stringify(receipt?.totals));
  check(`${label} 回执记录入口模式=${mode}`, receipt?.entryMode === mode, `entryMode=${receipt?.entryMode}${mode === 'detail' && waitingObserved ? '；观察到等待细节字体状态' : ''}`);

  // 等待晚到细节字体到达，再测布局位移
  await page.waitForFunction(() => window.__STATION_AUDIT__?.detailFont?.status === 'ready', null, { timeout: 20000 });
  await page.waitForTimeout(700); // 两帧 + 布局稳定
  const rectAfter = await ctaRect(page);
  const harnessShift = shift(rectEarly, rectAfter);
  check(`${label} 确认入口字体到达前后位移 ≤ 6 CSS px（实测）`, harnessShift.maxAbs <= LIMITS.shiftPx, JSON.stringify(harnessShift));

  const report = await getAudit(page);
  const profile = report.entries[mode];
  const auditShift = profile?.shift;
  check(`${label} 审计模块记录的入口位移 ≤ 6px`, auditShift && auditShift.maxAbs <= LIMITS.shiftPx, auditShift ? JSON.stringify(auditShift) : 'no shift');
  const detailFontRows = report.resources.filter((r) => r.kind === 'font' && r.file.startsWith('arabic-detail'));
  check(`${label} 两种入口资源量已采集（含细节字体字节）`, report.entries.fallback.totalTransferBytes > 0 && report.entries.detail.totalTransferBytes > 0 && detailFontRows.length === 2 && detailFontRows.every((r) => r.transferSize > 0),
    `fb=${report.entries.fallback.totalTransferBytes}B dt=${report.entries.detail.totalTransferBytes}B detailFont=${detailFontRows.map((r) => r.transferSize).join('/')}B`);
  check(`${label} 回执审计含字体到达前后布局矩形`, !!(profile?.ctaBeforeFont && profile?.ctaAfterFont), `before=${JSON.stringify(profile?.ctaBeforeFont)} after=${JSON.stringify(profile?.ctaAfterFont)}`);

  await page.click('[data-testid="print-receipt"]');
  await page.waitForTimeout(200);
  const pc = await printCalls(page);
  check(`${label} 打印动作触发`, pc >= 1, `printCalls=${pc}`);
  const pdfMode = await savePdfOrShot(page, sc.cdp, `receipt-${label}`);
  check(`${label} 回执 PDF/截图产物`, pdfMode === 'pdf' || pdfMode === 'cdp-pdf', pdfMode);
  await captureReceiptViews(page, label);

  // 阿语回执继续走站员 -> 调度全链路
  await walkStaffAndDispatch(page, receipt.id, label);
  check(`${label} 场景无页面运行时错误`, pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
  await context.close();

  return {
    label,
    receiptId: receipt?.id,
    marks,
    harnessShift,
    auditShift,
    resources: report.resources.map((r) => ({ file: r.file, kind: r.kind, transferSize: r.transferSize })),
    entryBytes: { fallback: report.entries.fallback.totalTransferBytes, detail: report.entries.detail.totalTransferBytes },
    waitingObserved,
    fontReadyAtMs: report.marks['detail-font-ready'] ?? null,
  };
}

function shift(a, b) {
  if (!a || !b) return { dx: null, dy: null, maxAbs: null };
  const dx = Math.round((b.x - a.x) * 100) / 100;
  const dy = Math.round((b.y - a.y) * 100) / 100;
  const dw = Math.round((b.width - a.width) * 100) / 100;
  const dh = Math.round((b.height - a.height) * 100) / 100;
  return { dx, dy, dw, dh, maxAbs: Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dw), Math.abs(dh)) };
}

async function main() {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html')) && !process.env.BASE_URL) {
    console.error('dist 不存在，请先运行 npm run build（或 npm run verify）');
    process.exit(2);
  }
  const pw = await loadPlaywright();
  const executable = findChromiumExecutable();
  console.log(`Playwright: ${pw.chromium ? 'loaded' : '?'}; Chromium: ${executable || 'playwright 默认解析'}`);

  const browser = await pw.chromium.launch({
    executablePath: executable,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter', '--disable-breakpad', '--force-color-profile=srgb'],
  });

  let serverInfo = null;
  let base = process.env.BASE_URL;
  if (!base) {
    serverInfo = await startServer();
    base = serverInfo.base;
    console.log(`验证服务器已启动: ${base}`);
  } else {
    console.log(`复用外部 BASE_URL=${base}`);
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    task: '共享车辆取还车工作台 中阿双语冷开验证',
    environment: {
      node: process.version,
      playwright: '/opt/node-22/lib/node_modules/playwright@1.65.1 (global)',
      chromiumExecutable: executable || 'default',
      viewport: VIEWPORT,
      network: { downloadThroughputBps: THROTTLE.downloadThroughput, throughputMbps: 3, latencyMs: THROTTLE.latency, cold: 'fresh context + cache disabled' },
      base,
    },
    limits: LIMITS,
    scenarios: {},
    checks,
    artifacts,
  };

  const runScenario = async (name, fn) => {
    try {
      summary.scenarios[name] = await fn();
    } catch (e) {
      console.error(`场景 ${name} 异常:`, e);
      checks.push({ name: `场景 ${name} 完整执行`, pass: false, detail: String(e && e.message ? e.message : e).slice(0, 400) });
    }
  };

  await runScenario('zh', () => scenarioZh(browser, base));
  await runScenario('arFallback', () => scenarioArEntry(browser, base, 'fallback'));
  await runScenario('arDetail', () => scenarioArEntry(browser, base, 'detail'));

  await browser.close().catch(() => {});
  if (serverInfo) serverInfo.child.kill('SIGTERM');

  const failed = checks.filter((c) => !c.pass);
  summary.pass = failed.length === 0;
  summary.failedCount = failed.length;
  writeFileSync(path.join(REPORT_DIR, 'verification-report.json'), JSON.stringify(summary, null, 2));

  // Markdown 报告
  const md = [];
  md.push('# 冷启动与全链路验证报告');
  md.push('');
  md.push(`- 生成时间：${summary.generatedAt}`);
  md.push(`- 目标：390×844 Chromium，3 Mbps（375000 B/s），120ms RTT，全新上下文冷开`);
  md.push(`- 服务器：${base}`);
  md.push(`- 结论：**${summary.pass ? '全部通过 ✅' : `存在 ${failed.length} 项失败 ❌`}**`);
  md.push('');
  md.push('## 关键指标');
  md.push('');
  md.push('| 场景 | 首办 cta-interactive | 正式说明 formal-readable | 入口位移 maxAbs | 细节字体到达 |');
  md.push('| --- | --- | --- | --- | --- |');
  const row = (s, key) => {
    const sc = summary.scenarios[key];
    if (!sc) return `| ${s} | — | — | — | — |`;
    const m = sc.marks || {};
    const shift = sc.harnessShift?.maxAbs ?? sc.auditShift?.maxAbs ?? '—';
    const fr = sc.fontReadyAtMs ?? '—';
    return `| ${s} | ${m['cta-interactive'] ?? '—'} ms | ${m['formal-readable'] ?? '—'} ms | ${shift} px | ${fr} ms |`;
  };
  md.push(row('中文', 'zh'));
  md.push(row('阿语·备用即办', 'arFallback'));
  md.push(row('阿语·等待细节', 'arDetail'));
  md.push('');
  md.push('## 两种入口资源量（阿语场景实测 ResourceTiming transferSize）');
  md.push('');
  md.push('| 场景 | 入口一(备用先行) 合计 | 入口二(等待细节) 合计 |');
  md.push('| --- | --- | --- |');
  for (const [k, label] of [['arFallback', '阿语·备用即办会话'], ['arDetail', '阿语·等待细节会话']]) {
    const sc = summary.scenarios[k];
    if (sc?.entryBytes) md.push(`| ${label} | ${sc.entryBytes.fallback} B | ${sc.entryBytes.detail} B |`);
  }
  md.push('');
  md.push('## 检查项');
  md.push('');
  for (const c of checks) md.push(`- [${c.pass ? 'x' : ' '}] ${c.name}${c.detail ? ` — \`${c.detail}\`` : ''}`);
  md.push('');
  md.push('## 产物');
  md.push('');
  for (const a of artifacts) md.push(`- \`reports/${a.file}\` ${a.exists ? `(${a.bytes} B)` : '（缺失）'}`);
  md.push('');
  writeFileSync(path.join(REPORT_DIR, 'verification-report.md'), md.join('\n'));

  console.log(`\n报告已写入 reports/verification-report.json / .md`);
  console.log(summary.pass ? 'ALL_VERIFY_CHECKS_PASS' : `VERIFY_HAS_FAILURES: ${failed.length}`);
  process.exit(summary.pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
