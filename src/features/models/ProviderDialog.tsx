import { useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { testProviderKeys, type ProviderKeyResult } from '../../api/agent';
import type { PluginConfig } from '../../api/config';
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
  type ProviderHeader,
} from './modelConfig';
import { fieldsFromSchema } from '../../schema/model';
import { equalConfigValue, isSecretSet, MissingSecretsError } from '../../schema/patch';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Select } from '../../ui/Select';
import { Switch } from '../../ui/Switch';

const reservedHeaders = new Set([
  'authorization', 'proxy-authorization', 'x-api-key', 'x-goog-api-key',
  'content-type', 'content-length', 'accept', 'host',
]);

function hasConnectionSettings(values: Record<string, unknown>): boolean {
  return Boolean(values.timeout || values.stream === false || (values.headers as ProviderHeader[] | undefined)?.length
    || values.extra_body || (values.proxy && values.proxy !== 'inherit') || isSecretSet(values.proxy_url));
}

function validBody(text: string): boolean {
  if (!text) return true;
  try {
    const body: unknown = JSON.parse(text);
    return body !== null && typeof body === 'object' && !Array.isArray(body);
  } catch {
    return false;
  }
}

function validProxy(text: string): boolean {
  if (!/^(https?|socks5):\/\/[^/\s]/i.test(text)) return false;
  try {
    return Boolean(new URL(text).hostname);
  } catch {
    return false;
  }
}

