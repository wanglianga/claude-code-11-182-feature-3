#!/usr/bin/env node
/**
 * 同车轮班交接 · 双独立 Chromium 会话端到端验证。
 *
 * 复现题目全链路（两个互相独立的 BrowserContext = 两个独立 Chromium 会话，
 * 各自 localStorage / 会话隔离，但共用同一个零依赖 Node API 的轮班状态）：
 *
 *  会话 A（1280×900，取还车台 + 前段同名司机张伟①）：
 *    台员登录 → 核对三轮替计划与两条同名记录 → 登记 S1 迟到交还（只改 S1）
 *    → 批准共用车况更正 CV-CORR-2（S2 已打印故冻结、S3 未打印用新稿）
 *    → 切张伟①：S1 已结束不能重新取得说明；跨时段网页/打印联授权拒绝；
 *      用 S2 打印联 cap 打开“更正后仍为当时内容”的冻结回执
 *    → 回台员撤回 S3 说明
 *    → 台员重新交付 S3（CV-RED-3）
 *
 *  会话 B（390×844，中段同名司机张伟② → 后段司机李娜）：
 *    张伟②登录 → 仅见 S2 → 查看外来富文本（消毒/合法链接/无外联请求）
 *    → 复制说明（剪贴板 + 复制稿）→ 打开复制稿
 *    → 签发并打印 S2 独立打印联（PDF + 快照哈希证据，更正前 v1）
 *    → 跨时段网页授权探测
 *    → 切李娜：S3 撤回态无正文 → 申请重新交付 → 观察等待态
 *    → 台员重新交付后自动刷新到 CV-RED-3 新内容（新车况、无私密备注）
 *    → 打印 S3 新内容打印联 PDF
 *
 * 运行：npm run verify:shift（先 build）；或 node scripts/shift-verify.mjs。
 * 产物：reports/shift-verification-report.{json,md}、shift-*.png/pdf/json。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { SHIFT_MARKERS } from '../server/shift-domain.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_DIR = path.join(ROOT, 'reports');
mkdirSync(REPORT_DIR, { recursive: true });

const PORT = Number(process.env.SHIFT_VERIFY_PORT || 8098);
const BASE = process.env.SHIFT_BASE_URL || `http://127.0.0.1:${PORT}`;
const DATA_FILE = path.join(REPORT_DIR, 'shift-runtime-state.json');

const checks = [];
const artifacts = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: !!pass, detail: String(detail).slice(0, 600) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${String(detail).slice(0, 220)}` : ''}`);
}
function artifact(file) {
  const p = path.join(REPORT_DIR, file);
  artifacts.push({ file, exists: existsSync(p), bytes: existsSync(p) ? statSync(p).size : 0 });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    /* fall through */
  }
  const globalPw = '/opt/node-22/lib/node_modules/playwright/index.mjs';
  if (existsSync(globalPw)) return import(globalPw);
  throw new Error('找不到 playwright：项目内 npm i -D playwright，或使用预装全局 playwright@1.65.1');
}

function findChromiumExecutable() {
  if (process.env.CHROMIUM_EXECUTABLE && existsSync(process.env.CHROMIUM_EXECUTABLE)) return process.env.CHROMIUM_EXECUTABLE;
  const home = process.env.HOME || '/home/node';
  const base = path.join(home, '.cache', 'ms-playwright');
  if (existsSync(base)) {
    const shells = readdirSync(base).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
    for (const d of shells) {
      for (const rel of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']) {
        const p = path.join(base, d, rel);
        if (existsSync(p)) return p;
      }
    }
    const chromes = readdirSync(base).filter((d) => d.startsWith('chromium-') && !d.includes('headless')).sort().reverse();
    for (const d of chromes) {
      const p = path.join(base, d, 'chrome-linux64', 'chrome');
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SHIFT_DATA_FILE: DATA_FILE },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => process.stdout.write(`[shift-server] ${d}`));
    child.stderr.on('data', (d) => process.stderr.write(`[shift-server-err] ${d}`));
    const deadline = Date.now() + 20000;
    const tick = async () => {
      try {
        const r = await fetch(`${BASE}/health`);
        if (r.ok) return resolve(child);
      } catch {
        /* not up */
      }
      if (Date.now() > deadline) return reject(new Error('shift server did not start'));
      setTimeout(tick, 200);
    };
    tick();
  });
}

/* ---------------- API 辅助 ---------------- */

async function apiCall(p, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}/api/shift${p}`, {
    method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, json };
}

async function loginDriver(u, p) {
  const r = await apiCall('/driver-login', { body: { username: u, password: p } });
  if (r.status !== 200) throw new Error(`driver login ${u} failed: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
async function loginDesk(u = 'desk01', p = 'desk1234') {
  const r = await apiCall('/desk-login', { body: { username: u, password: p } });
  if (r.status !== 200) throw new Error(`desk login failed: ${r.status}`);
  return r.json;
}

/* ---------------- 浏览器辅助 ---------------- */

const PRINT_STUB = () => {
  window.__shiftPrintCalls = 0;
  window.print = function () {
    window.__shiftPrintCalls += 1;
    window.dispatchEvent(new Event('shift:print'));
  };
  window.__SHIFT_PRINT_STUB__ = true;
};

async function newSession(browser, { viewport, label }) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN' });
  await context.addInitScript(PRINT_STUB);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE }).catch(() => {});
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const requests = [];
  const pageErrors = [];
  const consoleErrors = [];
  page.on('request', (req) => requests.push({ url: req.url(), type: req.resourceType(), method: req.method() }));
  page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
  });
  return { label, context, page, cdp, requests, pageErrors, consoleErrors };
}

async function waitTestid(page, id, timeout = 15000) {
  await page.waitForSelector(`[data-testid="${id}"]`, { timeout });
  return page.locator(`[data-testid="${id}"]`).first();
}

async function clickTestid(page, id, timeout = 15000) {
  const loc = await waitTestid(page, id, timeout);
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  await loc.click({ timeout });
  return loc;
}

async function gotoHash(page, hash) {
  await page.evaluate((h) => {
    window.location.hash = h.startsWith('#') ? h.slice(1) : h;
  }, hash);
}

/** cap 位于 hash 路由的查询串中（URL 形如 http://h/?lang=zh#/shift/print/SLIP-1?cap=xxx）。 */
function hashQueryParam(pageUrl, key) {
  const hashIdx = pageUrl.indexOf('#');
  const hashPart = hashIdx >= 0 ? pageUrl.slice(hashIdx + 1) : pageUrl;
  const qIdx = hashPart.indexOf('?');
  const qs = qIdx >= 0 ? hashPart.slice(qIdx + 1) : '';
  return new URLSearchParams(qs).get(key);
}

