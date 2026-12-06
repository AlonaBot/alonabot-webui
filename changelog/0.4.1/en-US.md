# alonabot-webui 0.4.1 - Unreleased

### Changed

- Statistics listeners use the SDK event package and component roles use the named SDK type ([Core #384](https://github.com/AlonaBot/AlonaBot/pull/384)).
- Management routes now register through the SDK web package.
- Upgrade to the SDK from Core v0.6.0-dev.0 for protocol major version 2. This version requires a matching Core upgrade to protocol 2; deployments with protocol 1 Core and components need coordinated upgrades. The management HTTP API remains v1. Send statistics continue to count logical sends from overall and physical receipts, including both a sent message and a failure when a partially successful send also returns an error.
