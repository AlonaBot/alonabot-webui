import { useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getExecutionSettings, updateExecutionSettings, type ExecutionSettingsPatch } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/EmptyState';
import { NumberInput } from '../../ui/NumberInput';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/toast';
import { Row } from './Row';

const queryKey = ['execution-settings'];
const metadataOnly = { capture_context: false, capture_response: false, capture_tools: false };

/** ExecutionSettingsSection 是执行记录设置卡片：采集开关即时保存，保留天数统一提交。 */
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
    ['execution_max_age_days', ui.executionDays, ui.executionUsageHint],
    ['body_max_age_days', ui.executionBodyDays, undefined],
    ['preview_max_age_days', ui.executionPreviewDays, undefined],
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
    <SpotlightCard id="execution" className="scroll-mt-20 p-5 sm:p-6">
      <h2 className="mb-4 text-base font-bold tracking-tight text-[var(--color-ink)]">{ui.executionSettings}</h2>
      {error && (
        <div role="alert" className="text-xs text-[var(--color-danger)]">
          {error.message}{' '}
          <Button size="sm" variant="ghost" onClick={() => void refetch()}>
            {ui.retry}
          </Button>
        </div>
      )}
      {!data && !error && <Skeleton height={240} />}
      {data && (
        <div className="space-y-5">
          <section aria-labelledby="execution-capture">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 id="execution-capture" className="text-xs font-semibold text-[var(--color-ink-muted)]">
                  {ui.executionCaptureGroup}
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.executionCaptureHint}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={pending || captures.every(([key]) => !data[key])}
                onClick={() => void save(metadataOnly)}
              >
                {ui.executionOnly}
              </Button>
            </div>
            <div>
              {captures.map(([key, label, description]) => (
                <Row key={key} title={<label htmlFor={key}>{label}</label>} description={description}>
                  <Switch
                    id={key}
                    checked={data[key]}
                    pending={pending}
                    onCheckedChange={checked => void save({ [key]: checked })}
                  />
                </Row>
              ))}
            </div>
          </section>

          <form
            aria-labelledby="execution-retention"
            className="border-t border-[var(--color-line)] pt-5"
            onSubmit={event => {
              event.preventDefault();
              if (!invalid && !pending && values.length) void save(changes, true);
            }}
          >
            <h3 id="execution-retention" className="text-xs font-semibold text-[var(--color-ink-muted)]">
              {ui.executionRetentionGroup}
            </h3>
            <p className="mt-0.5 mb-3 text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.executionRetentionHint}</p>
            <div>
              {periods.map(([key, label, description]) => (
                <Row key={key} title={<label htmlFor={key}>{label}</label>} description={description}>
                  <NumberInput
                    id={key}
                    required
                    min={1}
                    step={1}
                    className="w-24"
                    aria-describedby={`${key}-unit`}
                    disabled={pending}
                    value={draft[key] ?? data[key]}
                    onChange={event => setDraft({ ...draft, [key]: event.target.value })}
                  />
                  <span id={`${key}-unit`} className="text-sm text-[var(--color-ink-muted)]">
                    {ui.daysUnit}
                  </span>
                </Row>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
              {invalid && (
                <p role="alert" className="text-xs text-[var(--color-danger)]">
                  {ui.executionInvalidDays}
                </p>
              )}
              <Button type="submit" size="sm" variant="primary" disabled={pending || invalid || !values.length}>
                {ui.save}
              </Button>
            </div>
          </form>
        </div>
      )}
    </SpotlightCard>
  );
}
