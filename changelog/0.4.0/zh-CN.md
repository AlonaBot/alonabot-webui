# alonabot-webui 0.4.0 - 2026-11-30

### 新增

- 总览提供组件资源遥测看板；新增状态页、浏览器默认语言选择与登录动效 ([#26](https://github.com/AlonaBot/alonabot-webui/pull/26))。
- 组件配置支持保存后应用，并核对实际结果；模型配置和开发来源保存后自动应用，失败时保留待应用配置 ([#29](https://github.com/AlonaBot/alonabot-webui/pull/29))。
- 系统设置可切换日志是否记录消息内容；INFO 与 DEBUG 日志行隐藏源码位置 ([#38](https://github.com/AlonaBot/alonabot-webui/pull/38))。
- 配置文件的 AI 工具区域提供工具搜索开关，支持独立覆盖和跟随默认，按 Agent 声明的配置字段显示 ([#37](https://github.com/AlonaBot/alonabot-webui/pull/37))。
- 系统设置展示 Core 运行能力，提供重启、停机和在线更新，恢复时核对新进程与版本；需在宿主机升级的环境显示操作命令 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
- 组件商店支持分类和标签筛选 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。

### 变更

- 重做前端视觉体系、导航外壳与浅色、深色主题 ([#25](https://github.com/AlonaBot/alonabot-webui/pull/25))。
- 扩展页面由 WebUI 装配并注入公共资源；升级旧扩展时移除公共套件的 `<link>`、`<script>` 引用，页面路径通过 `document.baseURI` 读取 ([#30](https://github.com/AlonaBot/alonabot-webui/pull/30))。
- SDK 对齐 Core v0.5.0 发布提交 `5aa79c654fe7`；本版需要 Core v0.5.0 及以上，安装或升级前请先确认 Core 版本 ([Core #370](https://github.com/AlonaBot/AlonaBot/pull/370))。
- 改善 Provider 与模型编辑弹窗；配置文件的平台设置在编辑时显示保存和丢弃操作，退出登录入口位于「系统设置 → 安全」 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。

### 修复

- 弹窗中的 Select 菜单保持可见，在长页面中展开菜单时侧栏布局保持稳定 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
- 更新恢复忽略旧的重启缓存并同步外壳版本；重启、停机确认防止重复提交，手机保存操作位于导航上方 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
- 配置文件的平台设置保存失败时保留草稿并显示原始错误 ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27))。
