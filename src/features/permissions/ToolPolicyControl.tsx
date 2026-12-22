import type { JSX } from 'react';
import { RotateCcw } from 'lucide-react';
import type { EffectiveToolPolicy, ToolPolicyValue } from '../../api/policies';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';

const EFFECTIVE_POLICY_OPTIONS: readonly EffectiveToolPolicy[] = ['allow', 'confirm', 'deny'];

export interface ToolPolicyControlProps {
  /** 当前显式覆盖策略；'inherit' 表示未覆盖，沿用默认或全局策略。 */
  override: ToolPolicyValue;
  /** 当前实际生效策略；无法确定或未声明时为 null。 */
  effective: EffectiveToolPolicy | null;
  /** 控件所属层级：全局权限页/默认配置为 global，自定义 Profile 为 profile。 */
  scope: 'global' | 'profile';
  /** 控件组的无障碍名称。 */
  ariaLabel: string;
  /** 是否只读禁用。 */
  disabled?: boolean;
  /** 正在提交时的软禁用状态（保留焦点可达性）。 */
  busy?: boolean;
  /** 选择新策略或重置覆盖时触发。 */
  onChange: (policy: ToolPolicyValue, trigger: HTMLButtonElement) => void;
}

function segmentClass(policy: EffectiveToolPolicy, active: boolean): string {
  if (!active) {
    return 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)]/80 hover:text-[var(--color-ink)]';
  }
  if (policy === 'allow') {
    return 'bg-[color-mix(in_srgb,var(--color-success)_18%,var(--color-surface))] text-[var(--color-success)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--color-success)_32%,transparent)] shadow-xs';
  }
  if (policy === 'confirm') {
    return 'bg-[color-mix(in_srgb,var(--color-warning)_18%,var(--color-surface))] text-[var(--color-warning-ink)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--color-warning)_34%,transparent)] shadow-xs';
  }
  return 'bg-[color-mix(in_srgb,var(--color-danger)_18%,var(--color-surface))] text-[var(--color-danger)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--color-danger)_32%,transparent)] shadow-xs';
}

/**
 * ToolPolicyControl 渲染工具策略的 3 段实际生效选择器、状态徽标与独立恢复按钮。
 *
 * 激活态始终绑定实际生效策略 effective，而非 override；仅在存在显式覆盖时提供恢复默认/继承全局操作。
 */
export function ToolPolicyControl({
  override,
  effective,
  scope,
  ariaLabel,
  disabled = false,
  busy = false,
  onChange,
}: ToolPolicyControlProps): JSX.Element {
  const ui = useUI();
  const overridden = override !== 'inherit';
  const resetLabel = scope === 'global' ? ui.toolActionResetDefault : ui.toolActionInheritGlobal;
  const statusLabel = overridden
    ? ui.toolStatusOverridden
    : effective === null
      ? ui.toolStatusUndeclared
      : scope === 'global'
        ? ui.toolStatusDefault
        : ui.toolStatusInherited;

  const optionLabels: Record<EffectiveToolPolicy, string> = {
    allow: ui.policyAllow,
    confirm: ui.policyConfirm,
    deny: ui.policyDeny,
  };

  return (
    <div className="inline-flex shrink-0 flex-wrap items-center justify-end gap-2 self-end sm:self-center">
      <div className="inline-flex items-center gap-1.5">
        <span
          className={cn(
            'inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap',
            overridden
              ? 'border border-[color-mix(in_srgb,var(--color-accent)_32%,transparent)] bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]'
              : effective === null
                ? 'border border-dashed border-[var(--color-line)] bg-[var(--color-surface-2)]/70 text-[var(--color-ink-muted)]'
                : 'border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 text-[var(--color-ink-muted)]',
          )}
        >
          {statusLabel}
        </span>

        {overridden && (
          <button
            type="button"
            disabled={disabled}
            aria-disabled={busy || undefined}
            aria-label={resetLabel}
            title={resetLabel}
            onClick={event => {
              if (busy) return;
              onChange('inherit', event.currentTarget);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_55%,var(--color-line))] hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent-strong)] disabled:opacity-45 aria-disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className="inline-flex shrink-0 items-center rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)] p-0.5"
        role="group"
        aria-label={ariaLabel}
      >
        {EFFECTIVE_POLICY_OPTIONS.map(policy => {
          const active = effective === policy;
          return (
            <button
              key={policy}
              type="button"
              aria-pressed={active}
              aria-disabled={busy || undefined}
              disabled={disabled}
              onClick={event => {
                if (busy || override === policy) return;
                onChange(policy, event.currentTarget);
              }}
              className={cn(
                'inline-flex h-7 items-center justify-center rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-all disabled:opacity-50 aria-disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed',
                segmentClass(policy, active),
              )}
            >
              {optionLabels[policy]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
