# alonabot-webui 0.5.0 - 2026-12-09

### Added

- Configure the render service address and token in System settings. The token field shows its saved status; leave it blank to keep the token, or clear it explicitly and save ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47)).
- Delete a conversation from the Conversations page: this clears its history, deletes the chat directory entry and removes conversation-level Profile assignments, optionally clearing Agent conversation notes too. The existing Clear action still clears history only ([#42](https://github.com/AlonaBot/alonabot-webui/pull/42)).
- Delete a user from the Users page, which also revokes their administrator role and block restrictions ([#42](https://github.com/AlonaBot/alonabot-webui/pull/42)).
- Discard pending changes directly from the Models page banner ([#42](https://github.com/AlonaBot/alonabot-webui/pull/42)).
- Chat models accept a context window, and the Profile AI page adds compression settings (mode, model, threshold and retained focus) with inheritance. Models referenced by a Profile must be dereferenced before they can be renamed, deleted or change type ([#41](https://github.com/AlonaBot/alonabot-webui/pull/41)).

### Changed

- **Requires Core v0.6.0**: this version uses component protocol 2.0 and Admin API 2 and must be upgraded together with Core. The chat directory, assignments, access lists and deletion use the SID, such as `tg1:group:-100123#45`; Core migrates existing directory entries and policies on upgrade ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47)).
- Tool policies list tools from sleeping components and operations reported by components. The default Profile shares overrides with global permissions, and other Profiles can override tools and operations separately ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Command permissions show regex and text matching patterns, support searching by trigger and route ID, and keep raw routes and saved overrides editable ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Tool policies distinguish unavailable calls from read-only entries. Global batch saves keep selections in collapsed groups, and Profiles offer an inline retry if reloading policies fails after saving ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).

### Fixed

- Agent history and notes are associated with the correct bot, so notes of removed bots can still be cleared when deleting the directory entry even after their history was cleared; topic history and notes are cleared separately from the parent group ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47)).
- Remove several access-list entries at once to repair oversized lists or lists containing removed bots ([#47](https://github.com/AlonaBot/alonabot-webui/pull/47)).
