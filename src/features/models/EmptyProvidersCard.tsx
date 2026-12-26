import { useMemo, type JSX } from 'react';
import { ArrowRight, Plus, SlidersHorizontal } from 'lucide-react';
import type { PluginConfig } from '@/api/config';
import { templateText } from '@i18n/catalog';
import { useUI } from '@i18n/UI';
import { fieldsFromSchema } from '@/schema/model';
import { Button } from '@/ui/Button';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { modelSchema, providerDefaults } from './modelConfig';
import { ProviderLogo } from './ProviderLogo';

const CUSTOM_TEMPLATE = 'custom';

function hostSubtitle(baseURL: string, protocol: string): string {
  if (baseURL) {
    try {
      return new URL(baseURL).host;
    } catch {
      return baseURL;
    }
  }
  return protocol;
}

interface EmptyProvidersCardProps {
  readonly pluginConfig: PluginConfig;
  readonly messages: Record<string, unknown>;
  readonly disabled: boolean;
  readonly onSelectTemplate: (templateKey?: string) => void;
}

/**
 * EmptyProvidersCard 在尚未配置任何模型提供商时展示精致容器与热门提供商快捷网格，
 * 点击任意卡片直接预填对应模板并打开添加提供商弹窗。
 */
export function EmptyProvidersCard({
  pluginConfig,
  messages,
  disabled,
  onSelectTemplate,
}: EmptyProvidersCardProps): JSX.Element {
  const ui = useUI();

  const cards = useMemo(() => {
    const fields = fieldsFromSchema(modelSchema(pluginConfig.schema));
    const templates = fields.find(field => field.key === 'providers')?.templates ?? [];
    const regular: Array<{
      key: string;
      label: string;
      subtitle: string;
      baseURL: string;
      protocol: string;
      isCustom: boolean;
    }> = [];
    let customCard: (typeof regular)[number] | null = null;

    for (const template of templates) {
      const defaults = providerDefaults(template);
      const baseURL = String(defaults.base_url ?? '');
      const protocol = String(defaults.protocol ?? '');
      const text = templateText(messages, template);
      const label = text.name || template.key;
      const isCustom = template.key === CUSTOM_TEMPLATE;
      const item = {
        key: template.key,
        label,
        subtitle: isCustom ? ui.customProviderCardDesc : hostSubtitle(baseURL, protocol),
        baseURL,
        protocol,
        isCustom,
      };
      if (isCustom) customCard = item;
      else regular.push(item);
    }
    if (customCard) regular.push(customCard);
    return regular;
  }, [pluginConfig.schema, messages, ui.customProviderCardDesc]);

  return (
    <SpotlightCard className="mx-auto w-full max-w-4xl p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)]/75 pb-5">
        <h2 className="m-0 text-base font-bold tracking-tight text-[var(--color-ink)]">
          {ui.connectProviderTitle}
        </h2>
        <Button
          variant="primary"
          size="sm"
          icon={<Plus size={15} />}
          disabled={disabled}
          onClick={() => onSelectTemplate()}
        >
          {ui.addProvider}
        </Button>
      </div>

      {cards.length > 0 && (
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map(card => (
            <button
              key={card.key}
              type="button"
              disabled={disabled}
              onClick={() => onSelectTemplate(card.key)}
              className="group flex items-center gap-3 rounded-2xl border border-[var(--color-line)]/90 bg-[var(--color-surface-2)]/40 px-3.5 py-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--color-accent)_48%,var(--color-line))] hover:bg-[var(--color-surface)] hover:shadow-[var(--shadow-card)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
            >
              {card.isCustom ? (
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] transition-colors group-hover:text-[var(--color-accent)]">
                  <SlidersHorizontal size={14} aria-hidden="true" />
                </span>
              ) : (
                <ProviderLogo
                  provider={{
                    name: card.label,
                    base_url: card.baseURL,
                    protocol: card.protocol,
                  }}
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-[var(--color-ink)]">
                  {card.label}
                </span>
                {card.subtitle && (
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-[var(--color-ink-muted)]">
                    {card.subtitle}
                  </span>
                )}
              </span>
              <ArrowRight
                size={14}
                aria-hidden="true"
                className="shrink-0 text-[var(--color-ink-muted)]/60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--color-accent)]"
              />
            </button>
          ))}
        </div>
      )}
    </SpotlightCard>
  );
}
