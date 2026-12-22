import { AdminAPIError } from '../../api/client';
import type { PluginConfig } from '../../api/config';
import { fieldsFromSchema, type Template } from '../../schema/model';
import { buildPatch, isSecretMask, isSecretSet } from '../../schema/patch';

export const MODEL_TYPES = ['chat', 'speech_to_text', 'text_to_speech', 'embedding', 'rerank', 'decision'] as const;
export type ModelType = typeof MODEL_TYPES[number];
export const INPUT_MODALITIES = ['image', 'file', 'video', 'audio'] as const;
export type InputModality = typeof INPUT_MODALITIES[number];
export interface ConfiguredModel {
  name: string;
  provider: string;
  model: string;
  type: ModelType;
  max_output_tokens?: number;
  dimensions?: number;
  voice?: string;
  context_window?: number;
  input_modalities?: InputModality[];
  isPending?: boolean;
}
export interface ProviderHeader {
  name: string;
  value: unknown;
}
export interface ConfiguredProvider {
  name: string;
  protocol: string;
  base_url: string;
  api_keys?: { key: unknown }[];
  key_order?: 'ordered' | 'round_robin';
  max_attempts?: number;
  cooldown?: 'inherit' | 'enabled' | 'disabled';
  timeout?: number;
  proxy?: 'inherit' | 'direct' | 'custom';
  proxy_url?: unknown;
  stream?: boolean;
  headers?: ProviderHeader[];
  extra_body?: string;
}

export function supportsModelType(protocol: string, type: ModelType): boolean {
  switch (protocol) {
    case 'openai':
    case 'openai-compatible':
    case 'openai-responses':
      return true;
    case 'gemini-generate-content':
      return type === 'chat' || type === 'speech_to_text' || type === 'text_to_speech' || type === 'embedding';
    case 'ollama-chat':
      return type === 'chat' || type === 'embedding';
    default:
      return type === 'chat';
  }
}

export function modelFieldKeys(schema: Record<string, unknown>): Set<string> {
  return new Set(fieldsFromSchema(schema).find(field => field.key === 'models')?.children?.map(field => field.key));
}

/** hasProviderKey 判断连接是否配置了 API Key；没有 Key 的服务按免鉴权访问。 */
export function hasProviderKey(provider: ConfiguredProvider): boolean {
  return provider.api_keys?.some(({ key }) => key !== '') === true;
}

/** ProviderRow 是 providers 数组的一行：模板键到连接配置；null 是已删除、等 Core 应用时移除的行。 */
export type ProviderRow = Record<string, ConfiguredProvider> | null;

export function providerDefaults(template: Template): Record<string, unknown> {
  return {
    ...Object.fromEntries(template.children.filter(field => Object.hasOwn(field, 'defaultValue') && !field.invisible)
      .map(field => [field.key, field.defaultValue])),
    name: template.name ?? template.key,
  };
}

export function buildUpdateModelPatch(pluginConfig: PluginConfig, name: string, changes: Partial<ConfiguredModel>): Record<string, unknown> {
  const original = editingConfig(pluginConfig);
  const patch = buildPatch(original, { models: parseModels(original).map(model => model.name === name ? { ...model, ...changes } : model) }, fieldsFromSchema(modelSchema(pluginConfig.schema)));
  if (changes.name && changes.name !== name) {
    for (const key of ['chat_model', 'image_caption_model', 'compression_model']) if (original[key] === name) patch[key] = changes.name;
    if ((original.fallback_chat_models as string[] | undefined)?.includes(name)) {
      patch.fallback_chat_models = (original.fallback_chat_models as string[]).map(entry => entry === name ? changes.name : entry);
    }
  }
  return patch;
}

export function buildDefaultModelPatch(pluginConfig: PluginConfig, name: string): Record<string, unknown> {
  const original = editingConfig(pluginConfig);
  return original.chat_model === name ? {} : buildChatModelPatch(name, fallbackChatModels(original));
}

