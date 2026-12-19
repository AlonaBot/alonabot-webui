import { useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getExecutionSettings, updateExecutionSettings, type ExecutionSettingsPatch } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/EmptyState';
import { Input } from '../../ui/Input';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/toast';

const queryKey = ['execution-settings'];
const metadataOnly = { capture_context: false, capture_response: false, capture_tools: false };

export function ExecutionSettingsSection(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const { data, error, refetch } = useQuery({ queryKey, queryFn: getExecutionSettings });
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const captures = [
    ['capture_context', ui.executionContext, ui.executionContextHint],
    ['capture_response', ui.executionResponse, ui.executionResponseHint],
    ['capture_tools', ui.executionTools, ui.executionToolsHint],
  ] as const;
  const periods = [
    ['execution_max_age_days', ui.executionDays],
    ['body_max_age_days', ui.executionBodyDays],
    ['preview_max_age_days', ui.executionPreviewDays],
  ] as const;

  async function save(patch: ExecutionSettingsPatch, retention = false): Promise<void> {
    setPending(true);
    try {
      const saved = await updateExecutionSettings(patch);
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, saved);
      if (retention) setDraft({});
      toast.success(retention ? ui.executionSaved : ui.saveSuccess);
    } catch (cause) {
      toast.error(cause);
    } finally {
      setPending(false);
    }
  }

  const changes: Partial<Record<(typeof periods)[number][0], number>> = {};
  for (const [key] of periods) {
    if (draft[key] === undefined) continue;
    const days = Number(draft[key]);
    if (days !== data?.[key]) changes[key] = days;
  }
  const values = Object.values(changes);
  const invalid = values.some(days => !Number.isSafeInteger(days) || days < 1);

  return (
    <section
      className="space-y-3 border-t border-[var(--color-line)] py-4 text-xs leading-relaxed text-[var(--color-ink-muted)]"
      aria-label={ui.executionSettings}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--color-ink)]">{ui.executionSettings}</h3>
        {data && (
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || captures.every(([key]) => !data[key])}
            onClick={() => void save(metadataOnly)}
          >
            {ui.executionOnly}
          </Button>
        )}
      </div>
      {error && (
        <div role="alert" className="text-[var(--color-danger)]">
          {error.message}{' '}
          <Button size="sm" variant="ghost" onClick={() => void refetch()}>
            {ui.retry}
          </Button>
        </div>
      )}
      {!data && !error && <Skeleton height={120} />}
      {data && (
        <>
          <p>{ui.executionCaptureHint}</p>
          {captures.map(([key, label, description]) => (
            <div key={key} className="flex items-center justify-between gap-4">
              <div>
                <label htmlFor={key} className="block text-sm font-medium text-[var(--color-ink)]">
                  {label}
                </label>
                {description}
              </div>
              <Switch
                id={key}
                checked={data[key]}
                pending={pending}
                onCheckedChange={checked => void save({ [key]: checked })}
              />
            </div>
          ))}
          <form
            className="space-y-2 border-t border-[var(--color-line)] pt-3"
            onSubmit={event => {
              event.preventDefault();
              if (!invalid && !pending && values.length) void save(changes, true);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              {periods.map(([key, label]) => (
                <label key={key} className="space-y-1 text-[var(--color-ink)]">
                  <span>{label}</span>
                  <Input
                    type="number"
                    required
                    min={1}
                    step={1}
                    disabled={pending}
                    value={draft[key] ?? data[key]}
                    onChange={event => setDraft({ ...draft, [key]: event.target.value })}
                  />
                </label>
              ))}
            </div>
            {invalid && (
              <p role="alert" className="text-[var(--color-danger)]">
                {ui.executionInvalidDays}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>{ui.executionRetentionHint}</p>
              <Button type="submit" size="sm" disabled={pending || invalid || !values.length}>
                {ui.save}
              </Button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
