# 共享车辆取还车工作台 · محطة السيارات المشتركة

面向共享车辆站点的**中文 / 阿拉伯语（RTL）取还车工作台**，使用 **React 18 + TypeScript + Vite 6** 交付，可重建、可容器化一键启动。工程包含两条相互独立又共用同一套设计系统的业务线：

业务闭环 A（原有 · 顾客核对 / 站员交接 / 调度放行）：

1. **顾客核对（手机端 390×844）**：在手机上逐项核对两辆车的**车辆编号、钥匙柜号、押金、使用费**（两车费用并列），支持按 A/B 交错顺序核对；选择字体入口后生成**核对确认单**并打印，交给站员。
2. **站员交接**：凭回执编号选择顾客确认单，登记每辆车的**钥匙交付、钥匙标签、五项车况检查（正常/异常/不适用）与损伤备注**。
3. **调度员放行**：复核金额与车况记录，填写闸口与备注后**放行**或**驳回**。

业务闭环 B（本批次新增 · 同车轮班交接）：

4. **取还车台轮替交付**：同一辆车 `RT-7788` 的**三个时段（S1/S2/S3）轮替计划**，样本含**两条同名“张伟”驾驶人记录**（工号 `ZW-0101` / `ZW-0202`，靠账号/工号区分）与**混有车况、私密备注和恶意载荷的外来富文本**。台员在取还车台登记**实际交还**（前段迟到确认只改原时段）、批准**共用车况更正**、**撤回**说明并**重新交付**；驾驶人在本人会话查看**网页说明**、**复制说明稿**、签发**独立打印联**并打印、打开复制稿。网页与打印联均按时段+驾驶人授权，外来富文本经白名单消毒，不能操作交接控件或发出未许可请求。

> 数据架构：闭环 A 仍为纯前端 `localStorage`（两条种子回执，无需后端）；闭环 B 的轮班状态由 `server.mjs` 内置的**零依赖 Node API**（`/api/shift/*`，JSON 文件持久化到 `data/shift-state.json`）在多个独立浏览器会话间共享，`npm run dev` 的 Vite 中间件复用同一处理器，因此开发与生产行为一致。容器镜像同时托管静态产物与该 API。

---

## 技术栈

- React 18 + TypeScript（strict）+ Vite 6（生产构建单包，JS gzip ≈ 86 KB、CSS gzip ≈ 7 KB；含轮班模块）
- 零运行时 UI/路由依赖：闭环 A 为视图状态机 + Context + `localStorage`；闭环 B 为哈希路由 + Context + 零依赖 Node JSON API
- **轮班安全边界**：`src/shift/sanitize.ts` 基于 DOMParser 的白名单消毒（标签/属性/协议三层），打印联与复制稿均冻结消毒后快照 + SHA-256；服务端 HMAC 会话令牌 + 时段级授权 + 打印联/复制稿一次性 cap 能力链接
- 阿拉伯字体自托管（`public/fonts/`，woff2）：
  - 备用字体 **Noto Sans Arabic**（400/700，阿拉伯文子集，覆盖页面全部 46 个阿语字符）
  - 细节字体 **Noto Kufi Arabic**（400/700，晚到加载；字体 cmap 含 1030 个当前页未使用的阿拉伯区块字符）
- 验证：Node + Playwright（复用环境预装 `playwright@1.65.1` 与缓存的 Chromium 1255 headless-shell）
  - `scripts/verify.mjs`：冷启动性能 + 双语 + 闭环 A 全链路 + 字体/布局审计 E2E（390×844 / 3 Mbps / 120 ms RTT）
  - `scripts/shift-verify.mjs`：**两个独立 Chromium 会话**完成轮班交还/查看/复制/打印/打开复制稿与授权、快照、撤回重交付、富文本安全核对（91 项断言）
- 容器：多阶段 `Dockerfile`（node:22-alpine 构建 + 运行，运行阶段同时复制 `server.mjs` 与 `server/`）+ `docker-compose.yml`

## 目录结构

