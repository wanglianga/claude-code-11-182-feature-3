# 多阶段构建：构建阶段安装依赖并产出 dist；运行阶段仅含静态服务器与产物
FROM node:22-alpine AS build
WORKDIR /app

# 使用国内镜像源（与任务环境一致；如在其他网络构建可覆盖 .npmrc）
COPY .npmrc ./
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0
COPY server.mjs ./
COPY server/ ./server/
COPY --from=build /app/dist ./dist
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=4s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
