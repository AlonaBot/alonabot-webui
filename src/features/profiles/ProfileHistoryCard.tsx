import { useRef, useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive } from 'lucide-react';
import { getProfileHistory, putProfileHistory, type ProfileHistory } from '../../api/profiles';
import { useDraft } from '../../components/UnsavedChanges';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/EmptyState';
import { NumberInput } from '../../ui/NumberInput';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/toast';

const MAX_UINT32 = 0xffffffff;

/** 归档策略的编辑；数字保留输入原文，未填完时也不改写用户的输入。 */
interface HistoryEdits {
  readonly enabled?: boolean;
  readonly days?: string;
  readonly per_session?: string;
}

/** ProfileHistoryCard 编辑当前配置文件的归档策略，由所在页面的保存栏提交。 */
export function ProfileHistoryCard({ profileID }: { profileID: string }): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const queryKey = ['profile-history', profileID];
  const history = useQuery({ queryKey, queryFn: () => getProfileHistory(profileID) });
  const limits = useRef<HTMLDivElement>(null);
  const [edits, setEdits] = useState<HistoryEdits>({});
  const [failure, setFailure] = useState<string>();
  const [saving, setSaving] = useState(false);

  const stored = history.data;
  const enabled = edits.enabled ?? stored?.enabled ?? false;
  const dirty = stored !== undefined && (enabled !== stored.enabled ||
    (enabled && (['days', 'per_session'] as const).some(field => edits[field] !== undefined && edits[field] !== String(stored[field]))));

  const reset = (): void => {
    setEdits({});
    setFailure(undefined);
  };
  useDraft(dirty, {
    async save() {
      if (!stored) return false;
      const invalid = limits.current?.querySelector<HTMLInputElement>('input:invalid');
      if (invalid) {
        invalid.reportValidity();
        return false;
      }
      // 关闭归档时上限输入框已隐藏，沿用已保存的值。
      const next: ProfileHistory = {
        ...stored,
        enabled,
        ...(enabled && edits.days !== undefined && { days: Number(edits.days) }),
        ...(enabled && edits.per_session !== undefined && { per_session: Number(edits.per_session) }),
      };
      setSaving(true);
      setFailure(undefined);
      try {
        await putProfileHistory(profileID, next);
        await client.cancelQueries({ queryKey });
        client.setQueryData(queryKey, next);
        reset();
        toast.success(ui.saveSuccess);
        return true;
      } catch (error) {
        setFailure(error instanceof Error ? error.message : String(error));
        return false;
      } finally {
        setSaving(false);
      }
    },
    discard: reset,
  });

  return (
    <SpotlightCard className="space-y-3 p-5">
      <div className="flex items-center gap-3">
        <Archive size={18} aria-hidden="true" />
        <h3 className="flex-1 font-semibold">{ui.archiveTitle}</h3>
        {stored && <Switch aria-label={ui.archiveTitle} checked={enabled} disabled={saving}
          onCheckedChange={next => setEdits(current => ({ ...current, enabled: next }))} />}
      </div>
      <p className="text-sm">{ui.archiveTrust}</p>
      <p className="text-xs text-[var(--color-ink-muted)]">{ui.archiveContext}</p>
      {history.isPending && <Skeleton height={48} />}
      {stored && enabled && (
        <>
          <div ref={limits} className="grid gap-4 sm:grid-cols-2 sm:items-end">
            {(['days', 'per_session'] as const).map(field => (
              <label key={field} className="grid gap-2 text-sm">
                {field === 'days' ? ui.archiveDays : ui.archiveLimit}
                <NumberInput required min={field === 'days' ? 1 : 0} max={MAX_UINT32}
                  disabled={saving}
                  value={edits[field] ?? String(stored[field])} inputClassName="invalid:border-[var(--color-danger)]"
                  onChange={event => {
                    const input = event.currentTarget.value;
                    setEdits(current => ({ ...current, [field]: input }));
                  }} />
              </label>
            ))}
          </div>
          <p className="text-xs text-[var(--color-ink-muted)]">{ui.archiveRetention}</p>
        </>
      )}
      {(failure || history.error) && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm text-[var(--color-danger)]">
          {failure ?? history.error?.message}
          {!failure && <Button onClick={() => void history.refetch()}>{ui.retry}</Button>}
        </div>
      )}
    </SpotlightCard>
  );
}