```
.
├── index.html                 # 首帧前确定 lang/dir（?lang= 优先），防 RTL 闪烁
├── vite.config.ts
├── tsconfig.json
├── server.mjs                 # 零依赖生产静态服务器（gzip/MIME/健康检查/SPA 回退），容器 CMD
├── Dockerfile / docker-compose.yml / .dockerignore
├── .npmrc                     # npmmirror 镜像源
├── public/
│   ├── favicon.svg
│   └── fonts/                 # 4 个自托管阿拉伯 woff2（备用×2、细节×2）
├── scripts/
│   ├── verify.mjs             # 冷启动性能 + 双语 + 全链路 + 字体/布局审计 E2E
│   ├── shift-verify.mjs       # 同车轮班双独立 Chromium 会话 E2E（91 项断言）
│   └── font-audit.py          # 字体 cmap 覆盖与“页外字符”证据（fontTools）
├── server.mjs                 # 零依赖生产静态服务器（gzip/MIME/健康检查/SPA 回退）+ 挂载 /api/shift
├── server/
│   ├── shift-domain.mjs       # 轮班种子/富文本样本/授权与状态机/快照哈希/HMAC（单一事实源）
│   └── shift-api.mjs          # /api/shift HTTP 处理器 + JSON 持久化 + Vite 中间件插件
├── reports/                   # 验证产物（报告 JSON/MD、回执/打印联 JSON/PDF、截图、字体覆盖 JSON）
└── src/
    ├── main.tsx / App.tsx / styles.css
    ├── types.ts
    ├── i18n/strings.ts        # 闭环 A 中阿词典、车况/字段元数据
    ├── data/seed.ts           # 两辆车数据、测试账号、种子回执
    ├── state/store.tsx        # Lang/Session/Store 三个 Provider 与闭环 A 工作流状态机
    ├── shift/                 # 闭环 B：轮班交接模块
    │   ├── types.ts           # 轮班领域类型（与 server/shift-domain.mjs 对应）
    │   ├── sanitize.ts        # 外来富文本白名单消毒 + 剪贴板/独立复制稿 HTML
    │   ├── api.ts             # /api/shift 客户端、会话令牌、哈希路由工具
    │   ├── directory.ts       # 登录页演示账号目录（两条同名记录）
    │   ├── shiftStrings.ts    # 轮班模块中阿文案
    │   ├── ShiftContext.tsx   # ShiftProvider（会话/状态/动作/轮询刷新）
    │   ├── ShiftApp.tsx       # 哈希路由（#/shift/{home,login,driver,desk,print,copy}）
    │   ├── components/RichDoc.tsx
    │   └── pages/             # ShiftHome、DriverLogin、DriverPage、DeskPage、PrintSlipPage、CopyDraftPage
    ├── lib/audit.ts           # ResourceTiming 资源量 + CTA 矩形采样 + 双入口审计报告
    ├── lib/fonts.ts           # 备用字体即时加载 / 细节字体延迟调度与等待
    ├── components/            # Header、ReceiptSheet、StatusBadge
    └── pages/                 # CustomerPage、LoginPage、StaffPage、DispatcherPage
```

## 本地启动

运行时使用容器内预装的 Node 22（`/opt/node-22/bin/node`，PATH 已指向）。

### 方式 A：开发模式（热更新）

```bash
npm install            # 已配置 registry=https://registry.npmmirror.com
npm run dev            # http://0.0.0.0:5173 ，手机尺寸建议用浏览器设备模拟 390×844
```

### 方式 B：生产构建 + 静态服务器（与容器内运行方式一致）

```bash
npm run build          # tsc --noEmit && vite build，产物在 dist/
npm start              # 等价于 node server.mjs，监听 http://0.0.0.0:8080
# 或：npm run preview （Vite 预览，端口 4173）
```

`server.mjs` 提供 gzip 压缩、正确 MIME、哈希资源不可变缓存、`/health` 健康检查与 SPA 回退；同时挂载轮班模块的 `/api/shift/*` 零依赖 API（状态持久化在 `data/shift-state.json`，可删除该文件或调用 `POST /api/shift/reset` 重置种子）。

### 轮班交接模块的入口 URL（哈希路由，无需服务端路由支持）

