# Using WebUI

[简体中文](usage.zh-CN.md)

For WebUI built from this source tree, use Core 0.6 with component protocol 2 and Admin API 2. Open the Core address (default `http://127.0.0.1:7650`), and sign in with its management token. See [settings documentation](https://alonabot.github.io/en/docs/usage/settings) for authentication, listen addresses, proxies, and deployment settings.

### WebUI two-factor authentication

Under Settings → Security, enable two-factor authentication, scan the QR code and enter a six-digit code within five minutes. Codes refresh every 30 seconds. Wait for a new code after each use. Only this session stays verified. Other open pages prompt on focus or at the next check. Enter the token and code together when signing in again. Restarting WebUI also requires verification. Disabling requires a fresh code.

Copy or download the eight recovery codes. If you lose your authenticator, submit just the management token, select “Lost your authenticator?”, use a recovery code to link a new device, then sign in with its next code. Rebinding invalidates the old key and all old recovery codes. A failed save preserves the previous state.

Read the directory name in **auth/active** under the component data directory and open **auth/&lt;directory&gt;/recovery.txt**. Restrict access to component exports, which include the secret and plaintext codes. Clearing component data removes the binding. This protects the WebUI interface only. Core issues its management cookie before the second step. Direct API access retains existing cookie and Bearer authentication.

The sidebar opens overview, plugins, accounts, models, profiles, conversations, logs, permissions, and system settings. Install components from the plugin store, configure adapter instances under accounts, manage providers and models under models, and use profiles to select conversation settings and tool policies.

In **Profiles → AI → Tools**, toggle tool search or select **Follow default** to restore inheritance. Agents declaring this field enable it by default. When enabled, the Agent searches keywords in tool names and descriptions and loads matching tools page by page. Turning it off provides every tool definition to the model at once. Each Profile can choose its own setting; tool permissions retain their separate save actions in the same section.

**Permissions → Tools** and the default Profile's Tools section edit the same global overrides. The directory includes tools from sleeping components, operations reported by components, and saved global overrides. A tool and operation of the same name in one component share a global override. **Reset default** clears that override so Core uses each declaration's default. The operation's default may differ from the tool default shown. Policies for uninstalled components are read-only. Globally disabled components are marked **Unavailable to call**. On the global page, Select all covers editable entries in expanded groups. A batch save includes selected entries that match the filters even when their groups are collapsed.

Other Profiles can allow, ask, or deny the tool and operation independently. **Inherit global** clears the override for that identity. Disabling a component in the Profile denies its tools and operations. Search by `component ID/name`, then apply a policy to selected editable entries in expanded groups. If reloading policies after a save fails, select **Retry** before making further edits.

In **Permissions → Commands**, search by command path, regex, text pattern, or route ID. Path commands support name and alias edits. Keyword, starts-with, ends-with, and full-match commands show each trigger and whether matching ignores case. Expand **Raw** or search by route ID to edit a raw route.

Open **System settings → Core version and lifecycle** to inspect the runtime environment and confirm a restart, shutdown, or online Core update. Available actions follow the capabilities returned by Core. Restart and update recovery detect a new process; updates also verify its target version. Failures show their original reason, and a recovery timeout offers continued waiting or a page refresh. After shutdown, start Core again through the host or service manager. Environments such as containers or read-only directories show host upgrade commands. Older Core versions without lifecycle endpoints show an explanation.

In **Profiles**, pick a conversation from the directory or enter its full SID, such as `tg1:group:-100123#45`. The SID includes the bot, chat type, chat ID, and optional topic. It identifies a conversation in the directory, profile assignments, and profile allowlists and blocklists. Global chat blocks still apply across all bots on a platform, for example `telegram:group:-100123`. Core migrates the directory and policies on upgrade.

In **Conversations**, clear a topic from its own history row. Clearing the parent group leaves topic history, notes, and profile assignments in place.

To clean up a Profile’s access list, select the entries and choose **Remove selected**. The WebUI saves the remaining entries together, so you can remove obsolete instances or bring a migrated list within Core’s limit in one operation.

In **System settings → System → Render service**, enable the service, enter an HTTP(S) address reachable from Core and plugin processes, and save. Switching the service off retains the address and token. The token field shows whether a token is set. Leave it blank to keep the saved token, enter a replacement, or select **Clear token** and **Save** to remove it. The changes apply to the next render. The health check only reports service capabilities. After saving, select **Test render** to verify restricted rendering with the saved credentials and preview the image.

Filter the plugin store by category and tags. When editing command prefixes or reply preferences in **Platform & Messages**, use the save bar to save or discard the draft.

Under **Profiles → Platform & Messages → Message archive**, enable archiving separately for each profile. Changes take effect automatically. Archiving is off by default, which disables group chat awareness (the Agent's access to earlier archived group messages). **When enabled, all installed plugins can read every archived conversation in this profile.** Messages are kept for 30 days by default, with no per-conversation count limit (0). If you set a count limit, older messages are removed when the age or count limit is reached, whichever comes first.

**Logs** remembers your last view: **Console Logs**, **Trace View**, **Usage**, or **Live tasks**. When file logging is off, Trace View falls back to Console Logs. Usage remains available from the state database. Console Logs stream business summaries chronologically, with expandable **Details** showing structured fields, Trace, source location, and errors. Trace View displays traces and standalone logs newest-first; selecting a trace opens a collapsible Span tree with waterfall timing, step-scoped associated logs (direct, subtree, or full trace), step details with send receipt metrics, and capture coverage. Live and historical records share source, level, category, and keyword filters, while legacy text logs retain their original precision.

Open **Logs → Live tasks** and review the tool, source and arguments at the top before confirming **Allow** or **Deny**. Below, check task stages, queue positions and models, or cancel a task. Select a valid trace ID to inspect the call. Task management stays available with file logging off. When the official Agent is offline, you can still handle approvals held by Core.

The view refreshes every three seconds while visible. Switch off automatic refresh to refresh manually. **Actions on this page** shows the operator, target, action, result and time for successful requests until you leave Logs. Expired or already handled approvals trigger a notice and a list refresh.

To investigate a spike, open **Logs → Usage**. Today shows hourly buckets; Last 7 days includes today and groups by local date. Custom ranges use the browser time zone, include the start and exclude the end. Adjust the hourly or daily grouping as needed. Click a model bar or name to filter by provider and model, or enter exact plugin, provider, model, instance, user or chat IDs and select **Apply filters**. Refresh to include new requests.

Success and fallback rates include failed requests in the denominator. Token counts cover only reporting requests: **Unknown** means none reported that field, while 0 is a reported value. Cache reads and writes are part of input, and reasoning is part of output. Rankings use request count. Background calls without a user or chat appear as **Background / unassigned**. Open **Key health** to compare rate limits, cooldowns and latency.

Select a trace in **Trace View** and open **Executions** to review stages, model fallbacks and token counts for the whole trace, grouped by run ID. Expand the content to copy the complete candidate and platform-confirmed text. Input already includes cache reads and writes; output includes reasoning.

In **System Settings**, choose which context, responses, and tool and delivery content to capture, or select **Record execution metadata only**. Switches take effect immediately. Request snapshots and error details require all three switches. Metadata, bodies and media previews default to 30, 7 and 7 days respectively. Restart Core to apply retention changes. Model usage statistics are kept separately for the long term.

When an adapter provides a setup page, select **Open setup assistant** while adding or editing an account to scan a QR code or authorize the account. Review the marked changes in the form, then select **Save**.

Plugin details expose configuration, jobs, plugin pages, database tables, KV/file storage, export, and clearing. Agent entries include conversation summaries and clearing; its pages show conversation contents and memory. Confirm the target and retain needed backups before clearing data.

In **Models → Edit model**, set each chat model’s context capacity in tokens; zero keeps the history-entry behavior and shows a warning. In **Profiles → AI → Fallback models** (default Profile only), add chat models in the order they should be tried, then drag them or use the move buttons to reorder. The chat model itself and duplicates are never added; existing ones are removed when the fallback list is saved or the chat model changes (in the default Profile, the chat model change removes it in the same update). A chat model chosen by another Profile is simply skipped when the Agent walks the global fallback list. In **Profiles → AI → Context compression**, choose trimming or rolling summaries, select a compression model (empty follows the actual current chat model), adjust the trigger threshold, and enter preservation priorities. These settings can inherit the default Profile. Summary mode shows the model and priorities controls. Use `/compact` in the conversation for manual processing. Before renaming, removing, or changing the type of a model explicitly selected by a Profile for compression, update the listed Profile references. Agent’s conversation page labels compression checkpoints alongside original messages.

Configuration forms edit `pending.config ?? active` and save with the current generation and configuration revision. A 409 response preserves the draft and allows explicitly adopting the latest configuration. Secret changes require reauthentication. The interface supports English and Simplified Chinese, themes, sidebar order and visibility, global search, and mobile navigation.

Plugin settings and profile AI settings apply automatically. Switches and selections submit immediately. Text and numbers submit on blur or after about 800 ms without typing. Components restart automatically when required. The panel shows the result and keeps your input for retry on failure. Use **Check status** for an unresolved operation. Your next edit also applies any previously pending changes unless you discard them first.

The browser calls the Admin API with same-origin Cookie/CSRF authentication. The WebUI backend communicates with Core through the SDK and uses managed SQLite for statistics, user directories, store caches, and read-version state. Full backend verification needs both static assets and the Go process installed; see [development](development.md).
