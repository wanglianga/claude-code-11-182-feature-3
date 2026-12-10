/**
 * 轮班交接模块 HTTP API（零依赖）。
 *
 * 被两处复用：
 *  - server.mjs（生产 / 容器，node server.mjs）直接调用 shiftApiHandler；
 *  - vite.config.ts 的开发中间件调用同一个 handler，保证 npm run dev 与生产一致。
 *
 * 路由前缀 /api/shift：
 *  POST /reset                 重置为确定性种子（E2E 用）
 *  POST /driver-login           驾驶人登录（两条同名记录靠账号区分）
 *  POST /desk-login            取还车台员登录
 *  GET  /state                  按身份裁剪的状态（Bearer）
 *  GET  /instruction?slotId=    取该时段当前说明原文（授权 + 结束时段拒绝）
 *  POST /return                 实际交还确认（仅改指定原时段）
 *  POST /correction            台员批准车况更正并发布
 *  POST /withdraw              撤回时段说明
 *  POST /redelivery-request    驾驶人申请重新交付（进入等待）
 *  POST /redeliver             台员重新交付
 *  POST /reobtain              已结束司机重新取得尝试（预期 409）
 *  POST /slips                 签发打印联（冻结消毒后快照）
 *  POST /slips/:id/printed     记录打印
 *  GET  /slips/:id?cap=        打开打印联（cap 能力链接或本人/台员 Bearer）
 *  POST /copies                生成复制稿
 *  GET  /copies/:id?cap=       打开复制稿
 *  GET  /templates              台员取更正草稿模板
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ApiError,
  ShiftStore,
  confirmReturn,
  createCopy,
  getCopy,
  getInstruction,
  getSlip,
  issueSlip,
  loginDesk,
  loginDriver,
  markSlipPrinted,
  projectState,
  redeliverInstruction,
  requestReobtain,
  requestRedelivery,
  approveCorrection,
  verifyToken,
  withdrawInstruction,
} from './shift-domain.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = process.env.SHIFT_DATA_FILE || path.join(ROOT, 'data', 'shift-state.json');

let storeSingleton = null;
function store() {
  if (!storeSingleton) storeSingleton = new ShiftStore(DATA_FILE);
  return storeSingleton;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    let aborted = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_024 * 1024) {
        aborted = true;
        reject(new ApiError(413, 'BODY_TOO_LARGE', '请求体超过 1MB'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (aborted) return;
      if (!data.trim()) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new ApiError(400, 'BAD_JSON', '请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function authFromReq(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? verifyToken(m[1].trim()) : null;
}

function requireAuth(req, res) {
  const auth = authFromReq(req);
  if (!auth) {
    sendJson(res, 401, { error: 'UNAUTHORIZED', message: '未登录或会话已失效' });
    return null;
  }
  return auth;
}

/**
 * 处理 /api/shift 请求。
 * @returns {Promise<boolean>} 是否由本处理器接管（false 表示非本前缀，交回静态/中间件链）
 */