/**
 * buildChatModelPatch 生成改选主对话模型的补丁。
 * fallback 是全局配置的回退列表；回退列表是全局配置，只有默认配置文件可编辑，传入时同一补丁写入剔除新主模型与重复项后的列表。
 */
export function buildChatModelPatch(name: string, fallback?: readonly string[]): Record<string, unknown> {
  const patch: Record<string, unknown> = { chat_model: name };
  if (!fallback) return patch;
  patch.fallback_chat_models = normalizeFallbackModels(fallback, name);
  return patch;
}

/** normalizeFallbackModels 去掉主对话模型与重复项，保留首次出现的顺序。 */
export function normalizeFallbackModels(value: readonly string[], mainModel: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of value) {
    if ((mainModel !== '' && name === mainModel) || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  return result;
}

export function inferModelType(id: string): ModelType {
  const lower = id.toLowerCase();
  if (/jev|decision|decide/.test(lower)) return 'decision';
  if (lower.includes('embed')) return 'embedding';
  if (lower.includes('rerank')) return 'rerank';
  if (lower.includes('whisper') || lower.includes('transcribe')) return 'speech_to_text';
  if (lower.includes('tts')) return 'text_to_speech';
  return 'chat';
}

export function providerRows(config: Record<string, unknown>): ProviderRow[] {
  return (config.providers ?? []) as ProviderRow[];
}

export function parseProviders(config: Record<string, unknown>): ConfiguredProvider[] {
  return providerRows(config).flatMap(row => row ? Object.values(row).map(clearUnsetSecrets) : []);
}

/** 未设置的秘密读作空串，Core 拒绝接收任何掩码，包括表示未设置的掩码。 */
function clearUnsetSecrets(provider: ConfiguredProvider): ConfiguredProvider {
  const clear = (value: unknown): unknown => isSecretMask(value) && !value.$secret_set ? '' : value;
  return {
    ...provider,
    ...(provider.api_keys && { api_keys: provider.api_keys.map(entry => ({ ...entry, key: clear(entry.key) })) }),
    ...(provider.proxy_url !== undefined && { proxy_url: clear(provider.proxy_url) }),
    ...(provider.headers && { headers: provider.headers.map(header => ({ ...header, value: clear(header.value) })) }),
  };
}

/**
 * keepSecretsInPlace 省略已设置的秘密字段，由 Core 从当前配置的同一下标、同一键补回。
 * 只能传入行、Key 与请求头都没有移位的连接，否则会补成别人的秘密。
 */
function keepSecretsInPlace({ api_keys, proxy_url, headers, ...rest }: ConfiguredProvider): ConfiguredProvider {
  return {
    ...rest,
    // 数组和代理地址都要写出来，整个字段缺失时 Core 会补回已删除的旧值。
    api_keys: (api_keys ?? []).map(({ key, ...entry }) => (isSecretSet(key) ? entry : { ...entry, key }) as { key: unknown }),
    ...(!isSecretSet(proxy_url) && { proxy_url: proxy_url ?? '' }),
    headers: (headers ?? []).map(({ value, ...header }) => (isSecretSet(value) ? header : { ...header, value }) as ProviderHeader),
  };
}

export function parseModels(config: Record<string, unknown>): ConfiguredModel[] {
  const models = (config.models ?? []) as (ConfiguredModel & { image_input?: boolean })[];
  return models.map(({ image_input, ...model }) => {
    if (image_input === undefined || model.input_modalities !== undefined) return model;
    return { ...model, input_modalities: image_input ? ['image'] : [] };
  });
}

export function editingConfig(pluginConfig: PluginConfig): Record<string, unknown> {
  return pluginConfig.pending?.config ?? pluginConfig.active;
}

function fallbackChatModels(config: Record<string, unknown>): string[] {
  return (config.fallback_chat_models as string[] | undefined) ?? [];
}

export function modelsForPluginConfig(pluginConfig: PluginConfig): ConfiguredModel[] {
  // Pending 的秘密已脱敏，整个编辑草稿在激活后再测试，避免把旧连接结果归给新配置。
  return parseModels(editingConfig(pluginConfig)).map(model => ({ ...model, isPending: pluginConfig.pending !== null }));
}

export function modelSchema(schema: unknown): Record<string, unknown> {
  return Object.fromEntries(Object.entries((schema ?? {}) as Record<string, unknown>)
    .filter(([key]) => key === 'providers' || key === 'models'));
}

export function filterModelsByType(models: ConfiguredModel[], type: string): ConfiguredModel[] {
  return type === 'all' ? models : models.filter(model => model.type === type);
}

export function groupModelsByProvider(models: ConfiguredModel[]): Map<string, ConfiguredModel[]> {
  const grouped = new Map<string, ConfiguredModel[]>();
  for (const model of models) {
    const group = grouped.get(model.provider) ?? [];
    group.push(model);
    grouped.set(model.provider, group);
  }
  return grouped;
}

/** 选用模型的全部引用位置：默认对话模型、识图模型、压缩模型与备用对话模型。 */
export function checkModelReferences(name: string, config: Record<string, unknown>): string[] {
  const locations: string[] = [];
  for (const key of ['chat_model', 'image_caption_model', 'compression_model']) if (config[key] === name) locations.push(key);
  (config.fallback_chat_models as string[] | undefined)?.forEach((model, index) => {
    if (model === name) locations.push(`fallback_chat_models[${index}]`);
  });
  return locations;
}

/** FallbackModelIssues 描述回退对话模型列表里待自动修正的项。 */
export interface FallbackModelIssues {
  /** 列表包含主对话模型，会形成回退环路。 */
  mainModel: boolean;
  /** 重复出现的模型名，按首次重复的顺序各列一次。 */
  duplicates: string[];
}

/** checkFallbackModels 找出回退对话模型列表中的环路与重复项；两项都为空时列表无需修正。 */
export function checkFallbackModels(value: readonly string[], mainModel: string): FallbackModelIssues {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const name of value) {
    if (seen.has(name) && !duplicates.includes(name)) duplicates.push(name);
    seen.add(name);
  }
  // 未配置主对话模型时没有可形成的环路。
  return { mainModel: mainModel !== '' && seen.has(mainModel), duplicates };
}

