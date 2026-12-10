import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// 轮班交接模块的 /api/shift 与生产 server.mjs 共用同一个零依赖处理器，
// 使 npm run dev（Vite 中间件）与 npm start（server.mjs）行为一致。
const shiftApiPlugin = (): Plugin => ({
  name: 'shift-api-middleware',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      // @ts-ignore 本地零依赖 ESM 服务端模块，无类型声明
      void import('./server/shift-api.mjs')
        .then((m) => m.shiftApiHandler(req, res))
        .then((handled: boolean) => {
          if (!handled) next();
        })
        .catch(next);
    });
  },
});

// 生产构建为纯静态资源，由 server.mjs / 容器镜像托管。
// 不引入额外运行时依赖，保证 3 Mbps + 120ms RTT 冷开下首办 < 1.2s。
export default defineConfig({
  plugins: [react(), shiftApiPlugin()],
  base: './',
  build: {
    target: 'es2020',
    cssCodeSplit: false,
    sourcemap: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
});
