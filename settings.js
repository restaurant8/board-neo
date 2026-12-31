// Deploy-time runtime configuration. Edit here to repoint the panel WITHOUT a
// rebuild. Read by src/lib/config.ts via window.XBOARD_CONFIG (highest priority).
//
// 三种部署形态：
//  1) 嵌入 Xboard 后端：本文件被后端 admin.blade.php 的 window.settings 取代，
//     apiBase/securePath 由后端注入，这里留空即可。
//  2) 本地 dev 联调：apiBase 留空（同源），Vite proxy 把 /api 转发到
//     vite.config.ts 里的 VITE_PROXY_TARGET。
//  3) 独立分离部署（npm run build:standalone）：要么在构建期用 .env.standalone
//     的 VITE_API_BASE/VITE_SECURE_PATH，或在部署目录的 settings.js 中填写 apiBase/securePath。
//
// 注意：apiBase 不要默认写成 ''——空串会用 ?? 短路掉构建期的 VITE_API_BASE。
// 仓库中只保留模板。浏览器能读取全部配置，禁止放入密码和访问令牌。
window.XBOARD_CONFIG = {
  // apiBase: 'https://your-backend-domain.com', // 独立部署：后端 origin
  // securePath: 'your-secure-path',             // 独立部署：管理路由前缀
  title: 'Xboard',
}
