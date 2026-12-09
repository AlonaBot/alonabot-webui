# alonabot-webui 0.5.0 - 2026-12-09

### 新增

- 系统设置可配置渲染服务的地址与令牌。令牌栏显示保存状态，留空保留原值，也可选择清除后保存 ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47))。
- 会话页可删除会话：清空关联历史、删除会话目录条目并移除会话级 Profile 绑定，可选同时清除 Agent 会话笔记；原有的「清除会话」仍只清空历史 ([#42](https://github.com/AlonaBot/alonabot-webui/pull/42))。
- 用户页可删除用户，同时撤销其管理员身份与拉黑限制 ([#42](https://github.com/AlonaBot/alonabot-webui/pull/42))。
- 模型页的待生效提示可直接放弃修改 ([#42](https://github.com/AlonaBot/alonabot-webui/pull/42))。
- 对话模型可填写上下文容量，Profile 的 AI 页面新增压缩设置（模式、模型、阈值与保留重点），支持继承。被 Profile 引用的模型需先调整引用才能改名、删除或变更类型 ([#41](https://github.com/AlonaBot/alonabot-webui/pull/41))。

### 变更

- **需要 Core v0.6.0**：本版本使用组件协议 2.0 与 Admin API 2，须与 Core 一起升级。会话目录、指派、黑白名单和删除使用 SID，例如 `tg1:group:-100123#45`，Core 升级时迁移已有的目录和策略 ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47))。
- 工具策略展示休眠组件的工具和组件上报的操作。默认配置文件与全局权限共用覆盖，其他配置文件可分别设置工具和操作的覆盖 ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46))。
- 命令权限展示正则与文本匹配模式，支持按触发条件和路由 ID 搜索，并可编辑全消息路由和已保存的覆盖 ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46))。
- 工具策略区分不可调用与只读条目。全局批量保存保留折叠分组中的勾选项，配置文件保存后重新读取失败时可就地重试 ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46))。

### 修复

- Agent 历史和笔记按机器人关联会话。已移除机器人的会话即使清空了历史，删除目录时仍可清理笔记；话题的历史与笔记和父群分别清理 ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47))。
- 会话黑白名单支持一次移除多项，可清理超长名单和已移除机器人的条目 ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47))。
