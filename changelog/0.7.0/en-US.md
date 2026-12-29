# 0.7.0 - 2026-12-29

## Changed

- Removed the **Reveal secrets directly** setting. Once you sign in, forms load saved secrets automatically and mask them by default. Select the eye icon to view a value without entering the admin token again. Each WebSearch Firecrawl key has its own visibility control.
- Create, copy and manage component presets, share settings across profiles and see which profiles a change will affect. ([#122](https://github.com/AlonaBot/alonabot-webui/pull/122))
- Installation progress stays visible across pages. You can install several components at once and cancel an installation in progress. ([#122](https://github.com/AlonaBot/alonabot-webui/pull/122))
- System settings show disk usage for logs, traces and build caches, the Go toolchain source and font size controls. Review which records to delete before confirming cleanup. ([#113](https://github.com/AlonaBot/alonabot-webui/pull/113), [#114](https://github.com/AlonaBot/alonabot-webui/pull/114), [#121](https://github.com/AlonaBot/alonabot-webui/pull/121))
- Manage Agent access, models, conversations and web search on the profile page. Filter logs by platform account and inspect execution steps in the trace view. ([#119](https://github.com/AlonaBot/alonabot-webui/pull/119), [#121](https://github.com/AlonaBot/alonabot-webui/pull/121))
- Usage reports, configuration presets and storage cleanup use the Core v0.8.0 management API. Upgrade Core first when installing WebUI separately. ([#122](https://github.com/AlonaBot/alonabot-webui/pull/122))

## Fixed

- Fixed a problem that prevented applying configuration changes over HTTP. ([#112](https://github.com/AlonaBot/alonabot-webui/pull/112))