| 入口 | URL | 说明 |
| --- | --- | --- |
| 轮班首页 | `http://localhost:8080/#/shift` | 模块说明与两个工作台入口；旧顶栏也新增了「轮班交接台」按钮（`data-testid="open-shift"`） |
| 驾驶人登录 | `http://localhost:8080/#/shift/login` | 三条驾驶人卡片，两条同名“张伟”按工号区分 |
| 驾驶人本人页 | `http://localhost:8080/#/shift/driver`（可带 `?slot=SH-S2`） | 仅本人时段；越权时段显示拒绝面板 |
| 取还车台 | `http://localhost:8080/#/shift/desk` | 台员登录后交付计划/交还/更正/撤回/重交付 |
| 独立打印联 | `http://localhost:8080/#/shift/print/SLIP-001?cap=<凭证>` | 独立 A4 打印联；cap 为签发时生成的一次性能力链接 |
| 复制稿 | `http://localhost:8080/#/shift/copy/COPY-001?cap=<凭证>` | 复制时刻快照的独立留档页 |

> 开发模式 `npm run dev`（5173）通过 Vite 中间件复用同一个 `server/shift-api.mjs`，上表 URL 把端口换成 5173 即可；`?lang=zh` / `?lang=ar` 仍可预置语言。

### 方式 C：Docker Compose 一键启动（推荐交付方式）

```bash
docker compose up --build -d
# 打开 http://localhost:8080
docker compose logs -f
docker compose down
```

> 说明：本交付沙箱内没有 docker CLI / daemon，因此未在沙箱内实际构建镜像；但镜像的启动命令就是已实测通过的 `node server.mjs`——原有 `scripts/verify.mjs` 与新增 `scripts/shift-verify.mjs` 都是直接拉起该入口（后者还通过它验证了 `/api/shift` 全部接口与双会话链路）。Dockerfile 使用 `node:22-alpine` 多阶段构建，运行阶段已 `COPY server.mjs ./` 与 `COPY server/ ./server/`，`docker compose` 配置 8080 端口映射与 healthcheck；轮班状态写入容器内 `data/shift-state.json`（演示用途，`docker compose down` 后随容器清除，也可挂卷持久化）。

## 测试账号

顾客核对端**无需登录**，打开即为顾客工作台（可直接访问 `/?lang=zh` 或 `/?lang=ar` 预置语言）。
站员 / 调度员通过右上角「站员 / 调度员入口」登录，也可使用登录页的一键登录按钮：

| 角色 | 账号 | 密码 | 显示名 | 工作台 |
| --- | --- | --- | --- | --- |
| 站员 | `staff01` | `staff1234` | 站员 · 王磊 | 交钥匙 + 车况登记 |
| 调度员 | `dispatch01` | `disp1234` | 调度员 · 陈屿 | 复核 + 放行/驳回 |

登录为前端演示鉴权（账号表见 `src/data/seed.ts`），会话与业务数据均持久化在 localStorage。

### 轮班交接模块测试账号（闭环 B，服务端校验 + HMAC 令牌）

| 角色 | 账号 | 密码 | 显示名 / 工号 | 授权时段 |
| --- | --- | --- | --- | --- |
| 取还车台员 | `desk01` | `desk1234` | 周敏 · `DESK-001` | 全部三个时段（计划/交还/更正/撤回/重交付） |
| 驾驶人（同名记录①） | `zhang.wei1` | `zw123456` | **张伟** · `ZW-0101`（138****1001，轮班一组·早班） | `SH-S1`（前段，种子中已过结束时间，用于迟到交还与结束后拒取） |
| 驾驶人（同名记录②） | `zhang.wei2` | `zw123456` | **张伟** · `ZW-0202`（139****2002，轮班二组·中班） | `SH-S2`（现任，查看/复制/打印更正前 v1 联） |
| 驾驶人 | `li.na` | `ln123456` | 李娜 · `LN-0303`（137****3003，轮班三组·晚班） | `SH-S3`（后续时段，经历撤回→等待→CV-RED-3 重交付） |

登录页对三名驾驶人均提供一键登录按钮（`shift-quick-driver-DRV-ZW1/ZW2/LN`、`shift-quick-desk`）。两条记录姓名完全相同，界面与授权一律以**工号/账号/驾驶人 ID** 区分；用 `zhang.wei1` 的会话访问 `SH-S2` 或 `SLIP-001` 均被拒绝（网页 403 面板、API 403、打印联拒绝页）。