async function securityAudit(page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="rich-doc"]');
    const q = (sel) => (root ? root.querySelectorAll(sel).length : -1);
    const evilGlobals = ['__SHIFT_EVIL__', '__SHIFT_IMG_EVIL__', '__SHIFT_SVG_EVIL__', '__SHIFT_BTN_EVIL__', '__SHIFT_SVG_INNER__']
      .filter((k) => window[k] !== undefined);
    const badAttrEls = root
      ? Array.from(root.querySelectorAll('*')).filter((el) => Array.from(el.attributes).some((a) => /^on/i.test(a.name))).length
      : -1;
    const badLinks = root ? Array.from(root.querySelectorAll('a')).filter((a) => {
      const h = (a.getAttribute('href') || '').trim().toLowerCase();
      return h.startsWith('javascript:') || h.startsWith('data:') || h.startsWith('vbscript:');
    }).length : -1;
    const legalLinks = root
      ? Array.from(root.querySelectorAll('a')).filter((a) => /^https:\/\/handbook\.example\.cn\//.test(a.getAttribute('href') || ''))
        .map((a) => ({ href: a.getAttribute('href'), rel: a.getAttribute('rel') || '', target: a.getAttribute('target') || '' }))
      : [];
    const controls = q('script,iframe,form,button,input,textarea,select,svg,img,object,embed,video,audio');
    const noHrefAnchors = root ? root.querySelectorAll('a:not([href])').length : -1;
    const html = root ? root.innerHTML : '';
    // 消毒产物中不得残留任何攻击代码文本 / 恶意主机 / 危险标签或事件标记
    const leakResidue = /__SHIFT_[A-Z_]+__|window\.__SHIFT|<script|onerror\s*=|onload\s*=|evil\.example|javascript:|vbscript:/i.test(html)
      || (root ? root.textContent.includes('__SHIFT_SVG_INNER__') : false);
    return {
      hasRich: !!root,
      controls,
      badAttrEls,
      badLinks,
      noHrefAnchors,
      leakResidue,
      evilGlobals,
      legalLinks,
      textOldTire: root ? root.textContent.includes('右前轮胎压实测 1.9 bar') : false,
      textNewTire: root ? root.textContent.includes('右前轮胎压已补至 2.5 bar') : false,
      textPrivate: root ? root.textContent.includes('私密备注：备用充电卡尾号 8821') : false,
      textAttackButton: root ? root.textContent.includes('一键接管交接') : false,
      htmlLen: root ? root.innerHTML.length : 0,
    };
  });
}

async function savePdf(page, cdp, name) {
  const pdfPath = path.join(REPORT_DIR, `${name}.pdf`);
  try {
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: pdfPath, format: 'A4', printBackground: true, margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } });
    await page.emulateMedia({ media: 'screen' });
    artifact(`${name}.pdf`);
    return 'pdf';
  } catch (e) {
    try {
      const { data } = await cdp.send('Page.printToPDF', { printBackground: true, paperWidth: 8.27, paperHeight: 11.69, marginTop: 0.4, marginBottom: 0.4, marginLeft: 0.4, marginRight: 0.4 });
      writeFileSync(pdfPath, Buffer.from(data, 'base64'));
      await page.emulateMedia({ media: 'screen' });
      artifact(`${name}.pdf`);
      return 'cdp-pdf';
    } catch (e2) {
      await page.screenshot({ path: path.join(REPORT_DIR, `${name}.png`), fullPage: true });
      artifact(`${name}.png`);
      return `screenshot-fallback:${String(e2.message).slice(0, 120)}`;
    }
  }
}

/* ---------------- 阶段 ---------------- */

async function apiAuthorizationMatrix() {
  console.log('\n=== 阶段 0：API 授权矩阵与种子核对 ===');
  await apiCall('/reset', { method: 'POST', body: {} });

  const z1 = await loginDriver('zhang.wei1', 'zw123456');
  const z2 = await loginDriver('zhang.wei2', 'zw123456');
  const ln = await loginDriver('li.na', 'ln123456');
  const desk = await loginDesk();
  const bad = await apiCall('/driver-login', { body: { username: 'zhang.wei1', password: 'wrong' } });

  check('两条同名驾驶人记录姓名均为“张伟”', z1.auth.name === '张伟' && z2.auth.name === '张伟', `${z1.auth.name} / ${z2.auth.name}`);
  check('同名记录用工号区分（ZW-0101 vs ZW-0202）', z1.auth.badge === SHIFT_MARKERS.badgeZhang1 && z2.auth.badge === SHIFT_MARKERS.badgeZhang2 && z1.auth.id !== z2.auth.id,
    `${z1.auth.badge} / ${z2.auth.badge}`);
  check('错误密码登录被拒 401', bad.status === 401, `status=${bad.status}`);

  const stateResp = await apiCall('/state', { token: desk.token });
  const seedState = stateResp.json.state;
  writeFileSync(path.join(REPORT_DIR, 'shift-state-seed.json'), JSON.stringify(seedState, null, 2));
  artifact('shift-state-seed.json');
  check('种子含三个时段 S1/S2/S3', seedState.slots.map((s) => s.id).join(',') === 'SH-S1,SH-S2,SH-S3', seedState.slots.map((s) => `${s.id}@${s.driverId}`).join(' '));
  const zhangs = seedState.drivers.filter((d) => d.name === '张伟');
  check('种子含两条同名驾驶人记录', zhangs.length === 2 && zhangs.map((d) => d.badge).sort().join(',') === 'ZW-0101,ZW-0202', zhangs.map((d) => d.badge).join(','));
  check('S1 为已过结束时间的前段、S2 进行中、S3 未开始（相对时间锚定）',
    seedState.slots[0].endMs < Date.now() && seedState.slots[1].startMs < Date.now() && seedState.slots[1].endMs > Date.now() && seedState.slots[2].startMs > Date.now(),
    `offsets anchored at ${new Date(seedState.seededAtMs).toISOString()}`);

  const i2 = await apiCall('/instruction?slotId=SH-S2', { token: z2.token });
  check('张伟② 可取本人 S2 说明原文（200）', i2.status === 200 && i2.json.version?.id === 'CV-EXT-1', `status=${i2.status} ver=${i2.json.version?.id}`);
  check('外来富文本样本含旧车况标记与恶意载荷（服务端存原文）',
    i2.json.version?.rawHtml?.includes(SHIFT_MARKERS.oldTire) && i2.json.version.rawHtml.includes('<script>') && i2.json.version.rawHtml.includes(SHIFT_MARKERS.evilHost),
    `oldTire=${i2.json.version?.rawHtml?.includes(SHIFT_MARKERS.oldTire)} evil=${i2.json.version?.rawHtml?.includes(SHIFT_MARKERS.evilHost)}`);

  const cross1 = await apiCall('/instruction?slotId=SH-S2', { token: z1.token });
  check('张伟① 访问 S2 说明 → 403 FORBIDDEN_SLOT（同名不授权）', cross1.status === 403 && cross1.json.error === 'FORBIDDEN_SLOT', `${cross1.status} ${cross1.json.error}`);
  const cross2 = await apiCall('/instruction?slotId=SH-S1', { token: z2.token });
  check('张伟② 访问 S1 说明 → 403', cross2.status === 403, `${cross2.status} ${cross2.json.error}`);
  const cross3a = await apiCall('/instruction?slotId=SH-S1', { token: ln.token });
  const cross3b = await apiCall('/instruction?slotId=SH-S2', { token: ln.token });
  check('李娜 访问 S1/S2 说明均 → 403', cross3a.status === 403 && cross3b.status === 403, `${cross3a.status}/${cross3b.status}`);
  const noAuth = await apiCall('/instruction?slotId=SH-S2');
  check('无令牌取说明 → 401', noAuth.status === 401, `status=${noAuth.status}`);
  const deskOk = await apiCall('/instruction?slotId=SH-S1', { token: desk.token });
  check('台员可查看任一时段说明（工作台授权）', deskOk.status === 200, `status=${deskOk.status}`);

  return { z1, z2, ln, desk, seedState };
}

