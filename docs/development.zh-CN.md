# WebUI 源码开发

[English](development.md)

在 WebUI 仓库根目录执行；Go 版本由 `go.mod` 声明，Node 版本由 `package.json` 声明，本地由 asdf 管理。CLI 使用锁定 SDK 和当前组件工具链：

```fish
go mod download github.com/AlonaBot/AlonaBot
env GOTOOLCHAIN=(go env GOVERSION) go -C (go list -m -f '{{.Dir}}' github.com/AlonaBot/AlonaBot) install ./cmd/alonabot
```

前端开发：

```fish
npm ci
npm run dev
```

打开 Vite 输出的地址。开发服务器把 `/api`、`/plugins` 与 `/plugin-pages` 转发到 `http://127.0.0.1:7650` 的 Core，并把 Host 与 Origin 改写为 Core 的来源：先启动 Core，在开发页登录（或先在 7650 登录，Cookie 不区分端口），改动前端后页面直接热更新并使用真实数据。WebUI 自己的 Go 后台仍是 Core 里已安装的版本，改后台要重新打包安装。路由登记在 `src/routes.tsx`，界面文案放在 `src/i18n/<语言>/<业务域>.json`，组件元数据翻译放在 `i18n/`，主题与外壳复用 `src/theme/` 和 `src/shell/`。

```fish
npm run typecheck
npm run lint
npm run test
npm run build
```

生产静态文件输出到 `dist/`。官方 WebUI 还有 `New() *sdk.Plugin` 后台，使用受管 SQLite 保存统计、用户目录、商店缓存与已读版本；安装时静态资源和进程一起打包。先执行 `npm ci`、`npm run typecheck`、`npm run lint`、`npm run build`，确认真实 `dist/index.html` 后再运行 Go 与 CLI 检查：

```fish
gofmt -l (git ls-files '*.go')
go vet ./...
golangci-lint run
go test -race ./...
for target in linux/amd64 linux/arm64 windows/amd64 darwin/amd64 darwin/arm64
    set -l parts (string split / $target)
    env GOOS=$parts[1] GOARCH=$parts[2] CGO_ENABLED=0 go build ./...
end
alonabot check .
alonabot build .
alonabot pack . --target darwin/arm64 --out bin
```

