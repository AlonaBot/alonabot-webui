# alonabot-webui 0.4.0 - 2026-11-30

### Added

- The overview provides component resource telemetry; a status page, browser-based default language selection, and login animations are available ([#26](https://github.com/AlonaBot/alonabot-webui/pull/26)).
- Component configuration supports saving, applying, and checking the actual result. Models and development sources apply after saving and retain pending configuration on failure ([#29](https://github.com/AlonaBot/alonabot-webui/pull/29)).
- System settings can toggle message content in logs; INFO and DEBUG log rows hide source locations ([#38](https://github.com/AlonaBot/alonabot-webui/pull/38)).
- The Profile AI tools section provides a tool-search toggle with independent overrides and default inheritance, shown when declared by the Agent configuration ([#37](https://github.com/AlonaBot/alonabot-webui/pull/37)).
- System settings show Core runtime capabilities and provide restart, shutdown, and online update controls with recovery and version checks. Environments that require host upgrades show commands ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
- Filter the component store by category and tags ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).

### Changed

- Redesigned the visual system, navigation shell, and light and dark themes ([#25](https://github.com/AlonaBot/alonabot-webui/pull/25)).
- WebUI now assembles extension pages and injects shared resources. When upgrading older extensions, remove shared toolkit `<link>` and `<script>` references and read page paths through `document.baseURI` ([#30](https://github.com/AlonaBot/alonabot-webui/pull/30)).
- Aligned the SDK with Core v0.5.0 release commit `5aa79c654fe7`. This release requires Core v0.5.0 or later; check the Core version before installing or upgrading ([Core #370](https://github.com/AlonaBot/AlonaBot/pull/370)).
- Provider and model dialogs have clearer controls. Profile platform settings show save and discard actions while edited; logout is available under System settings → Security ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).

### Fixed

- Select menus remain visible above dialogs, and opening them on long pages preserves the sidebar layout ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
- Update recovery ignores old cached restart state and refreshes the shell version. Restart and shutdown confirmations prevent repeated submissions; mobile save actions stay above navigation ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
- Failed profile platform saves preserve the draft and show the original error ([#27](https://github.com/AlonaBot/alonabot-webui/pull/27)).
