import { useMemo, type JSX } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { installed, usePackages } from '@/queries/packages';
import { PageHeader } from '@/shell/PageHeader';
import { navigate, useQueryParam } from '@/shell/router';
import { Button } from '@/ui/Button';
import { ContentSwap } from '@/ui/ContentSwap';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { TabBar } from '@/ui/Tabs';
import { InstalledPanel } from './InstalledPanel';
import { PluginHeaderActions, StorePanel } from './StorePanel';

function PluginsGridPlaceholder(): JSX.Element {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="alona-glass flex min-h-[204px] flex-col gap-3 rounded-[18px] p-4">
          <Skeleton height={44} width="65%" />
          <Skeleton height={36} />
          <Skeleton height={28} width="55%" />
          <div className="mt-auto pt-3">
            <Skeleton height={32} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 插件页：已安装与商店两个标签，当前标签记在地址的 ?tab= 里，刷新或分享链接后保持。 */
export function PluginsPage(): JSX.Element {
  const ui = useUI();
  const tab = useQueryParam('tab') === 'store' ? 'store' : 'installed';
  const query = usePackages();
  const packages = useMemo(() => installed(query.data), [query.data]);
  const open = (value: string) => navigate(value === 'store' ? '/components?tab=store' : '/components', { replace: true });

  return <>
    <PageHeader left={<TabBar value={tab} onValueChange={open} aria-label={ui.plugins}
      items={[{ value: 'installed', label: ui.installedTab, count: packages.length }, { value: 'store', label: ui.storeTab }]} />} />
    {tab === 'installed' && <PluginHeaderActions />}
    {query.isError && !query.data ? (
      <EmptyState tone="error" icon={<AlertTriangle size={22} />} title={ui.packagesLoadFailed} description={query.error.message}
        action={<Button variant="primary" loading={query.isFetching} onClick={() => void query.refetch()}>{ui.retry}</Button>} />
    ) : (
      <ContentSwap id={tab} placeholder={<PluginsGridPlaceholder />}>
        {tab === 'store' ? (
          <StorePanel packages={packages} />
        ) : (
          <InstalledPanel packages={packages} loading={query.isPending} onOpenStore={() => open('store')} />
        )}
      </ContentSwap>
    )}
  </>;
}
