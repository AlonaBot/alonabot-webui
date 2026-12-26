import type { JSX } from 'react';
import type { CommandPermission, ToolIdentity, ToolPolicy } from '@/api/policies';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { permissionPreset, permissionText } from './permissionState';
import { toolEffectLabels } from './policyText';

type BadgeSize = 'sm' | 'xs';

const SIZE_CLASS: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-[11px]',
  xs: 'px-1.5 py-0.5 text-[10px]',
};

/** permissionRuleKind 将权限树归一为预设类别，用于筛选与语义配色。 */
export function permissionRuleKind(rule: CommandPermission): 'everyone' | 'user' | 'chat_admin' | 'admin' | 'custom' {
  if ('anyone' in rule) return 'everyone';
  if ('user' in rule) {
    const preset = permissionPreset([rule.user]);
    if (preset === 'user' || preset === 'chat_admin' || preset === 'admin') return preset;
    return 'custom';
  }
  if ('any' in rule && rule.any.children.length === 1) {
    return permissionRuleKind(rule.any.children[0]);
  }
  return 'custom';
}

function permissionToneClass(kind: ReturnType<typeof permissionRuleKind>): string {
  switch (kind) {
    case 'everyone':
      return 'border border-[color-mix(in_srgb,var(--color-success)_26%,transparent)] bg-[var(--color-success-soft)] text-[var(--color-success)]';
    case 'user':
      return 'border border-[color-mix(in_srgb,var(--color-chart-2)_28%,transparent)] bg-[color-mix(in_srgb,var(--color-chart-2)_12%,transparent)] text-[var(--color-chart-2)]';
    case 'chat_admin':
      return 'border border-[color-mix(in_srgb,var(--color-warning)_32%,transparent)] bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]';
    case 'admin':
      return 'border border-[color-mix(in_srgb,var(--color-danger)_28%,transparent)] bg-[var(--color-danger-soft)] text-[var(--color-danger)]';
    default:
      return 'border border-[color-mix(in_srgb,var(--color-critical)_28%,transparent)] bg-[var(--color-critical-soft)] text-[var(--color-critical)]';
  }
}

/**
 * PermissionBadge 直接将生效权限值展示为语义彩色标签（不含「生效权限」等前缀词）。
 * 当声明权限与生效权限不一致时，悬停提示原始声明权限。
 */
export function PermissionBadge({
  permission,
  declared,
  size = 'sm',
}: {
  readonly permission: CommandPermission;
  readonly declared?: CommandPermission;
  readonly size?: BadgeSize;
}): JSX.Element {
  const ui = useUI();
  const effectiveLabel = permissionText(permission, ui);
  const declaredLabel = declared ? permissionText(declared, ui) : effectiveLabel;
  const differs = declared !== undefined && declaredLabel !== effectiveLabel;
  const kind = permissionRuleKind(permission);

  return (
    <span
      title={differs ? `${ui.declaredPrompt}${declaredLabel}` : undefined}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full font-semibold whitespace-nowrap',
        SIZE_CLASS[size],
        permissionToneClass(kind),
      )}
    >
      <span className="truncate">{effectiveLabel}</span>
    </span>
  );
}

function effectToneClass(effect: ToolPolicy['effect']): string {
  switch (effect) {
    case 'read_only':
      return 'border border-[color-mix(in_srgb,var(--color-success)_24%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_10%,transparent)] text-[var(--color-success)]';
    case 'write':
      return 'border border-[color-mix(in_srgb,var(--color-warning)_30%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_12%,transparent)] text-[var(--color-warning-ink)]';
    case 'destructive':
      return 'border border-[color-mix(in_srgb,var(--color-danger)_28%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_12%,transparent)] text-[var(--color-danger)]';
    default:
      return 'border border-[var(--color-line)] bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]';
  }
}

/** ToolEffectBadge 展示工具副作用类别的彩色标签。 */
export function ToolEffectBadge({
  effect,
  size = 'sm',
}: {
  readonly effect: ToolPolicy['effect'];
  readonly size?: BadgeSize;
}): JSX.Element {
  const ui = useUI();
  const effects = toolEffectLabels(ui);
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full font-medium whitespace-nowrap',
        SIZE_CLASS[size],
        effectToneClass(effect),
      )}
    >
      {effects[effect]}
    </span>
  );
}

/** ToolIdentityBadges 将工具身份（平台动作 / 工具 / 托管操作）展示为独立配色的彩色标签。 */
export function ToolIdentityBadges({
  adapterAction,
  identities,
  size = 'sm',
}: {
  readonly adapterAction: boolean;
  readonly identities: readonly ToolIdentity[];
  readonly size?: BadgeSize;
}): JSX.Element | null {
  const ui = useUI();
  if (adapterAction) {
    return (
      <span
        className={cn(
          'inline-flex items-center rounded-md border border-[color-mix(in_srgb,var(--color-accent)_28%,transparent)] bg-[var(--color-accent-soft)] font-medium text-[var(--color-accent-strong)] whitespace-nowrap',
          SIZE_CLASS[size],
        )}
      >
        {ui.profileAdapterActionIdentity}
      </span>
    );
  }
  if (identities.length === 0) return null;

  return (
    <>
      {identities.map(identity => (
        <span
          key={identity}
          className={cn(
            'inline-flex items-center rounded-md border font-medium whitespace-nowrap',
            SIZE_CLASS[size],
            identity === 'tool'
              ? 'border-[color-mix(in_srgb,var(--color-chart-2)_26%,transparent)] bg-[color-mix(in_srgb,var(--color-chart-2)_10%,transparent)] text-[var(--color-chart-2)]'
              : 'border-[color-mix(in_srgb,var(--color-critical)_26%,transparent)] bg-[var(--color-critical-soft)] text-[var(--color-critical)]',
          )}
        >
          {identity === 'tool' ? ui.profileToolIdentity : ui.profileOperationIdentity}
        </span>
      ))}
    </>
  );
}
