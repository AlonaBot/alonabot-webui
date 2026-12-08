# alonabot-webui 0.4.1 - Unreleased

### Added

- Configure the render service address and token in System settings. The token shows its saved status. Leave the field blank to keep the token or clear it explicitly and save.

### Changed

- Tool policies list tools from sleeping components and operations reported by components. The default Profile shares overrides with global permissions, and other Profiles can override tools and operations separately. The operation directory and command matching details require a [Core version with the dynamic operation directory](https://github.com/AlonaBot/AlonaBot/commit/172adc6753c1e70a6613af365ed4182741eb99aa) ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Command permissions show regex and text matching patterns, support searching by trigger and route ID, and keep raw routes and saved route overrides editable ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Tool policies distinguish unavailable calls from read-only policies. Global batch saves keep selections in collapsed groups, and Profiles offer an inline retry if policy reload fails after saving ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Statistics listeners use the SDK event package and component roles use the named SDK type ([Core #384](https://github.com/AlonaBot/AlonaBot/pull/384)).
- Management routes now register with the SDK plugin’s `HTTP` method.
- Requires Core 0.6 with component protocol 2 and Admin API 2. The chat directory, profile assignments, access lists, and deletion use the SID, such as `tg1:group:-100123#45`. Core migrates existing directory entries and policies on upgrade. Send statistics continue to count logical sends from overall and physical receipts, including both a sent message and a failure when a partially successful send also returns an error.

### Fixed

- Keep Agent history and notes associated with the correct bot, including removed bots whose history has already been cleared. Topic history and notes can be cleared separately from the parent group.
- Remove several entries in one save to repair oversized access lists or lists containing removed bots.
