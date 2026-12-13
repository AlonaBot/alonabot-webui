import { useState, type FormEvent, type JSX } from 'react';
import type { PluginConfig } from '../../api/config';
import { useUI } from '../../i18n/UI';
import {
  buildUpdateModelPatch,
  editingConfig,
  INPUT_MODALITIES,
  MODEL_TYPES,
  modelSchema,
  parseModels,
  parseProviders,
  type ConfiguredModel,
  type ModelType,
} from './modelConfig';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Dialog } from '../../ui/Dialog';
import { Select } from '../../ui/Select';
import { fieldsFromSchema } from '../../schema/model';

export interface ModelDialogProps {
  readonly model: ConfiguredModel;
  readonly pluginConfig: PluginConfig;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
  readonly onSave: (patch: Record<string, unknown>) => Promise<void>;
}

const fieldInputClass =
  'h-10 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-input-bg)] px-3.5 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-all placeholder:text-[var(--color-ink-muted)] hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] disabled:bg-[var(--color-input-bg-disabled)] disabled:opacity-55';

/** 编辑单个已配置模型的名称、远端模型 ID、归属提供商、类型与上下文参数。 */
export function ModelDialog({ model, pluginConfig, busy, error, onClose, onSave }: ModelDialogProps): JSX.Element {
  const ui = useUI();
  const [name, setName] = useState(model.name);
  const [remote, setRemote] = useState(model.model);
  const [provider, setProvider] = useState(model.provider);
  const [type, setType] = useState(model.type);
  const [modalities, setModalities] = useState(model.input_modalities ?? []);
  const [maxTokens, setMaxTokens] = useState<number | undefined>(model.max_tokens);
  const [contextWindow, setContextWindow] = useState(model.context_window ?? 0);
  const [localError, setLocalError] = useState<string | null>(null);

  const labels: Readonly<Record<ModelType, string>> = {
    chat: ui.tabChat,
    speech_to_text: ui.tabSpeechToText,
    text_to_speech: ui.tabTextToSpeech,
    embedding: ui.tabEmbedding,
    rerank: ui.tabRerank,
    decision: ui.tabDecision,
  };
  const config = editingConfig(pluginConfig);
  const supportsContextWindow = fieldsFromSchema(modelSchema(pluginConfig.schema))
    .some(field => field.key === 'models' && field.children?.some(child => child.key === 'context_window') === true);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setLocalError(null);
    if (!name.trim() || parseModels(config).some(entry => entry.name !== model.name && entry.name === name.trim())) {
      setLocalError(ui.duplicateModelName);
      return;
    }
    if (type === 'chat' && supportsContextWindow && (!Number.isInteger(contextWindow) || contextWindow < 0 || contextWindow > 0 && contextWindow <= (maxTokens ?? 0))) {
      setLocalError(ui.contextWindowInvalid);
      return;
    }
    try {
      void onSave(
        buildUpdateModelPatch(pluginConfig, model.name, {
          name: name.trim(),
          model: remote.trim(),
          provider,
          type,
          ...(type === 'chat'
            ? { input_modalities: modalities, ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}), ...(supportsContextWindow ? { context_window: contextWindow } : {}) }
            : {}),
        }),
      );
    } catch (caught: unknown) {
      setLocalError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const formID = 'model-dialog-form';
  const activeError = localError ?? error;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
      title={ui.editModel}
      size="md"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {ui.cancel}
          </Button>
          <Button type="submit" form={formID} variant="primary" loading={busy}>
            {ui.save}
          </Button>
        </>
      }
    >
      <form id={formID} onSubmit={submit}>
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
              className={`${fieldInputClass} font-mono text-[13px]`}
              required
              value={remote}
              onChange={event => setRemote(event.target.value)}
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.modelProvider}</span>
              <Select
                variant="outline"
                size="md"
                className="h-10 w-full rounded-xl px-3.5"
                aria-label={ui.modelProvider}
                value={provider}
                options={parseProviders(config).map(entry => ({ value: entry.name, label: entry.name }))}
                onValueChange={setProvider}
                disabled={busy}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.modelType}</span>
              <Select
                variant="outline"
                size="md"
                className="h-10 w-full rounded-xl px-3.5"
                aria-label={ui.modelType}
                value={type}
                options={MODEL_TYPES.map(value => ({ value, label: labels[value] }))}
                onValueChange={value => setType(value as ModelType)}
                disabled={busy}
              />
            </div>
          </div>

          {type === 'chat' && (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.maxOutputTokens}</span>
                <input
                  className={`${fieldInputClass} tabular-nums font-mono text-[13px]`}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  required={model.max_tokens !== undefined}
                  value={maxTokens ?? ''}
                  onChange={event =>
                    setMaxTokens(event.target.value === '' ? undefined : Number(event.target.value))
                  }
                />
              </label>
              {supportsContextWindow && (
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.contextWindow}</span>
                  <input className={`${fieldInputClass} tabular-nums font-mono text-[13px]`} type="number" min={0} step={1} required value={contextWindow}
                    onChange={event => setContextWindow(Number(event.target.value))} />
                  <span className="text-xs text-[var(--color-ink-muted)]">{ui.contextWindowHint}</span>
                </label>
              )}
              <fieldset>
                <legend className="mb-1.5 text-xs font-semibold text-[var(--color-ink)]">{ui.inputModalities}</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {INPUT_MODALITIES.map(mode => (
                    <Checkbox key={mode} label={ui[mode]} checked={modalities.includes(mode)}
                      onCheckedChange={checked => setModalities(current => checked ? [...current, mode] : current.filter(value => value !== mode))} />
                  ))}
                </div>
              </fieldset>
            </>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
