import type { ModelCapability } from '@/api/agent';
import { useRef, useState, type FormEvent, type JSX } from 'react';
import type { PluginConfig } from '@/api/config';
import { ConfigFields } from '@/components/ConfigForm';
import { fieldsFromSchema } from '@/schema/model';
import { equalConfigValue } from '@/schema/patch';
import { DraftScopeProvider, PendingEditsProvider, usePendingEdits, useCurrentDraftScope, useDraft, useDraftScope } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import {
  buildUpdateModelPatch,
  editingConfig,
  INPUT_MODALITIES,
  modelSchema,
  parseModels,
  parseProviders,
  supportsModelType,
  type ConfiguredModel,
} from './modelConfig';
import { Alert } from '@/ui/Alert';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { CodeText } from '@/ui/CodeText';
import { Dialog } from '@/ui/Dialog';
import { Disclosure } from '@/ui/Disclosure';
import { NumberInput } from '@/ui/NumberInput';
import { Select } from '@/ui/Select';

export interface ModelDialogProps {
  readonly messages: Record<string, unknown>;
  readonly model: ConfiguredModel;
  readonly capability?: ModelCapability;
  readonly typeLabel: string;
  readonly pluginConfig: PluginConfig;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
  /** 保存补丁并返回是否已保存；name 与 provider 为保存后的配置名和所属提供商。 */
  readonly onSave: (patch: Record<string, unknown>, name: string, provider: string) => Promise<boolean>;
}

const fieldInputClass =
  'h-10 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-input-bg)] px-3.5 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-all placeholder:text-[var(--color-ink-muted)] hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-control-line))] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] disabled:bg-[var(--color-input-bg-disabled)] disabled:opacity-55';

/** 编辑单个已配置模型的名称、远端模型 ID、归属提供商，以及对话模型的上下文参数；类型在添加后固定。 */
export function ModelDialog(props: ModelDialogProps): JSX.Element {
  const drafts = useDraftScope();
  return <DraftScopeProvider scope={drafts}><ModelForm {...props} /></DraftScopeProvider>;
}