## 验证方式与实测结论

### 一键自动化验证

```bash
npm run verify         # 先 npm run build，再运行 scripts/verify.mjs
```

脚本会自动在 `127.0.0.1:8099` 拉起 `server.mjs`（也可用 `BASE_URL=http://127.0.0.1:8080` 复用已启动服务），并：

- 启动 **Chromium 1255（chrome-headless-shell）**，视口 **390×844**；
- 通过 CDP `Network.emulateNetworkConditions` 施加 **3 Mbps（375000 B/s）+ 120 ms 延迟**，每场景全新上下文并禁用缓存（冷开）；
- 跑三个场景：**中文**、**阿语·入口一（备用字形即办）**、**阿语·入口二（等待细节字体）**；
- 每个阿语场景按固定交错序列点击 8 个核对项（A车车辆 → B车柜号 → A车押金 → B车使用费 → …，顺序为 `ABABABAB`），生成回执、触发打印、导出 PDF，并继续走通「站员交接 → 调度放行」全链路；中文场景同样走完整链路；
- 断言时序阈值、字体请求、金额、核对顺序、CTA 位移、资源字节、布局矩形、状态流转与页面运行时错误；
- 产出：
  - `reports/verification-report.json` / `verification-report.md`（逐项 PASS/FAIL 与指标表）
  - `reports/receipt-zh.json/.pdf`、`reports/receipt-ar-fallback.json/.pdf`、`reports/receipt-ar-detail.json/.pdf`
  - 各场景顾客页、回执顶部/审计区、站员、调度截图，以及 `reports/font-coverage.json`

> 脚本优先使用项目内 `playwright`，缺失时回退到环境预装的 `/opt/node-22/lib/node_modules/playwright`，并自动发现 `~/.cache/ms-playwright` 下的 `chrome-headless-shell-*`。本机若另装 Playwright，可 `npm i -D playwright` 后 `npx playwright install chromium`。

### 同车轮班交接 · 两个独立 Chromium 会话验证（本批次新增）

```bash
npm run verify:shift   # 等价于 npm run build && node scripts/shift-verify.mjs
# 可选：SHIFT_VERIFY_PORT=8098（默认）；SHIFT_BASE_URL=http://127.0.0.1:某端口 复用已启动服务
```

脚本在 `127.0.0.1:8098` 自动拉起 `server.mjs`（轮班状态文件隔离到 `reports/shift-runtime-state.json`，启动即 `POST /api/shift/reset` 重建确定性种子），启动**同一个 Chromium 1255 的两个互相独立的 BrowserContext**（各自 localStorage/会话隔离，共用同一 API 状态）：

- **会话 A（1280×900）= 取还车台员 `desk01` + 前段同名司机张伟① `zhang.wei1`**：核对三轮替计划与两条同名记录 → 登记 `SH-S1` 迟到交还 → 批准车况更正 `CV-CORR-2` → 切张伟①验证已结束时段拒取与跨时段授权 → 凭 cap 打开更正后的 S2 冻结联 → 回台员撤回 `SH-S3` → 重新交付 `CV-RED-3`。
- **会话 B（390×844）= 中段同名司机张伟② `zhang.wei2` → 后段司机李娜 `li.na`**：仅见本人 S2 → 查看外来富文本并做 DOM/网络安全审计 → 复制（剪贴板 text/plain + 服务端复制稿）→ 打开复制稿 → 签发/打印 S2 独立打印联并导出 PDF → 跨时段授权探测 → 切李娜验证撤回态、申请重交付与等待态 → 自动收到 `CV-RED-3` 新稿 → 打印 S3 新内容联 PDF。

**本次实测（2026-12-09，容器内 Node v22.14.0 + Chromium 1255 headless-shell，退出码 0，`reports/shift-verification-report.json`：91 项断言全部 PASS；最后一次 canonical 运行时间 21:19 UTC）**，题目约束逐条有对应断言：

