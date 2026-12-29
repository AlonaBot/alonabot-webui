# WebUI development

[简体中文](development.zh-CN.md)

Run commands from this repository root. `go.mod` declares Go and pins the SDK; `package.json` declares Node. Manage local runtimes with asdf. Build the CLI with the component's toolchain:

```fish
go mod download github.com/AlonaBot/AlonaBot
env GOTOOLCHAIN=(go env GOVERSION) go -C (go list -m -f '{{.Dir}}' github.com/AlonaBot/AlonaBot) install ./cmd/alonabot
```

The existing GORM dependency uses upstream releases pinned in `go.mod`.

## Preview and build

```fish
npm ci
npm run dev
```

Open the address printed by Vite. The dev server forwards `/api`, `/plugins` and `/plugin-pages` to Core at `http://127.0.0.1:7650` and rewrites Host and Origin to Core's origin: start Core, sign in on the dev page (or sign in at 7650 first; cookies are not port-specific), and front-end edits hot-reload against real data. The WebUI's own Go backend is still the version installed in Core; repack and reinstall after backend changes. Routes live in `src/routes.tsx`, UI text in `src/i18n/<locale>/<domain>.json`, component metadata in `i18n/`, and reusable theme/shell elements in `src/theme/` and `src/shell/`.

```fish
npm run typecheck
npm run lint
npm run test
npm run build
```

Production assets go to `dist/`. WebUI also has a `New() *sdk.Plugin` backend using managed SQLite for statistics, user directories, store caches, and read-version state. Installation packages static assets and the process together. Run `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build` first, then verify that `dist/index.html` exists before Go and CLI checks:

```fish
gofmt -l (git ls-files '*.go')
go vet ./...
golangci-lint run
go test -race ./...
for target in linux/amd64 linux/arm64 windows/amd64 darwin/amd64 darwin/arm64
    set -l parts (string split / $target)
    env GOOS=$parts[1] GOARCH=$parts[2] CGO_ENABLED=0 go build ./...
end
alonabot check .
alonabot build .
alonabot pack . --target darwin/arm64 --out bin
```

