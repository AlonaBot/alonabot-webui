import { useState, type JSX } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Edit2 } from 'lucide-react';
import {
  resetCommandNames,
  setCommandNames,
  setPluginPolicy,
  type CommandPolicy,
  type CommandScope,
  type PluginPolicies,
} from '../../api/policies';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { useUISettings } from '../../shell/settings';
import { Button } from '../../ui/Button';
import { Dialog as SharedDialog } from '../../ui/Dialog';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { CommandNamesDialog, type NamesDraft } from './CommandNamesDialog';
import { CommandPolicyControls } from './CommandPolicyControls';
import {
  commandDescription,
  commandOverride,
  commandTree,
  commandTriggers,
  matchesCommand,
  permissionText,
  scopeEnabled,
  scopeKey,
  type CommandTree,
} from './permissionState';
import { PolicyPluginIcon } from './PolicyPluginIcon';
import type { PolicyWrites } from './usePolicyWrites';

/** CommandPolicyCard 展示并编辑一个组件的命令开关、权限与名称，权限页和组件详情页共用。 */
export function CommandPolicyCard({
  pluginID,
  name,
  policy,
  writes,
  disabled = false,
  collapsed,
  onToggle,
  query = '',
  permission = '',
}: {
  pluginID: string;
  name: string;
  policy: PluginPolicies;
  writes: PolicyWrites;
  disabled?: boolean;
  /** 已折叠的组件 ID 与命令组键。 */
  collapsed: ReadonlySet<string>;
  onToggle: (key: string) => void;
  query?: string;
  permission?: string;
}): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const [names, setNames] = useState<NamesDraft | null>(null);
  const [custom, setCustom] = useState<{ scope: CommandScope; permissions: string } | null>(null);
  const locked = writes.busy || disabled || writes.stale.has(pluginID);

  const controls = (
    scope: CommandScope,
    label: string,
    command?: CommandPolicy,
    enabledOnly = false,
  ): JSX.Element => (
    <CommandPolicyControls
      overrides={policy.overrides}
      scope={scope}
      label={label}
      busy={locked}
      path={command?.declared_names[0]}
      enabledOnly={enabledOnly}
      enabled={command?.enabled ?? scopeEnabled(policy.overrides, scope)}
      onChange={change =>
        void writes.mutate(
          () => setPluginPolicy(pluginID, commandOverride(policy.overrides, scope, change)),
          pluginID,
        )
      }
      onCustom={perms => {
        writes.setDialogError(null);
        setCustom({ scope, permissions: perms?.join(', ') ?? '' });
      }}
    />
  );

  const matches = (command: CommandPolicy): boolean => matchesCommand(command, query, permission, ui);

  const matchLabel = (match: CommandPolicy['match']): string | null => {
    switch (match) {
      case 'regex':
        return ui.commandMatchRegex;
      case 'keyword':
        return ui.commandMatchKeyword;
      case 'startswith':
        return ui.commandMatchStartsWith;
      case 'endswith':
        return ui.commandMatchEndsWith;
      case 'fullmatch':
        return ui.commandMatchFullMatch;
      case 'raw':
        return ui.commandMatchRaw;
      default:
        return null;
    }
  };

  const renderCommand = (command: CommandPolicy): JSX.Element | null => {
    if (!matches(command)) return null;
    const paths = command.effective_names.map(path => path.join(' '));
    const triggers = commandTriggers(command);
    const display = triggers[0] ?? command.route_id;
    const kindBadge = matchLabel(command.match);
    const showRouteID = kindBadge !== null && display !== command.route_id;
    const description = commandDescription(command, locale, policy.default_locale);
    const declared = permissionText(command.declared_permission, ui);
    const effective = permissionText(command.effective_permission, ui);
    const shadows = policy.shadows.filter(
      shadow =>
        (shadow.winner.plugin_id === pluginID && shadow.winner.route_id === command.route_id) ||
        shadow.shadowed.some(entry => entry.plugin_id === pluginID && entry.route_id === command.route_id),
    );

    return (
      <div
        key={command.route_id}
        className="flex flex-col gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-[var(--color-surface-2)]/55 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {kindBadge && (
              <span className="rounded-md bg-[var(--color-accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-accent-strong)]">
                {kindBadge}
              </span>
            )}
            <code className="break-all whitespace-pre-wrap font-mono text-sm font-semibold text-[var(--color-ink)]">
              {display}
            </code>
            {command.ignore_case && (
              <span className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[11px] text-[var(--color-ink-muted)]">
                {ui.commandIgnoreCase}
              </span>
            )}
            {triggers.slice(1).map((trigger, index) => (
              <span
                key={index}
                className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-[11px] break-all whitespace-pre-wrap text-[var(--color-ink-muted)]"
              >
                {trigger}
              </span>
            ))}
            {showRouteID && (
              <span className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--color-ink-muted)]">
                {command.route_id}
              </span>
            )}
            {command.has_names_override && (
              <span className="rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-accent-strong)]">
                {ui.renamedBadge}
              </span>
            )}
            {command.dynamic_availability && (
              <span
                title={ui.dynamicAvailabilityHint}
                className="rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-accent-strong)]"
              >
                {ui.dynamicAvailabilityBadge}
              </span>
            )}
            {shadows.map((shadow, index) => (
              <span
                key={index}
                title={`${shadow.path.join(' ')}: ${ui.shadowWinner} ${shadow.winner.plugin_id}/${shadow.winner.route_id}; ${ui.commandShadowed} ${shadow.shadowed.map(entry => `${entry.plugin_id}/${entry.route_id}`).join(', ')}`}
                className="rounded-full bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-ink)]"
              >
                {shadow.winner.plugin_id === pluginID && shadow.winner.route_id === command.route_id
                  ? ui.shadowWinner
                  : ui.commandShadowed}
              </span>
            ))}
            {command.invalid_names.length > 0 && (
              <span className="rounded-full bg-[color-mix(in_srgb,var(--color-danger)_14%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-danger)]">
                {ui.invalidNamesBadge}
              </span>
            )}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">
            {declared !== effective && <><dt>{ui.declaredPermission}</dt><dd className="break-words">{declared}</dd></>}
            <dt>{ui.effectivePermission}</dt><dd className="break-words">{effective}</dd>
          </dl>
          {description && <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{description}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {command.declared_names.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label={`${ui.editNames} ${display}`}
              disabled={locked}
              title={ui.editNames}
              onClick={() => {
                writes.setDialogError(null);
                setNames({ command, names: paths });
              }}
            >
              <Edit2 size={14} />
            </Button>
          )}
          {controls({ kind: 'route', route_id: command.route_id }, command.route_id, command)}
        </div>
      </div>
    );
  };

  const groupMatches = (node: CommandTree): boolean =>
    node.commands.some(matches) || node.children.some(groupMatches);

  const renderGroup = (node: CommandTree, depth = 0): JSX.Element => (
    <div className={cn('space-y-1', depth > 0 && 'ml-3 border-l border-[var(--color-line)]/80 pl-3 sm:ml-4 sm:pl-4')}>
      {node.commands.map(command => renderCommand(command))}
      {node.children
        .filter(child => (!query.trim() && !permission) || groupMatches(child))
        .map(child => {
          const scope: CommandScope = { kind: 'group', group: child.path };
          const key = JSON.stringify([pluginID, scopeKey(scope)]);
          const open = !collapsed.has(key);
          return (
            <div key={key} className="space-y-1 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-surface-2)]/55 px-3 py-2">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => onToggle(key)}
                  className="inline-flex items-center gap-2 text-left text-sm font-semibold text-[var(--color-ink)] cursor-pointer"
                >
                  {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  <code className="font-mono">{child.path.join(' ')}</code>
                </button>
                {controls(scope, child.path.join(' '))}
              </div>
              {open && renderGroup(child, depth + 1)}
            </div>
          );
        })}
    </div>
  );

  const rawCommands = policy.commands.filter(command => command.match === 'raw' && matches(command));
  const commands = policy.commands.filter(command => command.match !== 'raw');
  const open = !collapsed.has(pluginID);
  const conflicts = policy.shadows.length + policy.invalid_names.length;

  return (
    <>
      <SpotlightCard className="overflow-hidden">
        <div className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => onToggle(pluginID)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
          >
            <span className="text-[var(--color-ink-muted)]">
              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
            <PolicyPluginIcon id={pluginID} />
            <span className="truncate text-sm font-semibold text-[var(--color-ink)]">
              {name}
            </span>
            <span className="tabular-nums shrink-0 rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)]">
              {policy.commands.length} {ui.commandsCount}
            </span>
            {conflicts > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-warning-ink)]">
                <AlertTriangle size={11} aria-hidden="true" />
                {conflicts} {ui.conflictWarning}
              </span>
            )}
          </button>
          {controls({ kind: 'plugin' }, pluginID, undefined, !open)}
        </div>

        {writes.stale.has(pluginID) && (
          <p className="px-4 pb-3 text-xs text-[var(--color-warning-ink)]" role="alert">
            {ui.commandReadbackFailed}
          </p>
        )}

        {open && (
          <div className="space-y-2 border-t border-[var(--color-line)]/70 px-3 py-3 sm:px-4">
            {renderGroup(commandTree(commands, policy.overrides))}
            {rawCommands.length > 0 && (
              <details open={Boolean(query.trim() || permission) || undefined}>
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                  {ui.commandMatchRaw} ({rawCommands.length})
                </summary>
                {rawCommands.map(command => renderCommand(command))}
              </details>
            )}
            {policy.commands.length === 0 && (
              <p className="py-4 text-center text-xs text-[var(--color-ink-muted)]">
                {ui.noRegisteredCommands}
              </p>
            )}
            {policy.overrides
              .filter(
                entry =>
                  entry.scope.kind === 'route' &&
                  !policy.commands.some(
                    command => entry.scope.kind === 'route' && command.route_id === entry.scope.route_id,
                  ),
              )
              .map(entry => (
                <div
                  key={scopeKey(entry.scope)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--color-danger)_28%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_6%,transparent)] px-3 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <code className="font-mono text-xs text-[var(--color-ink)]">
                      {entry.scope.kind === 'route' ? entry.scope.route_id : ''}
                    </code>
                    <span className="rounded-full bg-[color-mix(in_srgb,var(--color-danger)_14%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-danger)]">
                      {ui.invalidNameUnregistered}
                    </span>
                  </div>
                  {controls(
                    entry.scope,
                    entry.scope.kind === 'route' ? entry.scope.route_id : '',
                  )}
                </div>
              ))}

            {policy.shadows.length > 0 && (
              <ul className="m-0 space-y-1 rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,transparent)] px-3.5 py-2.5 text-xs text-[var(--color-warning-ink)]">
                {policy.shadows.map((shadow, index) => (
                  <li key={index}>
                    <code className="font-mono font-semibold">{shadow.path.join(' ')}</code> ·{' '}
                    {ui.shadowWinner}:{' '}
                    <code className="font-mono">
                      {shadow.winner.plugin_id}/{shadow.winner.route_id}
                    </code>{' '}
                    · {ui.commandShadowed}:{' '}
                    {shadow.shadowed.map(entry => `${entry.plugin_id}/${entry.route_id}`).join(', ')}
                  </li>
                ))}
              </ul>
            )}

            {policy.invalid_names.length > 0 && (
              <ul className="m-0 space-y-1.5 rounded-xl border border-[color-mix(in_srgb,var(--color-danger)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] px-3.5 py-2.5 text-xs text-[var(--color-danger)]">
                {policy.invalid_names.map((entry, index) => (
                  <li key={index} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <code className="font-mono font-semibold">
                        {entry.route_id}: {entry.name?.join(' ')}
                      </code>{' '}
                      · {entry.reason === 'declared' ? ui.invalidNameDeclared : ui.invalidNameUnregistered}
                    </span>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={locked}
                      onClick={() => void writes.mutate(() => resetCommandNames(pluginID, entry.route_id), pluginID)}
                    >
                      {ui.resetNames}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </SpotlightCard>

      <CommandNamesDialog
        draft={names}
        setDraft={setNames}
        busy={locked}
        error={writes.dialogError}
        onSave={() => {
          if (!names) return;
          const matrix = names.names.map(name => name.trim().split(/\s+/));
          if (!matrix.length || matrix.some(path => path.some(token => !token || token.startsWith('/')))) {
            writes.setDialogError(ui.invalidCommandName);
            return;
          }
          void writes.mutate(() => setCommandNames(pluginID, names.command.route_id, matrix), pluginID).then(
            success => {
              if (success) setNames(null);
            },
          );
        }}
        onReset={() => {
          if (names) {
            void writes.mutate(() => resetCommandNames(pluginID, names.command.route_id), pluginID).then(success => {
              if (success) setNames(null);
            });
          }
        }}
      />

      <SharedDialog
        open={custom !== null}
        onOpenChange={open => {
          if (!open && !writes.busy) setCustom(null);
        }}
        size="sm"
        title={ui.customPermissions}
        description={ui.permissionsInputHint}
        footer={
          <>
            <Button disabled={writes.busy} onClick={() => setCustom(null)}>
              {ui.cancel}
            </Button>
            <Button
              type="submit"
              form="custom-permissions-form"
              variant="primary"
              loading={writes.busy}
              disabled={!custom || locked}
            >
              {ui.save}
            </Button>
          </>
        }
      >
        <form
          id="custom-permissions-form"
          className="space-y-3"
          onSubmit={async event => {
            event.preventDefault();
            if (!custom) return;
            const permissions = custom.permissions
              .split(',')
              .map(value => value.trim())
              .filter(Boolean);
            if (
              await writes.mutate(
                () =>
                  setPluginPolicy(
                    pluginID,
                    commandOverride(policy.overrides, custom.scope, { permissions }),
                  ),
                pluginID,
              )
            ) {
              setCustom(null);
            }
          }}
        >
          {writes.dialogError && (
            <p className="alona-form-error mb-0" role="alert">
              {writes.dialogError}
            </p>
          )}
          <input
            aria-label={ui.permissions}
            placeholder="admin, chat_admin"
            value={custom?.permissions ?? ''}
            onChange={event => custom && setCustom({ ...custom, permissions: event.target.value })}
            className="h-10 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] px-3.5 font-mono text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent-strong)] focus:bg-[var(--color-surface)]"
          />
        </form>
      </SharedDialog>
    </>
  );
}
