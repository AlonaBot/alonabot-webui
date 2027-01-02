import type { JSX } from 'react';
import { RotateCcw } from 'lucide-react';
import type { CommandOverride, CommandScope } from '@/api/policies';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';
import { Switch } from '@/ui/Switch';
import { PermissionSelect } from './PermissionSelect';
import { commandOverride, permissionParent } from './permissionState';

type Change = Partial<Pick<CommandOverride, 'enabled' | 'permissions'>>;

export function CommandPolicyControls({
  overrides,
  scope,
  enabled,
  path,
  enabledOnly,
  label,
  busy,
  onChange,
  onCustom,
}: {
  overrides: CommandOverride[];
  scope: CommandScope;
  enabled: boolean;
  path?: string[];
  enabledOnly?: boolean;
  label: string;
  busy: boolean;
  onChange: (change: Change) => Promise<boolean>;
  onCustom: (permissions: string[] | null) => void;
}): JSX.Element {
  const ui = useUI();
  const override = commandOverride(overrides, scope, {});
  const parent = permissionParent(overrides, scope, path);

  const inheritTitle =
    parent?.scope.kind === 'group'
      ? ui.inheritGroup
      : parent?.scope.kind === 'plugin'
        ? ui.inheritPlugin
        : ui.inheritDeclaration;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {!enabledOnly && (
        <PermissionSelect
          mode="command"
          permissions={override.permissions}
          inheritedPermissions={parent?.permissions ?? null}
          ariaLabel={`${ui.permissions} ${label}`}
          title={inheritTitle}
          disabled={busy}
          onChange={permissions => onChange({ permissions })}
          onCustom={onCustom}
        />
      )}

      <div className="inline-flex items-center gap-1.5">
        {!enabledOnly && override.enabled !== null && (
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            disabled={busy}
            title={ui.resetEnabled}
            aria-label={`${ui.resetEnabled} ${label}`}
            onClick={() => onChange({ enabled: null })}
          >
            <RotateCcw size={13} />
          </Button>
        )}
        <Switch
          aria-label={`${ui.commandEnabled} ${label}`}
          checked={enabled}
          onCheckedChange={checked => onChange({ enabled: checked })}
          disabled={busy}
        />
      </div>
    </div>
  );
}
