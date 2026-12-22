<p align="center">
  <a href="README.md">English</a> · 简体中文
</p>

<p align="center">
  <img src="assets/icons/webui.svg" alt="AlonaBot WebUI 图标" width="96">
</p>

<h1 align="center">AlonaBot WebUI</h1>

<p align="center">AlonaBot 官方管理界面，在浏览器中管理插件、平台账号、模型与会话，查看运行状态和实时日志。</p>

<p align="center">
  <a href="https://github.com/AlonaBot/alonabot-webui/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/AlonaBot/alonabot-webui/ci.yml?branch=main&amp;label=CI" alt="CI 状态"></a>
  <a href="https://github.com/AlonaBot/alonabot-webui/releases/latest"><img src="https://img.shields.io/github/v/release/AlonaBot/alonabot-webui" alt="最新 Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/AlonaBot/alonabot-webui" alt="MIT License"></a>
  <a href="go.mod"><img src="https://img.shields.io/github/go-mod/go-version/AlonaBot/alonabot-webui?branch=main" alt="go.mod 中的 Go 版本"></a>
</p>

<p align="center">
  <a href="docs/images/zh-CN/overview.png"><img src="docs/images/zh-CN/overview.png" alt="浅色总览：Core 状态、组件资源开销与消息统计" width="960"></a>
  <br>
  <em>总览集中展示 Core 状态、组件资源开销与消息统计。</em>
</p>

## 功能

- **运行总览**：查看 Core 运行时长、组件健康状态、CPU 与内存趋势，以及收发消息和命令统计。
- **插件与商店**：筛选和安装组件，管理启停、更新与快照回退，通过配置表单编辑插件设置。
- **账号与模型**：管理平台适配器账号，配置 Agent 的模型提供商和模型，测试模型连通性。
- **配置文件与会话**：按账号或会话分配配置文件，调整平台消息设置、启用的插件与工具策略。
- **权限与诊断**：管理命令路由、别名、工具确认策略和用户访问权限；筛选实时及历史日志，导出脱敏诊断包。
- **数据与扩展页面**：查看插件任务，浏览和导出 SQLite、KV 与文件存储，打开插件提供的管理页面。
- **系统管理**：在 Core 提供相应能力时，查看版本并执行重启、停机或在线更新；管理网络与下载设置。
- **界面偏好**：中英文切换、浅色与深色主题、自定义侧栏、全局命令面板和移动端导航。

## 截图

点击图片查看原图。

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/images/zh-CN/plugins.png"><img src="docs/images/zh-CN/plugins.png" alt="已安装插件页面" width="460"></a>
      <br><strong>已安装插件</strong><br>按类型查看组件状态和资源开销，进入配置与管理操作。
    </td>
    <td width="50%" align="center">
      <a href="docs/images/zh-CN/store.png"><img src="docs/images/zh-CN/store.png" alt="插件商店页面" width="460"></a>
      <br><strong>插件商店</strong><br>按分类和标签查找组件并一键安装。
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/images/zh-CN/accounts.png"><img src="docs/images/zh-CN/accounts.png" alt="平台账号页面" width="460"></a>
      <br><strong>平台账号</strong><br>添加适配器账号，查看连接状态并编辑账号设置。
    </td>
    <td width="50%" align="center">
      <a href="docs/images/zh-CN/models.png"><img src="docs/images/zh-CN/models.png" alt="模型管理页面" width="460"></a>
      <br><strong>模型管理</strong><br>维护模型提供商与模型，测试连通性并选择默认模型。
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/images/zh-CN/conversations.png"><img src="docs/images/zh-CN/conversations.png" alt="会话管理页面" width="460"></a>
      <br><strong>会话管理</strong><br>浏览平台会话，为会话分配配置文件。
    </td>
    <td width="50%" align="center">
      <a href="docs/images/zh-CN/logs.png"><img src="docs/images/zh-CN/logs.png" alt="实时日志页面" width="460"></a>
      <br><strong>实时日志</strong><br>按来源、级别和关键词筛选记录，展开查看结构化详情。
    </td>
  </tr>
</table>

<p align="center">
  <a href="docs/images/zh-CN/overview-dark.png"><img src="docs/images/zh-CN/overview-dark.png" alt="深色主题下的总览页面" width="960"></a>
  <br>
  <em>深色总览：在系统设置中选择浅色、深色或跟随系统。</em>
</p>

## 安装

**整合发行已预装并启用**，启动 Core 后即可打开管理界面。现有 WebUI 用户也可在「插件 → 商店」搜索 **AlonaBot WebUI** 并一键安装。

在运行 Core 的机器上，使用整合发行附带的组件包安装：

```fish
alonabot plugin install alonabot-webui-admin
alonabot plugin enable alonabot-webui-admin
```

也可从本仓 Release 安装：

```fish
alonabot plugin install --source AlonaBot/alonabot-webui --yes
alonabot plugin enable alonabot-webui-admin
```

从本仓源码构建 WebUI 时，使用支持组件协议 2 和 Admin API 2 的 Core 0.6。打开 Core 网页地址（默认 `http://127.0.0.1:7650`），使用管理 token 登录。完整操作见[使用与配置](docs/usage.zh-CN.md)。

## 配置

WebUI 安装启用后即可使用；当前组件未声明配置 Schema，无需填写组件配置项。监听地址、管理 token、代理与部署设置由 Core 管理，见[设置文档](https://alonabot.github.io/docs/usage/settings)。

常用界面偏好保存在当前浏览器中：

| 字段 | 说明 | 默认值 |
| --- | --- | --- |
| 界面语言 | 在「系统设置」切换简体中文或英语 | 跟随浏览器语言，未匹配时使用英语 |
| 外观主题 | 在「系统设置」选择浅色、深色或跟随系统 | 跟随系统 |
| 侧栏布局 | 拖动调整顺序，通过右键菜单或编辑隐藏入口 | 默认顺序，全部显示，展开 |

平台账号在「账号」配置；模型提供商和模型在「模型」配置；按账号或会话生效的覆盖项在「配置文件」管理。普通插件配置先「保存修改」，再「应用」；模型页保存后自动应用。详细流程见[使用指南](docs/usage.zh-CN.md)。

## 开发

- [开发指南](docs/development.zh-CN.md)：本地运行、构建与检查。
- [贡献指南](CONTRIBUTING.zh-CN.md)：编码约定与贡献流程。
- [打包与发布](docs/releasing.zh-CN.md)：组件打包与版本发布。
- [AlonaBot 文档站](https://alonabot.github.io/)：安装、部署与通用使用。
- [Core 仓库](https://github.com/AlonaBot/AlonaBot)：Core、SDK 与通信协议。

License：[MIT](LICENSE)。