export interface ProviderDialogProps {
  readonly agentId: string;
  readonly pluginConfig: PluginConfig;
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
  placeholder,
  invalid,
  onChange,
}: {
  readonly value: unknown;
  readonly label: string;
  readonly disabled: boolean;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly invalid?: boolean;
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
        pattern={required ? '.*\\S.*' : undefined}
        aria-invalid={invalid}
        value={textValue}
        placeholder={isSecretSet(value) ? ui.secretKeep : placeholder}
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
  pluginConfig,
  messages,
  provider,
  deleting = false,
  busy,
  onClose,
  onSave,
}: ProviderDialogProps): JSX.Element {
  const ui = useUI();
  const fields = useMemo(() => fieldsFromSchema(modelSchema(pluginConfig.schema)), [pluginConfig.schema]);
  const templates = fields.find(field => field.key === 'providers')?.templates ?? [];
  const config = editingConfig(pluginConfig);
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
  const headers = (connection.headers ?? []) as ProviderHeader[];
  const [headerIds, setHeaderIds] = useState(() => headers.map((_, index) => index));
  const nextHeaderId = useRef(headers.length);
  const body = String(connection.extra_body ?? '');
  const [bodyTouched, setBodyTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const custom = connection.proxy === 'custom';
  const proxyError = custom && !isSecretSet(connection.proxy_url) && !validProxy(String(connection.proxy_url ?? ''));
  const headerNames = headers.map(header => header.name.toLowerCase());
  const headerErrors = headers.map(({ name }, index) => {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) return ui.invalidHeader;
    if (reservedHeaders.has(headerNames[index])) return ui.reservedHeader;
    return headerNames.indexOf(headerNames[index]) !== index ? ui.duplicateHeader : null;
  });
  const details = useRef<HTMLDetailsElement>(null);
  const [expanded, setExpanded] = useState(() => hasConnectionSettings(connection));
  const missingConnection = (custom && isSecretSet(connection.proxy_url)) || headers.some(header => isSecretSet(header.value));
  const bodyError = (submitted || bodyTouched) && !validBody(body);
  const [testing, setTesting] = useState<number | 'all' | null>(null);
  const [results, setResults] = useState<ProviderKeyResult[]>([]);
  const dirty = !provider || !equalConfigValue(connection, provider) || keys.length !== (provider.api_keys?.length ?? 0)
    || keys.some(({ id, key }, index) => id !== index || !equalConfigValue(key, provider.api_keys?.[index].key));
  const needsKey = connection.protocol !== 'ollama-chat' && keys.length === 0;

  const template = templates.find(entry => entry.key === templateKey);
  const ownModels = provider ? parseModels(config).filter(model => model.provider === provider.name) : [];

  const testHint = dirty ? ui.saveBeforeKeyTest : pluginConfig.pending ? ui.pendingReloadNotice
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
          [
            ...(values.api_keys ?? []).map((entry, position) => ({ value: entry.key, label: `${ui.providerApiKey} ${position + 1}`, field: `api_keys/${position}` })),
            { value: values.proxy_url, label: ui.providerProxyUrl, field: 'proxy_url' },
            ...(values.headers ?? []).map((entry, position) => ({ value: entry.value, label: `${ui.headerValue} · ${entry.name}`, field: `headers/${position}` })),
          ].filter(entry => isSecretSet(entry.value)).map(({ label, field }) => ({ name: `${values.name} · ${label}`, path: `${index}/${key}/${field}` })),
        ),
  );

  const update = (key: string, value: string | number | boolean | ProviderHeader[]): void => {
    setConnection(current => ({ ...current, [key]: value }));
    setError(null);
  };

  const updateHeader = (index: number, change: Partial<ProviderHeader>): void => {
    update('headers', headers.map((header, i) => i === index ? { ...header, ...change } : header));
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
                key: secretValues[`${index}/${key}/api_keys/${position}`] ?? entry.key,
              })) }),
              ...(isSecretSet(values.proxy_url) && { proxy_url: secretValues[`${index}/${key}/proxy_url`] ?? values.proxy_url }),
              ...(values.headers && { headers: values.headers.map((header, position) => ({
                ...header, value: secretValues[`${index}/${key}/headers/${position}`] ?? header.value,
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
            pluginConfig,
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
      setSubmitted(true);
      if (proxyError || headerErrors.some(Boolean) || !validBody(body) || (dirty && missingConnection)) {
        setExpanded(true);
        if (details.current) details.current.open = true;
        setReenter(dirty);
        details.current?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (needsKey || (dirty && keys.some(entry => isSecretSet(entry.key)))) {
        setError(needsKey ? ui.keyMinimum : ui.providerKeyRequired);
        setReenter(true);
        return;
      }
      const own: Record<string, unknown> = dirty ? { ...connection, name, api_keys: keys.map(({ key }) => ({ key })) } : connection;
      if (dirty && !custom) delete own.proxy_url;
      const list = provider ? providersWith(own) : [...providersWith(), { [templateKey]: own }];
      await onSave(buildReplaceModelsPatch(pluginConfig, models, list), provider ? undefined : name);
    } catch (caught: unknown) {
      if (caught instanceof MissingSecretsError) {
        setReenter(true);
        setError(ui.reenterProviderSecrets);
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
                      if (picked) {
                        const defaults = providerDefaults(picked);
                        setConnection(defaults);
                        setExpanded(hasConnectionSettings(defaults));
                        setHeaderIds(((defaults.headers ?? []) as ProviderHeader[]).map(() => nextHeaderId.current++));
                        setBodyTouched(false);
                        setSubmitted(false);
                      }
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
              <details ref={details} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}
                className="border-t border-[var(--color-line)] pt-3">
                <summary className="cursor-pointer text-sm font-semibold">{ui.providerConnection}</summary>
                <div className="mt-3 flex flex-col gap-4">
                  {submitted && dirty && missingConnection && <Alert compact tone="danger" title={ui.reenterProviderSecrets} />}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold">{ui.providerTimeout}</span>
                      <input type="number" required min={0} step={1} className={fieldInputClass} value={String(connection.timeout ?? 0)}
                        onChange={event => update('timeout', event.target.value === '' ? '' : event.target.valueAsNumber)} />
                      <span className="text-xs text-[var(--color-ink-muted)]">{ui.providerTimeoutHint}</span>
                    </label>
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-semibold">{ui.providerProxy}</span>
                      <Select variant="outline" aria-label={ui.providerProxy} value={String(connection.proxy ?? 'inherit')}
                        options={[{ value: 'inherit', label: ui.proxyInherit }, { value: 'direct', label: ui.proxyDirect }, { value: 'custom', label: ui.proxyCustom }]}
                        onValueChange={value => update('proxy', value)} />
                    </div>
                  </div>
                  {custom && <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">{ui.providerProxyUrl}</span>
                    <SecretInput label={ui.providerProxyUrl} disabled={busy} value={connection.proxy_url} required={!isSecretSet(connection.proxy_url)}
                      invalid={submitted && (proxyError || (dirty && isSecretSet(connection.proxy_url)))} onChange={value => update('proxy_url', value)} />
                    {submitted && proxyError && <p role="alert" className="text-xs text-[var(--color-danger)]">{ui.proxyUrlHint}</p>}
                  </div>}
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="provider-stream" className="text-xs font-semibold">{ui.providerStream}</label>
                    <Switch id="provider-stream" checked={connection.stream !== false} onCheckedChange={value => update('stream', value)} />
                  </div>
                  <section aria-label={ui.providerHeaders} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{ui.providerHeaders}</span>
                      <Button size="sm" icon={<Plus size={14} />} onClick={() => {
                        setHeaderIds([...headerIds, nextHeaderId.current++]);
                        update('headers', [...headers, { name: '', value: '' }]);
                      }}>{ui.addHeader}</Button>
                    </div>
                    {headers.map((header, index) => {
                      const error = (submitted || header.name) && headerErrors[index];
                      const errorId = `header-error-${headerIds[index]}`;
                      return <div key={headerIds[index]}>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
                          <input className={`${fieldInputClass} col-span-2 sm:col-span-1`} required aria-label={`${ui.headerName} ${index + 1}`}
                            placeholder={ui.headerName} value={header.name} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
                            onChange={event => updateHeader(index, { name: event.target.value })} />
                          <SecretInput label={`${ui.headerValue} ${index + 1}`} placeholder={ui.headerValue} disabled={busy} value={header.value}
                            invalid={submitted && dirty && isSecretSet(header.value)} onChange={value => updateHeader(index, { value })} />
                          <Button variant="ghost" size="sm" iconOnly title={ui.deleteHeader} aria-label={`${ui.deleteHeader} ${index + 1}`}
                            onClick={() => {
                              setHeaderIds(headerIds.filter((_, i) => i !== index));
                              update('headers', headers.filter((_, i) => i !== index));
                            }}><Trash2 size={15} /></Button>
                        </div>
                        {error && <p id={errorId} role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
                      </div>;
                    })}
                  </section>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">{ui.providerExtraBody}</span>
                    <textarea rows={4} spellCheck={false} className={`${fieldInputClass} min-h-24 resize-y py-2 font-mono`}
                      value={body} aria-invalid={bodyError} onBlur={() => setBodyTouched(true)}
                      onChange={event => update('extra_body', event.target.value)} />
                    {bodyError && <span role="alert" className="text-xs text-[var(--color-danger)]">{ui.invalidExtraBody}</span>}
                    <span className="text-xs text-[var(--color-ink-muted)]">{ui.extraBodyHint}</span>
                  </label>
                </div>
              </details>
            </>
          )}

          {reenter && masked.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/50 p-3.5">
              <p className="m-0 text-xs text-[var(--color-ink-muted)]">{ui.reenterProviderSecrets}</p>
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
