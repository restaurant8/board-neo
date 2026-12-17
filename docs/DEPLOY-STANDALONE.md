# 独立分离部署（前后端分离，照搬 Xboard 机制）

本项目与 Xboard 一样是无状态前后端分离：前端是纯静态 SPA，靠 Bearer Token（`Authorization` 头）调用后端 `/api/v2/*`，不依赖 Cookie/Session。因此前端可单独托管在任意服务器 / CDN / Vercel，只通过跨域 API 与后端交换数据。

## 两种部署形态

| 形态 | 命令 | base | manifest | 用途 |
|------|------|------|----------|------|
| 嵌入 Xboard（默认） | `npm run build` | `/assets/admin/` | 生成 | 产物丢进后端 `public/assets/admin/`，由 `admin.blade.php` 加载 |
| 独立分离 | `npm run build:standalone` | `/` | 不生成 | 产物 `dist/` 丢到独立静态服务器，跨域调后端 |

## 独立部署步骤

1. **复制环境模板**并填后端地址：
   ```bash
   cp .env.standalone.example .env.standalone
   ```
   ```ini
   VITE_DEPLOY_MODE=standalone
   VITE_API_BASE=https://你的后端域名      # 后端 origin，带协议不带结尾斜杠
   VITE_SECURE_PATH=你的真实admin路径前缀   # Xboard 的 secure_path / frontend_admin_path
   ```
   `.env.standalone` 已被 `.gitignore` 忽略，真实地址不会入库。

2. **构建**：
   ```bash
   npm run build:standalone
   ```
   产物在 `dist/`，`base` 为根路径，可直接静态托管。

3. **托管 `dist/`**：任意静态服务器（Nginx / Caddy / Vercel / Netlify）。
   - 需配置 SPA 回退：所有未命中静态文件的路径都 rewrite 到 `/index.html`（TanStack Router 客户端路由）。
   - Nginx 示例：`try_files $uri $uri/ /index.html;`

### 免重建的运行时配置（可选）

不想把后端地址编进构建，也可以构建后改 `dist/settings.js`（无需 rebuild）：
```js
window.XBOARD_CONFIG = {
  apiBase: 'https://你的后端域名',
  securePath: '你的真实admin路径前缀',
  title: 'Xboard',
}
```
优先级：`settings.js` (window.XBOARD_CONFIG) > 后端 blade 注入 > 构建期 `VITE_*`。

## 后端：零改动

Xboard 出厂 `config/cors.php` 已是全开（`allowed_origins: ['*']`、`allowed_methods: ['*']`、`allowed_headers: ['*']`、`supports_credentials: false`），配合 Token 鉴权（非 Cookie），跨域调用开箱即用，**无需改后端**。如需收紧，可把 `allowed_origins` 改成你的前端域名白名单。

## 配置解析顺序（src/lib/config.ts）

- `apiBase` = `window.XBOARD_CONFIG.apiBase` ?? `window.settings.base_url` ?? `import.meta.env.VITE_API_BASE` ?? `''`
- `securePath` = 同上链路，最后回退 `'admin'`
- `routeBasePath`：有后端 blade 注入的 `secure_path` 时挂 `/{secure_path}`，独立部署无 blade → 挂根路径 `/`

> 注意：`settings.js` 默认**不要**写 `apiBase: ''`，空串会用 `??` 短路掉构建期的 `VITE_API_BASE`。需要同源时留空（不设该键）即可。

## 独立前端自更新（可选）

如需自更新，服务器需运行 PHP 8.1 或更高版本，并启用 cURL、ZipArchive 与 HTTPS。静态托管和内嵌模式无需部署本脚本。静态主机若不能执行 PHP，请移除站点根目录的 `update.php`。

**首次升级需要手动部署新版脚本和前端。** 先备份站点与本机 `settings.js`，轮换原更新密钥并检查访问日志留存和脱敏策略。优先通过 PHP 运行环境设置 `BN_UPDATE_TOKEN`，也可将随机密钥的 SHA-256 摘要写入服务器上的 `UPDATE_TOKEN_SHA256`。不要将明文密钥写进仓库、前端配置或查询串。反向代理需转发 `X-Update-Token` 请求头并对该头脱敏。更新页只在本次操作期间保留密钥，浏览器载入新版时移除旧版本存储的密钥。

1. 用 `.nvmrc` 指定的 Node.js 和 `package.json` 声明的 npm 执行 `npm ci`、`npm run lint` 和 `npm test`，再执行 `npm run build:standalone`。构建生成 `dist/release-sha256.json`，其中包括入口、静态资源及所有异步分块的摘要。执行 `php tests/standalone-update.php dist` 可在临时目录校验产物与回退逻辑。
2. 更新器只接受 `dist-standalone` 分支的完整提交号。前端检查更新后确认执行，服务端再次核对提交，按该提交下载、校验并暂存。分支变动需重新检查。仅下载与校验指定仓库的产物，仓库写入权限仍需独立控制。
3. 站点根目录与 `assets/`、`images/` 必须在同一文件系统并允许 PHP 写入，预留完整更新包及展开文件空间。禁用对 `.bn-*` 路径的外部访问。更新器加独占锁，保留本机 `settings.js` 与 `update.php`。同名异内容资源将阻止自动更新，需人工检查并在维护窗口发布。
4. 新版入口和版本标识通过一次重命名生效。旧入口缓存为 `.bn-previous.html`，旧版 `.bn-version` 仅作兼容读取。需要回退时先暂停更新，确认旧分块齐全，再在站点目录执行 `cp .bn-previous.html .bn-rollback.html && mv .bn-rollback.html index.html` 并更新入口缓存。给已打开的页面保留旧分块。确认回退期和缓存期均结束后，按部署记录清理无引用的旧资源以及异常中断残留的 `.bn-stage-*` 目录。保留 `.bn-update.lock`。