Choose the target you need. For full integration, start `alonabot run --data-dir ./data` in a separate terminal, provide the CLI token following [management authentication](https://github.com/AlonaBot/AlonaBot/blob/main/docs/en/reference/management/settings.md#core-settings-and-http-entry-point), then install and enable the local package:

```fish
alonabot plugin install ./bin/alonabot-webui-admin-0.4.0-darwin-arm64.tar.gz --data-dir ./data --yes
alonabot plugin enable alonabot-webui-admin --data-dir ./data
```

Adjust the package version and target. Open Core at `http://127.0.0.1:7650` to check pages, backend, and the plugin bridge. To preview only static pages, build the frontend and use `alonabot run . --data-dir ./data`. A development WebUI directory mounts static assets; verify the Go backend through an installed package. Browsers call the Admin API with same-origin Cookie/CSRF authentication; the backend communicates with Core through the SDK. See the current [Core management API](https://github.com/AlonaBot/AlonaBot/blob/main/docs/en/reference/management/api.md#changelog-and-webui-backend).

## Add pages to the shell

Register a `RouteEntry` in `src/routes.tsx`: `id`, `path`, `label`, `icon: LucideIcon`, `group: 'main' | 'bottom'`, and `render: () => JSX.Element`. `label` is a key present in both `src/i18n/en-US/` and `src/i18n/zh-CN/`; navigation, titles, and search share it. Routes include overview, plugins, accounts, models, profiles, conversations, logs, permissions, and system settings. Permission subpages share one navigation entry. Signed-in `/` redirects to `/overview`; unauthenticated management access redirects to `/login`.

The desktop sidebar lists all `main` entries on equal footing (official pages and plugin pages share one flat list so custom entries can be dragged to the top and any official or custom entry can be hidden or restored), preserving order, hidden entries, and collapse preferences in browser storage. `bottom` entries stay at the bottom alongside the Core status pill (version, update badge, and About trigger). The floating mobile dock pins `overview`, `plugins`, `logs`, and the `⌘K` command palette; remaining entries (including `profiles` and `bottom`) appear in More. More is omitted when no entries remain.

`AppShell({ version, coreStartedAt?, onLogout?, coreUpdate?, coreUpdateError?, children })` assembles navigation, the centered `⌘K` command palette, and the global centered `QuickInspector` component dialog (which turns into a swipeable Bottom Sheet on mobile). The entry point selects a page by path and passes it as `children`. Logout appears when `onLogout` is supplied. `coreUpdate` is `{ version, releaseURL }`. Pass the reason the Core update check failed in `coreUpdateError?: string`. When `coreUpdate` is absent, the Core status pill in the sidebar shows the reason in its tooltip. Navigate with `router.ts`'s `navigate(path, options?)` or `Link`. Screens with drafts create a scope with `useDraftScope()` and `DraftScopeProvider`; drafts register through `useDraft(dirty, { save, discard })` and `SaveBar` saves them together. `navigate`, back/forward, and closing the page ask first; wrap local actions such as switching tabs or closing a dialog in `scope.guard(action)`. `replace` navigation does not ask. `Link` takes `to`, optional `className`, and `children`. Mobile More uses Radix menu-item `onSelect` to call `navigate`.

Registered routes, installed component inspect/reload shortcuts, and theme/language toggles automatically join the `⌘K` command palette. Pages add entries with `SearchContext.register(items: SearchItem[]): () => void` and call the returned unregister function on unmount. Entries contain `id`, `title`, `section`, `run: () => void`, and optional `keywords`. Search matches case-insensitive title/context/keyword substrings and groups results by `section`. Enter or click runs the action and closes the palette.

`useTheme(): [ThemeChoice, (choice: ThemeChoice) => void]` provides theme selection via both the top bar toggle and system settings. Design tokens live in `src/styles/theme.css` (Tailwind CSS v4 `@theme` with light/dark themes) and preserve all 17 solid/standard CSS custom properties read by `src/bridge/pluginPage.ts` for sandboxed plugin iframes.

The **Commands** and **Tools** tabs in plugin details share `CommandPolicyCard`, `ToolPolicyCard`, and `usePolicyWrites` with the Permissions page. Plugin details expose database tables, KV/file storage, export/clear, and Agent conversation summaries/clearing. Agent pages show conversation contents. The shell retains configuration, job, and plugin-page entries and shares `/permissions/users`.

## Plugin bridge and configuration state

The sidebar, search and bookmarks use `/pages/{component_id}/{id}`. Read the localized title, optional icon and current `entry` from each package's `pages` in `GET /api/v1/packages`. AppWindow supplies the default icon. `PluginPageFrame` fetches HTML with the management session and reloads when the entry changes. `src/bridge/pluginPageDocument.ts` resolves relative assets against the entry and injects shared styles and synchronous scripts before business scripts. Read the page ID from `document.documentElement.dataset.page`.

The sandbox omits `allow-same-origin`. The parent checks the sender window and opaque origin. `window.AlonaBot.request(method, path, body?)` resolves to `{status, ok, headers, body, data}`. The raw text stays in `body`. Read parsed JSON or the original text from `data`. The bridge discards page-supplied `x-alonabot-*` headers and sets `X-Alonabot-Page-Component` from the source component. Only a business 401 with `X-Alonabot-Auth-Failure: 1` expires the session. `hello` supplies the initial locale and theme. Use `t` for translations and subscribe with `onLocale` and `onTheme`. Use `.ab-badge` for badges.

`<ab-select>` accepts child options or dynamic `.options = [{label, value, disabled}]` and supports `.value`, `.disabled`, keyboard navigation and bubbling `change`. Set `.value` on `<ab-markdown>` or `<ab-markdown-editor>` to a Markdown string. Both render GitHub Flavored Markdown with `marked`. Leading YAML properties appear as a code block, raw HTML appears as text, images show only their alt text, and only HTTP(S) and mailto links are clickable. The editor emits `input` and offers edit, split and preview modes. Mobile screens hide split mode.

Run `node --check` on `page.js`, `qrcode.js` and `elements.js` in `public/page/`, then run `npm run typecheck` and `npm run build`. Verify all three scripts and `page.css` in `dist/page/`.

`assemblePluginPage` writes the initial theme, tokens and language onto the page's `<html>`. `page.js` sends `ready` once the page has loaded and its first round of requests has settled; `PluginPageFrame` reveals the page then, or one second after loading if `ready` has not arrived.

Core management requests use `/api/v1/`, instances use `/api/v1/instances` and authentication uses `/api/auth/`. Session assignment sends `{session, profile}` in place of `{instance, session, profile}`; session access sends `sessions: string[]` in place of an array of instance and session pairs. To delete a chat directory entry, send only the URL-encoded `session` query parameter. Agent history keys are still passed through unchanged when clearing history.

Global tool policies and the default Profile share the cache for `GET /api/v1/tools/policies`. Saving a global override invalidates the directory. [`ToolPolicy.identities`](../src/api/policies.ts) distinguishes tools from operations. The global page and default Profile update selected `plugin_id/service` keys, with one shared override for a tool and operation of the same name. Other Profiles update selected `tool` or `operation` entries independently and retain the original identity of saved overrides.

Adapter actions appear as versioned operation rows owned by the Adapter package. The Profile tools section labels these rows separately and shows the default-allow notice; editing never rewrites the canonical operation key. The Core still checks target access and the latest policy when an action is called.

`ProfileConfigEditor` keeps a local draft of plugin and AI settings and saves all edits as one patch. Default configuration edits use `pending.config ?? active` with `active_generation` and `active_revision`. The editor uses the returned `operation` or reads back and applies pending changes once. If applying fails after the write, it retries from the pending configuration left in Core, and discarding the draft removes only a pending configuration created solely by this save that still matches on readback. Pending changes merged with earlier edits are retained. Other profiles write only editable overrides. A 409 retains the draft and permits explicitly adopting current configuration. Secret loading, dynamic options, reply examples, and bilingual fields use the shared `ConfigForm`. Plugin-detail tabs scroll horizontally on one row. The Agent page entry is `pages/memory`; Core data tabs remain. The parent bridge binds in a layout effect to retain first-hello theme and language subscriptions.

This repository currently has no `go:generate` entry. CI selects frontend, Go, and component checks by changed paths; docs-only changes run Repository's commit-range whitespace check. PR runs omit race detection and five-target builds. Release and manual runs enable race detection; release packaging builds the five targets. Check links for documentation and YAML/scripts for GitHub changes; run `git diff --check` locally. Contribution and test submission rules are in [CONTRIBUTING.md](../CONTRIBUTING.md).

The official web search plugin is configurable under Profiles → AI using the same plugin configuration. The default Profile manages provider connections and secret key lists; other Profiles override enablement, provider, citations and retries. Configuration conflicts clear plaintext edits to single-field secret lists while preserving other draft fields.

Configuration queries and the shared query cache keep only secret markers. On mount, `useSavedSecrets` reads saved values at their original snapshot paths using same-origin Cookie and CSRF authentication with a bodyless `POST …/reveal`. Values stay in form memory. Switching targets or unmounting cancels outstanding requests. Reads, retries and local visibility toggles leave the draft unchanged. List entries retain their original markers until the form builds a replacement array. If a retained value is unavailable, submission of that array waits for the user to retry the read or enter a replacement.

## Trace View and model usage

`TraceWorkbench` requests `/api/v1/logs/query` with `view=trace&root_category=event&root_category=command` and filters before pagination. The Agent filter includes both roots and requests Agent sources with `contains_category=continuation` unless the user selects another step category. The Agent icon always requires both an Agent source and a `continuation` step. Errors only requests `error` and `critical`. A `?trace=` link loads the call independently. The list shows ten calls per page and takes titles from the user message in `/api/v1/traces/{id}/executions`. Live tasks come directly from `/api/v1/execution/tasks` and merge with history by valid trace ID. Attach an approval only to a single enclosing tool interval in the same run. Only All and Agent pin live calls. Other filters show the number of pending requests. Agent and Core generate independent approval IDs. Match `admin` audits with `allowed` or `denied` to decisions with `succeeded` or `denied`, respectively. The audit timestamp must be at or after the approval start and within one second of its end. Assign the closest pairs first, using each audit once. Count `executed`, `failed`, `skipped` and `unknown` tool outcomes, using the associated confirmation to distinguish denied and canceled tools in the last two groups.

Agent model capabilities determine whether model management is available. Model statistics and today's usage in Overview and Models read `/api/v1/usage`. Daily queries pass `presetRange('today')` and group by the configured `model` name. They omit `plugin` because it identifies the calling plugin and would exclude the Agent's own conversations. In `models/usageFormat.ts`, cache hit rate divides summed cache reads by summed input for reporting requests or model rows only.
