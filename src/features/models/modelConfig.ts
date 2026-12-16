import { AdminAPIError } from '../../api/client';
import type { PluginConfig } from '../../api/config';
import { fieldsFromSchema, type Template } from '../../schema/model';
import { buildPatch } from '../../schema/patch';

export const MODEL_TYPES = ['chat', 'speech_to_text', 'text_to_speech', 'embedding', 'rerank', 'decision'] as const;
export type ModelType = typeof MODEL_TYPES[number];
export const INPUT_MODALITIES = ['image', 'file', 'video', 'audio'] as const;
export type InputModality = typeof INPUT_MODALITIES[number];
export interface ConfiguredModel {
  name: string;
  provider: string;
  model: string;
  type: ModelType;
  max_tokens?: number;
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
  if (original.compression_model === name && changes.type !== undefined && changes.type !== 'chat') patch.compression_model = '';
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
  if (lower.includes('embed')) return 'embedding';
  if (lower.includes('rerank')) return 'rerank';
  if (lower.includes('whisper') || lower.includes('transcribe')) return 'speech_to_text';
  if (lower.includes('tts')) return 'text_to_speech';
  return 'chat';
}

export function parseProviders(config: Record<string, unknown>): ConfiguredProvider[] {
  return ((config.providers ?? []) as Record<string, ConfiguredProvider>[]).flatMap(row => Object.values(row));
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

/**
 * 整体替换 models（及可选的 providers）数组，并清掉指向已不存在模型的引用。
 * providers 数组整体替换时，其它提供商被脱敏的密钥需要重新输入，缺失时抛 MissingSecretsError。
 */
export function buildReplaceModelsPatch(pluginConfig: PluginConfig, models: readonly object[], providers?: unknown[]): Record<string, unknown> {
  const original = editingConfig(pluginConfig);
  const patch = buildPatch(original, { models, ...(providers ? { providers } : {}) }, fieldsFromSchema(modelSchema(pluginConfig.schema)));
  const kept = new Set(models.map(model => (model as ConfiguredModel).name));
  for (const key of ['chat_model', 'image_caption_model', 'compression_model']) {
    if (typeof original[key] === 'string' && original[key] && !kept.has(original[key] as string)) patch[key] = '';
  }
  const fallback = original.fallback_chat_models as string[] | undefined;
  if (fallback?.some(name => !kept.has(name))) patch.fallback_chat_models = fallback.filter(name => kept.has(name));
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
