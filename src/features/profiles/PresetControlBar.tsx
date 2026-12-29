import { useMemo, useState, type JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Info, Users } from 'lucide-react';
import { AdminAPIError } from '@/api/client';
import type { PluginPreset } from '@/api/presets';
import { listProfiles, patchProfilePlugin, type Profile } from '@/api/profiles';
import { useCurrentDraftScope } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { navigate } from '@/shell/router';
import { Button } from '@/ui/Button';
import { Select } from '@/ui/Select';
import { toast } from '@/ui/toast';
import { profileLabel } from './profileLabel';
import { CreateBoundPresetDialog } from './CreateBoundPresetDialog';

const createPresetSentinel = '__create_preset__';

export interface PresetControlBarProps {
  label: string;
  pluginID: string;
  profileID: string;
  profileName: string;
  currentPresetID: string;
  presets: readonly PluginPreset[];
  disabled?: boolean;
  onChanged: () => Promise<void> | void;
}

/**
 * PresetControlBar 在配置文件 → AI 区块内提供组件级配置方案选择、下拉新建、另存独立方案和共用提醒。
 */
export function PresetControlBar({
  label,
  pluginID,
  profileID,
  profileName,
  currentPresetID,
  presets,
  disabled,
  onChanged,
}: PresetControlBarProps): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ copyFrom: string; initialName: string } | null>(null);

  const profilesQuery = useQuery({ queryKey: ['profiles'], queryFn: listProfiles });
  const profilesByID = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const item of profilesQuery.data ?? []) map.set(item.id, item);
    return map;
  }, [profilesQuery.data]);

  const activePreset = useMemo(
    () => (currentPresetID ? presets.find(item => item.id === currentPresetID) ?? null : null),
    [presets, currentPresetID],
  );
  const isSharedNamed = Boolean(activePreset && activePreset.profile_ids.length >= 2);
  const isUsingDefaultOnCustomProfile = !currentPresetID && profileID !== 'default';

  const selectOptions = useMemo(() => {
    const items = [{ value: 'default', label: ui.defaultPreset }];
    for (const item of presets) {
      items.push({ value: item.id, label: item.name });
    }
    if (currentPresetID && !presets.some(item => item.id === currentPresetID)) {
      items.push({ value: currentPresetID, label: currentPresetID });
    }
    items.push({ value: createPresetSentinel, label: ui.pluginPresetCreateOption });
    return items;
  }, [presets, currentPresetID, ui.defaultPreset, ui.pluginPresetCreateOption]);

  const openCreateDialog = (copyFromID: string, suggestedName: string): void => {
    drafts.guard(() => setDialog({ copyFrom: copyFromID, initialName: suggestedName }));
  };

  const handleSelect = (next: string): void => {
    if (next === createPresetSentinel) {
      openCreateDialog('', profileID === 'default' ? '' : profileName);
      return;
    }
    const targetPresetID = next === 'default' ? '' : next;
    if (targetPresetID === currentPresetID) return;
    drafts.guard(async () => {
      setBusy(true);
      try {
        try {
          await patchProfilePlugin(profileID, pluginID, { preset_id: targetPresetID });
        } catch (error) {
          if (!(error instanceof AdminAPIError && error.committed)) throw error;
          toast.error(error, ui.presetNotificationFailed);
        }
        await onChanged();
      } catch (err: unknown) {
        toast.error(err);
      } finally {
        setBusy(false);
      }
    });
  };

  const sharedProfileNames = activePreset
    ? activePreset.profile_ids
        .map(id => {
          const prof = profilesByID.get(id);
          return profileLabel(prof ?? { id, name: id }, ui.defaultProfile);
        })
        .join('、')
    : '';

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <span className="text-sm font-medium text-[var(--color-ink)]">{label}</span>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            variant="filled"
            className="min-w-[168px] sm:w-[220px]"
            aria-label={label}
            disabled={disabled || busy}
            value={currentPresetID || 'default'}
            options={selectOptions}
            onValueChange={handleSelect}
          />
          <Button
            size="sm"
            variant="ghost"
            icon={<ExternalLink size={14} />}
            onClick={() =>
              navigate(
                `/components/${encodeURIComponent(pluginID)}?tab=config${currentPresetID ? `&preset=${encodeURIComponent(currentPresetID)}` : ''}`,
              )
            }
          >
            {ui.managePresets}
          </Button>
        </div>
      </div>

      {isSharedNamed && activePreset && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))] px-3.5 py-2.5 text-xs text-[var(--color-warning-ink)]"
        >
          <span className="inline-flex min-w-0 flex-1 items-center gap-2">
            <Users size={14} className="shrink-0" aria-hidden="true" />
            <span>
              {ui.presetSharedNotice
                .replace('{preset}', activePreset.name)
                .replace('{count}', String(activePreset.profile_ids.length))
                .replace('{profiles}', sharedProfileNames)}
            </span>
          </span>
          <Button
            size="sm"
            variant="soft"
            disabled={disabled || busy}
            onClick={() => openCreateDialog(activePreset.id, profileName)}
          >
            {ui.saveAsIndependentPreset}
          </Button>
        </div>
      )}

      {isUsingDefaultOnCustomProfile && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--color-accent)_26%,var(--color-line))] bg-[var(--color-accent-soft)]/50 px-3.5 py-2.5 text-xs text-[var(--color-accent-strong)]"
        >
          <span className="inline-flex min-w-0 flex-1 items-center gap-2">
            <Info size={14} className="shrink-0" aria-hidden="true" />
            <span>{ui.presetDefaultSharedNotice}</span>
          </span>
          <Button
            size="sm"
            variant="soft"
            disabled={disabled || busy}
            onClick={() => openCreateDialog('', profileName)}
          >
            {ui.createIndependentPreset}
          </Button>
        </div>
      )}

      {dialog && (
        <CreateBoundPresetDialog {...dialog} profileID={profileID} pluginID={pluginID}
          onChanged={onChanged} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