function ModelForm({ model, messages, capability, typeLabel, pluginConfig, busy, error, onClose, onSave }: ModelDialogProps): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const [name, setName] = useState(model.name);
  const [remote, setRemote] = useState(model.model);
  const [provider, setProvider] = useState(model.provider);
  const [modalities, setModalities] = useState(model.input_modalities ?? []);
  const [maxTokens, setMaxTokens] = useState(model.max_output_tokens ?? 0);
  const [dimensions, setDimensions] = useState(model.dimensions ?? 0);
  const [voice, setVoice] = useState(model.voice ?? '');
  const [contextWindow, setContextWindow] = useState(model.context_window ?? 0);
  const [localError, setLocalError] = useState<string | null>(null);

  const isChat = model.type === 'chat';
  const config = editingConfig(pluginConfig);
  const modelFields = fieldsFromSchema(modelSchema(pluginConfig.schema)).find(field => field.key === 'models')?.children ?? [];
  const fields = new Set(modelFields.map(field => field.key));
  const pending = usePendingEdits();
  const original: Record<string, unknown> = { ...model };
  const [advanced, setAdvanced] = useState(original);
  const latest = useRef(advanced);
  const protocol = parseProviders(config).find(entry => entry.name === provider)?.protocol;
  const extra = modelFields.filter(field => {
    switch (field.key) {
      case 'reasoning_levels':
      case 'reasoning_default': return isChat && protocol !== 'ollama-chat';
      case 'image_max_edge': return isChat;
      case 'image_format': return isChat && Number(advanced.image_max_edge) > 0;
      case 'image_quality': return isChat && Number(advanced.image_max_edge) > 0 && advanced.image_format !== 'png';
      default: return ['catalog_entry', 'tool_call', 'structured_output'].includes(field.key);
    }
  });
  const advancedPatch = (values: Record<string, unknown>) => Object.fromEntries(extra
    .filter(field => !equalConfigValue(values[field.key], original[field.key]))
    .map(field => [field.key, values[field.key]]));
  const supportsContextWindow = fields.has('context_window');
  const showDimensions = model.type === 'embedding' && fields.has('dimensions');
  const showVoice = model.type === 'text_to_speech' && fields.has('voice');

  const tokenHint = (draft: number, saved: number | undefined, effective?: number): string => {
    if (draft || saved || !effective || provider !== model.provider || remote.trim() !== model.model) return ui.tokenLimitHint;
    return ui.tokenLimitEffective.replace('{count}', String(effective));
  };

  const save = async (): Promise<boolean> => {
    if (!pending.commit()) return false;
    setLocalError(null);
    if (!name.trim() || parseModels(config).some(entry => entry.name !== model.name && entry.name === name.trim())) {
      setLocalError(ui.duplicateModelName);
      return false;
    }
    if (!remote.trim()) {
      setLocalError(ui.modelIdRequired);
      return false;
    }
    if (showDimensions && (!Number.isInteger(dimensions) || dimensions < 0)) {
      setLocalError(ui.dimensionsInvalid);
      return false;
    }
    if (isChat && supportsContextWindow && (!Number.isInteger(contextWindow) || contextWindow < 0 || contextWindow > 0 && contextWindow <= maxTokens)) {
      setLocalError(ui.contextWindowInvalid);
      return false;
    }
    try {
      return await onSave(
        buildUpdateModelPatch(pluginConfig, model.name, {
          ...advancedPatch(latest.current),
          name: name.trim(),
          model: remote.trim(),
          provider,
          ...(showDimensions ? { dimensions } : {}),
          ...(showVoice ? { voice: voice.trim() } : {}),
          ...(isChat
            ? { input_modalities: modalities, max_output_tokens: maxTokens, ...(supportsContextWindow ? { context_window: contextWindow } : {}) }
            : {}),
        }),
        name.trim(),
        provider,
      );
    } catch (caught: unknown) {
      setLocalError(caught instanceof Error ? caught.message : String(caught));
      return false;
    }
  };

  const savedModalities = model.input_modalities ?? [];
  const dirty = pending.active || Object.keys(advancedPatch(advanced)).length > 0
    || name !== model.name || remote !== model.model || provider !== model.provider
    || maxTokens !== (model.max_output_tokens ?? 0) || contextWindow !== (model.context_window ?? 0)
    || dimensions !== (model.dimensions ?? 0) || voice !== (model.voice ?? '')
    || modalities.length !== savedModalities.length || modalities.some(mode => !savedModalities.includes(mode));
  useDraft(dirty, { save, discard: onClose });
  const close = (): void => { drafts.guard(onClose); };

  const formID = 'model-dialog-form';
  const activeError = localError ?? error;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) close();
      }}
      title={
        <span className="flex items-center gap-2">
          {ui.editModel}
          <span className="rounded-md bg-[var(--color-surface-2)] px-2 py-0.5 text-xs font-medium tracking-normal text-[var(--color-ink-muted)]">{typeLabel}</span>
        </span>
      }
      size="md"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            {ui.cancel}
          </Button>
          <Button type="submit" form={formID} variant="primary" loading={busy}>
            {ui.save}
          </Button>
        </>
      }
    >
      <form id={formID} onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}>
        <fieldset disabled={busy} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          {activeError && <Alert compact tone="danger" title={activeError} />}

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.modelConfigName}</span>
            <input
              className={fieldInputClass}
              required
              value={name}
              onChange={event => setName(event.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.remoteModelId}</span>
            <input
              className={`${fieldInputClass} font-mono text-sm`}
              required
              value={remote}
              onChange={event => setRemote(event.target.value)}
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.modelProvider}</span>
            <Select
              variant="outline"
              size="md"
              className="h-10 w-full rounded-xl px-3.5"
              aria-label={ui.modelProvider}
              value={provider}
              options={parseProviders(config).filter(entry => supportsModelType(entry.protocol, model.type)).map(entry => ({ value: entry.name, label: entry.name }))}
              onValueChange={setProvider}
              disabled={busy}
            />
          </div>

          {showDimensions && (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.dimensions}</span>
              <NumberInput inputClassName={`${fieldInputClass} font-mono text-sm`} min={0} step={1} required value={dimensions}
                onChange={event => setDimensions(Number(event.target.value))} />
              <span className="text-xs text-[var(--color-ink-muted)]">{ui.dimensionsHint}</span>
            </label>
          )}
          {showVoice && (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.voice}</span>
              <input className={fieldInputClass} value={voice} onChange={event => setVoice(event.target.value)} />
              <span className="text-xs text-[var(--color-ink-muted)]"><CodeText text={ui.voiceHint} /></span>
            </label>
          )}
          {(isChat || extra.length > 0) && <Disclosure summary={ui.advancedSettings}>
            <div className="flex flex-col gap-4">
              {isChat && <>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.maxOutputTokens}</span>
                  <NumberInput
                    inputClassName={`${fieldInputClass} font-mono text-sm`}
                    min={0} step={1} required value={maxTokens}
                    onChange={event => setMaxTokens(Number(event.target.value))}
                  />
                  <span className="text-xs text-[var(--color-ink-muted)]"><CodeText text={tokenHint(maxTokens, model.max_output_tokens, capability?.max_output_tokens.value)} /></span>
                </label>
                {supportsContextWindow && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.contextWindow}</span>
                    <NumberInput inputClassName={`${fieldInputClass} font-mono text-sm`} min={0} step={1} required value={contextWindow}
                      onChange={event => setContextWindow(Number(event.target.value))} />
                    <span className="text-xs text-[var(--color-ink-muted)]"><CodeText text={tokenHint(contextWindow, model.context_window, capability?.context_window.value)} /></span>
                  </label>
                )}
                <fieldset>
                  <legend className="mb-1.5 text-xs font-semibold text-[var(--color-ink)]">{ui.inputModalities}</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    <Checkbox label={ui.onlyTextInput} checked={modalities.length === 1 && modalities[0] === 'text'}
                      onCheckedChange={checked => setModalities(checked ? ['text'] : [])} />
                    {INPUT_MODALITIES.map(mode => (
                      <Checkbox key={mode} label={ui[mode]} checked={modalities.includes(mode)}
                        onCheckedChange={checked => setModalities(current => checked ? [...current.filter(value => value !== 'text'), mode] : current.filter(value => value !== mode))} />
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-ink-muted)]">{ui.autoInputHint}</p>
                </fieldset>
              </>}
              <PendingEditsProvider value={pending}>
                <ConfigFields fields={extra} value={advanced} original={original} path={['models']} messages={messages} missing={[]}
                  onChange={next => {
                    latest.current = next as Record<string, unknown>;
                    setAdvanced(latest.current);
                  }} />
              </PendingEditsProvider>
            </div>
          </Disclosure>}
        </fieldset>
      </form>
    </Dialog>
  );
}
