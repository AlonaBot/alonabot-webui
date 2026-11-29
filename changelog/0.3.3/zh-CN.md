# alonabot-webui 0.3.3（待发布）

### 新增

- 普通组件配置采用「保存修改 → 应用」，按字段的有效变化热更新或重启，并显示实际应用结果；结果待核对时可查询原操作 ([#29](https://github.com/AlonaBot/alonabot-webui/pull/29))。

### 修复

- 模型配置和开发来源保存后确认应用结果，失败时保留待应用配置；再次保存草稿会清除上次的成功提示 ([#29](https://github.com/AlonaBot/alonabot-webui/pull/29))。

### 升级

- 需要配套 Core 提供配置修订、配置应用与操作查询接口，详见[通用配置更新 RFC #356](https://github.com/AlonaBot/AlonaBot/issues/356)。
