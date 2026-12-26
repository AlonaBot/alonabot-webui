# 0.6.0 - 2026-12-26

## 新增

- 登录支持双重验证，可在「系统设置」中扫码绑定。丢失验证器时可用恢复码换绑。它只保护 WebUI 界面，管理接口仍按管理令牌认证。 ([#79](https://github.com/AlonaBot/alonabot-webui/pull/79))
- 日志页新增调用视图：按每次调用查看步骤、请求与响应、相关日志、用量和耗时。可以取消进行中的任务，批准或拒绝工具确认。 ([#60](https://github.com/AlonaBot/alonabot-webui/pull/60), [#69](https://github.com/AlonaBot/alonabot-webui/pull/69), [#71](https://github.com/AlonaBot/alonabot-webui/pull/71), [#78](https://github.com/AlonaBot/alonabot-webui/pull/78))
- 新增独立的「用量」页面，无需安装 Agent 也可按时间范围、供应商、模型、用户和会话筛选查看 Token 趋势、排行与明细。 ([#70](https://github.com/AlonaBot/alonabot-webui/pull/70), [#78](https://github.com/AlonaBot/alonabot-webui/pull/78), [#109](https://github.com/AlonaBot/alonabot-webui/pull/109))
- 模型页按供应商管理连接和模型，支持多个 Key 及单独测试、超时、代理、自定义请求头，以及对话、语音、向量、重排和决策六类模型。回退模型可以排序。 ([#55](https://github.com/AlonaBot/alonabot-webui/pull/55), [#59](https://github.com/AlonaBot/alonabot-webui/pull/59), [#61](https://github.com/AlonaBot/alonabot-webui/pull/61), [#64](https://github.com/AlonaBot/alonabot-webui/pull/64), [#76](https://github.com/AlonaBot/alonabot-webui/pull/76))
- 配置文件页可以设置网页搜索、逐个或批量启用技能，并为平台动作设置允许、确认或拒绝。 ([#52](https://github.com/AlonaBot/alonabot-webui/pull/52), [#65](https://github.com/AlonaBot/alonabot-webui/pull/65), [#94](https://github.com/AlonaBot/alonabot-webui/pull/94))
- 配置文件页可以设置每轮工具调用上限和命令超时。 ([#100](https://github.com/AlonaBot/alonabot-webui/pull/100))
- 安装组件前显示预览，并可按平台一并选装适配器。 ([#72](https://github.com/AlonaBot/alonabot-webui/pull/72))
- 点击插件卡片即可查看详情、更新或手动休眠。 ([#76](https://github.com/AlonaBot/alonabot-webui/pull/76))
- 账号断线时显示「重连中」和原因，恢复后自动变回「在线」。 ([#86](https://github.com/AlonaBot/alonabot-webui/pull/86))
- 「系统设置」可以开关渲染服务并测试渲染。 ([#68](https://github.com/AlonaBot/alonabot-webui/pull/68), [#105](https://github.com/AlonaBot/alonabot-webui/pull/105))
- 「系统设置 → 安全」可以开启「直接查看密钥」，之后点眼睛图标即可查看已保存的密钥。默认关闭；开启后，任何能使用已登录浏览器的人都能看到密钥。 ([#80](https://github.com/AlonaBot/alonabot-webui/pull/80))
- 「系统设置 → 网络与下载」可以设置 GitHub 令牌，把每小时的查询次数从 60 次提高到 5000 次。检查更新失败时会说明原因。 ([#107](https://github.com/AlonaBot/alonabot-webui/pull/107))
- ⌘K 可以搜索系统设置中的各项。 ([#90](https://github.com/AlonaBot/alonabot-webui/pull/90))
- 插件配置支持范围滑块和日期、时间选择。扩展页面可以使用下拉框、Markdown 预览和编辑控件。 ([#62](https://github.com/AlonaBot/alonabot-webui/pull/62), [#93](https://github.com/AlonaBot/alonabot-webui/pull/93))
- 命令列表标出按用户和会话决定是否可用的命令，并支持批量修改命令权限与启停；工具列表支持单条和批量设置全局用户权限。配置文件可以开启「命令被拒绝时提示」。 ([#58](https://github.com/AlonaBot/alonabot-webui/pull/58), [#91](https://github.com/AlonaBot/alonabot-webui/pull/91), [#109](https://github.com/AlonaBot/alonabot-webui/pull/109))

## 变更

- **需要 Core v0.7.0**：使用组件协议 3.0，须与 Core 和其他组件一起升级。升级前请备份数据；旧版 Core 不能加载本版本，新版 Core 也不能加载旧包。 ([#65](https://github.com/AlonaBot/alonabot-webui/pull/65), [#93](https://github.com/AlonaBot/alonabot-webui/pull/93))
- 管理接口路径由 `/api/v2` 改为 `/api/v1`。直接调用管理接口的脚本需要修改。 ([#96](https://github.com/AlonaBot/alonabot-webui/pull/96))
- 保存插件配置后自动应用，不需要再点「应用」；离开前会提醒未保存的修改。 ([#54](https://github.com/AlonaBot/alonabot-webui/pull/54), [#76](https://github.com/AlonaBot/alonabot-webui/pull/76), [#85](https://github.com/AlonaBot/alonabot-webui/pull/85))
- 插件源须提供版本 2 的 `search.json`，只发布 `store.json` 的插件源需要更新。官方插件源不受影响。分页可以直接跳到指定页。 ([#81](https://github.com/AlonaBot/alonabot-webui/pull/81))
- 配置页、弹窗和表单统一布局，更新了明暗主题。 ([#57](https://github.com/AlonaBot/alonabot-webui/pull/57), [#66](https://github.com/AlonaBot/alonabot-webui/pull/66), [#76](https://github.com/AlonaBot/alonabot-webui/pull/76), [#94](https://github.com/AlonaBot/alonabot-webui/pull/94))
- 账号设置改为弹窗。 ([#80](https://github.com/AlonaBot/alonabot-webui/pull/80))
- 系统设置中需要手动保存的修改统一用底部保存栏提交，离开前会提醒未保存的修改。 ([#105](https://github.com/AlonaBot/alonabot-webui/pull/105))
- 权限页和配置文件页的工具与技能列表默认收起，搜索或筛选时自动展开。「全选」和批量操作只作用于已展开的行。权限与影响级别改用彩色标签展示。 ([#102](https://github.com/AlonaBot/alonabot-webui/pull/102), [#109](https://github.com/AlonaBot/alonabot-webui/pull/109))
- 系统设置与插件配置侧栏目录随滚动自动高亮当前分区；模型页在未配置供应商时展示快捷接入卡片；优化插件卡片状态过渡与提示框自动消失体验；暂时隐藏侧栏记忆入口与删除会话弹窗中的清除笔记选项。 ([#109](https://github.com/AlonaBot/alonabot-webui/pull/109))
- 页面脚本和界面文案按需加载，打开页面时只下载当前页面和当前语言需要的部分。 ([#103](https://github.com/AlonaBot/alonabot-webui/pull/103), [#108](https://github.com/AlonaBot/alonabot-webui/pull/108))
- 权限、组件和账号页一次读取所需数据，切回页面时先显示上次的内容，再在后台更新。检查组件更新时不再逐个请求 GitHub。 ([#104](https://github.com/AlonaBot/alonabot-webui/pull/104))
- 使用 Go 1.27.5 构建，包含上游对标准库的安全修复。

## 修复

- 修改账号设置后立即生效。此前保存后仍使用旧连接。 ([#82](https://github.com/AlonaBot/alonabot-webui/pull/82))
- Core 短暂不可用时保留当前页面和未保存的修改。 ([#83](https://github.com/AlonaBot/alonabot-webui/pull/83))
- 首次打开、切换标签或刷新数据时，页面不再抖动。切换配置文件或标签时不再跳回顶部。 ([#98](https://github.com/AlonaBot/alonabot-webui/pull/98), [#101](https://github.com/AlonaBot/alonabot-webui/pull/101))
- 更新弹窗显示实际会安装的版本，连不上 GitHub 时也能更新到 Core 附带的版本。 ([#92](https://github.com/AlonaBot/alonabot-webui/pull/92))
- 登录后回到原来打开的页面。从插件弹窗查看日志时只显示该插件的日志。时间按界面语言和本地时区显示。 ([#90](https://github.com/AlonaBot/alonabot-webui/pull/90))
- 非默认配置文件正确显示哪些设置已覆盖，恢复后重新跟随默认配置文件。 ([#87](https://github.com/AlonaBot/alonabot-webui/pull/87))
- 检查更新失败时会明确提示，不再显示已是最新。 ([#87](https://github.com/AlonaBot/alonabot-webui/pull/87))
- 组件首次启用前可以正常保存配置。 ([#97](https://github.com/AlonaBot/alonabot-webui/pull/97))
- 在会话页清除对话时，同时停止正在生成的回复并清除图片。 ([#95](https://github.com/AlonaBot/alonabot-webui/pull/95))
- 默认配置文件改名后，各页面显示新名称。长账号名不再超出卡片。 ([#84](https://github.com/AlonaBot/alonabot-webui/pull/84))
