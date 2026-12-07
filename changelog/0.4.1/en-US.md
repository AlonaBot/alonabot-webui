# alonabot-webui 0.4.1 - Unreleased

### Changed

- Tool policies list tools from sleeping components and operations reported by components. The default Profile shares overrides with global permissions, and other Profiles can override tools and operations separately. The operation directory and command matching details require a [Core version with the dynamic operation directory](https://github.com/AlonaBot/AlonaBot/commit/172adc6753c1e70a6613af365ed4182741eb99aa) ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Command permissions show regex and text matching patterns, support searching by trigger and route ID, and keep raw routes and saved route overrides editable ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Tool policies distinguish unavailable calls from read-only policies. Global batch saves keep selections in collapsed groups, and Profiles offer an inline retry if policy reload fails after saving ([#46](https://github.com/AlonaBot/alonabot-webui/pull/46)).
- Statistics listeners use the SDK event package and component roles use the named SDK type ([Core #384](https://github.com/AlonaBot/AlonaBot/pull/384)).
- Management routes now register through the SDK web package.
- Upgrade to the SDK from Core v0.6.0-dev.0 for protocol major version 2. This version requires a matching Core upgrade to protocol 2; deployments with protocol 1 Core and components need coordinated upgrades. The management HTTP API remains v1. Send statistics continue to count logical sends from overall and physical receipts, including both a sent message and a failure when a partially successful send also returns an error.
