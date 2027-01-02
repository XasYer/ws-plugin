# ws-plugin 中文文档

`docs` 是 [ws-plugin](https://github.com/XasYer/ws-plugin) 的独立文档分支，包含文档、[API 调试台](https://xasyer.github.io/ws-plugin/console/) 和 GitHub Pages 静态站点。站点使用 Vite 8、VitePress 2 和 Vue 3，包含四种连接的 YAML 生成器、OneBot v11 动作索引和 SQLite 消息映射容量估算。运行云崽插件请使用 [dev 分支](https://github.com/XasYer/ws-plugin/tree/dev)。

文档以新版 dev 为准，部分功能可能早于公开代码。使用前请先[确认插件版本](./site/guide/start.md#确认版本)。

## 本地运行

建议使用 Node.js 24 和 npm。首次使用时，将文档分支单独克隆到云崽插件目录以外。

```sh
git clone --single-branch --branch docs https://github.com/XasYer/ws-plugin.git ws-plugin-docs
cd ws-plugin-docs
```

已有文档工作树时，直接在该目录执行以下命令。

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

打开终端给出的地址，通常是 [http://127.0.0.1:5173/ws-plugin/](http://127.0.0.1:5173/ws-plugin/)。开发服务器会跟随源码变化刷新。按 Ctrl+C 停止。

```sh
npm run build
npm run preview
```

`npm run build` 会重新生成整个 `docs/`。`npm run preview` 提供构建后的静态页面，端口被占用时可使用 `npm run preview -- --port 4178`。这些命令不会提交代码、发布网站或修改插件配置。文档项目使用独立的 `package-lock.json`，锁定了 VitePress 预发布版本，升级时请重新验证以下功能。

## API 调试台

网页版可以直连插件的正向 WS。反向 WS 需要启动[独立服务端](./console/README.md)。将本仓库放在 `Yunzai` 同级，在 `console/` 目录执行 `npm ci` 和 `npm start -- --link`，已有连接时用 `npm start`。只构建文档无需安装服务端依赖。

## 修改内容

| 位置 | 维护内容 |
| --- | --- |
| [site/index.md](./site/index.md) 和 [Landing.vue](./site/.vitepress/theme/Landing.vue) | 首页和连接选择 |
| [site/guide](./site/guide/) | 安装、生成配置、HTTP 与 WebSocket 联调、常用指令、排查问题 |
| [site/config](./site/config/) | 全局设置、连接参数、过滤规则 |
| [site/onebot](./site/onebot/) | HTTP、WebSocket、TRSS 多 Bot 路由、动作与适配器 |
| [site/storage.md](./site/storage.md) 和 [site/development.md](./site/development.md) | 数据库迁移、保留策略、插件结构与验证 |
| [site/.vitepress/config.mjs](./site/.vitepress/config.mjs) | 站点基础路径、导航、搜索与构建目录 |
| [site/.vitepress/theme](./site/.vitepress/theme/) | Vue 组件、样式和 YAML 生成逻辑 |
| [site/public/templates](./site/public/templates/) | 可公开下载的四份默认 YAML |
| [console](./console/) | 独立的本机服务和调试台。站点仅复制 [assets.js](./console/assets.js) 列出的公开文件 |
| [docs](./docs/) | GitHub Pages 的发布目录，由构建命令生成 |

更新配置说明时，只从插件的 `config/default_config/` 同步公开模板。请勿复制用户的 `config/config/`、日志、数据库或真实令牌。站点可以单独构建，无需安装云崽，也不需要访问运行中的 Bot。

- 首页和生成器共用 [connections.js](./site/.vitepress/theme/connections.js)。修改连接编号、可继承字段或校验范围时，对照插件的 `components/settings.js` 和 `components/connectionType.js` 检查。保留省略字段与显式 `0`、`false`、`[]` 的区别。
- [API 动作表](./site/onebot/actions.md) 同时提供静态内容、搜索和分类筛选。更新时对照 `model/api/index.js` 导出的 `supportedActions`，不必另建一份搜索数据。
- 站内 Markdown 使用相对链接，如 `../storage.md`。Vue 组件中使用 VitePress 的 `withBase` 拼接站内路径。模板、图标和插图从 `site/public/` 复制。
- 发布前执行构建，在预览中验证首页、直接打开二级页面、中文搜索、模板下载和深浅色主题。试填长账号和多账号，检查生成的 YAML 能被对应插件版本识别。

## GitHub Pages

发布源为 `docs` 分支的 `/docs` 目录。站点按项目路径 `/ws-plugin/` 构建，启用 Pages 后的访问地址为 `https://xasyer.github.io/ws-plugin/`。构建保留 `.html` 后缀并生成 `404.html`、`sitemap.xml` 和 `.nojekyll`。域名或仓库名改变时，需要更新 [站点配置](./site/.vitepress/config.mjs) 中的仓库地址、`base` 和站点地图域名，再重新构建。

1. 首次启用时，在仓库 **Settings → Pages → Build and deployment** 中选择 **Deploy from a branch**，分支选 `docs`，目录选 `/docs`。
2. 每次更新源码后运行 `npm run build`，检查 `docs/index.html`、`docs/.nojekyll` 及静态资源，再将源码和最新的 `docs/` 一同推送到该分支。不要手工编辑生成文件。
3. 发布完成后，检查线上首页、`/ws-plugin/guide/start.html`、`/ws-plugin/console/` 和嵌套页面刷新。更换站点域名时同步调整 `console/server.js` 中的配对来源及 `console/public/connection.js` 中的站点链接。

参考 [GitHub Pages 的分支发布说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) 和 [VitePress 的部署与子路径说明](https://vitepress.dev/guide/deploy)。
