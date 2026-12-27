import { useLayoutEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { createPortal } from 'react-dom';
import * as Popover from '@radix-ui/react-popover';
import { BookOpen, Bot, ChevronDown, MessageCircle, Plus, RotateCcw, Sparkles, Wrench, X } from 'lucide-react';
import type { PluginConfig } from '@/api/config';
import type { Package } from '@/api/packages';
import { patchProfilePlugin, type ProfilePlugin } from '@/api/profiles';
import { OptionsFromControl } from '@/components/ConfigForm';
import { useFormDraft } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { fieldsFromSchema } from '@/schema/model';
import { Button } from '@/ui/Button';
import { NumberInput } from '@/ui/NumberInput';
import { Select } from '@/ui/Select';
import { Slider } from '@/ui/Slider';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { toast } from '@/ui/toast';
import { Switch } from '@/ui/Switch';
import { buildChatModelPatch, normalizeFallbackModels, parseModels } from '@/features/models/modelConfig';
import { FallbackModelsEditor } from '@/features/models/FallbackModelsEditor';
import { changedFields } from '@/features/plugins/pluginConfig';
import { ProfileConfigEditor, type ConfigEditorForm } from '@/features/plugins/PluginConfigPanel';
import { ProfileSkillsPanel, type SkillStates } from './ProfileSkillsPanel';
import { ProfileToolsPanel } from './ProfileToolsPanel';
import { WebSearchPanel, webSearchPluginID } from './WebSearchPanel';

const TOOL_FIELD_NAMES = ['tool_search', 'tool_call_limit', 'command_timeout_seconds'];
const AI_FIELD_NAMES = ['chat_model', 'image_caption_model', 'default_persona', 'triggers', 'wake_words', 'member_sessions', 'usage_enabled', 'advanced_controls', 'busy_policy', 'compression_mode', 'compression_model', 'compression_threshold', 'compression_prompt', ...TOOL_FIELD_NAMES];

export function ProfileAISection({
  profileID,
  agent,
  plugin,
  packages,
  plugins,
  onChanged,
}: {
  profileID: string;
  agent: Package;
  plugin: ProfilePlugin;
  packages: readonly Package[];
  plugins: readonly ProfilePlugin[];
  onChanged: () => Promise<void>;
}): JSX.Element {
  const ui = useUI();
  const [switching, setSwitching] = useState(false);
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
      <SpotlightCard className="p-5" contentClassName="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--color-ink)]">{ui.enableAgent}</h3>
          <p className="text-xs text-[var(--color-ink-muted)]">{agent.Enabled ? ui.profileAgentScope : ui.agentDisabledTitle}</p>
        </div>
        <Switch aria-label={ui.enableAgent} checked={plugin.enabled} pending={switching} disabled={!agent.Enabled}
          onCheckedChange={checked => void setEnabled(checked)} />
      </SpotlightCard>
      <ProfileConfigEditor
        id={agent.ID}
        profilePlugin={plugin}
        profileID={profileID}
        onChanged={onChanged}
        renderForm={(form, pluginConfig) => (
          <AIForm
            agentID={agent.ID}
            form={form}
            pluginConfig={pluginConfig}
            profileID={profileID}
            toolPolicies={<ProfileToolsPanel profileID={profileID} packages={packages} plugins={plugins} />}
            trailingSlot={trailingSlot}
          />
        )}
      />
      <WebSearchPanel profileID={profileID} component={packages.find(component => component.ID === webSearchPluginID && !component.Uninstalled)}
        plugin={plugins.find(plugin => plugin.plugin_id === webSearchPluginID)} onChanged={onChanged} />
      <div ref={setTrailingSlot} />
    </div>
  );
}

/**
 * AIForm 编辑 Agent 的 AI 设置，全部修改属于同一份草稿。
 *
 * 上下文压缩、技能和工具排在网页搜索之后，而网页搜索有自己的表单，因此这几组单独成表单，经 Portal 放进 trailingSlot。工具列表很长，固定排在最后。
 */
