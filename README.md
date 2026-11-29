English · [简体中文](README.zh-CN.md)

<p align="center">
  <img src="assets/icons/webui.svg" alt="AlonaBot WebUI" width="96">
</p>

<h1 align="center">AlonaBot WebUI</h1>

<p align="center">
  Official AlonaBot admin console.<br>
  Manage components, accounts, models, profiles, permissions, live logs, and runtime telemetry in one workspace.
</p>

## Highlights

- **Overview & Telemetry**: Live Core status, uptime, CPU/memory resource telemetry, message volume, and top component activity.
- **Components & Store**: Browse plugin sources, install or update components, edit schema-driven configurations, inspect SQLite/KV/files, and roll back snapshots.
- **Accounts, Models & Profiles**: Configure chat platform adapters, manage LLM providers and models, and tailor per-account or per-session configuration profiles.
- **Permissions & Diagnostics**: Fine-grained command routing, tool confirmation policies, user access control, structured real-time logs, and redacted diagnostic bundles.
- **Adaptive Workspace**: Crisp light & dark themes, global command palette, customizable sidebar, bilingual UI, and responsive mobile navigation.

## Quick start

Use Core v0.3.0 or later. On the machine running Core:

```fish
alonabot install --source AlonaBot/alonabot-webui --yes
```

Open the Core web address and sign in with its management token.

## Documentation

- [Usage and configuration](docs/usage.md)
- [Development and checks](docs/development.md)
- [Packaging and releases](docs/releasing.md)
- [AlonaBot documentation](https://alonabot.github.io/)

## Contributing

[Contribution guide](CONTRIBUTING.md)

## License

[MIT](LICENSE)
