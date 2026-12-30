# EIANUN 内容中心 V2.1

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

`npm run build` 和 `npm run build:static` 均只执行同一个静态构建器，生成 `dist-static/`。站内正文在构建时写入 HTML；JS 仅用于互动增强。正文、X 手记、来源索引、收藏、同类工具比较和路线都使用同一份内容目录。构建和测试默认不请求外部服务。通过环境变量 `PORT` 可以指定预览端口；通过 `SITE_URL` 在确认正式站点域名后启用绝对 canonical、sitemap、RSS feed 和结构化数据（未提供正式域名时不生成虚构 URL）。不要将未确认的域名写入内容源。

## 内容体系

- `v2/content/catalog.json`: 经审阅发布的作者内容、专题、工具、路线和更新。来源链接分别标注 Blog / YouTube / X。未经核验的官方链接、资格、费用与活动不作推荐。
- `v2/content/tool-evidence.json`: 独立细分类、资料复核日、资格/资费和官方证据。每项范围明确，未知留空；官网可达不等于真实开户资格或费用已核验。
- `v2/lib/render.mjs` 与 `v2/build.mjs`: 单一预渲染、路由与 SEO 实现。
- `v2/assets/`: 主题、移动端布局、客户端交互和临时文字图标（待确认真实品牌原图）。
- `v2/import-sources.mjs`: 构建环境中按需读取作者的公开 Blogger、YouTube 与 FxEmbed 来源，生成独立待审阅数据；不直接覆盖站内内容或自动发布。
- `v2/review-sources.mjs`: 生成去重/关联候选与待审阅计划，只有经人工确认的条目才能在本地写入目录；`v2/collection-summary.mjs` 输出仅含公开来源URL与统计的CI索引。
- `v2/.cache/`: 本地来源缓存、报告及草稿，不提交到 Git。
- `v2/tests/`: 真实静态产物与数据处理测试。

```sh
npm run import:sources
# 仅检查接口，不写缓存
npm run import:sources -- --dry-run --x-pages 1
# 控制历史抓取深度（不会自动发布）
npm run import:sources -- --limit 100 --x-pages 3
```

### 内容同步与审核闭环

```sh
npm run import:sources -- --x-pages 1
npm run review:sources
# 可选：生成仅含公开原帖链接和数字统计的审核索引
npm run review:summary
# 人工确认并编辑 v2/.cache/source-review.json 后才执行：
npm run review:sources -- --apply --confirm-reviewed
npm test
```

审核计划中的每项默认 `decision: "pending"`。为确认过的条目设置 `approved: true`、`sourceVerified: true` 及实际 `verifiedAt`，再选择 `decision: "create"`（提供完整、编辑过的 editorial 字段）或 `decision: "attach"`（提供既有 targetId 与已核验 source 对象）。同主题的多个平台来源采用关联而非复制正文。默认操作不改目录；显式双开关对原始快照、计划哈希、来源安全、去重与完整数据 schema 作验证后原子写入。填写 `ignore` 可标记不收录；已编辑计划不会自动被刷新覆盖，确实需要重新生成时显式使用 `--replace-plan`。不把历史作者主张当作官方现行收费/资格。

`Collect EIANUN content drafts` GitHub Actions 工作流在合并后每天 UTC 02:20 或手动触发，权限只读。增量采集保留上次完整草稿，生成审核计划，并仅上传公开来源链接索引及数字统计，绝不上传完整正文、自动批准、修改仓库内容或触发网站发布。第三方接口不稳定时返回失败、保留原有成功数据；发布仍通过人工审核与独立 PR。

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

原有 8 个旧路由保留兼容入口。新版还提供独立 X 手记、按来源浏览、浏览器本地收藏（可清除）、多源筛选及只能比较同一细分类型的工具。V2 的发布路径和旧版分开验收，不会在开发分支或 PR 中自动覆盖已运行的站点。ChatGPT Sites 私人站的在线版本不随此仓库 PR 自动同步，后续如需迁移，应单独确认部署。

## 作者

- [YouTube](https://www.youtube.com/@Eianun)
- [Blogger](https://eianunbits.blogspot.com/)
- [X](https://x.com/Eianunbits)

本项目是个人创作与教育内容，不提供开户、投资、交易或资金处理服务，不构成财务、法律或税务建议。
