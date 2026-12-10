/**
 * 零依赖生产静态服务器（容器 CMD 即 node server.mjs）。
 * - 托管 Vite 构建产物 dist/
 * - 正确 MIME、gzip 文本资源、哈希资源不可变缓存
 * - /health 供容器健康检查与验证脚本探活
 * - 未知非文件路由回退 index.html（本应用为单页状态切换，无前端路由依赖）
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { shiftApiHandler } from './server/shift-api.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
};

const GZIP_TYPES = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);
const gzipCache = new Map();

async function gzipBuffer(filePath, buffer) {
  const st = await stat(filePath);
  const key = `${filePath}:${st.mtimeMs}:${buffer.length}`;
  const hit = gzipCache.get(key);
  if (hit) return hit;
  const compressed = await new Promise((resolve, reject) => {
    zlib.gzip(buffer, { level: 6 }, (err, out) => (err ? reject(err) : resolve(out)));
  });
  if (gzipCache.size > 64) gzipCache.clear();
  gzipCache.set(key, compressed);
  return compressed;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === '/health') {
      sendJson(res, 200, { ok: true, service: 'shared-station-workbench', ts: Date.now() });
      return;
    }

    // 同车轮班交接模块的共享状态 API（零依赖 JSON 存储，见 server/shift-api.mjs）
    if (pathname.startsWith('/api/shift/')) {
      const handled = await shiftApiHandler(req, res);
      if (handled) return;
    }

    // 防目录穿越：解析后必须仍在 DIST 内
    const safePath = path.normalize(path.join(DIST, pathname));
    if (!safePath.startsWith(DIST + path.sep) && safePath !== DIST) {
      sendJson(res, 403, { error: 'forbidden' });
      return;
    }

    let filePath = safePath;
    let fileStat;
    try {
      fileStat = await stat(filePath);
    } catch {
      fileStat = null;
    }
    if (fileStat && fileStat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      fileStat = await stat(filePath).catch(() => null);
    }
    // SPA 回退：无扩展名的未知路由返回 index.html
    if (!fileStat || !fileStat.isFile()) {
      if (path.extname(pathname)) {
        sendJson(res, 404, { error: 'not found', path: pathname });
        return;
      }
      filePath = path.join(DIST, 'index.html');
      fileStat = await stat(filePath);
    }

    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const acceptGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const isHashedAsset = pathname.startsWith('/assets/');
    const cacheControl =
      ext === '.html'
        ? 'no-cache'
        : isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : ext === '.woff2' || ext === '.woff'
            ? 'public, max-age=86400'
            : 'public, max-age=3600';

    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');

    // HEAD 请求
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Length': fileStat.size });
      res.end();
      return;
    }

    if (acceptGzip && GZIP_TYPES.has(ext)) {
      const raw = await readFile(filePath);
      const gz = await gzipBuffer(filePath, raw);
      res.writeHead(200, {
        'Content-Encoding': 'gzip',
        'Content-Length': gz.length,
        Vary: 'Accept-Encoding',
      });
      res.end(gz);
      return;
    }

    res.writeHead(200, { 'Content-Length': fileStat.size });
    createReadStream(filePath).on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end('internal error');
    }).pipe(res);
  } catch (err) {
    sendJson(res, 500, { error: String(err && err.message ? err.message : err) });
  }
});

server.headersTimeout = 30000;
server.keepAliveTimeout = 10000;

server.listen(PORT, HOST, () => {
  console.log(`[station-workbench] static server listening on http://${HOST}:${PORT} (dist=${DIST})`);
});

function shutdown(signal) {
  console.log(`[station-workbench] received ${signal}, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
