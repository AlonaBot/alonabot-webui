[English](README.md) · 简体中文

<p align="center">
  <img src="assets/icons/webui.svg" alt="AlonaBot WebUI" width="96">
</p>

<h1 align="center">AlonaBot WebUI</h1>

<p align="center">
  AlonaBot 官方控制舱。<br>
  在一处集中管理组件与商店、平台账号、模型、配置文件、权限、实时日志与资源遥测。
</p>

## 核心特性

- **总览与资源遥测**：实时展示 Core 健康脉搏、运行时长、CPU/内存开销趋势、消息统计与活跃组件状态。
- **组件与插件商店**：浏览插件源并一键安装或更新组件，支持 Schema 驱动配置表单、版本快照回退，以及 SQLite/KV/文件浏览与导出。
- **账号、模型与配置文件**：统一配置聊天平台适配器实例、管理大模型提供商与测试连通性，并按账号或会话灵活覆盖配置文件。
- **权限与日志诊断**：支持命令树与别名管理、工具调用策略、用户访问控制、结构化实时日志检索，以及一键导出脱敏诊断包。
- **清透双主题体验**：支持浅色与深色模式、全局命令面板、可定制侧栏、中英文切换与移动端自适应导航。

## 快速使用

使用 Core v0.3.0 或更高版本，在运行 Core 的机器上执行：

```fish
alonabot install --source AlonaBot/alonabot-webui --yes
```

打开 Core 网页地址，使用管理 token 登录。

## 文档

- [使用与配置](docs/usage.zh-CN.md)
- [开发与检查](docs/development.zh-CN.md)
- [打包与发布](docs/releasing.zh-CN.md)
- [AlonaBot 文档](https://alonabot.github.io/)

## 贡献

[贡献指南](CONTRIBUTING.zh-CN.md)

## 许可

[MIT](LICENSE)
