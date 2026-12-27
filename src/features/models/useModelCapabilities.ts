import { useMemo } from 'react';
import { skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { getAgentModelCapabilities, type ModelCapability } from '@/api/agent';
import type { ConfiguredModel } from './modelConfig';

/** useModelCapabilities 仅匹配名称、提供商和模型 ID 都未改变的已生效能力。 */
export function useModelCapabilities(id: string | undefined): {
  capabilities: UseQueryResult<{ models: ModelCapability[] }>;
  capabilityFor: (model: ConfiguredModel) => ModelCapability | undefined;
} {
  const capabilities = useQuery({
    queryKey: ['model-capabilities', id],
    queryFn: id ? () => getAgentModelCapabilities(id) : skipToken,
    retry: false,
    throwOnError: false,
  });
  const byName = useMemo(() => new Map(capabilities.data?.models.map(entry => [entry.name, entry])), [capabilities.data]);
  const capabilityFor = (model: ConfiguredModel) => {
    const entry = byName.get(model.name);
    return entry?.provider === model.provider && entry.model === model.model ? entry : undefined;
  };
  return { capabilities, capabilityFor };
}