export function buildDeleteModelPatch(pluginConfig: PluginConfig, name: string): Record<string, unknown> {
  return buildReplaceModelsPatch(pluginConfig, parseModels(editingConfig(pluginConfig)).filter(model => model.name !== name));
}

/** ModelChoice 指定要添加的远端模型 ID 与类型。 */
export interface ModelChoice {
  readonly id: string;
  readonly type: ModelType;
}

/** newModels 用 Schema 默认值补全要添加的模型；配置名在全部提供商之间唯一，重名时带上提供商前缀。 */
export function newModels(pluginConfig: PluginConfig, provider: string, existing: readonly ConfiguredModel[], choices: readonly ModelChoice[]): Record<string, unknown>[] {
  const defaults = Object.fromEntries((fieldsFromSchema(modelSchema(pluginConfig.schema)).find(field => field.key === 'models')?.children ?? [])
    .filter(field => Object.hasOwn(field, 'defaultValue') && !field.invisible).map(field => [field.key, field.defaultValue]));
  const names = new Set(existing.map(model => model.name));
  return choices.map(({ id, type }) => {
    let name = id;
    for (let attempt = 1; names.has(name); attempt++) name = attempt === 1 ? `${provider}/${id}` : `${provider}/${id}-${attempt}`;
    names.add(name);
    return { ...defaults, name, provider, model: id, type };
  });
}

/** buildAddModelPatch 在提供商下追加一个模型。 */
export function buildAddModelPatch(pluginConfig: PluginConfig, provider: string, choice: ModelChoice): Record<string, unknown> {
  const models = parseModels(editingConfig(pluginConfig));
  return buildReplaceModelsPatch(pluginConfig, [...models, ...newModels(pluginConfig, provider, models, [choice])]);
}

