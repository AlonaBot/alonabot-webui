<p align="center">
  English · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="assets/icons/webui.svg" alt="AlonaBot WebUI icon" width="96">
</p>

<h1 align="center">AlonaBot WebUI</h1>

<p align="center">The official AlonaBot admin console for managing plugins, platform accounts, models, and conversations, with runtime monitoring and live logs.</p>

<p align="center">
  <a href="https://github.com/AlonaBot/alonabot-webui/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/AlonaBot/alonabot-webui/ci.yml?branch=main&amp;label=CI" alt="CI status"></a>
  <a href="https://github.com/AlonaBot/alonabot-webui/releases/latest"><img src="https://img.shields.io/github/v/release/AlonaBot/alonabot-webui" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/AlonaBot/alonabot-webui" alt="MIT License"></a>
  <a href="go.mod"><img src="https://img.shields.io/github/go-mod/go-version/AlonaBot/alonabot-webui?branch=main" alt="Go version from go.mod"></a>
</p>

<p align="center">
  <a href="docs/images/en-US/overview.png"><img src="docs/images/en-US/overview.png" alt="Light overview showing Core status, component resource usage, and message statistics" width="960"></a>
  <br>
  <em>Core status, component resource usage, and message statistics at a glance.</em>
</p>

## Features

- **Runtime overview**: Monitor Core uptime, component health, CPU and memory trends, and statistics for incoming messages, outgoing messages, and commands.
- **Plugins and store**: Find and install components, manage their state and updates, roll back snapshots, and edit settings through configuration forms.
- **Accounts and models**: Manage platform adapter accounts, configure the Agent's model providers and models, and test model connections.
- **Profiles and conversations**: Assign profiles to accounts or conversations, adjusting platform message settings, enabled plugins, and tool policies.
- **Permissions and diagnostics**: Manage command routing, aliases, tool confirmation policies, and user access; filter live and historical logs and export redacted diagnostic bundles.
- **Data and extension pages**: Inspect plugin jobs, browse and export SQLite, KV, and file storage, and open plugin management pages.
- **System management**: Check versions and restart, shut down, or update Core online when supported by Core; manage network and download settings.
- **Interface preferences**: English and Simplified Chinese, light and dark themes, a customizable sidebar, a global command palette, and mobile navigation.

## Screenshots

Click any image to view it at full size.

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/images/en-US/plugins.png"><img src="docs/images/en-US/plugins.png" alt="Installed plugins page" width="460"></a>
      <br><strong>Installed plugins</strong><br>View component status and resource usage by type, then open configuration and management actions.
    </td>
    <td width="50%" align="center">
      <a href="docs/images/en-US/store.png"><img src="docs/images/en-US/store.png" alt="Plugin store page" width="460"></a>
      <br><strong>Plugin store</strong><br>Find components by category and tags and install them with one click.
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/images/en-US/accounts.png"><img src="docs/images/en-US/accounts.png" alt="Platform accounts page" width="460"></a>
      <br><strong>Platform accounts</strong><br>Add adapter accounts, check connection status, and edit account settings.
    </td>
    <td width="50%" align="center">
      <a href="docs/images/en-US/models.png"><img src="docs/images/en-US/models.png" alt="Model management page" width="460"></a>
      <br><strong>Model management</strong><br>Manage providers and models, test connections, and choose a default model.
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/images/en-US/conversations.png"><img src="docs/images/en-US/conversations.png" alt="Conversation management page" width="460"></a>
      <br><strong>Conversations</strong><br>Browse platform conversations and assign profiles to them.
    </td>
    <td width="50%" align="center">
      <a href="docs/images/en-US/logs.png"><img src="docs/images/en-US/logs.png" alt="Live logs page" width="460"></a>
      <br><strong>Live logs</strong><br>Filter by source, level, and keyword, and expand records for structured details.
    </td>
  </tr>
</table>

<p align="center">
  <a href="docs/images/en-US/overview-dark.png"><img src="docs/images/en-US/overview-dark.png" alt="Overview page in the dark theme" width="960"></a>
  <br>
  <em>Dark overview: choose light, dark, or system theme in system settings.</em>
</p>

## Installation

**Preinstalled and enabled in the bundled distribution.** Start Core and open the admin console. Existing WebUI users can also find **AlonaBot WebUI** under **Plugins → Store** and install it with one click.

On the machine running Core, install the component package included in the bundled distribution:

```fish
alonabot plugin install alonabot-webui-admin
alonabot plugin enable alonabot-webui-admin
```

You can also install from this repository's releases:

```fish
alonabot plugin install --source AlonaBot/alonabot-webui --yes
alonabot plugin enable alonabot-webui-admin
```

When building WebUI from this source tree, use Core 0.6 with component protocol 2 and Admin API 2. Open the Core web address (default `http://127.0.0.1:7650`) and sign in with its management token. See [usage and configuration](docs/usage.md) for the full workflow.

## Configuration

WebUI is ready to use once installed and enabled. The component currently declares no configuration schema and requires no component settings. Core manages the listen address, management token, proxy, and deployment settings; see the [settings documentation](https://alonabot.github.io/en/docs/usage/settings).

Common interface preferences are saved in the current browser:

| Field | Description | Default |
| --- | --- | --- |
| Interface language | Select English or Simplified Chinese in system settings | Browser language; English when no language matches |
| Theme | Select light, dark, or system theme in system settings | System |
| Sidebar layout | Drag to reorder entries; hide entries through the context menu or edit controls | Default order, all entries visible, expanded |

Configure platform accounts under **Accounts**, providers and models under **Models**, and account or conversation overrides under **Profiles**. For installed plugin configuration, select **Save changes**, then **Apply**; models apply after saving. See the [usage guide](docs/usage.md) for details.

## Development

- [Development guide](docs/development.md): Local development, builds, and checks.
- [Contribution guide](CONTRIBUTING.md): Coding conventions and contribution workflow.
- [Packaging and releases](docs/releasing.md): Component packaging and version releases.
- [AlonaBot documentation](https://alonabot.github.io/): Installation, deployment, and general usage.
- [Core repository](https://github.com/AlonaBot/AlonaBot): Core, SDK, and communication protocol.

License: [MIT](LICENSE).
