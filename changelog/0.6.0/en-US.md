# 0.6.0 - 2026-12-26

## Added

- Sign-in supports two-factor authentication, set up by scanning a code in System settings. Recovery codes let you bind a new authenticator. It protects only the WebUI; the management API still authenticates with the admin token. ([#79](https://github.com/AlonaBot/alonabot-webui/pull/79))
- The Logs page has a call view that shows each call's steps, request and response, related logs, usage, and duration. You can cancel running tasks and approve or reject tool confirmations. ([#60](https://github.com/AlonaBot/alonabot-webui/pull/60), [#69](https://github.com/AlonaBot/alonabot-webui/pull/69), [#71](https://github.com/AlonaBot/alonabot-webui/pull/71), [#78](https://github.com/AlonaBot/alonabot-webui/pull/78))
- A dedicated Usage page shows token trends, rankings, and drill-down breakdowns filtered by time range, provider, model, user, and session, even when the Agent is not installed. ([#70](https://github.com/AlonaBot/alonabot-webui/pull/70), [#78](https://github.com/AlonaBot/alonabot-webui/pull/78), [#109](https://github.com/AlonaBot/alonabot-webui/pull/109))
- The Models page manages connections and models by provider, with multiple keys that can be tested separately, timeouts, proxies, and custom headers. It covers six model types, including chat, speech, embedding, reranking, and decision models. Fallback models can be reordered. ([#55](https://github.com/AlonaBot/alonabot-webui/pull/55), [#59](https://github.com/AlonaBot/alonabot-webui/pull/59), [#61](https://github.com/AlonaBot/alonabot-webui/pull/61), [#64](https://github.com/AlonaBot/alonabot-webui/pull/64), [#76](https://github.com/AlonaBot/alonabot-webui/pull/76))
- The Profiles page can configure web search, enable skills one by one or in bulk, and allow, confirm, or deny platform actions. ([#52](https://github.com/AlonaBot/alonabot-webui/pull/52), [#65](https://github.com/AlonaBot/alonabot-webui/pull/65), [#94](https://github.com/AlonaBot/alonabot-webui/pull/94))
- Profiles can set the tool call limit per turn and the command timeout. ([#100](https://github.com/AlonaBot/alonabot-webui/pull/100))
- Installing a component shows a preview first and lets you pick adapters by platform to install with it. ([#72](https://github.com/AlonaBot/alonabot-webui/pull/72))
- Click a plugin card to view details, update it, or put it to sleep. ([#76](https://github.com/AlonaBot/alonabot-webui/pull/76))
- Accounts show Reconnecting with the reason while disconnected, and return to Online on their own. ([#86](https://github.com/AlonaBot/alonabot-webui/pull/86))
- System settings can turn the rendering service on or off and run a test render. ([#68](https://github.com/AlonaBot/alonabot-webui/pull/68), [#105](https://github.com/AlonaBot/alonabot-webui/pull/105))
- System settings → Security has a Reveal secrets directly option that lets the eye icon show saved secrets. It is off by default. When it is on, anyone with access to a signed-in browser can see them. ([#80](https://github.com/AlonaBot/alonabot-webui/pull/80))
- System settings accept a GitHub token under Network and downloads, raising the hourly limit from 60 to 5,000 requests. Failed update checks now show the reason. ([#107](https://github.com/AlonaBot/alonabot-webui/pull/107))
- ⌘K can search individual system settings. ([#90](https://github.com/AlonaBot/alonabot-webui/pull/90))
- Plugin settings support range sliders and date and time pickers. Extension pages can use dropdown, Markdown preview, and Markdown editor controls. ([#62](https://github.com/AlonaBot/alonabot-webui/pull/62), [#93](https://github.com/AlonaBot/alonabot-webui/pull/93))
- The command list marks commands whose availability depends on the user and chat and supports bulk permission and toggle changes; the tool list supports setting global user permissions individually or in bulk. Profiles have an option to reply when a command is denied. ([#58](https://github.com/AlonaBot/alonabot-webui/pull/58), [#91](https://github.com/AlonaBot/alonabot-webui/pull/91), [#109](https://github.com/AlonaBot/alonabot-webui/pull/109))

## Changed

- **Requires Core v0.7.0**: this release uses component protocol 3.0 and must be upgraded together with Core and the other components. Back up your data first. Older Core versions cannot load this package, and Core v0.7.0 cannot load older packages. ([#65](https://github.com/AlonaBot/alonabot-webui/pull/65), [#93](https://github.com/AlonaBot/alonabot-webui/pull/93))
- Management API paths changed from `/api/v2` to `/api/v1`. Update scripts that call the API directly. ([#96](https://github.com/AlonaBot/alonabot-webui/pull/96))
- Saving plugin settings applies them automatically, so there is no separate Apply step. You are asked about unsaved changes before leaving. ([#54](https://github.com/AlonaBot/alonabot-webui/pull/54), [#76](https://github.com/AlonaBot/alonabot-webui/pull/76), [#85](https://github.com/AlonaBot/alonabot-webui/pull/85))
- Plugin sources must provide `search.json` version 2, so sources that only publish `store.json` need an update. The official source is unaffected. Paged lists let you jump to a page. ([#81](https://github.com/AlonaBot/alonabot-webui/pull/81))
- Settings pages, dialogs, and forms share one layout, and the light and dark themes are updated. ([#57](https://github.com/AlonaBot/alonabot-webui/pull/57), [#66](https://github.com/AlonaBot/alonabot-webui/pull/66), [#76](https://github.com/AlonaBot/alonabot-webui/pull/76), [#94](https://github.com/AlonaBot/alonabot-webui/pull/94))
- Account settings open in a dialog. ([#80](https://github.com/AlonaBot/alonabot-webui/pull/80))
- Changes in System settings that need saving are submitted from one bar at the bottom, and you are asked about unsaved changes before leaving. ([#105](https://github.com/AlonaBot/alonabot-webui/pull/105))
- Tool and skill lists on the Permissions and Profiles pages are collapsed by default and expand when you search or filter. Select all and batch actions apply only to expanded rows. Permission and impact badges now use color-coded value tags. ([#102](https://github.com/AlonaBot/alonabot-webui/pull/102), [#109](https://github.com/AlonaBot/alonabot-webui/pull/109))
- Sidebar outlines in System settings and plugin configuration highlight the active section as you scroll, the Models page shows a quick-start provider card when none are configured, plugin card state transitions and auto-dismissing toast notices are refined, and the sidebar memory entry and clear-notes option in the delete-session dialog are temporarily hidden. ([#109](https://github.com/AlonaBot/alonabot-webui/pull/109))
- Page scripts and interface text load on demand, so opening a page downloads only what that page and the current language need. ([#103](https://github.com/AlonaBot/alonabot-webui/pull/103), [#108](https://github.com/AlonaBot/alonabot-webui/pull/108))
- The Permissions, Components, and Accounts pages fetch their data in batches. Returning to a page shows the previous content first, then updates it in the background. Update checks no longer query GitHub once per component. ([#104](https://github.com/AlonaBot/alonabot-webui/pull/104))
- Built with Go 1.27.5, which includes upstream security fixes in the standard library.

## Fixed

- Account settings take effect as soon as they are saved. Previously the old connection stayed in use. ([#82](https://github.com/AlonaBot/alonabot-webui/pull/82))
- The current page and unsaved changes are kept when Core is briefly unavailable. ([#83](https://github.com/AlonaBot/alonabot-webui/pull/83))
- Pages no longer jump when they first load, switch tabs, or refresh data. Switching profiles or tabs no longer scrolls back to the top. ([#98](https://github.com/AlonaBot/alonabot-webui/pull/98), [#101](https://github.com/AlonaBot/alonabot-webui/pull/101))
- The update dialog shows the version that will be installed, and bundled versions can be installed without access to GitHub. ([#92](https://github.com/AlonaBot/alonabot-webui/pull/92))
- Signing in returns to the page you opened. Viewing logs from a plugin dialog shows only that plugin's logs. Times follow the interface language and local time zone. ([#90](https://github.com/AlonaBot/alonabot-webui/pull/90))
- Non-default profiles correctly show which settings are overridden, and resetting one follows the default profile again. ([#87](https://github.com/AlonaBot/alonabot-webui/pull/87))
- A failed update check is reported instead of showing that everything is up to date. ([#87](https://github.com/AlonaBot/alonabot-webui/pull/87))
- Settings can be saved before a component is enabled for the first time. ([#97](https://github.com/AlonaBot/alonabot-webui/pull/97))
- Clearing a conversation on the Sessions page also stops replies being generated and removes its images. ([#95](https://github.com/AlonaBot/alonabot-webui/pull/95))
- Pages show the new name after the default profile is renamed. Long account names no longer overflow their cards. ([#84](https://github.com/AlonaBot/alonabot-webui/pull/84))