| 题目要求 | 实测证据（断言数与关键值） |
| --- | --- |
| 两条同名驾驶人记录、三个时段、混合外来富文本 | 计划含 S1/S2/S3；两条 `张伟` 工号 `ZW-0101/ZW-0202`；外来稿含旧胎压 `右前轮胎压实测 1.9 bar`、私密备注 `尾号 8821` 与 `<script>/img onerror/svg onload/javascript:/data:/form+button/iframe/onmouseover` 载荷 |
| 网页与打印联授权范围 | API 矩阵 13 项：张伟② 取 S2=200，张伟①/李娜跨时段均 403 `FORBIDDEN_SLOT`，无令牌 401；UI 跨时段网页显示 `shift-denied`；张伟① 无 cap 打开 S2 打印联显示 `shift-print-denied`、API 403；打印联授权声明写明 `S2 … 张伟（工号 ZW-0202）`；两上下文 localStorage 会话身份不同（A=desk，B=DRV-LN） |
| 合法链接 | 消毒后合法链接保留为 `https://handbook.example.cn/shift/key-handover`，且强制 `target="_blank" rel="noopener noreferrer nofollow"`；`javascript:/data:/vbscript:` 链接 0 残留；恶意属性 `on*` 0、危险标签/控件 0、5 个恶意全局变量均未定义 |
| 外来说明不得操作交接控件 / 未许可请求 | `.rich-doc` 内 `script,iframe,form,button,input,textarea,select,svg,img,object,embed,video,audio` 计数 0，`on*` 属性 0，`a:not([href])` 0（伪链接降级为纯文本），消毒产物无 `__SHIFT_*` 代码 / `evil.example` / `javascript:` 残留（含 SVG 命名空间内嵌套脚本整树移除）；外来 form 的「一键接管交接」文本随表单移除；5 个恶意全局变量均未定义；两会话全部网络请求同源，对 `evil.example` 等恶意主机请求数 = 0（A/B 均断言无 pageerror） |
| 前段迟到交还只改原时段 | S1 确认横幅 `data-late="true" data-slot="SH-S1"`，落库 `late=true, lateMinutes=50`；S2/S3 无交还记录且计划起止毫秒与种子一致 |
| 已结束司机不能重新取得说明 | 张伟① 的 S1 显示 `shift-slot-ended`，无复制/打印按钮；点「申请重新取得」出现 `shift-reobtain-denied`；服务端 `reobtain` / `instruction` / `issueSlip` 三个入口均 409 `SLOT_CLOSED` |
| 共用车况更正：已打印回执证明当时内容 | S2 打印联 `SLIP-001` 在更正前签发，冻结 `CV-EXT-1`，快照 SHA-256 `55607861…`（完整值见 `reports/shift-slip-s2-v1.json`）与服务端记录一致；台员批准 `CV-CORR-2` 仅发布给未打印且未结束的 `SH-S3`；更正后张伟① 凭该联 cap 打开，仍显示旧胎压 `1.9 bar`、不含 `2.5 bar`，哈希不变（截图 `shift-a-s2-slip-frozen-after-correction.png`、JSON `shift-slip-s2-v1.json`、PDF `shift-s2-slip-v1.pdf`） |
| 未打印后续时段用已批准新内容 | S3 先切到 `CV-CORR-2`；撤回→重交付后为 `CV-RED-3`（含 `右前轮胎压已补至 2.5 bar`，移除私密备注与脚本）；李娜页面 1.5s 轮询自动刷新到 `data-version-id="CV-RED-3"`，并打印 `SLIP-002`（`shift-s3-slip-v3.pdf`） |
| 撤回后的内容 | 撤回后李娜面板 `shift-withdrawn`，页面 `.rich-doc` 数 = 0，面板文本不含新旧车况与私密标记；API 取正文 409 `INSTRUCTION_WITHDRAWN` |
| 重新交付的等待 | 申请后出现 `shift-redelivery-waiting`（`data-waiting="true"`），等待期无正文；API 409 `REDELIVERY_PENDING`；等待态持续观测 **2772 ms** 仍在；台员点击「重新交付」后会话 B 自动收到新稿（截图 `shift-b-lina-waiting.png` / `shift-b-lina-redelivered.png`） |
| 复制与打开复制稿 | 复制按钮成功提示 `shift-copy-ok`；剪贴板纯文本 550 字节，含旧车况标记、不含 `<script>`/恶意域名；复制稿 `COPY-001` 独立页 `shift-copy-draft` 打开且消毒无控件；cap API 200（`shift-copy-b.json`、截图 `shift-b-copy-draft.png`） |
| 打印 | 两次打印联按钮均触发被桩替换的 `window.print`（计数 ≥1），并经 Chromium 打印生成 A4 PDF（`shift-s2-slip-v1.pdf` 103 KB、`shift-s3-slip-v3.pdf` 88 KB，均为 `%PDF-` 有效文件）；打印计数回传服务端 |

