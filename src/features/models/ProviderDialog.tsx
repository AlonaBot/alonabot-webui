import { useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { testProviderKeys, type ProviderKeyResult } from '../../api/agent';
import type { ConfigSnapshot } from '../../api/config';
import { templateText } from '../../i18n/catalog';
import { useUI } from '../../i18n/UI';
import {
  buildReplaceModelsPatch,
  editingConfig,
  modelSchema,
  parseModels,
  parseProviders,
  providerDefaults,
  type ConfiguredProvider,
} from './modelConfig';
import { fieldsFromSchema } from '../../schema/model';
import { equalConfigValue, isSecretSet, MissingSecretsError } from '../../schema/patch';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Select } from '../../ui/Select';

export interface ProviderDialogProps {
  readonly agentId: string;
  readonly snapshot: ConfigSnapshot;
  readonly messages: Record<string, unknown>;
  /** 有值时编辑这个提供商的连接，否则新建。 */
  readonly provider?: ConfiguredProvider;
  /** 打开时直接进入删除确认。 */
  readonly deleting?: boolean;
  readonly busy: boolean;
  readonly onClose: () => void;
  /** 保存补丁；added 为新建提供商的名称，便于接着打开模型选择。 */
  readonly onSave: (patch: Record<string, unknown>, added?: string) => Promise<void>;
}

const fieldInputClass =
  'h-10 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-input-bg)] px-3.5 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-all placeholder:text-[var(--color-ink-muted)] hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] read-only:opacity-75 disabled:bg-[var(--color-input-bg-disabled)] disabled:opacity-55';

function SecretInput({
  value,
  label,
  disabled,
  required,
  onChange,
}: {
  readonly value: unknown;
  readonly label: string;
  readonly disabled: boolean;
  readonly required?: boolean;
  readonly onChange: (value: string) => void;
}): JSX.Element {
  const ui = useUI();
  const [visible, setVisible] = useState(false);
  const textValue = typeof value === 'string' ? value : '';
  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <input
        className={`${fieldInputClass} pr-10 font-mono text-[13px]`}
        aria-label={label}
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        disabled={disabled}
        required={required}
        pattern=".*\S.*"
        value={textValue}
        placeholder={isSecretSet(value) ? ui.secretKeep : undefined}
        onChange={event => onChange(event.target.value)}
      />
      <button
        type="button"
        disabled={disabled || !textValue}
        aria-label={visible ? ui.hideSecret : ui.showSecret}
        onClick={() => setVisible(current => !current)}
        className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)] disabled:pointer-events-none disabled:opacity-40"
      >
        {visible ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
      </button>
    </div>
  );
}

/**
 * ProviderDialog 管理单个模型提供商的连接配置（预设、名称、协议、地址与密钥），
 * 模型清单在保存后由 ModelPickerDialog 单独勾选管理。
 */
