import { useEffect, useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive } from 'lucide-react';
import { getProfileHistory, putProfileHistory, type ProfileHistory } from '../../api/profiles';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/EmptyState';
import { Input } from '../../ui/Input';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { Switch } from '../../ui/Switch';
import { ConfigQueue } from '../plugins/configQueue';

const MAX_UINT32 = 0xffffffff;

/** ProfileHistoryCard 独立提交当前配置文件的归档策略。 */
export function ProfileHistoryCard({ profileID }: { profileID: string }): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const queryKey = ['profile-history', profileID];
  const history = useQuery({ queryKey, queryFn: () => getProfileHistory(profileID) });
  const [draft, setDraft] = useState<ProfileHistory>();
  const [text, setText] = useState<Partial<Record<'days' | 'per_session', string>>>({});
  const [failure, setFailure] = useState<string>();
  const [queue] = useState(() => new ConfigQueue<ProfileHistory>(async next => {
    try {
      await putProfileHistory(profileID, next);
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, next);
      setDraft(current => current === next ? undefined : current);
      return true;
    } catch (error) {
      setFailure(String(error));
      return false;
    }
  }));
  useEffect(() => () => queue.flush(), [queue]);

  const value = draft ?? history.data;
  function change(next: ProfileHistory, typing: boolean): void {
    setDraft(next);
    queue.change(profileID, next, typing);
  }

  return (
    <SpotlightCard className="space-y-3 p-5">
      <div className="flex items-center gap-3">
        <Archive size={18} aria-hidden="true" />
        <h3 className="flex-1 font-semibold">{ui.archiveTitle}</h3>
        {draft && !failure && <span role="status" className="text-xs">{ui.saving}</span>}
        {value && <Switch aria-label={ui.archiveTitle} checked={value.enabled}
          onCheckedChange={enabled => change({ ...value, enabled }, false)} />}
      </div>
      <p className="text-sm">{ui.archiveTrust}</p>
      <p className="text-xs text-[var(--color-ink-muted)]">{ui.archiveContext}</p>
      {history.isPending && <Skeleton height={48} />}
      {value?.enabled && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
            {(['days', 'per_session'] as const).map(field => (
              <label key={field} className="grid gap-2 text-sm">
                {field === 'days' ? ui.archiveDays : ui.archiveLimit}
                <Input type="number" required min={field === 'days' ? 1 : 0} max={MAX_UINT32}
                  value={text[field] ?? String(value[field])} className="invalid:border-[var(--color-danger)]"
                  onChange={({ currentTarget }) => {
                    const input = currentTarget.value;
                    setText(current => ({ ...current, [field]: input }));
                    if (currentTarget.validity.valid) {
                      change({ ...value, [field]: currentTarget.valueAsNumber }, true);
                    } else if (draft && history.data && draft[field] !== history.data[field]) {
                      change({ ...draft, [field]: history.data[field] }, true);
                    }
                  }}
                  onBlur={() => {
                    setText(current => ({ ...current, [field]: undefined }));
                    queue.flush();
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
          <Button onClick={() => {
            if (failure) {
              setFailure(undefined);
              queue.retry();
            } else void history.refetch();
          }}>{ui.retry}</Button>
        </div>
      )}
    </SpotlightCard>
  );
}
