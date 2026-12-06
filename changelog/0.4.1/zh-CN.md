# alonabot-webui 0.4.1 - 未发布

### 变更

- 统计监听改用 SDK 事件包，并适配组件角色具名类型 ([Core #384](https://github.com/AlonaBot/AlonaBot/pull/384))。
- 管理路由改用 SDK Web 包注册。
- 升级至 Core v0.6.0-dev.0 对应的 SDK，支持协议主版本 2，需配套升级至支持协议 2 的 Core；现有协议 1 的 Core 与组件组合需协调升级。管理 HTTP API 仍为 v1。发送统计继续按整体及物理回执累计逻辑发送次数，部分成功伴随错误时同时记录发出和失败。
