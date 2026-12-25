import { useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getExecutionSettings, updateExecutionSettings, type ExecutionSettings, type ExecutionSettingsPatch } from '../../api/logs';
import { useCurrentDraftScope, useDraft } from '../../components/UnsavedChanges';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/EmptyState';
import { NumberInput } from '../../ui/NumberInput';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/toast';
import { captures, periods } from './sections';
import { Row, scrollToSetting } from './Row';

const queryKey = ['execution-settings'];
const metadataOnly = { capture_context: false, capture_response: false, capture_tools: false };

/** ExecutionSettingsSection 是执行记录设置卡片：采集开关即时保存，保留天数统一提交。 */
export function ExecutionSettingsSection(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const drafts = useCurrentDraftScope();
  const { data, error, refetch } = useQuery({ queryKey, queryFn: getExecutionSettings });
  // 逐项记录保存状态，切换一项时其他控件保持原样。
  const [saving, setSaving] = useState<readonly string[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});

  async function save(patch: ExecutionSettingsPatch, retention = false): Promise<boolean> {
    const keys = Object.keys(patch) as (keyof ExecutionSettings)[];
    if (keys.some(key => saving.includes(key))) return false;
    setSaving(current => [...current, ...keys]);
    try {
      const saved = await updateExecutionSettings(patch);
      await client.cancelQueries({ queryKey });
      // 只合并本次提交的字段，先后返回的响应不会互相覆盖。
      const applied = Object.fromEntries(keys.map(key => [key, saved[key]]));
      client.setQueryData<ExecutionSettings>(queryKey, current => current && { ...current, ...applied });
      if (retention) {
        setDraft({});
        toast.success(ui.saveSuccess);
      }
      return true;
    } catch (cause) {
      toast.error(cause);
      return false;
    } finally {
      setSaving(current => current.filter(key => !keys.includes(key as keyof ExecutionSettings)));
    }
  }

  const changes: Partial<Record<(typeof periods)[number][0], number>> = {};
  for (const [key] of periods) {
    if (draft[key] === undefined) continue;
    const days = Number(draft[key]);
    if (days !== data?.[key]) changes[key] = days;
  }
  const values = Object.values(changes);
  const savingRetention = periods.some(([key]) => saving.includes(key));
  const invalid = values.some(days => !Number.isSafeInteger(days) || days < 1);
  const retentionDirty = values.length > 0;

  useDraft(retentionDirty, {
    save: async () => {
      if (invalid || savingRetention || !values.length) return false;
      return save(changes, true);
    },
    discard: () => setDraft({}),
  });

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
                  <span id="executionCaptureGroup" ref={scrollToSetting} className="scroll-mt-20">{ui.executionCaptureGroup}</span>
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.executionCaptureHint}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={captures.every(([key]) => !data[key])}
                onClick={() => void save(metadataOnly)}
              >
                <span id="executionOnly" ref={scrollToSetting} className="scroll-mt-20">{ui.executionOnly}</span>
              </Button>
            </div>
            <div>
              {captures.map(([key, label, description]) => (
                <Row key={key} setting={label} htmlFor={key} description={ui[description]}>
                  <Switch
                    id={key}
                    checked={data[key]}
                    pending={saving.includes(key)}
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
              drafts.save();
            }}
          >
            <h3 id="execution-retention" className="text-xs font-semibold text-[var(--color-ink-muted)]">
              <span id="executionRetentionGroup" ref={scrollToSetting} className="scroll-mt-20">{ui.executionRetentionGroup}</span>
            </h3>
            <p className="mt-0.5 mb-3 text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.executionRetentionHint}</p>
            <div>
              {periods.map(([key, label, description]) => (
                <Row key={key} setting={label} htmlFor={key} description={description && ui[description]}>
                  <NumberInput
                    id={key}
                    required
                    min={1}
                    step={1}
                    className="w-24"
                    aria-describedby={`${key}-unit`}
                    disabled={savingRetention}
                    value={draft[key] ?? data[key]}
                    onChange={event => setDraft({ ...draft, [key]: event.target.value })}
                  />
                  <span id={`${key}-unit`} className="text-sm text-[var(--color-ink-muted)]">
                    {ui.daysUnit}
                  </span>
                </Row>
              ))}
            </div>
            {invalid && (
              <p role="alert" className="mt-3 text-right text-xs text-[var(--color-danger)]">
                {ui.executionInvalidDays}
              </p>
            )}
          </form>
        </div>
      )}
    </SpotlightCard>
  );
}
