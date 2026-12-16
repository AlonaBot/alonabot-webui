import { useMemo, useState, type JSX } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Bot, ChevronDown, MessageCircle, Plus, RotateCcw, Sparkles, Wrench, X } from 'lucide-react';
import type { PluginConfig } from '../../api/config';
import type { Package } from '../../api/packages';
import type { ProfilePlugin } from '../../api/profiles';
import { OptionsFromControl, type ConfigFormProps } from '../../components/ConfigForm';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { fieldsFromSchema } from '../../schema/model';
import { Button } from '../../ui/Button';
import { Select } from '../../ui/Select';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { Switch } from '../../ui/Switch';
import { buildChatModelPatch, normalizeFallbackModels, parseModels } from '../models/modelConfig';
import { FallbackModelsEditor } from '../models/FallbackModelsEditor';
import { ProfileConfigEditor } from '../plugins/PluginConfigPanel';
import { ProfileToolsPanel } from './ProfileToolsPanel';
import { WebSearchPanel, webSearchPluginID } from './WebSearchPanel';

const AI_FIELD_NAMES = ['chat_model', 'image_caption_model', 'default_persona', 'triggers', 'wake_words', 'member_sessions', 'compression_mode', 'compression_model', 'compression_threshold', 'compression_prompt', 'tool_search'];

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
  onChanged: () => void;
}): JSX.Element {
  return (
    <div className="space-y-5">
      <ProfileConfigEditor
        key={`${agent.ID}:${profileID}`}
        id={agent.ID}
        profileID={profileID}
        onChanged={onChanged}
        renderForm={(form, pluginConfig) => (
          <AIForm
            form={form}
            pluginConfig={pluginConfig}
            profileID={profileID}
            plugin={plugin}
            toolPolicies={<ProfileToolsPanel profileID={profileID} packages={packages} plugins={plugins} />}
          />
        )}
      />
      <WebSearchPanel profileID={profileID} component={packages.find(component => component.ID === webSearchPluginID && !component.Uninstalled)}
        plugin={plugins.find(plugin => plugin.plugin_id === webSearchPluginID)} onChanged={onChanged} />
    </div>
  );
}