/** 整体替换 models 数组，并清掉指向本次移除模型的引用。 */
export function buildReplaceModelsPatch(pluginConfig: PluginConfig, models: readonly object[]): Record<string, unknown> {
  return buildModelListPatch(pluginConfig, { models });
}

/**
 * buildSaveProviderPatch 写入下标 index 处的提供商连接；index 等于现有行数时追加。
 * connection 中留下的掩码表示沿用原值，调用方须保证它们没有移位，且协议与地址未变。
 */
export function buildSaveProviderPatch(pluginConfig: PluginConfig, index: number, template: string, connection: ConfiguredProvider): Record<string, unknown> {
  const config = editingConfig(pluginConfig);
  const rows = [...providerRows(config)];
  const previous = index < rows.length ? Object.values(rows[index] ?? {})[0]?.name : undefined;
  rows[index] = { [template]: connection };
  const models = parseModels(config).map(model => model.provider === previous ? { ...model, provider: connection.name } : model);
  return buildProvidersPatch(pluginConfig, models, rows);
}

/** buildDeleteProviderPatch 删除下标 index 处的提供商及其模型，其余提供商的秘密原样保留。 */
export function buildDeleteProviderPatch(pluginConfig: PluginConfig, index: number): Record<string, unknown> {
  const config = editingConfig(pluginConfig);
  const removed = Object.values(providerRows(config)[index] ?? {})[0]?.name;
  // 中间的行换成 null，后面的行不前移；Core 应用配置时移除空行。
  const rows = providerRows(config).map((row, position) => position === index ? null : row);
  while (rows.length > 0 && rows[rows.length - 1] === null) rows.pop();
  return buildProvidersPatch(pluginConfig, parseModels(config).filter(model => model.provider !== removed), rows);
}

function buildProvidersPatch(pluginConfig: PluginConfig, models: readonly object[], rows: readonly ProviderRow[]): Record<string, unknown> {
  const kept = rows.map(row => row && Object.fromEntries(Object.entries(row).map(([template, provider]) => [template, keepSecretsInPlace(clearUnsetSecrets(provider))])));
  const patch = buildModelListPatch(pluginConfig, { models, providers: kept.filter(row => row !== null) });
  // buildPatch 只处理模板对象，空行按原下标放回。
  if (!patch.providers) return patch;
  const written = (patch.providers as unknown[]).values();
  patch.providers = kept.map(row => row && written.next().value);
  return patch;
}

function buildModelListPatch(pluginConfig: PluginConfig, edited: { models: readonly object[]; providers?: readonly object[] }): Record<string, unknown> {
  const original = editingConfig(pluginConfig);
  const patch = buildPatch(original, edited, fieldsFromSchema(modelSchema(pluginConfig.schema)));
  const kept = new Set(edited.models.map(model => (model as ConfiguredModel).name));
  const removed = new Set(parseModels(original).map(model => model.name).filter(name => !kept.has(name)));
  for (const key of ['chat_model', 'image_caption_model', 'compression_model']) {
    if (typeof original[key] === 'string' && removed.has(original[key])) patch[key] = '';
  }
  const fallback = original.fallback_chat_models as string[] | undefined;
  if (fallback?.some(name => removed.has(name))) patch.fallback_chat_models = fallback.filter(name => !removed.has(name));
  return patch;
}

export function isGenerationConflict(error: unknown): boolean {
  return error instanceof AdminAPIError && error.status === 409 && error.code === 'FAILED_PRECONDITION';
}

export function isMissingModelRoute(error: unknown): boolean {
  return error instanceof AdminAPIError && error.status === 404 && error.description === undefined;
}

export function usageByModel(models: { model: string; input_tokens: number; output_tokens: number }[]): Map<string, number> {
  return new Map(models.map(model => [model.model, model.input_tokens + model.output_tokens]));
}
