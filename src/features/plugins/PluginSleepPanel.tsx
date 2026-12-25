import { useId, useState, type JSX } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, LockKeyhole } from 'lucide-react';
import type { PluginRuntime, SleepPolicy } from '../../api/packages';
import { DurationInput } from '../../components/DurationInput';
import { useUI } from '../../i18n/UI';
import { formatDuration, isPositiveDuration } from '../../lib/duration';
import { Link } from '../../shell/router';
import { useUISettings } from '../../shell/settings';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/EmptyState';
import { Select } from '../../ui/Select';
import { toast } from '../../ui/toast';
import { reasonText, warningText } from './sleepText';

/** PluginSleepPanel 编辑休眠覆盖，分别展示已读取策略、运行记录与保存错误。 */
export function PluginSleepPanel({
  policy,
  runtime,
  policyError,
  runtimeError,
  writeError,
  loading,
  busy,
  onSubmit,
  onRetry,
}: {
  policy: SleepPolicy | null;
  runtime: PluginRuntime | null;
  policyError: string | null;
  runtimeError: string | null;
  writeError: string | null;
  loading: boolean;
  busy: boolean;
  onSubmit: (policy: string | null) => Promise<boolean>;
  onRetry?: () => void;
}): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const fieldID = useId();
  const [draft, setDraft] = useState<string | null | undefined>(undefined);
  const value = draft === undefined ? (policy?.policy ?? null) : draft;
  const mode = value === null ? 'auto' : value === 'never' ? 'never' : 'duration';
  const locked =
    policy !== null &&
    (!policy.sleep_capable || policy.reason === 'manifest_requires_resident' || policy.reason === 'in_process');
  const policyText = (next: string | null): string =>
    next === null ? ui.sleepFollowGlobal : next === 'never' ? ui.sleepNever : formatDuration(next, locale);

  return (
    <div className="space-y-4">
      {writeError && (
        <pre className="alona-form-error mb-0 whitespace-pre-wrap break-words" role="alert">
          {writeError}
        </pre>
      )}
      {policyError && (
        <div className="alona-form-error mb-0 flex items-start justify-between gap-3" role="alert">
          <div className="min-w-0 space-y-1">
            <strong>{ui.sleepPolicy}</strong>
            <pre className="m-0 whitespace-pre-wrap break-words font-mono text-xs">{policyError}</pre>
          </div>
          {onRetry && (
            <Button size="sm" variant="secondary" loading={loading} onClick={onRetry}>
              {ui.retry}
            </Button>
          )}
        </div>
      )}
      {loading && !policy && !policyError && !runtime && !runtimeError && <Skeleton height={110} />}

      {policy && (
        <form
          className="space-y-4"
          onSubmit={async event => {
            event.preventDefault();
            if (await onSubmit(value)) {
              setDraft(undefined);
              toast.success(ui.saveSuccess);
            }
          }}
        >
          <fieldset disabled={busy || loading || policyError !== null} className="m-0 space-y-4 border-0 p-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
              <div className="min-w-0 flex-1 space-y-1">
                <label htmlFor={fieldID} className="block text-sm font-medium text-[var(--color-ink)]">
                  {ui.sleepPolicy}
                </label>
                <p id={`${fieldID}-reason`} className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
                  {policy.reason ? reasonText(policy.reason, ui) : ui.sleepPolicyDesc}
                </p>
                {policy.reason === 'always_on' && (
                  <Link
                    to="/settings"
                    className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-[var(--color-accent)] transition-colors hover:text-[var(--color-accent-strong)]"
                  >
                    <span>{ui.sleepSettings}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </Link>
                )}
              </div>

              <div className="flex flex-col items-stretch gap-2 sm:items-end">
                <div className="flex items-center gap-2">
                  {locked && <LockKeyhole size={14} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />}
                  <Select
                    id={fieldID}
                    variant="filled"
                    aria-label={ui.sleepPolicy}
                    value={mode}
                    className="w-full min-w-[180px] sm:w-[210px]"
                    options={[
                      { value: 'auto', label: ui.sleepFollowGlobal },
                      { value: 'never', label: ui.sleepNever },
                      { value: 'duration', label: ui.sleepDuration, disabled: locked },
                    ]}
                    onValueChange={nextMode => {
                      setDraft(
                        nextMode === 'auto'
                          ? null
                          : nextMode === 'never'
                            ? 'never'
                            : policy.policy !== null && policy.policy !== 'never'
                              ? policy.policy
                              : policy.effective_policy !== 'never'
                                ? policy.effective_policy
                                : '',
                      );
                    }}
                  />
                </div>

                {mode === 'duration' && (
                  <div className="sm:w-[210px]">
                    <DurationInput aria-label={ui.sleepDuration} disabled={locked} value={value ?? ''} onChange={setDraft} />
                  </div>
                )}
              </div>
            </div>

            {draft !== undefined && (
              <div className="flex items-center justify-end gap-2 border-t border-[var(--color-line)]/70 pt-3">
                <Button size="sm" variant="secondary" onClick={() => setDraft(undefined)}>
                  {ui.discard}
                </Button>
                <Button type="submit" size="sm" variant="primary" loading={busy} disabled={mode === 'duration' && !isPositiveDuration(value ?? '')}>
                  {ui.save}
                </Button>
              </div>
            )}
          </fieldset>

          {/* 策略与运行状态摘要卡片网格 */}
          <dl className="m-0 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {draft !== undefined && (
              <div className="rounded-xl border border-[var(--color-line)]/70 bg-[var(--color-surface-2)]/55 px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-[var(--color-ink-muted)]">{ui.sleepSavedPolicy}</dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--color-ink)]">
                  {policyText(policy.policy)}
                </dd>
              </div>
            )}
            <div className="rounded-xl border border-[var(--color-line)]/70 bg-[var(--color-surface-2)]/55 px-3.5 py-2.5">
              <dt className="text-[11px] font-medium text-[var(--color-ink-muted)]">{ui.sleepEffectivePolicy}</dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--color-ink)]">
                {policyText(policy.effective_policy)}
              </dd>
            </div>
            {runtime && (
              <div className="rounded-xl border border-[var(--color-line)]/70 bg-[var(--color-surface-2)]/55 px-3.5 py-2.5">
                <dt className="text-[11px] font-medium text-[var(--color-ink-muted)]">{ui.runtimeStatus}</dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--color-ink)]">
                  {ui[`runtime${runtime.state}`]}
                </dd>
              </div>
            )}
          </dl>

          {policy.eligible && (
            <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--color-success)_12%,transparent)] px-3 py-1 text-xs font-medium text-[var(--color-success)]">
              <CheckCircle2 size={13} aria-hidden="true" />
              <span>{ui.sleepEligible}</span>
            </p>
          )}

          {policy.warnings && policy.warnings.length > 0 && (
            <ul className="m-0 space-y-1.5 rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,transparent)] px-3.5 py-2.5 text-xs text-[var(--color-warning-ink)]">
              {policy.warnings.map((warning, index) => (
                <li key={index} className="flex items-start gap-2">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{warningText(warning, ui)}</span>
                </li>
              ))}
            </ul>
          )}
        </form>
      )}

      {runtimeError && (
        <div className="alona-form-error mb-0 flex items-start justify-between gap-3" role="alert">
          <div className="min-w-0 space-y-1">
            <strong>{ui.runtimeStatus}</strong>
            <pre className="m-0 whitespace-pre-wrap break-words font-mono text-xs">{runtimeError}</pre>
          </div>
          {onRetry && !policyError && (
            <Button size="sm" variant="secondary" loading={loading} onClick={onRetry}>
              {ui.retry}
            </Button>
          )}
        </div>
      )}

      {!policy && runtime && (
        <dl className="m-0 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--color-line)]/70 bg-[var(--color-surface-2)]/55 px-3.5 py-2.5">
            <dt className="text-[11px] font-medium text-[var(--color-ink-muted)]">{ui.runtimeStatus}</dt>
            <dd className="m-0 mt-1 text-sm font-semibold text-[var(--color-ink)]">
              {ui[`runtime${runtime.state}`]}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
