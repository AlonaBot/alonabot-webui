import { Fragment, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Popover from '@radix-ui/react-popover';
import { BookOpen, Bot, ChevronDown, MessagesSquare, MessageCircle, Plus, RotateCcw, Sparkles, Wrench, X } from 'lucide-react';
import type { PluginConfig } from '@/api/config';
import type { Package } from '@/api/packages';
import { listPluginPresets } from '@/api/presets';
import { patchProfilePlugin, type ProfilePlugin } from '@/api/profiles';
import { OptionsFromControl } from '@/components/ConfigForm';
import { useFormDraft } from '@/components/UnsavedChanges';
import { fieldText } from '@i18n/catalog';
import { Input } from '@/ui/Input';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { fieldsFromSchema } from '@/schema/model';
import { Button } from '@/ui/Button';
import { CodeText } from '@/ui/CodeText';
import { NumberInput } from '@/ui/NumberInput';
import { Select } from '@/ui/Select';
import { Slider } from '@/ui/Slider';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { toast } from '@/ui/toast';
import { Switch } from '@/ui/Switch';
import { Textarea } from '@/ui/Textarea';
import { buildChatModelPatch, isMissingModelRoute, normalizeFallbackModels, parseModels } from '@/features/models/modelConfig';
import { useModelCapabilities } from '@/features/models/useModelCapabilities';
import { FallbackModelsEditor } from '@/features/models/FallbackModelsEditor';
import { changedFields } from '@/features/plugins/pluginConfig';
import { ProfileConfigEditor, type ConfigEditorForm } from '@/features/plugins/PluginConfigPanel';
import { PresetControlBar } from './PresetControlBar';
import { ProfileSkillsPanel, type SkillStates } from './ProfileSkillsPanel';
import { ProfileToolsPanel } from './ProfileToolsPanel';
import { WebSearchPanel, webSearchPluginID } from './WebSearchPanel';

const timeZones = ['UTC', ...Intl.supportedValuesOf('timeZone')];
const customTimeZoneSentinel = '__custom__';
const presetTimeZones = (() => {
  const base = [
    'UTC',
    'Asia/Shanghai',
    'Asia/Hong_Kong',
    'Asia/Taipei',
    'Asia/Tokyo',
    'Asia/Seoul',
    'Asia/Singapore',
    'America/New_York',
    'America/Los_Angeles',
    'Europe/London',
    'Europe/Berlin',
    'Australia/Sydney',
  ];
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (local && !base.includes(local) && timeZones.includes(local)) {
    base.splice(1, 0, local);
  }
  return base;
})();

export function ProfileAISection({
  profileID,
  profileName,
  agent,
  plugin,
  packages,
  plugins,
  onChanged,
}: {
  profileID: string;
  profileName: string;
  agent: Package;
  plugin: ProfilePlugin;
  packages: readonly Package[];
  plugins: readonly ProfilePlugin[];
  onChanged: () => Promise<void>;
}): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const [switching, setSwitching] = useState(false);
  const presetsQuery = useQuery({
    queryKey: ['plugin-presets', agent.ID],
    queryFn: () => listPluginPresets(agent.ID),
    staleTime: 0,
  });
  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const activePresetID = plugin.preset_id || 'default';
  const activePreset = useMemo(
    () => (activePresetID === 'default' ? null : presets.find(item => item.id === activePresetID)),
    [presets, activePresetID],
  );

  const refreshAgent = useCallback(async (): Promise<void> => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['plugin-presets', agent.ID] }),
      client.invalidateQueries({ queryKey: ['all-presets'] }),
    ]);
    await onChanged();
  }, [client, agent.ID, onChanged]);

  async function setEnabled(enabled: boolean): Promise<void> {
    setSwitching(true);
    try {
      await patchProfilePlugin(profileID, plugin.plugin_id, { enabled });
    } catch (error) {
      toast.error(error);
    } finally {
      await onChanged();
      setSwitching(false);
    }
  }

  const [trailingSlot, setTrailingSlot] = useState<HTMLDivElement | null>(null);
  return (
    <div className="space-y-5">
      <SpotlightCard className="p-5" contentClassName="divide-y divide-[var(--color-line)]/70">
        <div className="flex items-center justify-between gap-4 pb-4">
          <div className="space-y-1">
            <span className="text-sm font-medium text-[var(--color-ink)]">{ui.enableAgent}</span>
            {!agent.Enabled && <p className="text-xs text-[var(--color-ink-muted)]">{ui.agentDisabledTitle}</p>}
          </div>
          <Switch aria-label={ui.enableAgent} checked={plugin.enabled} pending={switching} disabled={!agent.Enabled}
            onCheckedChange={checked => void setEnabled(checked)} />
        </div>
        <div className="pt-4">
          <PresetControlBar
            label={ui.configPreset}
            pluginID={agent.ID}
            profileID={profileID}
            profileName={profileName}
            currentPresetID={plugin.preset_id}
            presets={presets}
            disabled={!agent.Enabled}
            onChanged={refreshAgent}
          />
        </div>
      </SpotlightCard>
      <ProfileConfigEditor
        id={agent.ID}
        presetID={activePresetID}
        preset={activePreset}
        onChanged={() => void refreshAgent()}
        renderForm={(form, pluginConfig) => (
          <AIForm
            agent={agent}
            form={form}
            pluginConfig={pluginConfig}
            presetID={activePresetID}
            toolPolicies={<ProfileToolsPanel profileID={profileID} packages={packages} plugins={plugins} />}
            trailingSlot={trailingSlot}
          />
        )}
      />
      <WebSearchPanel
        profileID={profileID}
        profileName={profileName}
        component={packages.find(component => component.ID === webSearchPluginID && !component.Uninstalled)}
        plugin={plugins.find(plugin => plugin.plugin_id === webSearchPluginID)}
        onChanged={onChanged}
      />
      <div ref={setTrailingSlot} />
    </div>
  );
}