将 target 换为需要的平台。完整联调时，先在独立终端运行 `alonabot run --data-dir ./data`，按[管理认证](https://github.com/AlonaBot/AlonaBot/blob/main/docs/zh-CN/reference/management/settings.md#core-设置与-http-入口)为 CLI 提供 token，再安装并启用上一步的本机 WebUI 包：

```fish
alonabot plugin install ./bin/alonabot-webui-admin-0.4.0-darwin-arm64.tar.gz --data-dir ./data --yes
alonabot plugin enable alonabot-webui-admin --data-dir ./data
```

包名随组件版本与 target 调整。打开 Core 的 `http://127.0.0.1:7650` 入口检查页面、后台与插件桥。只预览静态页面时可在构建前端后运行 `alonabot run . --data-dir ./data`；开发 WebUI 目录仅挂载静态资源，带 Go 后台的行为通过安装包验证。浏览器通过同源 Cookie/CSRF 调用 Admin API，WebUI 后台通过 SDK 与 Core 通信；后端接口见 [Core 管理 API](https://github.com/AlonaBot/AlonaBot/blob/main/docs/zh-CN/reference/management/api.md#更新日志与-webui-后台)。

### 页面接入外壳

- 在 `src/routes.tsx` 的 `routes` 登记 `RouteEntry`：`id`、`path`、`label`、`icon: LucideIcon`、`group: 'main' | 'bottom'`、`render: () => JSX.Element`。`label` 填 `src/i18n/en-US/` 与 `src/i18n/zh-CN/` 均定义的文案键，供导航、顶栏标题和搜索共用。已登记总览、插件、账号、模型、配置文件、会话、日志、权限与系统设置，权限子页共用同一导航入口。登录后访问 `/` 跳转 `/overview`，未登录访问管理页跳转 `/login`。
- 桌面侧栏以平等列表呈现全部 `main` 条目（官方页面与插件扩展页面同等排序，可自由拖拽将自定义入口置顶，也可右键或编辑隐藏任意官方或扩展入口），并在浏览器中持久化顺序、隐藏状态与折叠偏好；`bottom` 条目放在底部并保留 Core 活体状态胶囊（版本、更新提示与「关于」入口）。手机底部悬浮 Dock 固定 `overview`、`plugins`、`logs` 与全局 `⌘K` 命令面板入口；其余条目（含 `profiles` 与 `bottom`）收进「更多」，无剩余条目时省略「更多」。
- `AppShell({ version, coreStartedAt?, onLogout?, coreUpdate?, coreUpdateError?, children })` 装配导航、居中悬浮 `⌘K` 命令面板与全局居中的 `QuickInspector` 组件弹窗（移动端自动切换手势 Bottom Sheet），页面由入口按路径选择后作为 `children` 传入；传入 `onLogout` 才显示退出入口。`coreUpdate` 为 `{ version, releaseURL }`。`coreUpdateError?: string` 传入检查 Core 更新失败的原因。未提供 `coreUpdate` 时，侧栏 Core 状态胶囊会在工具提示中显示该原因。站内跳转用 `router.ts` 的 `navigate(path, options?)` 或 `Link`。有草稿的界面用 `useDraftScope()` 和 `DraftScopeProvider` 建立范围，草稿经 `useDraft(dirty, { save, discard })` 登记，由 `SaveBar` 统一保存；`navigate`、前进后退与关闭页面会先询问，切标签、关闭弹窗等本地动作用 `scope.guard(action)` 包住。`replace` 跳转不询问。`Link` 的 props 为 `to`、可选的 `className` 和 `children`；手机「更多」使用 Radix 菜单项的 `onSelect` 调用 `navigate`。
- 已登记路由、已装组件检查/重载与主题语言切换动作自动加入 `⌘K` 命令面板。页面可通过 `SearchContext.register(items: SearchItem[]): () => void` 补充条目，卸载时调用返回的注销函数。搜索项包含 `id`、`title`、`section`、`run: () => void` 与可选 `keywords`；按标题、上下文和关键词做大小写不敏感的子串匹配，结果按 `section` 分组。按 Enter 或点击执行后关闭面板并清空查询。
- `useTheme(): [ThemeChoice, (choice: ThemeChoice) => void]` 提供主题选择接口，顶栏与系统设置页均可切换。设计令牌统一定义在 `src/styles/theme.css`（Tailwind CSS v4 `@theme` 与亮/暗双主题），并保留 `src/bridge/pluginPage.ts` 读取的 17 项实色/标准 `--color-*` / `--radius*` / `--font-*` 变量，确保插件沙箱 iframe 主题透传一致。

插件详情的「命令」「工具」标签与权限页共用 `CommandPolicyCard`、`ToolPolicyCard` 和 `usePolicyWrites`。插件详情提供详情页的数据库表格、KV/文件存储、导出与清空，以及 Agent 会话摘要与清除；Agent 页面提供会话正文。外壳保留配置、任务与插件页面入口，共用 `/permissions/users` 用户页。

侧栏、搜索和浏览器收藏使用 `/pages/{component_id}/{id}`。WebUI 从 `GET /api/v1/packages` 的 `pages` 读取本地化标题、图标和当前代次的 `entry`。缺省图标使用 AppWindow。`PluginPageFrame` 携管理会话读取 HTML，入口变更后重新装配。`src/bridge/pluginPageDocument.ts` 以入口地址解析相对资源，在业务脚本之前注入公共样式与同步脚本。页面通过 `document.documentElement.dataset.page` 读取页面 ID。

沙箱省略 `allow-same-origin`，父桥核对消息窗口与不透明来源。`window.AlonaBot.request(method, path, body?)` 返回 Promise，结果为 `{status, ok, headers, body, data}`。`body` 保留原文，`data` 为解析后的 JSON 或原文。父桥丢弃页面传入的 `x-alonabot-*`，按来源组件设置 `X-Alonabot-Page-Component`。业务 401 仅在带有 `X-Alonabot-Auth-Failure: 1` 时触发登录过期。`hello` 提供初始语言与主题，页面用 `t` 翻译，用 `onLocale` 和 `onTheme` 订阅变化。徽章使用 `.ab-badge`。

`<ab-select>` 接受子选项或动态赋值 `.options = [{label, value, disabled}]`，支持 `.value`、`.disabled`、键盘和冒泡的 `change`。给 `<ab-markdown>` 或 `<ab-markdown-editor>` 的 `.value` 赋 Markdown 字符串。两者用 `marked` 渲染 GitHub 风格的 Markdown。开头的 YAML 属性显示为代码块，原始 HTML 显示为文字，图片只显示说明文字，只有 HTTP(S) 和 mailto 链接可以点击。编辑器触发 `input`，提供编辑、双栏、预览三种模式，手机隐藏双栏。

对 `public/page/` 下的 `page.js`、`qrcode.js` 和 `elements.js` 分别运行 `node --check`，再运行 `npm run typecheck` 和 `npm run build`。确认三个脚本与 `page.css` 均在 `dist/page/`。

`assemblePluginPage` 把首次的主题、令牌和语言写在页面的 `<html>` 上。`page.js` 在页面加载完且首轮请求都有结果后发送 `ready`，`PluginPageFrame` 收到后才显示页面，加载完 1 秒仍未收到时直接显示。

Core 管理请求使用 `/api/v1/`，实例统一使用 `/api/v1/instances`，认证使用 `/api/auth/`。配置文件的会话指派从 `{instance, session, profile}` 改为 `{session, profile}`，会话黑白名单从实例和会话对象数组改为 `sessions: string[]`。删除目录会话时仅提交经过 URL 编码的 `session` 查询参数。清除 Agent 历史时仍传回完整的记录键。

全局工具策略页和默认配置文件共用 `GET /api/v1/tools/policies` 的缓存，保存全局覆盖成功后使该目录失效。目录的 [`ToolPolicy.identities`](../src/api/policies.ts) 区分工具和操作。全局及默认配置文件按 `plugin_id/service` 更新选中的键，同名工具与操作共用一条覆盖。普通配置文件按 `tool` 或 `operation` 独立更新选中的条目，已保存的历史覆盖按原身份继续编辑。

平台动作按版本列为 Adapter 包所属的操作行。「配置文件 → 工具」区分平台动作并提示缺省允许，保存使用原操作键。调用时 Core 仍核对实际目标和最新策略。

`ProfileConfigEditor` 为插件配置和 AI 设置保存本地草稿，保存时把全部修改合成一个补丁。默认配置以 `pending.config ?? active` 为基线，携带 `active_generation` 和 `active_revision` 写入；优先使用返回的 `operation`，否则回读并应用一次 Pending。写入后应用失败时，以留在 Core 的 Pending 为新基线重试，放弃草稿时，仅撤销本次单独写入且回读时仍一致的 Pending。合并了旧修改的 Pending 会保留。普通配置文件只写可编辑的覆盖值。409 保留草稿并允许显式采用最新配置。共享 `ConfigForm` 负责密钥加载、动态选项、回复示例及双语字段。插件详情标签单行横滚，Agent 页面入口为 `pages/memory`（记忆），Core 数据标签保留。父桥在 layout effect 提前绑定，保留首次 hello 的主题与语言订阅。

本仓当前没有 `go:generate` 入口。CI 按改动路径选择前端、Go 与组件检查；纯文档只运行 Repository 提交范围空白检查。PR 不启用 race，也不构建五个平台；发布流程和手动触发启用 race，五平台构建由发布打包完成。文档变更另核对链接，GitHub 配置核对 YAML 与脚本；本地执行 `git diff --check`。贡献与测试提交范围见 [CONTRIBUTING.zh-CN.md](../CONTRIBUTING.zh-CN.md)。

现有 GORM 依赖使用 `go.mod` 固定的上游正式版本。

官方网页搜索插件在「配置文件 → AI」提供便捷配置入口，与插件配置页共用配置。默认配置管理提供商连接和 secret Key 列表，其他配置文件覆盖启用、提供商、引用和重试次数。配置冲突时清理单字段密钥列表的明文编辑状态，保留其他草稿字段。

普通配置查询与共享查询缓存只保存密钥标记。表单挂载时，`useSavedSecrets` 通过同源 Cookie 和 CSRF 认证的 `POST …/reveal` 按原始快照路径读取已设置的值，无需请求体。原值只保存在当前表单内存中，切换目标或卸载时取消在途请求。读取、重试和本地显隐都不会修改草稿。列表行沿用各自的原始标记，生成整体替换的数组补丁时才补齐保留项的原值。缺失的原值会阻止该数组提交，用户可重试读取或重新输入。

## 调用视图与模型用量

`TraceWorkbench` 向 `/api/v1/logs/query` 发送 `view=trace&root_category=event&root_category=command`，在分页前筛选。Agent 筛选保留两种入口，限定 Agent 来源，并默认传 `contains_category=continuation`。手选步骤类别会替换该参数。Agent 图标始终要求来源为 Agent 且包含 `continuation`。仅异常按 `error` 和 `critical` 查询。指定调用通过 `?trace=` 独立加载。列表每页 10 条，标题取自 `/api/v1/traces/{id}/executions` 中的用户消息。实时任务直接读取 `/api/v1/execution/tasks`，按有效追踪编号与历史调用合并。只有「全部」和「Agent」置顶实时项，其他入口按实时确认请求数显示提示。确认仅归入同一运行中唯一包含其时间区间的工具。Agent 与 Core 的确认编号各自生成。将 `admin` 审计的 `allowed`、`denied` 分别与 `succeeded`、`denied` 配对，处理时刻须在确认开始后或同时，距确认结束最多 1 秒，按差值从小到大一对一匹配。工具按 `executed`、`failed`、`skipped`、`unknown` 计数，后两项结合所属确认细分为已拒绝、已取消或确认超时。

模型管理入口由 Agent 的模型能力接口判断。模型页统计和总览、模型列表的今日用量读取 `/api/v1/usage`。今日查询使用 `presetRange('today')`，按 `model` 配置名汇总。`plugin` 指调用方插件，今日查询省略它以包含 Agent 自身对话。`models/usageFormat.ts` 统一计算缓存命中率，按上报缓存读取的请求或模型行合计读取量和输入量后相除。