产物（`reports/`，共 21 个登记产物 + 报告）：`shift-verification-report.json` / `.md`（逐项 PASS/FAIL 与时序）、`shift-state-seed.json`、`shift-final-state.json`、`shift-plan-dom.json`、`shift-security-audit-s2.json`、`shift-slip-s2-v1.json`、`shift-copy-b.json`、`shift-runtime-state.json`；13 张关键截图（台员计划/交还/更正/重交付、张伟①结束态与冻结联、张伟②说明/复制稿/打印联、李娜撤回/等待/重交付/S3 联）；2 份打印联 PDF。

> 说明：轮班 E2E 与原有 `npm run verify` 相互独立、可分别运行；本次在加入轮班模块后重跑原有套件，**47 项断言仍全部 PASS（退出码 0）**，闭环 A 的冷启动指标（中文 cta-interactive ≈ 604 ms、阿语 ≈ 577–607 ms、字体位移 0 px）与全链路状态流转无回归。另对 `npm run dev`（Vite 5173）做了 `/api/shift/reset` 与驾驶人登录冒烟，中间件与生产服务器行为一致。

### 字体覆盖审计

```bash
/opt/python-3.12/bin/python3 -m pip install --target /tmp/pylibs fonttools brotli \
  -i https://pypi.tuna.tsinghua.edu.cn/simple
PYTHONPATH=/tmp/pylibs python3 scripts/font-audit.py
```

本次实测（`reports/font-coverage.json`）：

- 页面阿语字符共 **46** 个；备用字体 Noto Sans Arabic 覆盖 **46/46，缺失 0**（保证完整字形）；
- 细节字体 Noto Kufi Arabic 的 cmap 含 **1030** 个当前页未使用的阿拉伯区块字符（满足“细节字体含当前页不用字符”）。

### 本次交付实际执行的验证结果（最后一次 `npm run verify`，退出码 0，47 项断言全部 PASS）

| 场景（节流冷开） | 首次可办 `cta-interactive` | 正式说明可读 `formal-readable` | 确认入口字体前后最大位移 | 细节字体到达标记 |
| --- | --- | --- | --- | --- |
| 中文 `?lang=zh` | **516.8 ms**（限 1200） | **516.9 ms**（限 2500） | —（中文不加载阿语字体） | — |
| 阿语·备用即办 | **536.8 ms** | **536.9 ms** | **0 px**（限 6） | 3051 ms |
| 阿语·等待细节 | **523.4 ms** | **523.5 ms** | **0 px**（限 6） | 2320.6 ms（并观察到“等待细节字体”状态） |

- **中文会话网络请求中无任何 `.woff2` / 阿拉伯字体请求**（断言通过）；阿语会话请求备用字体 400/700 各 1 个且 `document.fonts` 就绪。
- **两种入口资源量**（ResourceTiming `transferSize` 实测，阿语会话）：
  - 入口一「备用字形先行」合计 **175019 B**，其中备用阿拉伯字体 **99668 B**（2 个 woff2），资源 5 条（文档/JS gzip/CSS gzip/2 字体）；
  - 入口二「等待细节字体」合计 **263431 B**，其中阿拉伯字体合计 **188080 B**（备用 2 + 细节 2），资源 7 条；细节字体两个文件实测各 44240 / 44172 B。