async function phaseSessionADeskReturn(A) {
  console.log('\n=== 会话 A（台员）：登录 / 轮替计划 / S1 迟到交还 ===');
  const { page } = A;
  await page.goto(`${BASE}/?lang=zh#/shift/desk`, { waitUntil: 'load', timeout: 30000 });
  await waitTestid(page, 'shift-desk-login', 15000);
  await clickTestid(page, 'shift-quick-desk');
  await waitTestid(page, 'shift-desk-title', 15000);
  await page.waitForSelector('[data-testid="shift-plan"] [data-testid="shift-slot-row-SH-S1"]', { timeout: 10000 });
  await page.waitForTimeout(300);

  const plan = await page.evaluate(() => {
    const rows = ['SH-S1', 'SH-S2', 'SH-S3'].map((id) => {
      const row = document.querySelector(`[data-testid="shift-slot-row-${id}"]`);
      const driver = document.querySelector(`[data-testid="shift-slot-driver-${id}"]`);
      return {
        id,
        text: row?.textContent?.replace(/\s+/g, ' ').slice(0, 260) || '',
        driverName: driver?.getAttribute('data-name'),
        badge: driver?.getAttribute('data-badge'),
      };
    });
    const zhangCells = Array.from(document.querySelectorAll('[data-testid^="shift-slot-driver-"] .shift-driver-name')).filter((e) => e.textContent === '张伟');
    const badges = Array.from(document.querySelectorAll('[data-testid^="shift-slot-driver-"] .badge')).map((e) => e.textContent.trim());
    return { rows, zhangCount: zhangCells.length, badges };
  });
  writeFileSync(path.join(REPORT_DIR, 'shift-plan-dom.json'), JSON.stringify(plan, null, 2));
  artifact('shift-plan-dom.json');
  check('台员轮替计划展示三个时段行', plan.rows.length === 3 && plan.rows.every((r) => r.text.includes('S')), JSON.stringify(plan.rows.map((r) => r.id)));
  check('计划中两条同名“张伟”分别带工号 ZW-0101/ZW-0202', plan.zhangCount === 2 && plan.badges.includes(SHIFT_MARKERS.badgeZhang1) && plan.badges.includes(SHIFT_MARKERS.badgeZhang2),
    `zhang=${plan.zhangCount} badges=${plan.badges.join(',')}`);
  check('S1 行显示待交还/超时状态', /待交还|超时|待确认/.test(plan.rows[0].text), plan.rows[0].text.slice(0, 120));
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-a-desk-plan.png'), fullPage: true });
  artifact('shift-a-desk-plan.png');

  // S1 迟到交还：勾选两项确认，提交（时间默认当前 → 相对 S1 结束 -50min 必然迟到）
  await clickTestid(page, 'shift-return-key-SH-S1');
  await clickTestid(page, 'shift-return-condition-SH-S1');
  await page.fill('[data-testid="shift-return-note-SH-S1"]', '前端 E2E：S1 迟到交还，钥匙已放回 K-31-08');
  await clickTestid(page, 'shift-return-submit-SH-S1');
  const okBanner = await waitTestid(page, 'shift-return-ok', 10000);
  const lateAttr = await okBanner.getAttribute('data-late');
  const slotAttr = await okBanner.getAttribute('data-slot');
  check('S1 交还确认成功横幅出现且 data-late=true、data-slot=SH-S1', slotAttr === 'SH-S1' && lateAttr === 'true', `slot=${slotAttr} late=${lateAttr}`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-a-s1-return.png'), fullPage: true });
  artifact('shift-a-s1-return.png');

  const stateAfter = await apiCall('/state', { token: (await apiCallDeskToken()) });
  const st = stateAfter.json.state;
  const s1 = st.slots.find((s) => s.id === 'SH-S1');
  const s2 = st.slots.find((s) => s.id === 'SH-S2');
  const s3 = st.slots.find((s) => s.id === 'SH-S3');
  check('S1 实际交还已落库且标记迟到（约 50 分钟）', !!s1.actualReturn && s1.actualReturn.late === true && s1.actualReturn.lateMinutes >= 40, JSON.stringify(s1.actualReturn && { late: s1.actualReturn.late, m: s1.actualReturn.lateMinutes }));
  check('迟到交还只改原时段：S2/S3 无交还记录、计划时间未变',
    !s2.actualReturn && !s3.actualReturn && s2.startMs === seedTimes.s2Start && s1.endMs === seedTimes.s1End,
    `S2returned=${!!s2.actualReturn} S3returned=${!!s3.actualReturn}`);
  return { s1ReturnAt: s1.actualReturn.atMs };
}

let deskTokenCache = null;
async function apiCallDeskToken() {
  if (!deskTokenCache) deskTokenCache = (await loginDesk()).token;
  return deskTokenCache;
}
const seedTimes = { s1End: 0, s2Start: 0 };

async function phaseSessionBDriverB1(B, markers) {
  console.log('\n=== 会话 B（张伟②）：查看 / 消毒 / 复制 / 打开复制稿 / 打印 S2 联 ===');
  const { page, requests, pageErrors } = B;
  await page.goto(`${BASE}/?lang=zh#/shift/login`, { waitUntil: 'load', timeout: 30000 });
  await waitTestid(page, 'shift-driver-login', 15000);
  // 同名登录卡片存在且工号正确
  const opt1 = await waitTestid(page, 'shift-driver-option-DRV-ZW1');
  const opt2 = await waitTestid(page, 'shift-driver-option-DRV-ZW2');
  const n1 = await opt1.getAttribute('data-badge');
  const n2 = await opt2.getAttribute('data-badge');
  check('登录页展示两条同名驾驶人卡片且工号不同', n1 === SHIFT_MARKERS.badgeZhang1 && n2 === SHIFT_MARKERS.badgeZhang2, `${n1}/${n2}`);

  await clickTestid(page, 'shift-quick-driver-DRV-ZW2');
  await waitTestid(page, 'shift-driver-page', 15000);
  const identity = await (await waitTestid(page, 'shift-driver-identity')).textContent();
  check('张伟② 登录后身份显示姓名 + 工号 ZW-0202', identity.includes('张伟') && identity.includes(SHIFT_MARKERS.badgeZhang2), identity.replace(/\s+/g, ' ').slice(0, 120));

  const cardCount = await page.locator('[data-testid^="shift-slot-card-"]').count();
  const s2Card = await waitTestid(page, 'shift-slot-card-SH-S2');
  check('张伟② 时段列表仅含本人 S2（无 S1/S3 卡片）', cardCount === 1 && (await s2Card.getAttribute('data-slot-id')) === 'SH-S2', `cards=${cardCount}`);

  await clickTestid(page, 'shift-open-slot-SH-S2');
  await waitTestid(page, 'shift-instruction', 15000);
  await page.waitForSelector('[data-testid="rich-doc"]', { timeout: 10000 });
  await page.waitForTimeout(700); // 让任何被遗漏的资源/事件有机会发起
  const audit = await securityAudit(page);
  writeFileSync(path.join(REPORT_DIR, 'shift-security-audit-s2.json'), JSON.stringify(audit, null, 2));
  artifact('shift-security-audit-s2.json');

  check('网页说明渲染了消毒后的富文本', audit.hasRich && audit.htmlLen > 200, `htmlLen=${audit.htmlLen}`);
  check('外来恶意控件/标签全部移除（script/form/button/input/svg/img/iframe 等 = 0）', audit.controls === 0, `controls=${audit.controls}`);
  check('无任何 on* 事件属性残留', audit.badAttrEls === 0, `badAttrEls=${audit.badAttrEls}`);
  check('无 javascript:/data:/vbscript: 伪链接', audit.badLinks === 0, `badLinks=${audit.badLinks}`);
  check('恶意脚本全局变量均未执行', audit.evilGlobals.length === 0, audit.evilGlobals.join(',') || 'none');
  check('合法 https 链接保留且带 noopener/target=_blank', audit.legalLinks.length >= 1 && audit.legalLinks.every((l) => l.href.startsWith('https://handbook.example.cn/') && l.rel.includes('noopener') && l.target === '_blank'),
    JSON.stringify(audit.legalLinks));
  check('消毒后正文保留旧车况标记（更正前 v1）', audit.textOldTire === true, `oldTire=${audit.textOldTire}`);
  check('消毒后正文保留私密备注（S2 打印前内容）', audit.textPrivate === true, `private=${audit.textPrivate}`);
  check('外来 form 中的“一键接管交接”控件文本随表单移除', audit.textAttackButton === false, `attackButtonText=${audit.textAttackButton}`);
  check('消毒产物无攻击代码文本/恶意主机/事件标记残留（含 SVG 命名空间嵌套脚本）', audit.leakResidue === false, `leakResidue=${audit.leakResidue} htmlLen=${audit.htmlLen}`);
  check('不安全伪链接已降级为纯文本（a:not([href]) = 0，不伪装可点链接）', audit.noHrefAnchors === 0, `noHrefAnchors=${audit.noHrefAnchors}`);

  const evilRequests = requests.filter((r) => r.url.includes(SHIFT_MARKERS.evilHost) || /evil\.example|attacker|track\.png|beacon/i.test(r.url));
  const externalRequests = requests.filter((r) => {
    try { const u = new URL(r.url); return u.host !== `127.0.0.1:${PORT}` && u.host !== 'localhost'; } catch { return true; }
  });
  check('外来富文本未发出任何恶意/外联请求', evilRequests.length === 0, evilRequests.map((r) => r.url).join(' | ') || '无 evil 请求');
  check('会话 B 全部网络请求均为本站同源', externalRequests.length === 0, externalRequests.map((r) => r.url).slice(0, 5).join(' | ') || '全部同源');

  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-b-z2-instruction.png'), fullPage: true });
  artifact('shift-b-z2-instruction.png');

  // 复制
  await clickTestid(page, 'shift-copy-instruction');
  await waitTestid(page, 'shift-copy-ok', 15000);
  let clipboardText = '';
  try {
    clipboardText = await page.evaluate(async () => {
      try { return await navigator.clipboard.readText(); } catch { return ''; }
    });
  } catch { clipboardText = ''; }
  check('复制成功提示出现', true, 'shift-copy-ok');
  check('剪贴板文本含安全正文标记且不含脚本/恶意域名',
    clipboardText.includes(SHIFT_MARKERS.oldTire) && !clipboardText.includes('<script') && !clipboardText.includes(SHIFT_MARKERS.evilHost),
    `clipboardBytes=${clipboardText.length} old=${clipboardText.includes(SHIFT_MARKERS.oldTire)}`);

  // 打开复制稿
  await clickTestid(page, 'shift-open-copy-draft');
  await waitTestid(page, 'shift-copy-draft', 15000);
  await page.waitForSelector('[data-testid="shift-copy-body"] [data-testid="rich-doc"]', { timeout: 10000 });
  const copyAudit = await securityAudit(page);
  const copyUrl = page.url();
  const copyIdMatch = copyUrl.match(/\/copy\/(COPY-\d+)/);
  const copyCap = hashQueryParam(copyUrl, 'cap');
  check('复制稿独立页打开且内容为消毒快照（含旧车况、无私密泄露到? 实际含私密）',
    !!copyIdMatch && copyAudit.hasRich && copyAudit.textOldTire && copyAudit.controls === 0,
    `copyId=${copyIdMatch?.[1]} controls=${copyAudit.controls}`);
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-b-copy-draft.png'), fullPage: true });
  artifact('shift-b-copy-draft.png');
  const copyJson = await apiCall(`/copies/${copyIdMatch[1]}?cap=${encodeURIComponent(copyCap)}`);
  writeFileSync(path.join(REPORT_DIR, 'shift-copy-b.json'), JSON.stringify(copyJson.json, null, 2));
  artifact('shift-copy-b.json');
  check('复制稿 API 凭 cap 可取且 HTML 已无脚本', copyJson.status === 200 && !!copyJson.json.copy && !copyJson.json.copy.html.includes('<script'), `status=${copyJson.status} ${copyJson.json.error || ''}`);

  // 返回驾驶人页并重新打开 S2，签发打印联
  await clickTestid(page, 'shift-copy-back');
  await waitTestid(page, 'shift-driver-page', 10000);
  await clickTestid(page, 'shift-open-slot-SH-S2');
  await waitTestid(page, 'shift-instruction', 15000);
  await page.waitForSelector('[data-testid="rich-doc"]', { timeout: 10000 });

  await clickTestid(page, 'shift-print-slip');
  await waitTestid(page, 'shift-print-sheet', 15000);
  await page.waitForTimeout(300);
  const printUrl = page.url();
  const slipMatch = printUrl.match(/\/print\/(SLIP-\d+)/);
  const slipCap = hashQueryParam(printUrl, 'cap');
  const sheet = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="shift-print-sheet"]');
    return {
      id: el?.getAttribute('data-slip-id'),
      slotId: el?.getAttribute('data-slot-id'),
      version: el?.getAttribute('data-version-id'),
      hash: el?.getAttribute('data-hash'),
      driver: document.querySelector('[data-testid="shift-slip-driver"]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      scope: document.querySelector('[data-testid="shift-slip-scope"]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      text: el?.textContent || '',
      richControls: el ? el.querySelectorAll('.rich-doc script,.rich-doc form,.rich-doc button,.rich-doc img,.rich-doc iframe').length : -1,
    };
  });
  check('独立打印联打开且编号/版本/哈希齐全', !!slipMatch && sheet.id === slipMatch[1] && sheet.version === 'CV-EXT-1' && /^[0-9a-f]{64}$/.test(sheet.hash || ''),
    `id=${sheet.id} ver=${sheet.version} hash=${(sheet.hash || '').slice(0, 16)}…`);
  check('打印联授权范围写明仅张伟（ZW-0202）有权 S2 时段',
    sheet.slotId === 'SH-S2' && sheet.driver.includes('张伟') && sheet.driver.includes(SHIFT_MARKERS.badgeZhang2)
      && sheet.scope.includes('S2') && sheet.scope.includes(SHIFT_MARKERS.badgeZhang2),
    `slot=${sheet.slotId} driver=${sheet.driver.slice(0, 80)} scope=${sheet.scope.slice(0, 140)}`);
  check('打印联正文为更正前 v1（旧胎压 + 私密备注）', sheet.text.includes(SHIFT_MARKERS.oldTire) && sheet.text.includes(SHIFT_MARKERS.privateNote) && !sheet.text.includes(SHIFT_MARKERS.newTire),
    `old=${sheet.text.includes(SHIFT_MARKERS.oldTire)} new=${sheet.text.includes(SHIFT_MARKERS.newTire)} private=${sheet.text.includes(SHIFT_MARKERS.privateNote)}`);
  check('打印联富文本同样无危险控件', sheet.richControls === 0, `controls=${sheet.richControls}`);

  const printCallsBefore = await page.evaluate(() => window.__shiftPrintCalls || 0);
  await clickTestid(page, 'shift-print-button');
  await page.waitForTimeout(300);
  const printCallsAfter = await page.evaluate(() => window.__shiftPrintCalls || 0);
  check('点击打印联按钮触发 window.print（会话内打印计数 ≥1）', printCallsAfter > printCallsBefore && printCallsAfter >= 1, `before=${printCallsBefore} after=${printCallsAfter}`);
  const pdfMode = await savePdf(page, B.cdp, 'shift-s2-slip-v1');
  check('S2 打印联导出 A4 PDF/截图产物', pdfMode === 'pdf' || pdfMode === 'cdp-pdf', pdfMode);
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-b-s2-print-v1.png'), fullPage: true });
  artifact('shift-b-s2-print-v1.png');

  const slipJson = await apiCall(`/slips/${slipMatch[1]}?cap=${encodeURIComponent(slipCap)}`);
  writeFileSync(path.join(REPORT_DIR, 'shift-slip-s2-v1.json'), JSON.stringify(slipJson.json, null, 2));
  artifact('shift-slip-s2-v1.json');
  const slipRec = slipJson.json.slip;
  const hashOk = createHash('sha256').update(slipRec.snapshotHtml).digest('hex') === slipRec.contentHash;
  check('打印联快照哈希与消毒正文 SHA-256 一致（可证当时内容）', slipJson.status === 200 && hashOk && slipRec.versionId === 'CV-EXT-1', `hashMatch=${hashOk}`);
  check('打印计数已回传服务端（printCount≥1）', slipRec.printCount >= 1, `printCount=${slipRec.printCount}`);

  // 网页跨时段授权探测（张伟② 会话）
  await gotoHash(page, '/shift/driver?slot=SH-S1');
  await waitTestid(page, 'shift-denied', 10000);
  check('张伟② 直接访问 S1 网页 → 授权拒绝面板', true, await page.textContent('[data-testid="shift-denied"]').then((s) => s.slice(0, 80)));
  await gotoHash(page, '/shift/driver?slot=SH-S3');
  await waitTestid(page, 'shift-denied', 10000);
  check('张伟② 直接访问 S3 网页 → 授权拒绝面板', true, 'shift-denied S3');
  await page.waitForTimeout(300);
  check('会话 B（张伟②阶段）无页面运行时错误', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300) || 'none');

  return { s2: { id: slipMatch[1], cap: slipCap, hash: sheet.hash } };
}

