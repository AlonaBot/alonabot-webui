import { skipToken, useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { getPluginConfig, type PluginConfig } from '../api/config';
import { getPluginResources, getPluginTranslation, type PluginResource, type PluginResources, type PluginTranslation } from '../api/resources';
import { pickLocale } from '../i18n/catalog';
import { useUI } from '../i18n/UI';

const resources = { queryKey: ['plugin-resources'], queryFn: getPluginResources, throwOnError: false };

export function useResources(enabled: boolean): UseQueryResult<PluginResources> {
  return useQuery({ ...resources, enabled, staleTime: 0 });
}

export function resourceTranslation(resource: PluginResource, language: string): PluginTranslation {
  const locale = pickLocale([...Object.keys(resource.i18n), ...Object.keys(resource.messages)], [language]);
  return {
    locale,
    config: resource.i18n[locale] ?? resource.i18n['en-US'] ?? {},
    messages: { ...resource.messages['en-US'], ...resource.messages[locale] },
  };
}

interface InstanceResource {
  readonly instance_schema: unknown;
  readonly config: Record<string, unknown>;
}

export function useInstanceResource(id: string | undefined, locale: string): UseQueryResult<InstanceResource> {
  const ui = useUI();
  return useQuery({
    ...resources,
    enabled: !!id,
    refetchOnMount: false,
    retryOnMount: false,
    select: ({ plugins }) => {
      const resource = id && plugins[id];
      if (!resource) throw new Error(ui.noInstanceSchema);
      if (resource.error) throw new Error(resource.error);
      return { instance_schema: resource.instance_schema, config: resourceTranslation(resource, locale).config };
    },
  });
}

export function usePluginConfig(id: string | undefined, revalidate = true): UseQueryResult<PluginConfig> {
  return useQuery({
    queryKey: ['plugin-config', id],
    queryFn: id ? () => getPluginConfig(id) : skipToken,
    staleTime: 0,
    refetchOnMount: revalidate,
    retryOnMount: revalidate,
    throwOnError: false,
  });
}

export function translationQuery(client: QueryClient, id: string, locale: string): {
  queryKey: readonly ['plugin-i18n', string, string];
  queryFn: () => Promise<PluginTranslation>;
  staleTime: number;
  initialData: () => PluginTranslation | undefined;
  initialDataUpdatedAt: number | undefined;
} {
  const cached = client.getQueryState<PluginResources>(resources.queryKey);
  const resource = cached?.data?.plugins[id];
  const queryKey = ['plugin-i18n', id, locale] as const;
  const existing = client.getQueryState(queryKey);
  return {
    queryKey,
    // 首次使用刚读过的批量资源时复用其时间戳。再次进入时后台确认当前语言。
    staleTime: resource && !resource.error && !existing && !cached?.isInvalidated ? Infinity : 0,
    queryFn: () => getPluginTranslation(id, locale),
    initialData: () => resource && !resource.error ? resourceTranslation(resource, locale) : undefined,
    initialDataUpdatedAt: cached?.isInvalidated ? 0 : cached?.dataUpdatedAt,
  };
}

export function usePluginTranslation(id: string | undefined, locale: string): UseQueryResult<PluginTranslation> {
  const client = useQueryClient();
  return useQuery({ ...translationQuery(client, id ?? '', locale), enabled: !!id, throwOnError: false });
}
