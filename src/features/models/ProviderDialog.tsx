import { useCallback, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2, Zap } from 'lucide-react';
import { discoverAgentModels, testProviderKeys } from '@/api/agent';
import { revealPluginSecret, type PluginConfig } from '@/api/config';
import { SecretInput } from '@/components/SecretInput';
import { SecretReadError, useSavedSecrets } from '@/components/SecretReveal';
import { DraftScopeProvider, useCurrentDraftScope, useDraft, useDraftScope } from '@/components/UnsavedChanges';
import { templateText } from '@i18n/catalog';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import {
  buildDeleteProviderPatch,
  buildSaveProviderPatch,
  editingConfig,
  modelSchema,
  parseModels,
  parseProviders,
  providerDefaults,
  providerRows,
  supportsModelType,
  type ConfiguredProvider,
  type ModelType,
  type ProviderHeader,
} from './modelConfig';
import { fieldsFromSchema } from '@/schema/model';
import { equalConfigValue, isSecretSet } from '@/schema/patch';
import { Alert } from '@/ui/Alert';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Disclosure } from '@/ui/Disclosure';
import { NumberInput } from '@/ui/NumberInput';
import { Select } from '@/ui/Select';
import { Switch } from '@/ui/Switch';
import { Textarea } from '@/ui/Textarea';
import styles from './Models.module.css';
import { ProviderLabel } from './ProviderLogo';
import { TestState } from './TestState';
import { checkModelConfig, StaleConfigError } from './modelSave';
import { toast } from '@/ui/toast';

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

/** 可自填地址与协议的预设，由 Agent 的配置 Schema 定义。 */
const CUSTOM_TEMPLATE = 'custom';
const TYPESAFE_TEMPLATE = 'typesafe';
const TYPESAFE_BASE_URL = 'https://api.typesafe.ai/v1';

/** 一行 API Key；id 小于已保存数量时就是它原来的下标。 */
interface KeyRow {
  readonly id: number;
  readonly key: unknown;
}

/** 不属于某一行 Key 的检查结果：无 Key 的连接，或已保存的提供商整体。 */
const CONNECTION_ROW = -1;

interface ConnectionCheck {
  /** 发起检查时的连接，草稿与它不同时结果作废。 */
  readonly protocol: unknown;
  readonly baseURL: unknown;
  readonly apiKey: unknown;
  readonly testing: boolean;
  readonly ok?: boolean;
  readonly duration_ms?: number;
  /** 有值表示只检查了连接与模型列表，没有对话。 */
  readonly models?: number;
  readonly listing: boolean;
  readonly description?: string;
  /** 本次检查没有带上的草稿设置。 */
  readonly omitted?: string;
}

function CheckResult({ check }: { readonly check: ConnectionCheck }): JSX.Element {
  const ui = useUI();
  // 供应商不支持模型列表时，请求成功也不能说明 Key 有效。
  const inconclusive = check.listing && check.ok === true && Boolean(check.description);
  const details = [
    check.description,
    check.omitted && ui.providerCheckOmitted.replace('{fields}', check.omitted),
  ].filter(Boolean);
  return (
    <div className="mt-1.5 flex flex-col items-start gap-1.5" role="status">
      <TestState
        testing={check.testing}
        ok={check.ok}
        duration_ms={check.duration_ms}
        inconclusive={inconclusive}
        label={check.listing ? (inconclusive ? ui.providerCheckUnverified : check.ok ? ui.providerCheckPassed : ui.providerCheckFailed) : undefined}
        note={check.ok && !inconclusive && check.models !== undefined ? ui.modelCount.replace('{count}', String(check.models)) : undefined}
      />
      {!check.testing && details.length > 0 && (
        <p className={cn(styles.testDetail, 'w-full')} data-tone={check.ok ? undefined : 'failed'}>{details.join('\n')}</p>
      )}
    </div>
  );
}