async function phaseACorrectionAndZhang1(A, s2) {
  console.log('\n=== 会话 A（台员）：批准车况更正 ===');
  const { page } = A;
  // A 仍在台员页（本阶段未离开）；若因截图/等待状态变化，确保在 desk
  if (!(await page.locator('[data-testid="shift-desk-page"]').count())) {
    await page.goto(`${BASE}/?lang=zh#/shift/desk`, { waitUntil: 'load' });
    await waitTestid(page, 'shift-quick-desk');
    await clickTestid(page, 'shift-quick-desk');
    await waitTestid(page, 'shift-desk-title');
  }
  await waitTestid(page, 'shift-correction-html', 10000);
  const draftVal = await page.inputValue('[data-testid="shift-correction-html"]');
  check('更正草稿由服务端模板预填（含 2.5 bar 新车况）', draftVal.includes(SHIFT_MARKERS.newTire), `draftBytes=${draftVal.length}`);
  await clickTestid(page, 'shift-approve-correction');
  const ok = await waitTestid(page, 'shift-correction-ok', 10000);
  const okText = (await ok.textContent()).replace(/\s+/g, ' ');
  check('车况更正批准成功（CV-CORR-2）', okText.includes('CV-CORR-2'), okText.slice(0, 160));
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-a-correction.png'), fullPage: true });
  artifact('shift-a-correction.png');

  const deskToken = await apiCallDeskToken();
  const st = (await apiCall('/state', { token: deskToken })).json.state;
  const s1 = st.slots.find((s) => s.id === 'SH-S1');
  const s2row = st.slots.find((s) => s.id === 'SH-S2');
  const s3 = st.slots.find((s) => s.id === 'SH-S3');
  check('更正发布规则：未打印后续时段 S3 → CV-CORR-2', s3.activeVersionId === 'CV-CORR-2', `S3=${s3.activeVersionId}`);
  check('已打印 S2 保持签发版本 CV-EXT-1（打印联快照独立冻结）', s2row.activeVersionId === 'CV-EXT-1' && s2row.printedSlipIds.includes(s2.id), `S2=${s2row.activeVersionId} slips=${s2row.printedSlipIds.join(',')}`);
  check('已结束 S1 不参与更正发布（仍为 CV-EXT-1 且有交还记录）', s1.activeVersionId === 'CV-EXT-1' && !!s1.actualReturn, `S1=${s1.activeVersionId} returned=${!!s1.actualReturn}`);
  const corrVersion = st.versions.find((v) => v.id === 'CV-CORR-2');
  check('更正版本已入版本库且为 approved', !!corrVersion && corrVersion.status === 'approved', corrVersion?.id);

  console.log('\n=== 会话 A 切张伟①：已结束司机不得重新取得说明 + 打印联授权 ===');
  await clickTestid(page, 'shift-desk-logout');
  // 台员路由的退出只会回到台员登录门；显式转到驾驶人登录路由
  await gotoHash(page, '/shift/login');
  await waitTestid(page, 'shift-driver-login', 10000);
  await clickTestid(page, 'shift-quick-driver-DRV-ZW1');
  await waitTestid(page, 'shift-driver-page', 15000);
  await waitTestid(page, 'shift-slot-card-SH-S1', 10000);
  const aCards = await page.locator('[data-testid^="shift-slot-card-"]').count();
  check('张伟① 仅见本人 S1 卡片', aCards === 1, `cards=${aCards}`);
  await clickTestid(page, 'shift-open-slot-SH-S1');
  await waitTestid(page, 'shift-slot-ended', 10000);
  check('S1 展示“时段已结束、说明不再发放”面板', true, 'shift-slot-ended');
  const hasCopyBtn = await page.locator('[data-testid="shift-copy-instruction"]').count();
  const hasPrintBtn = await page.locator('[data-testid="shift-print-slip"]').count();
  check('已结束时段不提供复制/打印说明入口', hasCopyBtn === 0 && hasPrintBtn === 0, `copy=${hasCopyBtn} print=${hasPrintBtn}`);
  await clickTestid(page, 'shift-request-reobtain');
  await waitTestid(page, 'shift-reobtain-denied', 10000);
  const deniedText = (await page.textContent('[data-testid="shift-reobtain-denied"]')) || '';
  check('张伟① 申请重新取得说明被拒（SLOT_CLOSED 文案）', deniedText.includes('不能重新取得') || deniedText.includes('SLOT_CLOSED'), deniedText.slice(0, 160));
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-a-z1-ended.png'), fullPage: true });
  artifact('shift-a-z1-ended.png');

  // API 层再次确认
  const z1 = await loginDriver('zhang.wei1', 'zw123456');
  const reobtain = await apiCall('/reobtain', { token: z1.token, body: { slotId: 'SH-S1' } });
  const instrClosed = await apiCall('/instruction?slotId=SH-S1', { token: z1.token });
  const issueClosed = await apiCall('/slips', { token: z1.token, body: { slotId: 'SH-S1', snapshotHtml: '<p>x</p>', text: 'x' } });
  check('服务端：已结束司机 reobtain/instruction/issueSlip 均 409 SLOT_CLOSED',
    reobtain.status === 409 && instrClosed.status === 409 && issueClosed.status === 409,
    `${reobtain.status}/${instrClosed.status}/${issueClosed.status}`);

  // 网页跨时段：张伟① 访问 S2 网页
  await gotoHash(page, '/shift/driver?slot=SH-S2');
  await waitTestid(page, 'shift-denied', 10000);
  check('张伟① 访问张伟② 的 S2 网页 → 授权拒绝', true, 'shift-denied S2');

  // 打印联授权：无 cap（带张伟① 令牌）→ 拒绝
  await gotoHash(page, `/shift/print/${s2.id}`);
  await waitTestid(page, 'shift-print-denied', 10000);
  check('张伟① 无凭证打开张伟② 的 S2 打印联 → 拒绝（打印联授权范围）', true, 'shift-print-denied');
  const slipDeniedApi = await apiCall(`/slips/${s2.id}`, { token: z1.token });
  check('API：张伟① 凭本人令牌取 S2 打印联 → 403', slipDeniedApi.status === 403, `status=${slipDeniedApi.status}`);

  // 持 cap 能力链接打开：更正之后仍渲染 v1 冻结内容
  await gotoHash(page, `/shift/print/${s2.id}?cap=${s2.cap}`);
  await waitTestid(page, 'shift-print-sheet', 15000);
  await page.waitForTimeout(400);
  const frozen = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="shift-print-sheet"]');
    return { version: el?.getAttribute('data-version-id'), hash: el?.getAttribute('data-hash'), text: el?.textContent || '' };
  });
  check('更正后用 S2 打印联 cap 打开：仍证明当时内容 CV-EXT-1 + 旧胎压',
    frozen.version === 'CV-EXT-1' && frozen.text.includes(SHIFT_MARKERS.oldTire) && !frozen.text.includes(SHIFT_MARKERS.newTire),
    `version=${frozen.version} old=${frozen.text.includes(SHIFT_MARKERS.oldTire)} new=${frozen.text.includes(SHIFT_MARKERS.newTire)}`);
  check('冻结联哈希与签发时一致', frozen.hash === s2.hash, `hashMatch=${frozen.hash === s2.hash}`);
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-a-s2-slip-frozen-after-correction.png'), fullPage: true });
  artifact('shift-a-s2-slip-frozen-after-correction.png');
  check('会话 A 无页面运行时错误', A.pageErrors.length === 0, A.pageErrors.join(' | ').slice(0, 300) || 'none');

  // 回到台员并撤回 S3
  await page.goto(`${BASE}/?lang=zh#/shift/desk`, { waitUntil: 'load' });
  await waitTestid(page, 'shift-desk-login', 10000).catch(() => {});
  if (await page.locator('[data-testid="shift-desk-login"]').count()) {
    await clickTestid(page, 'shift-quick-desk');
    await waitTestid(page, 'shift-desk-title', 15000);
  } else {
    await waitTestid(page, 'shift-desk-title', 15000);
  }
  await clickTestid(page, 'shift-withdraw-SH-S3');
  await waitTestid(page, 'shift-withdraw-ok', 10000);
  check('台员撤回 S3 说明成功', (await page.textContent('[data-testid="shift-withdraw-ok"]')).includes('SH-S3'), 'shift-withdraw-ok');
  await page.waitForTimeout(300);
  const t3 = await loginDriver('li.na', 'ln123456');
  const withdrawnApi = await apiCall('/instruction?slotId=SH-S3', { token: t3.token });
  check('撤回期间李娜取 S3 正文 → 409 INSTRUCTION_WITHDRAWN', withdrawnApi.status === 409 && withdrawnApi.json.error === 'INSTRUCTION_WITHDRAWN', `${withdrawnApi.status} ${withdrawnApi.json.error}`);
  return { t3Token: t3.token };
}