export function ProviderDialog({
  agentId,
  snapshot,
  messages,
  provider,
  deleting = false,
  busy,
  onClose,
  onSave,
}: ProviderDialogProps): JSX.Element {
  const ui = useUI();
  const fields = useMemo(() => fieldsFromSchema(modelSchema(snapshot.schema)), [snapshot.schema]);
  const templates = fields.find(field => field.key === 'providers')?.templates ?? [];
  const config = editingConfig(snapshot);
  const rows = (config.providers ?? []) as Record<string, ConfiguredProvider>[];
  const editIndex = provider ? parseProviders(config).findIndex(entry => entry.name === provider.name) : -1;
  const [templateKey, setTemplateKey] = useState(() =>
    editIndex >= 0 ? Object.keys(rows[editIndex])[0] : (templates[0]?.key ?? ''),
  );
  const [connection, setConnection] = useState<Record<string, unknown>>(() =>
    provider ? { ...provider } : templates[0] ? providerDefaults(templates[0]) : {},
  );
  const [confirmDelete, setConfirmDelete] = useState(deleting);
  const [reenter, setReenter] = useState(false);
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [keys, setKeys] = useState(() => (provider?.api_keys ?? []).map(({ key }, id) => ({ id, key })));
  const nextId = useRef(keys.length);
  const [testing, setTesting] = useState<number | 'all' | null>(null);
  const [results, setResults] = useState<ProviderKeyResult[]>([]);
  const dirty = !provider || !equalConfigValue(connection, provider) || keys.length !== (provider.api_keys?.length ?? 0)
    || keys.some(({ id, key }, index) => id !== index || !equalConfigValue(key, provider.api_keys?.[index].key));
  const needsKey = connection.protocol !== 'ollama-chat' && keys.length === 0;

  const template = templates.find(entry => entry.key === templateKey);
  const ownModels = provider ? parseModels(config).filter(model => model.provider === provider.name) : [];

  const testHint = dirty ? ui.saveBeforeKeyTest : snapshot.pending ? ui.pendingReloadNotice
    : !ownModels.some(model => model.type === 'chat') ? ui.keyTestNeedsChat : null;
  const canTest = !testHint && testing === null && !busy;
  const test = async (index: number | 'all'): Promise<void> => {
    setTesting(index);
    setError(null);
    setResults(previous => previous.filter(result => index !== 'all' && result.key_index !== index));
    try {
      const response = await testProviderKeys(agentId, {
        provider: String(connection.name), key_index: index === 'all' ? undefined : index,
      });
      setResults(previous => [...previous, ...response.results]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setTesting(null);
    }
  };

  const move = (from: number, to: number): void => {
    const reordered = [...keys];
    reordered.splice(to, 0, ...reordered.splice(from, 1));
    setKeys(reordered);
  };

  const masked = rows.flatMap((row, index) =>
    index === editIndex
      ? []
      : Object.entries(row).flatMap(([key, values]) =>
          (values.api_keys ?? []).flatMap((entry, position) => isSecretSet(entry.key)
            ? [{ name: `${values.name} · ${ui.providerApiKey} ${position + 1}`, path: `${index}/${key}/${position}` }] : []),
        ),
  );

  const update = (key: string, value: string | number): void => {
    setConnection(current => ({ ...current, [key]: value }));
    setError(null);
  };

  const providersWith = (own?: Record<string, unknown>): Record<string, Record<string, unknown>>[] =>
    rows.flatMap((row, index) => {
      if (index === editIndex) return own ? [{ [templateKey]: own }] : [];
      return [
        Object.fromEntries(
          Object.entries(row).map(([key, values]) => [
            key,
            {
              ...values,
              ...(values.api_keys && { api_keys: values.api_keys.map((entry, position) => ({
                key: secretValues[`${index}/${key}/${position}`] ?? entry.key,
              })) }),
            },
          ]),
        ),
      ];
    });

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    const name = String(connection.name ?? '').trim();
    const models = parseModels(config);
    try {
      if (confirmDelete && provider) {
        await onSave(
          buildReplaceModelsPatch(
            snapshot,
            models.filter(model => model.provider !== provider.name),
            providersWith(),
          ),
        );
        return;
      }
      if (!provider && parseProviders(config).some(existing => existing.name === name)) {
        setError(ui.duplicateProviderName);
        return;
      }
      if (needsKey || (dirty && keys.some(entry => isSecretSet(entry.key)))) {
        setError(needsKey ? ui.keyMinimum : ui.providerKeyRequired);
        setReenter(true);
        return;
      }
      const own = dirty ? { ...connection, name, api_keys: keys.map(({ key }) => ({ key })) } : connection;
      const list = provider ? providersWith(own) : [...providersWith(), { [templateKey]: own }];
      await onSave(buildReplaceModelsPatch(snapshot, models, list), provider ? undefined : name);
    } catch (caught: unknown) {
      if (caught instanceof MissingSecretsError) {
        setReenter(true);
        setError(ui.missingSecrets);
      } else {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    }
  };

  const formID = 'provider-dialog-form';
  const title = confirmDelete ? ui.deleteProvider : provider ? ui.editConnection : ui.addProviderTitle;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose();
      }}
      title={title}
      size="md"
      dismissible={!busy}
      footer={
        <>
          {provider && !confirmDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-[var(--color-danger)] hover:bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)]"
              icon={<Trash2 size={15} />}
              disabled={busy}
              onClick={() => {
                setConfirmDelete(true);
                setError(null);
              }}
            >
              {ui.deleteProvider}
            </Button>
          )}
          <Button onClick={confirmDelete && !deleting ? () => setConfirmDelete(false) : onClose} disabled={busy}>
            {ui.cancel}
          </Button>
          <Button type="submit" form={formID} variant={confirmDelete ? 'danger' : 'primary'} loading={busy} disabled={testing !== null}>
            {confirmDelete ? ui.deleteProviderConfirm : provider ? ui.save : ui.add}
          </Button>
        </>
      }
    >
      <form id={formID} onSubmit={event => void submit(event)}>
        <fieldset disabled={busy || testing !== null} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          {error && <Alert compact tone="danger" title={error} />}

          {confirmDelete ? (
            <Alert
              compact
              tone="danger"
              title={ui.deleteProvider}
              description={ui.deleteProviderHint
                .replace('{name}', provider?.name ?? '')
                .replace('{count}', String(ownModels.length))}
            />
          ) : (
            <>
              {!provider && templates.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.providerPreset}</span>
                  <Select
                    variant="outline"
                    size="md"
                    className="h-10 w-full rounded-xl px-3.5"
                    aria-label={ui.providerPreset}
                    value={templateKey}
                    disabled={busy}
                    options={templates.map(entry => ({
                      value: entry.key,
                      label: templateText(messages, entry).name,
                    }))}
                    onValueChange={key => {
                      setTemplateKey(key);
                      setKeys([]);
                      const picked = templates.find(entry => entry.key === key);
                      if (picked) setConnection(providerDefaults(picked));
                      setError(null);
                    }}
                  />
                </div>
              )}

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.providerName}</span>
                <input
                  className={fieldInputClass}
                  required
                  readOnly={Boolean(provider)}
                  value={String(connection.name ?? '')}
                  onChange={event => update('name', event.target.value)}
                />
              </label>

              {templateKey === 'custom' && template && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.providerProtocol}</span>
                  <Select
                    variant="outline"
                    size="md"
                    className="h-10 w-full rounded-xl px-3.5"
                    aria-label={ui.providerProtocol}
                    value={String(connection.protocol ?? '')}
                    disabled={busy}
                    options={(template.children.find(field => field.key === 'protocol')?.options ?? []).map(value => ({
                      value,
                      label: value,
                    }))}
                    onValueChange={value => update('protocol', value)}
                  />
                </div>
              )}

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.providerBaseUrl}</span>
                <input
                  className={`${fieldInputClass} font-mono text-[13px]`}
                  required
                  value={String(connection.base_url ?? '')}
                  onChange={event => update('base_url', event.target.value)}
                />
              </label>

              <section className="flex flex-col gap-2" aria-label={ui.providerApiKey}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-auto text-xs font-semibold">{ui.providerApiKey}</span>
                  <Button size="sm" icon={<Plus size={14} />} onClick={() => setKeys([...keys, { id: nextId.current++, key: '' }])}>{ui.addKey}</Button>
                  <Button size="sm" variant="soft" disabled={!canTest || needsKey} loading={testing === 'all'} onClick={() => void test('all')}>{ui.testAllKeys}</Button>
                </div>
                {keys.map(({ id, key }, index) => {
                  const number = index + 1;
                  const result = !dirty && results.find(entry => entry.key_index === number);
                  return (
                    <div key={id}>
                      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-1 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                        <span className="w-6 text-xs tabular-nums">{number}</span>
                        <SecretInput value={key} label={`${ui.providerApiKey} ${number}`} disabled={busy}
                          required={!isSecretSet(key)}
                          onChange={value => setKeys(keys.map(row => row.id === id ? { id, key: value } : row))} />
                        <div className="col-span-2 ml-auto flex items-center gap-1 sm:col-span-1">
                          <Button variant="soft" size="sm" loading={testing === number} disabled={!canTest}
                            aria-label={`${ui.testModel} ${ui.providerApiKey} ${number}`} onClick={() => void test(number)}>{ui.testModel}</Button>
                          <Button variant="ghost" size="sm" iconOnly title={ui.moveKeyUp} aria-label={`${ui.moveKeyUp} ${number}`}
                            disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp size={15} /></Button>
                          <Button variant="ghost" size="sm" iconOnly title={ui.moveKeyDown} aria-label={`${ui.moveKeyDown} ${number}`}
                            disabled={number === keys.length} onClick={() => move(index, index + 1)}><ArrowDown size={15} /></Button>
                          <Button variant="ghost" size="sm" iconOnly title={ui.deleteKey} aria-label={`${ui.deleteKey} ${number}`}
                            onClick={() => setKeys(keys.filter(row => row.id !== id))}><Trash2 size={15} /></Button>
                        </div>
                      </div>
                      {dirty && isSecretSet(key) && <p className="ml-7 text-xs text-[var(--color-ink-muted)]">{ui.originalKey.replace('{n}', String(id + 1))}</p>}
                      {result && <p role="status" className={`ml-7 text-xs ${result.ok ? 'text-[var(--color-success)]' : 'text-[var(--color-danger)]'}`}>
                        {result.ok ? ui.testSuccess : ui.testFailed} · {result.duration_ms} ms {result.description}
                      </p>}
                    </div>
                  );
                })}
                {!dirty && !keys.length && results.map(result => <p key={result.key_index} role="status" className="text-xs">
                  {result.ok ? ui.testSuccess : ui.testFailed} · {result.duration_ms} ms {result.description}
                </p>)}
                {needsKey && <p className="text-xs text-[var(--color-ink-muted)]">{ui.keyMinimum}</p>}
                {testHint && <p className="text-xs text-[var(--color-ink-muted)]">{testHint}</p>}
              </section>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">{ui.keyOrder}</span>
                  <Select variant="outline" aria-label={ui.keyOrder} value={String(connection.key_order ?? 'ordered')}
                    options={[{ value: 'ordered', label: ui.keysOrdered }, { value: 'round_robin', label: ui.keysRotating }]}
                    onValueChange={value => update('key_order', value)} />
                  <p className="text-xs text-[var(--color-ink-muted)]">{ui.keyOrderHint}</p>
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">{ui.maxAttempts}</span>
                  <input type="number" required min={1} step={1} className={fieldInputClass} value={String(connection.max_attempts ?? 3)}
                    onChange={event => update('max_attempts', event.target.value === '' ? '' : event.target.valueAsNumber)} />
                  <span className="text-xs text-[var(--color-ink-muted)]">{ui.attemptsHint}</span>
                </label>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">{ui.providerCooldown}</span>
                <Select variant="outline" aria-label={ui.providerCooldown} value={String(connection.cooldown ?? 'inherit')}
                  options={[{ value: 'inherit', label: ui.cooldownInherit }, { value: 'enabled', label: ui.cooldownOn }, { value: 'disabled', label: ui.cooldownOff }]}
                  onValueChange={value => update('cooldown', value)} />
                <p className="text-xs text-[var(--color-ink-muted)]">{ui.cooldownHint}</p>
              </div>
            </>
          )}

          {reenter && masked.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/50 p-3.5">
              <p className="m-0 text-xs text-[var(--color-ink-muted)]">{ui.missingSecrets}</p>
              {masked.map(secret => (
                <div className="flex flex-col gap-1.5" key={secret.path}>
                  <span className="text-xs font-semibold text-[var(--color-ink)]">{secret.name}</span>
                  <SecretInput
                    value={secretValues[secret.path] ?? { $secret_set: true }}
                    label={secret.name}
                    disabled={busy}
                    required
                    onChange={value => setSecretValues(current => ({ ...current, [secret.path]: value }))}
                  />
                </div>
              ))}
            </div>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