export interface ProviderDialogProps {
  readonly agentId: string;
  readonly pluginConfig: PluginConfig;
  readonly messages: Record<string, unknown>;
  /** 页面当前的类型标签；新建时只列能支持该类型的预设与协议。 */
  readonly modelType: ModelType | 'all';
  /** 新建时预选的模板键（来自空状态快捷提供商卡片）。 */
  readonly initialTemplateKey?: string;
  /** 有值时编辑这个提供商的连接，否则新建。 */
  readonly provider?: ConfiguredProvider;
  /** 打开时直接进入删除确认。 */
  readonly deleting?: boolean;
  readonly busy: boolean;
  readonly onClose: () => void;
  /** 保存补丁并返回是否已保存；name 为保存后的提供商名称，删除时省略。 */
  readonly onSave: (patch: Record<string, unknown>, name?: string) => Promise<boolean>;
}

const fieldInputClass =
  'h-10 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-input-bg)] px-3.5 text-sm text-[var(--color-ink)] shadow-[0_1px_2px_rgba(11,22,40,0.03)] outline-none transition-all placeholder:text-[var(--color-ink-muted)] hover:border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-control-line))] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] read-only:opacity-75 disabled:bg-[var(--color-input-bg-disabled)] disabled:opacity-55';

/**
 * ProviderDialog 管理单个模型提供商的连接配置（预设、名称、协议、地址与密钥），
 * 模型在保存后由页面上的快速添加行或 ModelPickerDialog 管理。
 */
export function ProviderDialog(props: ProviderDialogProps): JSX.Element {
  const drafts = useDraftScope();
  return <DraftScopeProvider scope={drafts}><ProviderForm key={JSON.stringify([props.agentId, props.provider?.name])} {...props} /></DraftScopeProvider>;
}