async function phaseBLiNaWaiting(B, t3Token) {
  console.log('\n=== 会话 B 切李娜：撤回内容 / 申请重新交付 / 等待 ===');
  const { page } = B;
  // 当前 B 停在张伟② 的 S3 拒绝页；退出并以李娜登录
  await clickTestid(page, 'shift-driver-logout');
  await waitTestid(page, 'shift-driver-login', 10000);
  await clickTestid(page, 'shift-quick-driver-DRV-LN');
  await waitTestid(page, 'shift-driver-page', 15000);
  const identity = await (await waitTestid(page, 'shift-driver-identity')).textContent();
  check('李娜登录身份正确（LN-0303）', identity.includes('李娜') && identity.includes('LN-0303'), identity.replace(/\s+/g, ' ').slice(0, 100));
  const cards = await page.locator('[data-testid^="shift-slot-card-"]').count();
  check('李娜仅见 S3 卡片', cards === 1, `cards=${cards}`);
  await clickTestid(page, 'shift-open-slot-SH-S3');
  await waitTestid(page, 'shift-withdrawn', 10000);
  const withdrawnDom = await page.evaluate((m) => {
    const panel = document.querySelector('[data-testid="shift-withdrawn"]');
    const rich = document.querySelectorAll('[data-testid="rich-doc"]').length;
    const text = panel?.textContent || '';
    return { rich, hasNew: text.includes(m.newTire), hasOld: text.includes(m.oldTire), hasPrivate: text.includes(m.privateNote) };
  }, SHIFT_MARKERS);
  check('撤回后网页只显示撤回面板、不渲染富文本正文', withdrawnDom.rich === 0, `richDocs=${withdrawnDom.rich}`);
  check('撤回面板不含任何车况/私密正文内容', !withdrawnDom.hasNew && !withdrawnDom.hasOld && !withdrawnDom.hasPrivate, JSON.stringify(withdrawnDom));
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-b-lina-withdrawn.png'), fullPage: true });
  artifact('shift-b-lina-withdrawn.png');

  const waitStart = Date.now();
  await clickTestid(page, 'shift-request-redelivery');
  await waitTestid(page, 'shift-redelivery-waiting', 10000);
  const waitingAttr = await (await waitTestid(page, 'shift-redelivery-waiting')).getAttribute('data-waiting');
  check('申请重新交付后进入“等待重新交付”状态（data-waiting=true）', waitingAttr === 'true', `data-waiting=${waitingAttr}`);
  const waitingDom = await page.evaluate(() => ({
    rich: document.querySelectorAll('[data-testid="rich-doc"]').length,
    text: document.querySelector('[data-testid="shift-redelivery-waiting"]')?.textContent?.includes('等待') || false,
  }));
  check('等待期间仍无正文、展示等待文案', waitingDom.rich === 0 && waitingDom.text === true, JSON.stringify(waitingDom));
  await page.screenshot({ path: path.join(REPORT_DIR, 'shift-b-lina-waiting.png'), fullPage: true });
  artifact('shift-b-lina-waiting.png');

  const pendingApi = await apiCall('/instruction?slotId=SH-S3', { token: t3Token });
  check('等待期间 API 取 S3 正文 → 409 REDELIVERY_PENDING', pendingApi.status === 409 && pendingApi.json.error === 'REDELIVERY_PENDING', `${pendingApi.status} ${pendingApi.json.error}`);
  // 保持等待态可观察一小段（轮询刷新不改变状态）
  await sleep(2600);
  const stillWaiting = await page.locator('[data-testid="shift-redelivery-waiting"]').count();
  check('台员处理前等待态持续存在（重新交付的等待可观察）', stillWaiting === 1, `waitingNodes=${stillWaiting} observedMs=${Date.now() - waitStart}`);
  return { waitStart };
}