function AIForm({
  agentID,
  form,
  pluginConfig,
  profileID,
  toolPolicies,
  trailingSlot,
}: {
  agentID: string;
  form: ConfigEditorForm;
  pluginConfig: PluginConfig;
  profileID: string;
  toolPolicies: JSX.Element;
  trailingSlot: HTMLElement | null;
}): JSX.Element {
  const ui = useUI();
  const element = useRef<HTMLFormElement>(null);
  const trailingElement = useRef<HTMLFormElement>(null);
  const [locked, setLocked] = useState(false);
  // 后半段表单在编辑器的 fieldset 之外；编辑器每次重绘都会重绘这里，据此同步禁用状态。
  useLayoutEffect(() => setLocked(element.current?.closest('fieldset')?.disabled ?? false));
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [word, setWord] = useState('');
  const [personaOpen, setPersonaOpen] = useState(false);

  const schemaFields = useMemo(() => fieldsFromSchema(pluginConfig.schema), [pluginConfig.schema]);
  const fields = useMemo(
    () => schemaFields.filter(field => AI_FIELD_NAMES.includes(field.key) && field.profile),
    [schemaFields],
  );
  // 回退模型是全局设置，不支持配置文件覆盖，只在默认配置文件下提供编辑入口。
  const hasFallbackField = useMemo(
    () => schemaFields.some(field => field.key === 'fallback_chat_models' && field.type === 'list'),
    [schemaFields],
  );
  const base = form.value as Record<string, unknown>;
  const overrides = form.profile?.overrides ?? {};
  const patch = changedFields(edits, base, overrides);
  const value = (name: string): unknown =>
    Object.hasOwn(patch, name) ? (patch[name] === null ? pluginConfig.active[name] : patch[name]) : base[name];
  const fallbackModels = (value('fallback_chat_models') as string[] | undefined) ?? [];
  const change = (name: string, next: unknown): void => setEdits(previous => ({ ...previous, [name]: next }));
  // 改选主对话模型时，默认配置文件一并把新主模型移出回退列表；回退列表不支持 Profile 覆盖，其它 Profile 只改主模型。
  const changeChatModel = (next: string): void =>
    setEdits(previous => ({ ...previous, ...buildChatModelPatch(next, profileID === 'default' ? fallbackModels : undefined) }));
  const inherited = (name: string): boolean =>
    Object.hasOwn(patch, name) ? patch[name] === null : !Object.hasOwn(overrides, name);

  // 旧版 Agent 没有技能启用设置，不显示技能区块。
  const hasSkills = schemaFields.some(field => field.key === 'skills' && field.type === 'dict' && field.profile);
  const isDefault = profileID === 'default';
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
      .filter(model => name !== 'image_caption_model' || model.input_modalities?.includes('image'))
      .map(model => ({ value: model.name, label: model.name }));
    const stored = String(value(name) ?? '');
    if (stored && !candidates.some(option => option.value === stored)) {
      candidates.unshift({ value: stored, label: `${stored} · ${ui.optionNotFound}` });
    }
    return [{ value: '', label: name === 'compression_model' ? ui.followChatModel : ui.none }, ...candidates];
  };

  // 新装的 Agent 尚未写入 triggers，按空列表处理。
  const triggerValues = (value('triggers') as string[] | undefined) ?? [];
  const wakeWords = (value('wake_words') as string[] | undefined) ?? [];
  // 没按回车的唤醒词也算未保存修改，保存时一并加入。
  const typedWord = triggerValues.includes('wake_word') && !wakeWords.includes(word.trim()) ? word.trim() : '';
  useFormDraft(form.draft, Object.keys(patch).length > 0 || typedWord !== '', {
    patch: () => ([element, trailingElement].every(section => section.current?.reportValidity() ?? true) ? (typedWord ? { ...savedPatch, wake_words: [...wakeWords, typedWord] } : savedPatch) : null),
    reset() {
      setEdits({});
      setWord('');
    },
  });

  const titleByKey: Record<string, string> = {
    chat_model: ui.chatModel,
    image_caption_model: ui.imageCaptionModel,
    default_persona: ui.persona,
    triggers: ui.triggerModes,
    wake_words: ui.wakeWords,
    member_sessions: ui.memberSessions,
    usage_enabled: ui.profileUsage,
    advanced_controls: ui.profileBusyControls,
    busy_policy: ui.profileBusyPolicy,
    tool_search: ui.toolSearch,
    tool_call_limit: ui.toolCallLimit,
    command_timeout_seconds: ui.commandTimeoutSeconds,
    compression_mode: ui.compressionMode,
    compression_model: ui.compressionModel,
    compression_threshold: ui.compressionThreshold,
    compression_prompt: ui.compressionPrompt,
  };
  const descriptionByKey: Record<string, string | undefined> = {
    member_sessions: ui.memberSessionsDesc,
    busy_policy: ui.profileBusyPolicyDesc,
    tool_search: ui.toolSearchDesc,
    tool_call_limit: ui.toolCallLimitDesc,
    command_timeout_seconds: ui.commandTimeoutSecondsDesc,
    compression_threshold: ui.compressionThresholdDesc,
    compression_prompt: ui.compressionPromptDesc,
  };

  const busyLabels: Record<string, string> = {
    auto: ui.busyAuto, queue: ui.busyQueue, steer: ui.busySteer, interrupt: ui.busyInterrupt,
  };
  const groups = [
    { key: 'model', title: ui.sectionModel, icon: Bot, keys: ['chat_model', 'image_caption_model'] },
    { key: 'chat', title: ui.sectionChat, icon: MessageCircle, keys: ['default_persona', 'triggers', 'wake_words', 'member_sessions', 'usage_enabled', 'advanced_controls', 'busy_policy'] },
    { key: 'compression', title: ui.sectionCompression, icon: Sparkles, keys: ['compression_mode', 'compression_model', 'compression_threshold', 'compression_prompt'] },
    { key: 'skills', title: ui.sectionSkills, icon: BookOpen, keys: [] },
    { key: 'tools', title: ui.sectionTools, icon: Wrench, keys: TOOL_FIELD_NAMES },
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
    const visibleFields = (group.key === 'tools' || group.key === 'chat'
      ? group.keys.flatMap(key => fields.filter(field => field.key === key))
      : fields.filter(field => (group.keys as readonly string[]).includes(field.key)))
      .filter(field => field.key !== 'wake_words' || triggerValues.includes('wake_word'))
      .filter(field => !['compression_model', 'compression_prompt'].includes(field.key) || value('compression_mode') === 'summary');
    if (visibleFields.length === 0 && group.key !== 'tools' && !(group.key === 'skills' && hasSkills)) return null;
    return (
      <SpotlightCard key={group.key} className="p-5">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
            <GroupIcon size={16} aria-hidden="true" />
          </span>
          <h3 className="text-base font-semibold text-[var(--color-ink)]">{group.title}</h3>
        </div>
        {group.key === 'compression' && (
          <div className="mb-4 space-y-2 text-sm text-[var(--color-ink-muted)]">
            <p>{ui.compressionDescription}</p>
            {models.some(model => model.name === value('chat_model') && !model.context_window) && (
              <p role="status" className="text-[var(--color-warning-ink)]">{ui.compressionCapacityMissing}</p>
            )}
            {value('compression_mode') === 'summary' && models.some(model => model.name === value('compression_model') && !model.context_window) && (
              <p role="status" className="text-[var(--color-warning-ink)]">{ui.compressionModelCapacityMissing}</p>
            )}
          </div>
        )}

        <div className="divide-y divide-[var(--color-line)]/70">
          {visibleFields.map(field => {
            const isInherited = inherited(field.key);
            return (
              <div
                key={field.key}
                className="flex flex-col gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[var(--color-ink)]">{titleByKey[field.key]}</span>
                    {profileID !== 'default' &&
                      (isInherited ? (
                        <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
                          {ui.followDefault}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => change(field.key, null)}
                          className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-accent-strong)] transition-colors hover:brightness-105 cursor-pointer"
                        >
                          <RotateCcw size={11} aria-hidden="true" />
                          {ui.followDefault}
                        </button>
                      ))}
                  </div>
                  {descriptionByKey[field.key] && (
                    <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{descriptionByKey[field.key]}</p>
                  )}
                </div>

                <div className="shrink-0 sm:max-w-[340px]">
                  {field.key === 'chat_model' || field.key === 'image_caption_model' || field.key === 'compression_model' ? (
                    <Select
                      variant="filled"
                      className="w-full min-w-[200px] sm:w-[240px]"
                      value={String(value(field.key) ?? '')}
                      aria-label={titleByKey[field.key]}
                      options={modelOptions(field.key)}
                      onValueChange={next => (field.key === 'chat_model' ? changeChatModel(next) : change(field.key, next))}
                    />
                  ) : field.key === 'tool_call_limit' || field.key === 'command_timeout_seconds' ? (
                    <NumberInput
                      className="sm:w-28"
                      aria-label={titleByKey[field.key]}
                      required min={0} step={1}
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
                      options={[{ value: 'truncate', label: ui.compressionTruncate }, { value: 'summary', label: ui.compressionSummary }]}
                      onValueChange={next => change(field.key, next)} />
                  ) : field.key === 'compression_threshold' ? (
                    field.slider && (
                      <Slider
                        min={field.slider.min}
                        max={field.slider.max}
                        step={field.slider.step}
                        className="sm:w-[240px]"
                        aria-label={ui.compressionThreshold}
                        value={value(field.key) as number}
                        formatValue={percent => `${percent}%`}
                        onChange={next => change(field.key, next)}
                      />
                    )
                  ) : field.key === 'compression_prompt' ? (
                    <textarea rows={3} aria-label={ui.compressionPrompt} value={String(value(field.key) ?? '')}
                      onChange={event => change(field.key, event.target.value)}
                      className="block w-full min-w-[200px] resize-y overflow-y-auto rounded-xl border border-[var(--color-control-line)] bg-[var(--color-input-bg)] p-3 text-sm leading-relaxed text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-control-line))] focus:border-[var(--color-accent)] sm:w-[320px]" />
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
                      aria-label={titleByKey[field.key]}
                      checked={value(field.key) === true}
                      onCheckedChange={checked => change(field.key, checked)}
                    />
                  )}
                </div>
              </div>
            );
          })}
          {group.key === 'model' && hasFallbackField && profileID === 'default' && (
            <FallbackModelsEditor
              value={fallbackModels}
              mainModel={String(value('chat_model') ?? '')}
              candidates={models.map(model => model.name)}
              onChange={next => change('fallback_chat_models', normalizeFallbackModels(next, String(value('chat_model') ?? '')))}
            />
          )}
        </div>
        {group.key === 'skills' && (
          <ProfileSkillsPanel agentID={agentID} own={ownSkills} defaults={isDefault ? undefined : ((pluginConfig.active.skills ?? {}) as SkillStates)} onChange={changeSkills} />
        )}
        {group.key === 'tools' && (
          <div className={visibleFields.length > 0 ? 'mt-4' : undefined}>
            {toolPolicies}
          </div>
        )}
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