function ProviderForm({
  agentId,
  pluginConfig,
  messages,
  modelType,
  initialTemplateKey,
  provider,
  deleting = false,
  busy,
  onClose,
  onSave,
}: ProviderDialogProps): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const fields = useMemo(() => fieldsFromSchema(modelSchema(pluginConfig.schema)), [pluginConfig.schema]);
  const allTemplates = fields.find(field => field.key === 'providers')?.templates ?? [];
  const supportsTab = (protocol: unknown): boolean => provider !== undefined || modelType === 'all' || supportsModelType(String(protocol), modelType);
  const templates = allTemplates.filter(entry => entry.key === TYPESAFE_TEMPLATE ? modelType === 'decision' || modelType === 'all' : supportsTab(providerDefaults(entry).protocol));
  const customTemplate = templates.find(entry => entry.key === CUSTOM_TEMPLATE);
  const useCustomTypeSafe = (modelType === 'decision' || modelType === 'all') && customTemplate && !templates.some(entry => entry.key === TYPESAFE_TEMPLATE);
  // 优先使用外部选定的快捷模板；从类型标签进入时默认选可填任意地址的 OpenAI 兼容预设。
  const requestedTemplate = initialTemplateKey ? templates.find(entry => entry.key === initialTemplateKey) : undefined;
  const initialTemplate = requestedTemplate ?? ((modelType !== 'all' && templates.find(entry => entry.key === CUSTOM_TEMPLATE)) || templates[0]);
  const config = editingConfig(pluginConfig);
  const rows = providerRows(config);
  const editIndex = provider ? rows.findIndex(row => row && Object.values(row)[0].name === provider.name) : rows.length;
  const [templateKey, setTemplateKey] = useState(() =>
    Object.keys(rows[editIndex] ?? {})[0] ?? initialTemplate?.key ?? '',
  );
  const [connection, setConnection] = useState<Record<string, unknown>>(() =>
    provider ? { ...provider } : initialTemplate ? providerDefaults(initialTemplate) : {},
  );
  // 新建时以所选预设的初始值为准，只换预设不算修改。
  const [preset, setPreset] = useState(connection);
  const [confirmDelete, setConfirmDelete] = useState(deleting);
  const [error, setError] = useState<string | null>(null);
  const [keyRows, setKeyRows] = useState<readonly KeyRow[]>(() => provider ? (provider.api_keys ?? []).map(({ key }, id) => ({ id, key })) : [{ id: 0, key: '' }]);
  const nextId = useRef(keyRows.length);
  const headers = (connection.headers ?? []) as ProviderHeader[];
  const [headerIds, setHeaderIds] = useState(() => headers.map((_, index) => index));
  const nextHeaderId = useRef(headers.length);
  const body = String(connection.extra_body ?? '');
  const [bodyTouched, setBodyTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const custom = connection.proxy === 'custom';
  const readSecret = useCallback((signal: AbortSignal, path: string[]) =>
    revealPluginSecret(agentId, ['providers', String(editIndex), templateKey, ...path], signal),
  [agentId, editIndex, templateKey]);
  const client = useQueryClient();
  const verifyProvider = useCallback(async (signal: AbortSignal) => {
    try {
      await checkModelConfig(agentId, pluginConfig, signal);
    } catch (error) {
      if (!signal.aborted && error instanceof StaleConfigError) {
        onClose();
        toast.error(ui.staleGenerationConflict);
        void client.invalidateQueries({ queryKey: ['plugin-config', agentId] });
      }
      throw error;
    }
  }, [agentId, pluginConfig, client, onClose, ui]);
  const secrets = useSavedSecrets(deleting ? undefined : provider, readSecret, undefined, verifyProvider);
  const savedValue = (value: unknown): unknown => secrets.results.get(value)?.value ?? value;
  // 留空的行不提交，沿用旧秘密的下标按实际提交的行计算。
  const filled = ({ key }: KeyRow): boolean => isSecretSet(key) || String(key).trim() !== '';
  const filledRows = keyRows.filter(filled);
  const dirty = !provider || !equalConfigValue(connection, provider) || filledRows.length !== (provider.api_keys?.length ?? 0)
    || filledRows.some(({ id, key }, index) => id !== index || !equalConfigValue(key, provider.api_keys?.[index].key));
  // 已保存的凭据只能随原服务测试。原位保存时仍交由 Core 沿用，移位时才补回原值。
  const endpointChanged = provider !== undefined && (connection.protocol !== provider.protocol || connection.base_url !== provider.base_url);
  const keys = dirty && !endpointChanged ? keyRows.map(({ id, key }) => ({ id, key: savedValue(key) })) : keyRows;
  const filledKeys = keys.filter(filled);
  const proxyError = custom && !isSecretSet(connection.proxy_url) && !validProxy(String(connection.proxy_url ?? ''));
  const headerNames = headers.map(header => header.name.toLowerCase());
  const headerErrors = headers.map(({ name }, index) => {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) return ui.invalidHeader;
    if (reservedHeaders.has(headerNames[index])) return ui.reservedHeader;
    return headerNames.indexOf(headerNames[index]) !== index ? ui.duplicateHeader : null;
  });
  const advancedSection = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(() => hasConnectionSettings(connection));
  const mustReenterKey = ({ id, key }: KeyRow): boolean => isSecretSet(key) && (endpointChanged || filledKeys.findIndex(row => row.id === id) !== id);
  const mustReenterHeader = (header: ProviderHeader, index: number): boolean => isSecretSet(header.value) && (
    endpointChanged || header.name !== provider?.headers?.[headerIds[index]]?.name ||
    (headerIds[index] !== index && isSecretSet(savedValue(header.value)))
  );
  const mustReenterProxy = custom && isSecretSet(connection.proxy_url) && endpointChanged;
  const missingConnection = mustReenterProxy || headers.some(mustReenterHeader);
  const reenterHint = endpointChanged ? ui.reenterForEndpoint : ui.reenterForPosition;
  const bodyError = (submitted || bodyTouched) && !validBody(body);
  const [checks, setChecks] = useState<Readonly<Record<number, ConnectionCheck>>>({});
  const [testingAll, setTestingAll] = useState(false);

  const template = allTemplates.find(entry => entry.key === templateKey);
  const ownModels = provider ? parseModels(config).filter(model => model.provider === provider.name) : [];

  const missingFields = [
    !connection.protocol && ui.providerProtocol,
    !String(connection.base_url ?? '').trim() && ui.providerBaseUrl,
  ].filter(Boolean);
  // 未修改时由 Agent 测试已保存的提供商，保留逐个 Key 的对话测试。
  const chatTest = !dirty && !pluginConfig.pending && ownModels.some(model => model.type === 'chat');
  const savedCheck = !dirty && !pluginConfig.pending && !chatTest;
  const testHint = missingFields.length > 0
    ? ui.providerCheckMissing.replace('{fields}', missingFields.join(ui.listSeparator))
    : savedCheck ? ui.providerCheckSaved : dirty ? ui.providerCheckHint : null;
  const canTestKey = (key: unknown): boolean =>
    !busy && missingFields.length === 0 && (chatTest ? isSecretSet(key) : (dirty && typeof key === 'string' && key.trim() !== ''));
  const canTestAll = !busy && missingFields.length === 0 &&
    (chatTest || savedCheck || (dirty && (filledKeys.length === 0 || filledKeys.some(({ key }) => canTestKey(key)))));

  const draft = useRef({ connection, keys });
  useLayoutEffect(() => {
    draft.current = { connection, keys };
    // 关闭弹窗后，上一轮批量测试不得继续向旧连接发送剩余的 Key。
    return () => { draft.current = { connection, keys: [] }; };
  });

  /** 连接或该行 Key 改动后，旧结果与仍在途的结果都不再显示。 */
  const currentCheck = (id: number, key?: unknown): ConnectionCheck | undefined => {
    const check = checks[id];
    return check && check.protocol === connection.protocol && check.baseURL === connection.base_url && equalConfigValue(check.apiKey, key)
      ? check
      : undefined;
  };

  const runCheck = async (
    rows: readonly { readonly id: number; readonly key?: unknown }[],
    listing: boolean,
    request: () => Promise<(index: number) => Partial<ConnectionCheck>>,
  ): Promise<void> => {
    const { protocol, base_url: baseURL } = draft.current.connection;
    const started = rows.map(({ id, key }) => [id, { protocol, baseURL, apiKey: key, listing, testing: true }] as const);
    setChecks(previous => ({ ...previous, ...Object.fromEntries(started) }));
    let resultAt: (index: number) => Partial<ConnectionCheck>;
    try {
      resultAt = await request();
    } catch (caught) {
      const description = caught instanceof Error ? caught.message : String(caught);
      resultAt = () => ({ ok: false, description });
    }
    // 同一行又发起了新的检查时，丢弃这次结果。
    setChecks(previous => ({
      ...previous,
      ...Object.fromEntries(started.flatMap(([id, check], index) =>
        previous[id] === check ? [[id, { ...check, testing: false, ...resultAt(index) }]] : [])),
    }));
  };

  /** 拉取模型列表并计时；失败时保留耗时与接口返回的原因。 */
  const checkListing = (row: { readonly id: number; readonly key?: unknown }, input: Parameters<typeof discoverAgentModels>[1], omitted?: string): Promise<void> =>
    runCheck([row], true, async () => {
      const started = performance.now();
      const elapsed = (): number => Math.round(performance.now() - started);
      try {
        const response = await discoverAgentModels(agentId, input);
        const result = { ok: true, duration_ms: elapsed(), models: response.models.length, description: response.description, omitted };
        return () => result;
      } catch (caught) {
        const result = { ok: false, duration_ms: elapsed(), description: caught instanceof Error ? caught.message : String(caught), omitted };
        return () => result;
      }
    });

  const checkDraft = (id: number, key?: string): Promise<void> => {
    const current = draft.current.connection;
    const omitted = [
      (current.headers as ProviderHeader[] | undefined)?.length && ui.providerHeaders,
      String(current.extra_body ?? '').trim() && ui.providerExtraBody,
      current.proxy && current.proxy !== 'inherit' && ui.providerProxy,
    ].filter(Boolean).join(ui.listSeparator);
    return checkListing({ id, key }, {
      protocol: String(current.protocol), base_url: String(current.base_url), ...(key !== undefined && { api_key: key }),
    }, omitted);
  };

  const testKey = async (id: number, key: unknown): Promise<void> => {
    if (!chatTest) {
      await checkDraft(id, String(key));
      return;
    }
    await runCheck([{ id, key }], false, async () => {
      const { results } = await testProviderKeys(agentId, { provider: String(connection.name), key_index: filledKeys.findIndex(row => row.id === id) + 1 });
      return () => results[0];
    });
  };

  const testAll = async (): Promise<void> => {
    setTestingAll(true);
    if (chatTest) {
      const rows = filledKeys.length ? filledKeys : [{ id: CONNECTION_ROW }];
      await runCheck(rows, false, async () => {
        const { results } = await testProviderKeys(agentId, { provider: String(connection.name) });
        return index => results.find(result => result.key_index === index + 1) ?? results[index];
      });
    } else if (savedCheck) {
      await checkListing({ id: CONNECTION_ROW }, { provider: String(connection.name) });
    } else if (filledKeys.length === 0) {
      await checkDraft(CONNECTION_ROW);
    } else {
      for (const { id, key } of filledKeys) {
        // 只测试点击时选定的地址和 Key，避免把后续密钥发往编辑中的新地址。
        const current = draft.current;
        if (current.connection.protocol !== connection.protocol || current.connection.base_url !== connection.base_url) break;
        if (typeof key === 'string' && current.keys.some(row => row.id === id && row.key === key)) await checkDraft(id, key);
      }
    }
    setTestingAll(false);
  };

  const connectionCheck = currentCheck(CONNECTION_ROW);

  const changeKeys = (next: readonly KeyRow[]): void => {
    setKeyRows(next);
    setError(null);
  };

  const move = (from: number, to: number): void => {
    const reordered = [...keyRows];
    reordered.splice(to, 0, ...reordered.splice(from, 1));
    changeKeys(reordered);
  };

  const update = (key: string, value: string | number | boolean | ProviderHeader[]): void => {
    setConnection(current => ({ ...current, [key]: value }));
    setError(null);
  };

  const updateHeader = (index: number, change: Partial<ProviderHeader>): void => {
    update('headers', headers.map((header, i) => i === index ? { ...header, ...change } : header));
  };

  const save = async (): Promise<boolean> => {
    setError(null);
    setConfirmDelete(false);
    if (provider && !dirty) {
      onClose();
      return true;
    }
    const name = String(connection.name ?? '').trim();
    try {
      if (!name || missingFields.length) {
        setError((!name ? ui.providerName : missingFields.join(ui.listSeparator)) + ' · ' + ui.required);
        return false;
      }
      if (name !== provider?.name && parseProviders(config).some(existing => existing.name === name)) {
        setError(ui.duplicateProviderName);
        return false;
      }
      setSubmitted(true);
      if (proxyError || headerErrors.some(Boolean) || !validBody(body) || missingConnection) {
        setExpanded(true);
        advancedSection.current?.scrollIntoView({ block: 'nearest' });
        return false;
      }
      if (keys.some(mustReenterKey)) {
        setError(reenterHint);
        return false;
      }
      const own = {
        ...connection, name,
        api_keys: filledRows.map(({ id, key }, index) => ({ key: id === index ? key : savedValue(key) })),
        headers: headers.map((header, index) => headerIds[index] === index ? header : { ...header, value: savedValue(header.value) }),
        proxy_url: custom ? connection.proxy_url : '',
      } as ConfiguredProvider;
      const patch = buildSaveProviderPatch(pluginConfig, editIndex, useCustomTypeSafe && templateKey === TYPESAFE_TEMPLATE ? CUSTOM_TEMPLATE : templateKey, own);
      if (Object.keys(patch).length > 0) return await onSave(patch, name);
      onClose();
      return true;
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    }
  };

  const remove = async (): Promise<void> => {
    setError(null);
    try {
      await onSave(buildDeleteProviderPatch(pluginConfig, editIndex));
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (confirmDelete) void remove();
    else if (dirty) void save();
    else onClose();
  };

  const edited = provider ? dirty : !equalConfigValue(connection, preset) || keyRows.some(filled);
  useDraft(edited, { save, discard: onClose });
  const close = (): void => drafts.guard(onClose);

  const formID = 'provider-dialog-form';
  const keyHintID = 'provider-key-hint';
  const title = confirmDelete ? ui.deleteProvider : provider ? ui.editConnection : ui.addProviderTitle;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) close();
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
          <Button onClick={confirmDelete && !deleting ? () => setConfirmDelete(false) : close} disabled={busy}>
            {ui.cancel}
          </Button>
          <Button type="submit" form={formID} variant={confirmDelete ? 'danger' : 'primary'} loading={busy}>
            {confirmDelete ? ui.deleteProviderConfirm : provider ? ui.save : ui.add}
          </Button>
        </>
      }
    >
      <form id={formID} onSubmit={submit}>
        <fieldset disabled={busy} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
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
              <SecretReadError secrets={secrets} />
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
                    options={[...templates.map(entry => {
                      const { base_url, protocol } = providerDefaults(entry);
                      return { value: entry.key, label: <ProviderLabel provider={{ name: templateText(messages, entry).name, base_url: String(base_url ?? ''), protocol: String(protocol ?? '') }} /> };
                    }), ...(useCustomTypeSafe ? [{ value: TYPESAFE_TEMPLATE, label: <ProviderLabel provider={{ name: ui.typeSafePreset, base_url: TYPESAFE_BASE_URL, protocol: 'openai-compatible' }} /> }] : [])]}
                    onValueChange={key => {
                      setTemplateKey(key);
                      setKeyRows([{ id: nextId.current++, key: '' }]);
                      const typeSafe = useCustomTypeSafe && key === TYPESAFE_TEMPLATE;
                      const picked = typeSafe ? customTemplate : templates.find(entry => entry.key === key);
                      if (picked) {
                        const defaults = providerDefaults(picked);
                        if (typeSafe) Object.assign(defaults, { name: ui.typeSafePreset, protocol: 'openai-compatible', base_url: TYPESAFE_BASE_URL });
                        setConnection(defaults);
                        setPreset(defaults);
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
                  value={String(connection.name ?? '')}
                  onChange={event => update('name', event.target.value)}
                />
              </label>

              {templateKey === CUSTOM_TEMPLATE && template && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.providerProtocol}</span>
                  <Select
                    variant="outline"
                    size="md"
                    className="h-10 w-full rounded-xl px-3.5"
                    aria-label={ui.providerProtocol}
                    value={String(connection.protocol ?? '')}
                    disabled={busy}
                    options={(template.children.find(field => field.key === 'protocol')?.options ?? []).filter(supportsTab).map(value => ({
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
                  className={`${fieldInputClass} font-mono text-sm`}
                  required
                  value={String(connection.base_url ?? '')}
                  onChange={event => update('base_url', event.target.value)}
                />
              </label>

              <section className="flex flex-col gap-2" aria-label={ui.providerApiKey}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-auto text-xs font-semibold">{ui.providerApiKey}</span>
                  <Button size="sm" icon={<Plus size={14} />} onClick={() => changeKeys([...keyRows, { id: nextId.current++, key: '' }])}>{ui.addKey}</Button>
                  <Button size="sm" variant="soft" icon={<Zap size={14} />} disabled={!canTestAll} loading={testingAll} onClick={() => void testAll()}>{savedCheck || filledKeys.length === 0 ? ui.testConnection : ui.testAllKeys}</Button>
                </div>
                <p id={keyHintID} className="text-xs text-[var(--color-ink-muted)]">{ui.providerKeyOptional}</p>
                {keys.map(({ id, key }, index) => {
                  const number = index + 1;
                  const check = currentCheck(id, key);
                  return (
                    <div key={id}>
                      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-1 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                        <span className="w-6 text-xs tabular-nums">{number}</span>
                        <SecretInput value={keyRows[index].key} label={`${ui.providerApiKey} ${number}`} disabled={busy} className={fieldInputClass}
                          secrets={secrets}
                          describedBy={keyHintID}
                          required={!isSecretSet(keyRows[index].key) && isSecretSet(provider?.api_keys?.[id]?.key)}
                          onChange={value => changeKeys(keyRows.map(row => row.id === id ? { id, key: value } : row))} />
                        <div className="col-span-2 ml-auto flex items-center gap-1 sm:col-span-1">
                          <Button variant="soft" size="sm" icon={<Zap size={14} />} loading={check?.testing} disabled={!canTestKey(key)}
                            aria-label={`${ui.testModel} ${ui.providerApiKey} ${number}`} onClick={() => void testKey(id, key)}>{ui.testModel}</Button>
                          <Button variant="ghost" size="sm" iconOnly title={ui.moveKeyUp} aria-label={`${ui.moveKeyUp} ${number}`}
                            disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp size={15} /></Button>
                          <Button variant="ghost" size="sm" iconOnly title={ui.moveKeyDown} aria-label={`${ui.moveKeyDown} ${number}`}
                            disabled={number === keys.length} onClick={() => move(index, index + 1)}><ArrowDown size={15} /></Button>
                          <Button variant="ghost" size="sm" iconOnly title={ui.deleteKey} aria-label={`${ui.deleteKey} ${number}`}
                            onClick={() => changeKeys(keyRows.filter(row => row.id !== id))}><Trash2 size={15} /></Button>
                        </div>
                      </div>
                      {mustReenterKey({ id, key }) && <p className="ml-7 text-xs text-[var(--color-ink-muted)]">{ui.originalKey.replace('{n}', String(id + 1))}</p>}
                      {check && <div className="ml-7"><CheckResult check={check} /></div>}
                    </div>
                  );
                })}
                {connectionCheck && (savedCheck || filledKeys.length === 0) && <CheckResult check={connectionCheck} />}
                {testHint && <p className="text-xs text-[var(--color-ink-muted)]">{testHint}</p>}
              </section>
              {filledKeys.length > 1 && <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">{ui.keyOrder}</span>
                <Select variant="outline" aria-label={ui.keyOrder} value={String(connection.key_order ?? 'ordered')}
                  options={[{ value: 'ordered', label: ui.keysOrdered }, { value: 'round_robin', label: ui.keysRotating }]}
                  onValueChange={value => update('key_order', value)} />
                <p className="text-xs text-[var(--color-ink-muted)]">{ui.keyOrderHint}</p>
              </div>}
              <div ref={advancedSection}>
                <Disclosure summary={ui.advancedSettings} open={expanded} onOpenChange={setExpanded}>
                  <div className="flex flex-col gap-4">
                    {submitted && missingConnection && <Alert compact tone="danger" title={reenterHint} />}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold">{ui.maxAttempts}</span>
                        <NumberInput required min={1} step={1} inputClassName={fieldInputClass} value={String(connection.max_attempts ?? 3)}
                          onChange={event => update('max_attempts', event.target.value === '' ? '' : event.target.valueAsNumber)} />
                        <span className="text-xs text-[var(--color-ink-muted)]">{ui.attemptsHint}</span>
                      </label>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold">{ui.providerCooldown}</span>
                        <Select variant="outline" aria-label={ui.providerCooldown} value={String(connection.cooldown ?? 'inherit')}
                          options={[{ value: 'inherit', label: ui.cooldownInherit }, { value: 'enabled', label: ui.cooldownOn }, { value: 'disabled', label: ui.cooldownOff }]}
                          onValueChange={value => update('cooldown', value)} />
                        <p className="text-xs text-[var(--color-ink-muted)]">{ui.cooldownHint}</p>
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold">{ui.providerTimeout}</span>
                        <NumberInput required min={0} step={1} inputClassName={fieldInputClass} value={String(connection.timeout ?? 0)}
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
                      <SecretInput label={ui.providerProxyUrl} disabled={busy} className={fieldInputClass} value={connection.proxy_url}
                        secrets={secrets} required={!isSecretSet(connection.proxy_url)}
                        invalid={submitted && (proxyError || mustReenterProxy)} onChange={value => update('proxy_url', value)} />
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
                            <input type="text" autoComplete="off" spellCheck={false} aria-label={`${ui.headerValue} ${index + 1}`}
                              placeholder={ui.headerValue} disabled={busy} className={fieldInputClass}
                              value={typeof header.value === 'string' ? header.value : secrets.results.get(header.value)?.value ?? ''}
                              aria-invalid={submitted && mustReenterHeader(header, index)} onChange={event => updateHeader(index, { value: event.target.value })} />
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
                      <Textarea rows={4} spellCheck={false} mono className="alona-code-editor min-h-24"
                        value={body} aria-invalid={bodyError} onBlur={() => setBodyTouched(true)}
                        onChange={event => update('extra_body', event.target.value)} />
                      {bodyError && <span role="alert" className="text-xs text-[var(--color-danger)]">{ui.invalidExtraBody}</span>}
                      <span className="text-xs text-[var(--color-ink-muted)]">{ui.extraBodyHint}</span>
                    </label>
                  </div>
                </Disclosure>
              </div>
            </>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