async function phaseARedeliverAndBReceive(A, B) {
  console.log('\n=== 会话 A 台员重新交付 S3 → 会话 B 自动收到新内容 ===');
  const pageA = A.page;
  // A 当前在台员页且 S3 处于 pending/withdrawn（撤回后李娜申请 → pending，轮询已同步）
  await pageA.waitForSelector('[data-testid="shift-redeliver-SH-S3"]', { timeout: 8000 });
  await clickTestid(pageA, 'shift-redeliver-SH-S3');
  await waitTestid(pageA, 'shift-redeliver-ok', 10000);
  check('台员点击重新交付成功（CV-RED-3）', (await pageA.textContent('[data-testid="shift-redeliver-ok"]')).includes('CV-RED-3'), 'shift-redeliver-ok');
  await pageA.screenshot({ path: path.join(REPORT_DIR, 'shift-a-redeliver.png'), fullPage: true });
  artifact('shift-a-redeliver.png');

  const t3 = await loginDriver('li.na', 'ln123456');
  const deliveredApi = await apiCall('/instruction?slotId=SH-S3', { token: t3.token });
  check('重新交付后李娜 API 可取 S3 新稿 CV-RED-3', deliveredApi.status === 200 && deliveredApi.json.version?.id === 'CV-RED-3', `status=${deliveredApi.status} ver=${deliveredApi.json.version?.id}`);
  check('新稿采用批准的新车况（2.5 bar）且已移除私密备注',
    deliveredApi.json.version.rawHtml.includes(SHIFT_MARKERS.newTire) && !deliveredApi.json.version.rawHtml.includes(SHIFT_MARKERS.privateCard) && !deliveredApi.json.version.rawHtml.includes('<script>'),
    `new=${deliveredApi.json.version.rawHtml.includes(SHIFT_MARKERS.newTire)} private=${deliveredApi.json.version.rawHtml.includes(SHIFT_MARKERS.privateNote)}`);

  // 会话 B 轮询自动刷新到新内容
  const pageB = B.page;
  await waitTestid(pageB, 'shift-instruction', 20000);
  await pageB.waitForSelector('[data-testid="shift-redelivered"]', { timeout: 10000 }).catch(() => {});
  await pageB.waitForSelector('[data-testid="shift-instruction"] [data-testid="rich-doc"]', { timeout: 15000 });
  const finalAudit = await securityAudit(pageB);
  const instVersion = await pageB.getAttribute('[data-testid="shift-instruction"]', 'data-version-id');
  check('李娜网页自动刷新为重新交付新稿（data-version=CV-RED-3）', instVersion === 'CV-RED-3', `version=${instVersion}`);
  check('新稿网页显示新车况 2.5 bar', finalAudit.textNewTire === true, `newTire=${finalAudit.textNewTire}`);
  check('新稿不含旧胎压与私密备注（撤回重交付清理）', finalAudit.textOldTire === false && finalAudit.textPrivate === false,
    `old=${finalAudit.textOldTire} private=${finalAudit.textPrivate}`);
  check('新稿消毒后仍无危险控件/恶意全局变量/外联请求', finalAudit.controls === 0 && finalAudit.evilGlobals.length === 0, JSON.stringify({ c: finalAudit.controls, g: finalAudit.evilGlobals }));
  await pageB.screenshot({ path: path.join(REPORT_DIR, 'shift-b-lina-redelivered.png'), fullPage: true });
  artifact('shift-b-lina-redelivered.png');

  // 打印 S3 新内容联（未打印后续时段使用已批准新内容的直接证据）
  await clickTestid(pageB, 'shift-print-slip');
  await waitTestid(pageB, 'shift-print-sheet', 15000);
  await pageB.waitForTimeout(300);
  const s3sheet = await pageB.evaluate(() => {
    const el = document.querySelector('[data-testid="shift-print-sheet"]');
    return { id: el?.getAttribute('data-slip-id'), version: el?.getAttribute('data-version-id'), text: el?.textContent || '' };
  });
  check('S3 新时段打印联使用 CV-RED-3 新内容（2.5 bar，无私密）',
    s3sheet.version === 'CV-RED-3' && s3sheet.text.includes(SHIFT_MARKERS.newTire) && !s3sheet.text.includes(SHIFT_MARKERS.privateNote),
    `id=${s3sheet.id} ver=${s3sheet.version}`);
  const pdfMode3 = await savePdf(pageB, B.cdp, 'shift-s3-slip-v3');
  check('S3 新内容打印联导出 PDF 产物', pdfMode3 === 'pdf' || pdfMode3 === 'cdp-pdf', pdfMode3);
  await pageB.screenshot({ path: path.join(REPORT_DIR, 'shift-b-s3-print-v3.png'), fullPage: true });
  artifact('shift-b-s3-print-v3.png');

  const evilB = B.requests.filter((r) => r.url.includes(SHIFT_MARKERS.evilHost));
  check('会话 B 全程无恶意外联请求', evilB.length === 0, evilB.map((r) => r.url).join(' | ') || 'none');
  check('会话 B 无页面运行时错误', B.pageErrors.length === 0, B.pageErrors.join(' | ').slice(0, 300) || 'none');
  check('会话 A 无页面运行时错误', A.pageErrors.length === 0, A.pageErrors.join(' | ').slice(0, 300) || 'none');
}