/**
 * AIForm 编辑 Agent 的 AI 设置，全部修改属于同一份草稿。
 *
 * 网页搜索有独立表单，后续分组经 Portal 放进 trailingSlot，与前半段共用草稿。
 */
function AIForm({
  agent,
  form,
  pluginConfig,
  presetID,
  toolPolicies,
  trailingSlot,
}: {
  agent: Package;
  form: ConfigEditorForm;
  pluginConfig: PluginConfig;
  presetID: string;
  toolPolicies: JSX.Element;
  trailingSlot: HTMLElement | null;
}): JSX.Element {
  const ui = useUI();
  const agentID = agent.ID;
  const { capabilities, capabilityFor } = useModelCapabilities(agent.Enabled ? agentID : undefined);
  const element = useRef<HTMLFormElement>(null);
  const trailingElement = useRef<HTMLFormElement>(null);
  const [locked, setLocked] = useState(false);
  // 后半段表单在编辑器的 fieldset 之外；编辑器每次重绘都会重绘这里，据此同步禁用状态。
  useLayoutEffect(() => setLocked(element.current?.closest('fieldset')?.disabled ?? false));
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [word, setWord] = useState('');
  const [personaOpen, setPersonaOpen] = useState(false);
  const [customTimeZone, setCustomTimeZone] = useState(false);

  const schemaFields = useMemo(() => fieldsFromSchema(pluginConfig.schema), [pluginConfig.schema]);
  const timeZoneList = useId();
  const isDefault = presetID === 'default';
  const fields = schemaFields.filter(field => !field.invisible && (field.profile || isDefault));
  // 回退模型是全局设置，不支持配置方案覆盖，只在默认方案下提供编辑入口。
  const hasFallbackField = useMemo(
    () => schemaFields.some(field => field.key === 'fallback_chat_models' && field.type === 'list'),
    [schemaFields],
  );
  const base = form.value as Record<string, unknown>;
  const overrides = form.profile?.overrides ?? {};
  const changes = changedFields(edits, base, overrides);
  const value = (name: string): unknown =>
    (Object.hasOwn(changes, name) ? (changes[name] === null ? pluginConfig.active[name] : changes[name]) : base[name])
    ?? schemaFields.find(field => field.key === name)?.defaultValue;
  const triggerValues = (value('triggers') ?? []) as string[];
  const visible = (key: string): boolean => {
    switch (key) {
      case 'wake_words': return triggerValues.includes('wake_word');
      case 'respond_to_bare_mention': return triggerValues.includes('mention');
      case 'merge_quiet_seconds':
      case 'merge_max_seconds': return value('merge_messages') === true;
      case 'compression_model':
      case 'compression_prompt': return value('compression_mode') === 'summary';
      case 'history_entries': return value('compression_mode') === 'truncate';
      default: return true;
    }
  };
  const patch = Object.fromEntries(Object.entries(changes).filter(([key]) => visible(key)));
  const fallbackModels = (value('fallback_chat_models') as string[] | undefined) ?? [];
  const change = (name: string, next: unknown): void => setEdits(previous => ({ ...previous, [name]: next }));
  // 改选主对话模型时，默认方案一并把新主模型移出回退列表；回退列表不支持方案覆盖，命名方案只改主模型。
  const changeChatModel = (next: string): void =>
    setEdits(previous => ({ ...previous, ...buildChatModelPatch(next, isDefault ? fallbackModels : undefined) }));
  const inherited = (name: string): boolean =>
    Object.hasOwn(patch, name) ? patch[name] === null : !Object.hasOwn(overrides, name);

  // 旧版 Agent 没有技能启用设置，不显示技能区块。
  const hasSkills = schemaFields.some(field => field.key === 'skills' && field.type === 'dict' && field.profile);
  const baseSkills = (base.skills ?? {}) as SkillStates;
  const ownSkills = !isDefault && inherited('skills') ? {} : ((value('skills') ?? {}) as SkillStates);
  const changeSkills = (next: SkillStates): void => {
    // 默认配置文件里没有列出的技能就是启用，重新打开时不留多余的记录；其他配置文件一项都没设置时整体跟随默认。
    if (isDefault) change('skills', Object.fromEntries(Object.entries(next).filter(([name, on]) => !on || Object.hasOwn(baseSkills, name))));
    else change('skills', Object.keys(next).length ? next : null);
  };
  // 保存按合并补丁写入，要显式去掉本配置文件不再单独设置的技能，包括从默认带来的条目。
  const savedPatch = !isDefault && patch.skills
    ? { ...patch, skills: { ...Object.fromEntries(Object.keys(baseSkills).map(name => [name, null])), ...(patch.skills as SkillStates) } }
    : patch;

  const models = parseModels(pluginConfig.active).filter(model => model.type === 'chat');
  const modelOptions = (name: string) => {
    const candidates = models
      .filter(model => {
        if (name !== 'image_caption_model') return true;
        const modes = model.input_modalities?.length ? model.input_modalities : capabilityFor(model)?.input_modalities.value;
        return !modes || modes.includes('image');
      })
      .map(model => ({ value: model.name, label: `${model.provider}/${model.name}` }));
    const stored = String(value(name) ?? '');
    if (stored && !candidates.some(option => option.value === stored)) {
      candidates.unshift({ value: stored, label: `${stored} · ${ui.optionNotFound}` });
    }
    return [{ value: '', label: name === 'compression_model' ? ui.followChatModel : ui.none }, ...candidates];
  };

  const wakeWords = (value('wake_words') as string[] | undefined) ?? [];
  // 没按回车的唤醒词也算未保存修改，保存时一并加入。
  const typedWord = triggerValues.includes('wake_word') && !wakeWords.includes(word.trim()) ? word.trim() : '';
  useFormDraft(form.draft, Object.keys(patch).length > 0 || typedWord !== '', {
    patch: () => ([element, trailingElement].every(section => section.current?.reportValidity() ?? true) ? (typedWord ? { ...savedPatch, wake_words: [...wakeWords, typedWord] } : savedPatch) : null),
    reset() {
      setEdits({});
      setWord('');
      setCustomTimeZone(false);
    },
  });

  const titleByKey: Record<string, string> = {
    chat_model: ui.chatModel,
    image_caption_model: ui.imageCaptionModel,
    default_persona: ui.persona,
    triggers: ui.triggerModes,
    wake_words: ui.wakeWords,
    member_sessions: ui.memberSessions,
    busy_policy: ui.profileBusyPolicy,
    tool_search: ui.toolSearch,
    tool_call_limit: ui.toolCallLimit,
    command_timeout_seconds: ui.commandTimeoutSeconds,
    compression_mode: ui.compressionMode,
    compression_model: ui.compressionModel,
    compression_threshold: ui.compressionThreshold,
    compression_prompt: ui.compressionPrompt,
    conversation_service_enabled: ui.profileConversationService,
  };
  const descriptionByKey: Record<string, string | undefined> = {
    member_sessions: ui.memberSessionsDesc,
    busy_policy: ui.profileBusyPolicyDesc,
    tool_search: ui.toolSearchDesc,
    tool_call_limit: ui.toolCallLimitDesc,
    command_timeout_seconds: ui.commandTimeoutSecondsDesc,
    compression_threshold: ui.compressionThresholdDesc,
    compression_prompt: ui.compressionPromptDesc,
    history_entries: ui.historyEntriesDesc,
    conversation_service_enabled: ui.profileConversationServiceDesc,
  };

  const busyLabels: Record<string, string> = {
    auto: ui.busyAuto, queue: ui.busyQueue, steer: ui.busySteer, interrupt: ui.busyInterrupt,
  };
  const groups = [
    { key: 'model', title: ui.sectionModel, icon: Bot, keys: ['chat_model', 'image_caption_model', 'image_caption_prompt'] },
    { key: 'chat', title: ui.sectionChat, icon: MessageCircle, keys: ['default_persona', 'triggers', 'wake_words', 'respond_to_bare_mention', 'member_sessions', 'busy_policy', 'conversation_service_enabled', 'show_group_name', 'datetime_prompt', 'timezone'] },
    { key: 'messages', title: ui.agentMessages, icon: MessagesSquare, keys: ['merge_messages', 'merge_quiet_seconds', 'merge_max_seconds', 'follow_up_seconds'] },
    { key: 'compression', title: ui.sectionCompression, icon: Sparkles, keys: ['compression_mode', 'compression_model', 'compression_threshold', 'compression_prompt', 'history_entries'] },
    { key: 'skills', title: ui.sectionSkills, icon: BookOpen, keys: [] },
    { key: 'tools', title: ui.sectionTools, icon: Wrench, keys: ['tool_search', 'tool_call_limit', 'command_timeout_seconds'] },
  ] as const;
  const trailingStart = groups.findIndex(group => group.key === 'compression');

  const addWakeWord = (): void => {
    const trimmed = word.trim();
    if (!trimmed) return;
    if (!wakeWords.includes(trimmed)) {
      change('wake_words', [...wakeWords, trimmed]);
    }
    setWord('');
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    form.draft.save();
  };

  const renderGroup = (group: (typeof groups)[number]): JSX.Element | null => {
    const GroupIcon = group.icon;
    const visibleFields = group.keys.flatMap(key => fields.filter(field => field.key === key))
      .filter(field => visible(field.key));
    if (visibleFields.length === 0 && group.key !== 'tools' && !(group.key === 'skills' && hasSkills)) return null;
    const heading = (
      <span className="flex items-center gap-2.5">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
          <GroupIcon size={16} aria-hidden="true" />
        </span>
        {group.title}
      </span>
    );
    const content = (
      <>
        {group.key === 'model' && capabilities.error && !isMissingModelRoute(capabilities.error) && <p role="alert" className="text-sm text-[var(--color-danger)]">{capabilities.error.message}</p>}
        {group.key === 'compression' && (
          <div className="mb-4 space-y-2 text-sm text-[var(--color-ink-muted)]">
            <p><CodeText text={ui.compressionDescription} /></p>
            {models.some(model => model.name === value('chat_model') && !model.context_window && !capabilityFor(model)?.context_window.value) && (
              <p role="status" className="text-[var(--color-warning-ink)]">{ui.compressionCapacityMissing}</p>
            )}
            {value('compression_mode') === 'summary' && models.some(model => model.name === value('compression_model') && !model.context_window && !capabilityFor(model)?.context_window.value) && (
              <p role="status" className="text-[var(--color-warning-ink)]">{ui.compressionModelCapacityMissing}</p>
            )}
          </div>
        )}

        <div className="divide-y divide-[var(--color-line)]/70">
          {visibleFields.map(field => {
            const isInherited = inherited(field.key);
            const text = fieldText(form.messages, field);
            const title = titleByKey[field.key] ?? text.description;
            const hint = descriptionByKey[field.key] ?? (titleByKey[field.key] ? undefined : text.hint);
            return (
              <Fragment key={field.key}>
              <div
                className="flex flex-col gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[var(--color-ink)]">{title}</span>
                    {!field.profile && <span className="text-xs text-[var(--color-ink-muted)]">{ui.globalSetting}</span>}
                    {!isDefault &&
                      (isInherited ? (
                        <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
                          {ui.followDefault}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (field.key === 'timezone') setCustomTimeZone(false);
                            change(field.key, null);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-accent-strong)] transition-colors hover:brightness-105 cursor-pointer"
                        >
                          <RotateCcw size={11} aria-hidden="true" />
                          {ui.followDefault}
                        </button>
                      ))}
                  </div>
                  {hint && (
                    <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{hint}</p>
                  )}
                </div>

                <div className="shrink-0 sm:max-w-[340px]">
                  {field.key === 'chat_model' || field.key === 'image_caption_model' || field.key === 'compression_model' ? (
                    <Select
                      variant="filled"
                      className="w-full min-w-[200px] sm:w-[240px]"
                      value={String(value(field.key) ?? '')}
                      aria-label={title}
                      options={modelOptions(field.key)}
                      onValueChange={next => (field.key === 'chat_model' ? changeChatModel(next) : change(field.key, next))}
                    />
                  ) : field.key === 'timezone' ? (
                    (() => {
                      const currentTZ = String(value('timezone') ?? '');
                      const isPreset = currentTZ === '' || presetTimeZones.includes(currentTZ);
                      const showCustom = customTimeZone || !isPreset;
                      const selectValue = showCustom ? customTimeZoneSentinel : currentTZ;
                      return (
                        <div className="flex flex-col gap-2 sm:w-[240px]">
                          <Select
                            variant="filled"
                            className="w-full"
                            aria-label={title}
                            value={selectValue}
                            options={[
                              { value: '', label: ui.timezoneServerDefault },
                              ...presetTimeZones.map(zone => ({ value: zone, label: zone })),
                              { value: customTimeZoneSentinel, label: ui.timezoneCustom },
                            ]}
                            onValueChange={next => {
                              if (next === customTimeZoneSentinel) {
                                setCustomTimeZone(true);
                              } else {
                                setCustomTimeZone(false);
                                change('timezone', next);
                              }
                            }}
                          />
                          {showCustom && (
                            <>
                              <Input
                                list={timeZoneList}
                                className="w-full"
                                aria-label={ui.timezoneCustom}
                                placeholder={ui.timezonePlaceholder}
                                value={currentTZ}
                                onChange={event => change('timezone', event.currentTarget.value)}
                              />
                              <datalist id={timeZoneList}>{timeZones.map(zone => <option key={zone} value={zone} />)}</datalist>
                            </>
                          )}
                        </div>
                      );
                    })()
                  ) : field.slider ? (
                    <Slider min={field.slider.min} max={field.slider.max} step={field.slider.step} className="sm:w-[240px]"
                      aria-label={title} value={Number(value(field.key) ?? field.defaultValue)}
                      formatValue={field.key === 'compression_threshold' ? percent => `${percent}%` : undefined}
                      onChange={next => change(field.key, next)} />
                  ) : field.type === 'int' || field.type === 'float' ? (
                    <NumberInput
                      className="sm:w-28"
                      aria-label={title}
                      required min={0} step={field.type === 'float' ? 'any' : 1}
                      value={String(value(field.key) ?? '')}
                      onChange={event => change(field.key, event.currentTarget.value === '' ? '' : event.currentTarget.valueAsNumber)}
                    />
                  ) : field.key === 'busy_policy' ? (
                    <Select variant="filled" className="w-full min-w-[200px] sm:w-[240px]" aria-label={ui.profileBusyPolicy}
                      value={String(value(field.key) ?? field.defaultValue)}
                      options={(field.options ?? []).map(value => ({ value, label: busyLabels[value] ?? value }))}
                      onValueChange={next => change(field.key, next)} />
                  ) : field.key === 'compression_mode' ? (
                    <Select variant="filled" className="w-full min-w-[200px] sm:w-[240px]" aria-label={ui.compressionMode}
                      value={String(value(field.key) ?? '')}
                      options={[{ value: 'summary', label: ui.compressionSummary }, { value: 'truncate', label: ui.compressionTruncate }]}
                      onValueChange={next => change(field.key, next)} />
                  ) : field.type === 'text' ? (
                    <Textarea aria-label={title} value={String(value(field.key) ?? '')} className="sm:w-[320px]"
                      onChange={event => change(field.key, event.target.value)} />
                  ) : field.key === 'default_persona' ? (
                    <Popover.Root open={personaOpen} onOpenChange={setPersonaOpen}>
                      <Popover.Trigger asChild>
                        <button
                          type="button"
                          aria-label={ui.persona}
                          className="inline-flex h-9 w-full min-w-[200px] items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-input-bg)] px-3 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] sm:w-[240px] cursor-pointer disabled:cursor-not-allowed"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                            <Sparkles size={13} className="shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
                            <span className="truncate">{String(value(field.key) || ui.none)}</span>
                          </span>
                          <ChevronDown size={14} className="shrink-0 text-[var(--color-ink-muted)]" />
                        </button>
                      </Popover.Trigger>
                      <Popover.Portal>
                        <Popover.Content
                          align="end"
                          sideOffset={6}
                          collisionPadding={16}
                          className="alona-glass-elevated z-[var(--z-popover)] w-[280px] space-y-2 rounded-2xl p-3 shadow-[var(--shadow-popover)]"
                        >
                          {form.options && (
                            <OptionsFromControl
                              field={field}
                              value={value(field.key)}
                              onChange={next => {
                                change(field.key, next);
                                setPersonaOpen(false);
                              }}
                              attributes={{ 'aria-label': ui.persona }}
                              optionsAPI={form.options}
                            />
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="w-full justify-start"
                            onClick={() => {
                              change(field.key, '');
                              setPersonaOpen(false);
                            }}
                          >
                            {ui.none}
                          </Button>
                        </Popover.Content>
                      </Popover.Portal>
                    </Popover.Root>
                  ) : field.key === 'triggers' ? (
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={ui.triggerModes}>
                      {(['mention', 'wake_word', 'private'] as const).map((mode, index) => {
                        const active = triggerValues.includes(mode);
                        const modeLabel = [ui.triggerMention, ui.triggerWakeWords, ui.triggerDirect][index];
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              change(
                                'triggers',
                                active
                                  ? triggerValues.filter(item => item !== mode)
                                  : [...triggerValues, mode],
                              )
                            }
                            className={cn(
                              'rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-150 cursor-pointer disabled:cursor-not-allowed',
                              active
                                ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)] shadow-xs'
                                : 'border-[var(--color-line)] bg-[var(--color-surface-2)] text-[var(--color-ink-muted)] hover:border-[var(--color-accent)]/40 hover:text-[var(--color-ink)]',
                            )}
                          >
                            {modeLabel}
                          </button>
                        );
                      })}
                    </div>
                  ) : field.key === 'wake_words' ? (
                    <div className="flex flex-col items-stretch gap-2 sm:items-end">
                      {wakeWords.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 sm:justify-end">
                          {wakeWords.map((entry, index) => (
                            <span
                              key={`${entry}-${index}`}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] py-1 pr-1.5 pl-2.5 text-xs font-medium text-[var(--color-ink)]"
                            >
                              <span>{entry}</span>
                              <button
                                type="button"
                                aria-label={`${ui.removeRow} ${entry}`}
                                onClick={() =>
                                  change(
                                    'wake_words',
                                    wakeWords.filter((_, at) => at !== index),
                                  )
                                }
                                className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--color-danger)_16%,transparent)] hover:text-[var(--color-danger)] cursor-pointer disabled:cursor-not-allowed"
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label={ui.addWakeWord}
                          placeholder={ui.addWakeWord}
                          value={word}
                          onChange={event => setWord(event.target.value)}
                          onKeyDown={event => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              addWakeWord();
                            }
                          }}
                          className="h-9 min-w-[160px] flex-1 rounded-xl border border-[var(--color-control-line)] bg-[var(--color-input-bg)] px-3 text-xs text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-control-line))] focus:border-[var(--color-accent)]"
                        />
                        <Button
                          size="sm"
                          variant="soft"
                          iconOnly
                          aria-label={ui.addWakeWord}
                          disabled={!word.trim()}
                          onClick={addWakeWord}
                        >
                          <Plus size={14} />
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Switch
                      aria-label={title}
                      checked={value(field.key) === true}
                      onCheckedChange={checked => change(field.key, checked)}
                    />
                  )}
                </div>
              </div>
              {group.key === 'model' && field.key === 'chat_model' && hasFallbackField && isDefault && (
                <FallbackModelsEditor
                  value={fallbackModels}
                  mainModel={String(value('chat_model') ?? '')}
                  candidates={models}
                  onChange={next => change('fallback_chat_models', normalizeFallbackModels(next, String(value('chat_model') ?? '')))}
                />
              )}
              </Fragment>
            );
          })}
        </div>
        {group.key === 'skills' && (
          <ProfileSkillsPanel agentID={agentID} own={ownSkills} defaults={isDefault ? undefined : ((pluginConfig.active.skills ?? {}) as SkillStates)} onChange={changeSkills} />
        )}
        {group.key === 'tools' && (
          <div className={visibleFields.length > 0 ? 'mt-4' : undefined}>
            {toolPolicies}
          </div>
        )}
      </>
    );
    return (
      <SpotlightCard key={group.key} className="p-5">
        <h3 className="mb-4 text-base font-semibold">{heading}</h3>
        {content}
      </SpotlightCard>
    );
  };

  return (
    <>
      <form ref={element} className="space-y-5" onSubmit={submit}>
        {groups.slice(0, trailingStart).map(renderGroup)}
      </form>
      {trailingSlot && createPortal(
        <form ref={trailingElement} onSubmit={submit}>
          <fieldset disabled={locked} className="m-0 min-w-0 space-y-5 border-0 p-0">
            {groups.slice(trailingStart).map(renderGroup)}
          </fieldset>
        </form>,
        trailingSlot,
      )}
    </>
  );
}
