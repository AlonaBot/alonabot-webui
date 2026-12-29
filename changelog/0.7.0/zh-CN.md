# 0.7.0 - 2026-12-29

## 变更

- 移除「直接查看密钥」开关。登录后打开表单会自动读取密钥，默认遮挡，点击眼睛即可查看，无需再次输入管理令牌。WebSearch 的 Firecrawl 密钥列表支持逐行显示和隐藏。
- 可以为组件创建、复制和管理配置方案，让多个配置文件共用一组设置。修改前可查看所有引用方。 ([#122](https://github.com/AlonaBot/alonabot-webui/pull/122))
- 安装进度会在切换页面后保留，可以并行安装多个组件，也可以中断进行中的安装。 ([#122](https://github.com/AlonaBot/alonabot-webui/pull/122))
- 系统设置可查看并清理日志、追踪记录和构建缓存，还可查看 Go 的来源和调整界面字号。清理前请确认要删除的记录。 ([#113](https://github.com/AlonaBot/alonabot-webui/pull/113), [#114](https://github.com/AlonaBot/alonabot-webui/pull/114), [#121](https://github.com/AlonaBot/alonabot-webui/pull/121))
- 配置文件页集中管理 Agent 开关、模型、对话和网页搜索。日志页按实际平台账号筛选消息，调用视图显示执行过程。 ([#119](https://github.com/AlonaBot/alonabot-webui/pull/119), [#121](https://github.com/AlonaBot/alonabot-webui/pull/121))
- 用量统计、配置方案及存储清理使用 Core v0.8.0 的管理接口。单独安装 WebUI 时，请先升级 Core。 ([#122](https://github.com/AlonaBot/alonabot-webui/pull/122))

## 修复

- 修复了通过 HTTP 访问时无法应用配置的问题。 ([#112](https://github.com/AlonaBot/alonabot-webui/pull/112))
