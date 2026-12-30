# EIANUN 内容中心 V2

EIANUN 科技碎片的独立内容中心：跨境生活、海外账户和支付、海外号码、Web3 与投资基础、AI 工具、网络与技术自建。网站按真实教程、原始来源、相关工具与学习路线组织，不将历史费率、资格或福利当作当前承诺。

## 快速开始

本地构建只需要 Node.js 22.13+（建议当前受支持的安全版本）；运行静态网站不需要 Node、pnpm、Git、数据库或 Docker。

```sh
npm run dev
# 默认 http://127.0.0.1:4173
npm run build
npm test
npm run preview
```

`npm run build` 和 `npm run build:static` 均只执行同一个静态构建器，生成 `dist-static/`。站内正文在构建时写入 HTML；JS 仅用于互动增强。构建和测试默认不请求外部服务。通过环境变量 `PORT` 可以指定预览端口；通过 `SITE_URL` 在确认正式站点域名后启用绝对 canonical/sitemap。不要将未确认的域名写入内容源。

## 内容体系

- `v2/content/catalog.json`: 经审阅发布的作者内容、专题、工具、路线和更新。来源链接分别标注 Blog / YouTube / X。未经核验的官方链接、资格、费用与活动不作推荐。
- `v2/lib/render.mjs` 与 `v2/build.mjs`: 单一预渲染、路由与 SEO 实现。
- `v2/assets/`: 主题、移动端布局、客户端交互和临时文字图标（待确认真实品牌原图）。
- `v2/import-sources.mjs`: 构建环境中按需读取作者的公开 Blogger、YouTube 与 FxEmbed 来源，生成独立待审阅数据；不直接覆盖站内内容或自动发布。
- `v2/.cache/`: 本地来源缓存、报告及草稿，不提交到 Git。
- `v2/tests/`: 真实静态产物与数据处理测试。

```sh
npm run import:sources
# 仅检查接口，不写缓存
npm run import:sources -- --dry-run --x-pages 1
# 控制历史抓取深度（不会自动发布）
npm run import:sources -- --limit 100 --x-pages 3
```

第三方接口失败时保留缓存，不发布空内容。X 使用固定的公开作者 ID、时间线分页及文章接口；只归档该作者自己的记录；同主题多来源在一个内容详情页合并呈现。原始来源与测试、费用/资格核验是不同概念；现有教程仍需在使用前对照官方资料。促销和邀请码必须由 EIANUN 本人确认归属及条件，目前不沿用旧站他人推广码。

## 部署与升级（约 500MB Alpine 服务器）

CI 验证构建、测试、真实桌面/移动端浏览器交互及发布体积，PR 只验证；只有合并到 main 后的成功发布流程才更新静态制品。线上服务器不参与前端构建。Playwright 是 CI-only 测试工具，不是网站或服务器运行依赖。

服务器使用轻量 BusyBox httpd/OpenRC 提供静态文件；安装前确认最新发布制品具备版本及完整性清单。新版脚本将校验制品并支持保留上一版和失败回滚。没有实际服务器授权时不要执行安装。

合并、CI 与 gh-pages 发布全部通过后，先核对实际发布的源码提交 SHA，再下载对应版本安装脚本；不要将未经确认的开发分支当作已发布版本：

```sh
# 将 REVIEWED_SHA 替换为已审阅且已发布的完整 40 位源码提交 SHA
REVIEWED_SHA=REPLACE_WITH_VERIFIED_COMMIT_SHA
wget -qO /tmp/eianun-install.sh "https://raw.githubusercontent.com/illria/eianun-web/$REVIEWED_SHA/server/install.sh"
sh -n /tmp/eianun-install.sh
EIANUN_WEB_SOURCE_COMMIT="$REVIEWED_SHA" sh /tmp/eianun-install.sh
# 后续更新（须先安装新版更新器）
/usr/local/sbin/eianun-web-update
```

默认监听 127.0.0.1:9191，建议使用 TLS 反向代理/Tunnel。旧直连服务器若明确需要开放局域网端口，须显式设置 EIANUN_WEB_BIND=0.0.0.0 并核对防火墙与TLS，不能把明文公网暴露当成默认。真实 Alpine/OpenRC、实际服务器端口及反代健康检查必须在授权部署时验证。

原有 8 个旧路由保留兼容入口。V2 的发布路径和旧版分开验收，不会在开发分支或 PR 中自动覆盖已运行的站点。ChatGPT Sites 私人站的在线版本不随此仓库 PR 自动同步，后续如需迁移，应单独确认部署。

## 作者

- [YouTube](https://www.youtube.com/@Eianun)
- [Blogger](https://eianunbits.blogspot.com/)
- [X](https://x.com/Eianunbits)

本项目是个人创作与教育内容，不提供开户、投资、交易或资金处理服务，不构成财务、法律或税务建议。
