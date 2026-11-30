# alonabot-webui 0.4.0-dev.0 - Unreleased

### Added

- The Profile AI tools section provides a tool-search toggle with independent overrides and default inheritance, shown when declared by the Agent configuration.
- System settings show Core runtime capabilities and provide restart, shutdown, and online update controls with recovery and version checks. Environments that require host upgrades show commands ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
- Filter the component store by category and tags ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).

### Changed

- Provider and model dialogs have clearer controls. Profile platform settings show save and discard actions while edited; logout is available under System settings → Security ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).

### Fixed

- Select menus remain visible above dialogs, and opening them on long pages preserves the sidebar layout ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
- Update recovery ignores old cached restart state and refreshes the shell version. Restart and shutdown confirmations prevent repeated submissions; mobile save actions stay above navigation ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
- Failed profile platform saves preserve the draft and show the original error ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