function AIForm({
  form,
  pluginConfig,
  profileID,
  plugin,
  toolPolicies,
}: {
  form: ConfigFormProps & Required<Pick<ConfigFormProps, 'autoApply'>>;
  pluginConfig: PluginConfig;
  profileID: string;
  plugin: ProfilePlugin;
  toolPolicies: JSX.Element;
}): JSX.Element {
  const ui = useUI();
  const [patch, setPatch] = useState<Record<string, unknown>>({});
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
  const value = (name: string): unknown =>
    Object.hasOwn(patch, name) ? (patch[name] === null ? pluginConfig.active[name] : patch[name]) : base[name];
  const fallbackModels = (value('fallback_chat_models') as string[] | undefined) ?? [];
  const apply = (queueKey: string, values: Record<string, unknown>, input?: HTMLInputElement | HTMLTextAreaElement): void => {
    setPatch(previous => ({ ...previous, ...values }));
    // 队列按 queueKey 合并编辑，同键的后一次交互会替换未开始的补丁。
    form.autoApply.change(queueKey, {
      patch: () => input && !input.reportValidity() ? {} : values,
      accept: () => setPatch(previous => {
        const remaining = { ...previous };
        for (const [key, submitted] of Object.entries(values)) {
          if (previous[key] === submitted) delete remaining[key];
        }
        return remaining;
      }),
    }, !!input);
  };
  const change = (name: string, next: unknown, input?: HTMLInputElement | HTMLTextAreaElement): void => {
    apply(name, { [name]: next }, input);
  };
  // 改选主对话模型时，默认配置文件在同一补丁里把新主模型移出回退列表；回退列表不支持 Profile 覆盖，其它 Profile 只提交主模型。
  const changeChatModel = (next: string): void => {
    apply('chat_model', buildChatModelPatch(next, profileID === 'default' ? fallbackModels : undefined));
  };
  const inherited = (name: string): boolean =>
    Object.hasOwn(patch, name) ? patch[name] === null : !Object.hasOwn(plugin.overrides, name);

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

  const titleByKey: Record<string, string> = {
    chat_model: ui.chatModel,
    image_caption_model: ui.imageCaptionModel,
    default_persona: ui.persona,
    triggers: ui.triggerModes,
    wake_words: ui.wakeWords,
    member_sessions: ui.memberSessions,
    tool_search: ui.toolSearch,
    compression_mode: ui.compressionMode,
    compression_model: ui.compressionModel,
    compression_threshold: ui.compressionThreshold,
    compression_prompt: ui.compressionPrompt,
  };

  const groups = [
    { key: 'model', title: ui.sectionModel, icon: Bot, keys: ['chat_model', 'image_caption_model'] },
    { key: 'chat', title: ui.sectionChat, icon: MessageCircle, keys: ['default_persona', 'triggers', 'wake_words', 'member_sessions'] },
    { key: 'compression', title: ui.sectionCompression, icon: Sparkles, keys: ['compression_mode', 'compression_model', 'compression_threshold', 'compression_prompt'] },
    { key: 'tools', title: ui.sectionTools, icon: Wrench, keys: ['tool_search'] },
  ] as const;

  const addWakeWord = (): void => {
    const trimmed = word.trim();
    if (!trimmed) return;
    if (!wakeWords.includes(trimmed)) {
      change('wake_words', [...wakeWords, trimmed]);
    }
    setWord('');
  };

  return (
    <form
      className="space-y-5"
      onSubmit={event => {
        event.preventDefault();
        form.autoApply.flush();
      }}
    >
      {groups.map(group => {
        const GroupIcon = group.icon;
        const visibleFields = fields
          .filter(field => (group.keys as readonly string[]).includes(field.key))
          .filter(field => field.key !== 'wake_words' || triggerValues.includes('wake_word'))
          .filter(field => !['compression_model', 'compression_prompt'].includes(field.key) || value('compression_mode') === 'summary');
        if (visibleFields.length === 0 && group.key !== 'tools') return null;
        return (
          <SpotlightCard key={group.key} className="p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
                <GroupIcon size={16} aria-hidden="true" />
              </span>
              <h3 className="text-base font-semibold text-[var(--color-ink)]">{group.title}</h3>
            </div>
            {group.title === ui.sectionCompression && (
              <div className="mb-4 space-y-2 text-sm text-[var(--color-ink-muted)]">
                <p>{ui.compressionDescription}</p>
                {models.some(model => model.name === value('chat_model') && !model.context_window) && (
                  <p role="status" className="text-[var(--color-warning)]">{ui.compressionCapacityMissing}</p>
                )}
                {value('compression_mode') === 'summary' && models.some(model => model.name === value('compression_model') && !model.context_window) && (
                  <p role="status" className="text-[var(--color-warning)]">{ui.compressionModelCapacityMissing}</p>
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
                            <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)]">
                              {ui.followDefault}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => change(field.key, null)}
                              className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-accent-strong)] transition-colors hover:brightness-105"
                            >
                              <RotateCcw size={11} aria-hidden="true" />
                              {ui.followDefault}
                            </button>
                          ))}
                      </div>
                      {field.key === 'member_sessions' && (
                        <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.memberSessionsDesc}</p>
                      )}
                      {field.key === 'tool_search' && (
                        <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.toolSearchDesc}</p>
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
                      ) : field.key === 'compression_mode' ? (
                        <Select variant="filled" className="w-full min-w-[200px] sm:w-[240px]" aria-label={ui.compressionMode}
                          value={String(value(field.key) ?? '')}
                          options={[{ value: 'truncate', label: ui.compressionTruncate }, { value: 'summary', label: ui.compressionSummary }]}
                          onValueChange={next => change(field.key, next)} />
                      ) : field.key === 'compression_threshold' ? (
                        <input type="number" min={51} max={99} step={1} required aria-label={ui.compressionThreshold}
                          value={String(value(field.key) ?? '')} onBlur={() => form.autoApply.flush()}
                          onChange={event => change(field.key, event.target.value === '' ? '' : event.target.valueAsNumber, event.currentTarget)}
                          className="h-9 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-input-bg)] px-3 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] focus:border-[var(--color-accent)] sm:w-[240px]" />
                      ) : field.key === 'compression_prompt' ? (
                        <textarea rows={3} aria-label={ui.compressionPrompt} value={String(value(field.key) ?? '')}
                          onBlur={() => form.autoApply.flush()} onChange={event => change(field.key, event.target.value, event.currentTarget)}
                          className="block w-full min-w-[200px] resize-y overflow-y-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-input-bg)] p-3 text-sm leading-relaxed text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] focus:border-[var(--color-accent)] sm:w-[320px]" />
                      ) : field.key === 'default_persona' ? (
                        <Popover.Root open={personaOpen} onOpenChange={setPersonaOpen}>
                          <Popover.Trigger asChild>
                            <button
                              type="button"
                              aria-label={ui.persona}
                              className="inline-flex h-9 w-full min-w-[200px] items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-input-bg)] px-3 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] sm:w-[240px]"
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
                                  'rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-150',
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
                                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--color-danger)_16%,transparent)] hover:text-[var(--color-danger)]"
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
                              className="h-9 min-w-[160px] flex-1 rounded-xl border border-[var(--color-line)] bg-[var(--color-input-bg)] px-3 text-xs text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-colors hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] focus:border-[var(--color-accent)]"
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
            </div>
            {group.key === 'model' && hasFallbackField && profileID === 'default' && (
              <div className="mt-4 space-y-2 border-t border-[var(--color-line)]/70 pt-4">
                <p className="m-0 text-sm font-medium text-[var(--color-ink)]">{ui.fallbackModels}</p>
                <p className="m-0 text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.fallbackModelsDesc}</p>
                <FallbackModelsEditor
                  value={fallbackModels}
                  mainModel={String(value('chat_model') ?? '')}
                  candidates={models.map(model => model.name)}
                  onChange={next => change('fallback_chat_models', normalizeFallbackModels(next, String(value('chat_model') ?? '')))}
                />
              </div>
            )}
            {group.key === 'tools' && (
              <div className={visibleFields.length > 0 ? 'mt-4' : undefined}>
                {toolPolicies}
              </div>
            )}
          </SpotlightCard>
        );
      })}

    </form>
  );
}
