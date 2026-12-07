# alonabot-webui 0.4.1 - 未发布

### 变更

- 工具策略展示休眠组件工具和组件上报的操作。默认配置文件与全局权限同步覆盖，其他配置文件可分别设置工具和操作的覆盖。操作目录与命令匹配详情需配套支持动态操作目录的 [Core 版本](https://github.com/AlonaBot/AlonaBot/commit/172adc6753c1e70a6613af365ed4182741eb99aa) ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46))。
- 命令权限展示正则与文本匹配模式，支持按触发条件和路由 ID 搜索，并可编辑全消息路由和历史覆盖 ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46))。
- 工具策略区分不可调用与只读条目。全局批量保存保留折叠分组的勾选项，配置文件保存后重新读取失败时可就地重试 ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46))。
- 统计监听改用 SDK 事件包，并适配组件角色具名类型 ([Core #384](https://github.com/AlonaBot/AlonaBot/pull/384))。
- 管理路由改用 SDK Web 包注册。
- 升级至 Core v0.6.0-dev.0 对应的 SDK，支持协议主版本 2，需配套升级至支持协议 2 的 Core；现有协议 1 的 Core 与组件组合需协调升级。管理 HTTP API 仍为 v1。发送统计继续按整体及物理回执累计逻辑发送次数，部分成功伴随错误时同时记录发出和失败。