- **字体到达前后布局**：确认入口按钮矩形在到达前/后均为 `x16 y778 w358 h56`（CSS px），`Δ=(0,0,0,0)`，最大位移 **0 px ≤ 6 px**；回执 `receipt-audit` 表与 `verification-report.json` 保留了两种入口各自的前后矩形与位移。
- **金额核对**：VH-101 柜号 `L-07-12`、押金 `¥500.00`、使用费 `¥48.00`；VH-202 柜号 `L-12-08`、押金 `¥800.00`、使用费 `¥64.00`；合计押金 1300 / 使用费 112 / 应收 1412，与回执 JSON、PDF 一致；回执同时保留确认语言（`zh` / `ar`）与原始数值。
- **交错核对与打印**：8 个字段按 `VH-101→VH-202` 交替顺序点击，回执 `checks` 顺序模式 `ABABABAB`，每项带相对毫秒时间；打印按钮触发 `window.print` 计数 ≥1，并通过 Chromium 打印生成 A4 PDF（`receipt-zh.pdf` 2 页、阿语回执各 1 份）。
- **全链路状态**：中文与两个阿语场景的回执均依次完成 `confirmed → handed_over（站员登记钥匙/车况）→ released（调度员闸口 G-07）`，localStorage 状态断言通过；三场景均无 `pageerror`。
- **390 px 横向溢出**：对顾客回执、阿语站员、阿语调度页做了 `scrollWidth` 探针，`document.scrollWidth = 390`，无横向溢出（车况分段控件窄屏纵向堆叠、工作台表格在卡片内横向滚动、顶栏紧凑化）。

> 时序数值为该容器、该次运行在 CDP 节流条件下的实测，不同机器会有波动，但均有充足余量（首办约为阈值的 43%–50%）。

## 字体与性能设计（对照题目约束）

- **双字体策略 + 双入口**：阿语界面字体栈为 `'StationDetailArabic','StationFallbackArabic','Noto Sans Arabic','Geeza Pro','Tahoma','Segoe UI','WenQuanYi Zen Hei','Unifont',sans-serif`。备用字体通过带 `unicode-range` 的 `@font-face` 随阿语首屏立即加载，保证任何环境下阿拉伯字形完整；细节字体通过 `FontFace` API 在挂载后延迟 2200 ms 调度加载（模拟“晚到”），入口二点击时 `await` 其就绪（带 12 s 超时兜底）。
- **中文不取阿语字体**：中文会话不调用阿语字体加载器；阿语 `@font-face` 带阿拉伯 `unicode-range`，中文/拉丁字符不匹配，浏览器不会发起请求（E2E 网络断言零字体请求）。
- **位移 ≤ 6 px 的结构性保证**：确认入口位于 `position: fixed` 底栏，按钮固定高 56 px、单行 `nowrap`、底栏内边距锁定；字体切换只改变字形，不改变入口矩形。审计模块用 rAF + Resize 采样记录 CTA 历史矩形，并在细节字体 ready 后双帧采样前后布局，写入回执与报告。
- **1.2 s / 2.5 s 预算**：仅依赖 React 运行时，生产 JS gzip ≈ 68 KB、CSS gzip ≈ 5.4 KB，服务器对文本开启 gzip；关键标记 `cta-interactive` / `formal-readable` 在 React 首帧后立即打点，实测节流冷开约 0.52–0.68 s。
- **回执即审计凭证**：`ReceiptSheet` 订阅审计单例，细节字体晚到后回执中的资源量与“到达后布局”会实时补全；打印样式 `@media print` 仅输出 `#print-sheet`（隐藏顶栏、固定底栏与操作按钮），可直接打印为确认单/PDF。

## 说明

- 闭环 A（顾客核对 / 站员交接 / 调度放行）为纯前端演示：登录为前端校验，业务数据在浏览器 `localStorage`；种子数据含 2 条回执（1 条待站员交接、1 条待调度放行），刷新不丢、可在浏览器中清除站点数据重置。
- 闭环 B（同车轮班交接）为全栈演示切片：前端 React 模块 + `server.mjs` 内置零依赖 Node API（HMAC 演示令牌、时段授权、cap 能力链接、JSON 文件持久化）；它不是生产级鉴权系统，账号与密钥均为演示值，数据仅供隔离开发与自动化验证。两套业务线互不影响，`npm run verify` 与 `npm run verify:shift` 分别验证。
- 任务约束要求不调用任何 Skill、不做 Git 提交；工作区保持初始基线之上的工程文件与 `reports/` 验证证据（`reports/` 已在 `.gitignore`，由验证脚本生成）。