export async function shiftApiHandler(req, res) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = decodeURIComponent(url.pathname);
  if (pathname !== '/api/shift' && !pathname.startsWith('/api/shift/')) return false;

  try {
    const state = store().state;
    const route = pathname.replace(/^\/api\/shift/, '') || '/';
    const method = req.method || 'GET';
    const seg = route.split('/').filter(Boolean); // e.g. ['slips','SLIP-001']

    // ---- 无需鉴权 ----
    if (method === 'POST' && route === '/reset') {
      const fresh = store().reset();
      sendJson(res, 200, { ok: true, seededAtMs: fresh.seededAtMs });
      return true;
    }

    if (method === 'POST' && route === '/driver-login') {
      const body = await readJsonBody(req);
      const result = loginDriver(state, body.username, body.password);
      store().persist();
      sendJson(res, 200, result);
      return true;
    }

    if (method === 'POST' && route === '/desk-login') {
      const body = await readJsonBody(req);
      const result = loginDesk(state, body.username, body.password);
      store().persist();
      sendJson(res, 200, result);
      return true;
    }

    // 打印联 / 复制稿的能力链接（?cap=），无需登录态；携带 Bearer 时也按本人/台员授权
    if (method === 'GET' && seg[0] === 'slips' && seg.length === 2) {
      const slip = getSlip(state, seg[1], { cap: url.searchParams.get('cap'), auth: authFromReq(req) });
      sendJson(res, 200, { slip });
      return true;
    }
    if (method === 'GET' && seg[0] === 'copies' && seg.length === 2) {
      const copy = getCopy(state, seg[1], { cap: url.searchParams.get('cap'), auth: authFromReq(req) });
      sendJson(res, 200, { copy });
      return true;
    }
    // 打印动作计数：持联 cap 即可记录（打印联本身是能力凭证）
    if (method === 'POST' && seg[0] === 'slips' && seg[2] === 'printed' && seg.length === 3) {
      const body = await readJsonBody(req).catch(() => ({}));
      const result = markSlipPrinted(state, seg[1], body.cap || url.searchParams.get('cap'));
      store().persist();
      sendJson(res, 200, result);
      return true;
    }

    // ---- 以下均需登录 ----
    const auth = requireAuth(req, res);
    if (!auth) return true;

    if (method === 'GET' && route === '/state') {
      sendJson(res, 200, { state: projectState(state, auth) });
      return true;
    }

    if (method === 'GET' && route === '/instruction') {
      const slotId = url.searchParams.get('slotId') || '';
      const result = getInstruction(state, slotId, auth);
      sendJson(res, 200, result);
      return true;
    }

    if (method === 'GET' && route === '/templates') {
      if (auth.kind !== 'desk') throw new ApiError(403, 'FORBIDDEN', '仅台员可获取更正模板');
      sendJson(res, 200, { correctionHtml: state.templates.correctionHtml });
      return true;
    }

    if (method === 'POST' && route === '/return') {
      const body = await readJsonBody(req);
      confirmReturn(state, body, auth);
      store().persist();
      sendJson(res, 200, { ok: true, state: projectState(state, auth) });
      return true;
    }

    if (method === 'POST' && route === '/correction') {
      const body = await readJsonBody(req);
      const result = approveCorrection(state, body, auth);
      store().persist();
      sendJson(res, 200, { ok: true, ...result, state: projectState(state, auth) });
      return true;
    }

    if (method === 'POST' && route === '/withdraw') {
      const body = await readJsonBody(req);
      withdrawInstruction(state, body.slotId, auth);
      store().persist();
      sendJson(res, 200, { ok: true, state: projectState(state, auth) });
      return true;
    }

    if (method === 'POST' && route === '/redelivery-request') {
      const body = await readJsonBody(req);
      requestRedelivery(state, body.slotId, auth);
      store().persist();
      sendJson(res, 200, { ok: true, state: projectState(state, auth) });
      return true;
    }

    if (method === 'POST' && route === '/redeliver') {
      const body = await readJsonBody(req);
      redeliverInstruction(state, body.slotId, auth);
      store().persist();
      sendJson(res, 200, { ok: true, state: projectState(state, auth) });
      return true;
    }

    if (method === 'POST' && route === '/reobtain') {
      const body = await readJsonBody(req);
      const result = requestReobtain(state, body.slotId, auth);
      sendJson(res, 200, result);
      return true;
    }

    if (method === 'POST' && route === '/slips') {
      const body = await readJsonBody(req);
      const slip = issueSlip(state, body, auth);
      store().persist();
      sendJson(res, 200, { ok: true, slip });
      return true;
    }

    if (method === 'POST' && route === '/copies') {
      const body = await readJsonBody(req);
      const copy = createCopy(state, body, auth);
      store().persist();
      sendJson(res, 200, { ok: true, copy });
      return true;
    }

    sendJson(res, 404, { error: 'NOT_FOUND', message: `未知的 shift API：${method} ${route}` });
    return true;
  } catch (e) {
    if (e instanceof ApiError) {
      sendJson(res, e.status, { error: e.code, message: e.message });
    } else {
      console.error('[shift-api] unhandled:', e);
      sendJson(res, 500, { error: 'INTERNAL', message: String(e && e.message ? e.message : e) });
    }
    return true;
  }
}

/** Vite 开发服务器中间件插件：让 npm run dev 也具备同一套 /api/shift。 */
export function shiftApiVitePlugin() {
  return {
    name: 'shift-api-middleware',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        shiftApiHandler(req, res)
          .then((handled) => {
            if (!handled) next();
          })
          .catch(next);
      });
    },
  };
}
