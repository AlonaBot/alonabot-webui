import type { JSX } from 'react';
import { Edit2 } from 'lucide-react';
import type { CommandPermission } from '@/api/policies';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { CodeText } from '@/ui/CodeText';
import { Dialog as SharedDialog } from '@/ui/Dialog';
import { Select } from '@/ui/Select';
import { permissionPreset, permissionText } from './permissionState';

export interface PermissionSelectProps {
  /** command 模式支持「所有人」显式覆盖；tool 模式为 AND 收紧，不提供放宽到「所有人」的误导项。 */
  readonly mode: 'command' | 'tool';
  /** 当前显式覆盖的权限列表；null 表示继承/默认。 */
  readonly permissions: string[] | null;
  /** 仅 command 模式用于展示继承链结果。 */
  readonly inheritedPermissions?: string[] | null;
  /** 仅 tool 模式用于展示组件自身声明的用户权限（若非所有人）。 */
  readonly declaredPermission?: CommandPermission;
  readonly ariaLabel: string;
  readonly title?: string;
  readonly disabled?: boolean;
  readonly onChange: (permissions: string[] | null) => void;
  readonly onCustom: (permissions: string[] | null) => void;
}

/**
 * PermissionSelect 复用命令与工具的用户权限选择框与自定义权限编辑触发按钮。
 */
export function PermissionSelect({
  mode,
  permissions,
  inheritedPermissions = null,
  declaredPermission,
  ariaLabel,
  title,
  disabled = false,
  onChange,
  onCustom,
}: PermissionSelectProps): JSX.Element {
  const ui = useUI();
  const normalized = mode === 'tool' && permissions !== null && permissions.length === 0 ? null : permissions;
  const preset = permissionPreset(normalized);
  const effective = normalized ?? inheritedPermissions;

  const labels: Record<string, string> = {
    inherit: mode === 'tool' ? ui.toolPermissionDefault : ui.commandInherit,
    everyone: ui.permEveryone,
    user: ui.permUser,
    chat_admin: ui.permGroupAdmin,
    admin: ui.permAdminOnly,
    custom: `${ui.customPermissions}: ${effective?.join(` ${ui.permissionOr} `)}`,
  };

  let inheritOptionLabel = labels.inherit;
  if (mode === 'command') {
    if (preset === 'inherit' && effective !== null) {
      inheritOptionLabel = ui.commandInheritValue.replace('{value}', labels[permissionPreset(effective)]);
    }
  } else if (declaredPermission && !('anyone' in declaredPermission)) {
    inheritOptionLabel = ui.toolPermissionDefaultValue.replace('{value}', permissionText(declaredPermission, ui));
  }

  const options =
    mode === 'command'
      ? [
          { value: 'inherit', label: inheritOptionLabel },
          { value: 'everyone', label: ui.permEveryone },
          { value: 'user', label: ui.permUser },
          { value: 'chat_admin', label: ui.permGroupAdmin },
          { value: 'admin', label: ui.permAdminOnly },
          {
            value: 'custom',
            label:
              preset === 'custom'
                ? `${ui.customPermissions}: ${normalized?.join(` ${ui.permissionOr} `)}`
                : ui.customPermissions,
          },
        ]
      : [
          { value: 'inherit', label: inheritOptionLabel },
          { value: 'user', label: ui.permUser },
          { value: 'chat_admin', label: ui.permGroupAdmin },
          { value: 'admin', label: ui.permAdminOnly },
          {
            value: 'custom',
            label:
              preset === 'custom'
                ? `${ui.customPermissions}: ${normalized?.join(` ${ui.permissionOr} `)}`
                : ui.customPermissions,
          },
        ];

  return (
    <div className="inline-flex items-center gap-1" title={preset === 'inherit' ? title : undefined}>
      <Select
        size="sm"
        variant="filled"
        aria-label={ariaLabel}
        disabled={disabled}
        value={preset}
        className={cn(
          'min-w-[126px] max-w-[192px]',
          preset === 'inherit' ? 'text-[var(--color-ink-muted)]' : 'font-medium text-[var(--color-accent-strong)]',
        )}
        options={options}
        onValueChange={value => {
          if (value === 'custom') onCustom(normalized);
          else if (value === 'inherit') onChange(null);
          else if (value === 'everyone') onChange([]);
          else onChange([value]);
        }}
      />
      {preset === 'custom' && (
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          aria-label={ariaLabel}
          disabled={disabled}
          onClick={() => onCustom(normalized)}
        >
          <Edit2 size={14} />
        </Button>
      )}
    </div>
  );
}

const EXAMPLE_TOKENS = [
  'admin, onebot11.group_owner',
  'admin, telegram.chat_owner',
  'admin, onebot11.private_friend',
] as const;

export interface CustomPermissionsDialogProps {
  readonly open: boolean;
  readonly mode: 'command' | 'tool';
  readonly value: string;
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly error: string | null;
  readonly formId?: string;
  readonly onChange: (value: string) => void;
  readonly onClose: () => void;
  readonly onSubmit: (permissions: string[] | null) => Promise<void> | void;
}

/**
 * CustomPermissionsDialog 为命令和工具提供统一的自定义权限编辑弹窗与常见平台权限示例。
 */
export function CustomPermissionsDialog({
  open,
  mode,
  value,
  busy,
  disabled = false,
  error,
  formId = 'custom-permissions-form',
  onChange,
  onClose,
  onSubmit,
}: CustomPermissionsDialogProps): JSX.Element {
  const ui = useUI();

  return (
    <SharedDialog
      open={open}
      onOpenChange={next => {
        if (!next && !busy) onClose();
      }}
      size="sm"
      title={ui.customPermissions}
      description={mode === 'tool' ? ui.toolPermissionsInputHint : ui.permissionsInputHint}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {ui.cancel}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={busy}
            disabled={disabled || busy}
          >
            {ui.save}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-3"
        onSubmit={event => {
          event.preventDefault();
          const list = value
            .split(',')
            .map(entry => entry.trim())
            .filter(Boolean);
          void onSubmit(mode === 'tool' && list.length === 0 ? null : list);
        }}
      >
        {error && (
          <p className="alona-form-error mb-0" role="alert">
            {error}
          </p>
        )}
        <input
          aria-label={ui.permissions}
          placeholder="admin, onebot11.group_owner"
          value={value}
          onChange={event => onChange(event.target.value)}
          className="h-10 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] px-3.5 font-mono text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-accent-strong)] focus:bg-[var(--color-surface)]"
        />
        <div className="space-y-2 rounded-xl border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/55 p-3 text-xs text-[var(--color-ink-muted)]">
          <div className="font-semibold text-[var(--color-ink)]">{ui.customPermissionsExamplesTitle}</div>
          <ul className="m-0 space-y-1 pl-4 list-disc leading-relaxed">
            <li><CodeText text={ui.customPermissionsExampleBuiltin} /></li>
            <li><CodeText text={ui.customPermissionsExampleOneBot} /></li>
            <li><CodeText text={ui.customPermissionsExampleTelegram} /></li>
          </ul>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {EXAMPLE_TOKENS.map(example => (
              <button
                key={example}
                type="button"
                disabled={busy}
                onClick={() => onChange(example)}
                className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-1 font-mono text-xs text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent-strong)] cursor-pointer"
              >
                {example}
              </button>
            ))}
          </div>
        </div>
      </form>
    </SharedDialog>
  );
}