async function main() {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html')) && !process.env.SHIFT_BASE_URL) {
    console.error('dist 不存在，请先 npm run build（或 npm run verify:shift）');
    process.exit(2);
  }
  const pw = await loadPlaywright();
  const executable = findChromiumExecutable();
  console.log(`Playwright loaded; Chromium: ${executable || 'playwright 默认解析'}`);

  const serverChild = await startServer();
  console.log(`轮班验证服务器已启动: ${BASE} (data=${DATA_FILE})`);

  const browser = await pw.chromium.launch({
    executablePath: executable,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter', '--disable-breakpad', '--force-color-profile=srgb'],
  });

  const summary = {
    generatedAt: new Date().toISOString(),
    task: '同车轮班交接：授权 / 快照 / 撤回重交付 / 富文本安全 双会话验证',
    environment: { node: process.version, chromiumExecutable: executable || 'default', base: BASE, sessions: ['A: desk+张伟① 1280x900', 'B: 张伟②→李娜 390x844'] },
    markers: SHIFT_MARKERS,
    checks,
    artifacts,
    flow: {},
  };

  let A = null;
  let B = null;
  try {
    const matrix = await apiAuthorizationMatrix();
    seedTimes.s1End = matrix.seedState.slots[0].endMs;
    seedTimes.s2Start = matrix.seedState.slots[1].startMs;

    A = await newSession(browser, { viewport: { width: 1280, height: 900 }, label: 'A-desk-zhang1' });
    B = await newSession(browser, { viewport: { width: 390, height: 844 }, label: 'B-zhang2-lina' });
    summary.flow.contextCount = browser.contexts().length;
    check('启动两个相互独立的 Chromium 会话（BrowserContext）', browser.contexts().length >= 2, `contexts=${browser.contexts().length}`);

    await phaseSessionADeskReturn(A);
    const b1 = await phaseSessionBDriverB1(B, SHIFT_MARKERS);
    summary.flow.s2Slip = b1.s2;
    await phaseACorrectionAndZhang1(A, b1.s2);
    await phaseBLiNaWaiting(B, matrix.ln.token);
    await phaseARedeliverAndBReceive(A, B);

    // 会话隔离证据：两个上下文的本地会话身份不同
    const authA = await A.page.evaluate(() => localStorage.getItem('shift-auth-v1') || '');
    const authB = await B.page.evaluate(() => localStorage.getItem('shift-auth-v1') || '');
    check('两个会话 localStorage 会话相互独立且身份不同（A=台员，B=李娜）',
      authA.includes('"kind":"desk"') && authB.includes('"id":"DRV-LN"') && authA !== authB,
      `A=${authA.slice(0, 80)} B=${authB.slice(0, 80)}`);

    const finalState = (await apiCall('/state', { token: await apiCallDeskToken() })).json.state;
    writeFileSync(path.join(REPORT_DIR, 'shift-final-state.json'), JSON.stringify(finalState, null, 2));
    artifact('shift-final-state.json');
    summary.flow.final = {
      slots: finalState.slots.map((s) => ({ id: s.id, driverId: s.driverId, state: s.instructionState, returned: !!s.actualReturn, late: s.actualReturn?.late ?? false, version: s.activeVersionId, slips: s.printedSlipIds })),
      slips: finalState.slips.map((s) => ({ id: s.id, slot: s.slotId, version: s.versionId, hash: s.contentHash.slice(0, 16), prints: s.printCount })),
      copies: finalState.copies.map((c) => c.id),
      events: finalState.events.length,
    };
  } catch (e) {
    console.error('验证流程异常:', e);
    check('双会话验证流程完整执行', false, String(e && e.stack ? e.stack : e).slice(0, 800));
    try {
      if (A) await A.page.screenshot({ path: path.join(REPORT_DIR, 'shift-fatal-A.png'), fullPage: true });
      if (B) await B.page.screenshot({ path: path.join(REPORT_DIR, 'shift-fatal-B.png'), fullPage: true });
    } catch { /* ignore */ }
  } finally {
    await browser.close().catch(() => {});
    serverChild.kill('SIGTERM');
  }

  const failed = checks.filter((c) => !c.pass);
  summary.pass = failed.length === 0;
  summary.failedCount = failed.length;
  summary.totalCount = checks.length;
  writeFileSync(path.join(REPORT_DIR, 'shift-verification-report.json'), JSON.stringify(summary, null, 2));

  const md = [];
  md.push('# 同车轮班交接 · 双 Chromium 会话验证报告');
  md.push('');
  md.push(`- 生成时间：${summary.generatedAt}`);
  md.push(`- 服务器：${BASE}`);
  md.push(`- 会话：A = 取还车台员 + 同名司机张伟①（1280×900）；B = 张伟②（390×844）→ 李娜`);
  md.push(`- 结论：**${summary.pass ? `全部通过 ✅（${checks.length} 项）` : `存在 ${failed.length} 项失败 ❌ / 共 ${checks.length} 项`}**`);
  md.push('');
  md.push('## 业务时序与证据');
  md.push('');
  md.push('1. 种子：两条同名“张伟”（ZW-0101 / ZW-0202）、三个时段 S1/S2/S3、混有车况/私密/恶意载荷的外来富文本。');
  md.push('2. 会话 A 台员登记 S1 迟到交还（+50 分钟），仅 S1 变更；张伟① 事后被拒重新取得说明（409 SLOT_CLOSED）。');
  md.push('3. 会话 B 张伟② 查看 S2：消毒后无脚本/控件/伪链接/外联，合法链接保留；复制并打开复制稿；打印 S2 独立联（CV-EXT-1 快照 + SHA-256 + PDF）。');
  md.push('4. 台员批准 CV-CORR-2 车况更正：S3 未打印 → 新内容；S2 已打印 → 联内冻结 v1，更正后凭 cap 打开仍证明旧内容。');
  md.push('5. 台员撤回 S3 → 李娜会话只见撤回态（API 409）→ 申请重交付并观察等待 → 台员 CV-RED-3 重新交付 → 自动收到新车况稿（无私密备注）并打印 S3 PDF。');
  md.push('6. 授权矩阵：同名不授权；跨时段网页/打印联/API 均 403/401；cap 能力链接仅限持联人。');
  md.push('');
  md.push('## 检查项');
  md.push('');
  for (const c of checks) md.push(`- [${c.pass ? 'x' : ' '}] ${c.name}${c.detail ? ` — \`${c.detail.replace(/`/g, '\\`')}\`` : ''}`);
  md.push('');
  md.push('## 产物');
  md.push('');
  for (const a of artifacts) md.push(`- \`reports/${a.file}\` ${a.exists ? `(${a.bytes} B)` : '（缺失）'}`);
  md.push('');
  writeFileSync(path.join(REPORT_DIR, 'shift-verification-report.md'), md.join('\n'));

  console.log(`\n报告已写入 reports/shift-verification-report.json / .md（${checks.length} 项，失败 ${failed.length}）`);
  console.log(summary.pass ? 'ALL_SHIFT_CHECKS_PASS' : `SHIFT_VERIFY_HAS_FAILURES: ${failed.length}`);
  process.exit(summary.pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
