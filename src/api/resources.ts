import { request } from './client';

export interface PluginResource {
  readonly i18n: Record<string, Record<string, unknown>>;
  readonly messages: Record<string, Record<string, string>>;
  readonly config_schema: unknown;
  readonly instance_schema: unknown;
  readonly error?: string;
}

export interface PluginResources {
  readonly plugins: Record<string, PluginResource>;
}

export interface PluginTranslation {
  readonly locale: string;
  readonly config: Record<string, unknown>;
  readonly messages: Record<string, string>;
}

export function getPluginResources(): Promise<PluginResources> {
  return request<PluginResources>('/api/v1/plugins/resources');
}

export function getPluginTranslation(id: string, locale: string): Promise<PluginTranslation> {
  return request<PluginTranslation>(`/api/v1/plugins/${encodeURIComponent(id)}/i18n`, { headers: { 'Accept-Language': locale } });
}
