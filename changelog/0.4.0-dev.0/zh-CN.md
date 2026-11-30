# alonabot-webui 0.4.0-dev.0 - Unreleased

### Added

- 配置文件的 AI 工具区域提供工具搜索开关，支持独立覆盖和跟随默认，按 Agent 声明的配置字段显示。
- 系统设置展示 Core 运行能力，提供重启、停机和在线更新，恢复时核对新进程与版本；需在宿主机升级的环境显示操作命令 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
- 组件商店支持分类和标签筛选 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。

### Changed

- 改善 Provider 与模型编辑弹窗；配置文件的平台设置在编辑时显示保存和丢弃操作，退出登录入口位于「系统设置 → 安全」 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。

### Fixed

- 弹窗中的 Select 菜单保持可见，在长页面中展开菜单时侧栏布局保持稳定 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
- 更新恢复忽略旧的重启缓存并同步外壳版本；重启、停机确认防止重复提交，手机保存操作位于导航上方 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
- 配置文件的平台设置保存失败时保留草稿并显示原始错误 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
