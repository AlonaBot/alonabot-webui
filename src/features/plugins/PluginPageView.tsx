import type { JSX } from 'react';
import { AlertTriangle, AppWindow } from 'lucide-react';
import { PluginPageFrame } from '../../components/PluginPageFrame';
import { useUI } from '../../i18n/UI';
import { installed, usePackages } from '../../queries/packages';
import { Button } from '../../ui/Button';
import { EmptyState, LoadingRows } from '../../ui/EmptyState';

/** 插件扩展页面：侧栏直接打开页面本身，不经过插件详情的标签页。 */
export function PluginPageView({ id, pageID }: { id: string; pageID: string }): JSX.Element {
  const ui = useUI();
  const packages = usePackages();
  if (packages.isError && !packages.data) {
    return (
      <EmptyState
        tone="error"
        icon={<AlertTriangle size={22} />}
        title={ui.packagesLoadFailed}
        description={packages.error.message}
        action={<Button variant="primary" loading={packages.isFetching} onClick={() => void packages.refetch()}>{ui.retry}</Button>}
      />
    );
  }
  if (packages.isPending) return <LoadingRows rows={4} />;
  const pkg = installed(packages.data).find(item => item.ID === id);
  const page = pkg?.pages?.find(item => item.component_id === id && item.id === pageID);
  if (!pkg || !page) return <EmptyState icon={<AppWindow size={22} />} title={ui.pluginPageMissing} />;
  if (!pkg.Enabled) return <EmptyState icon={<AppWindow size={22} />} title={ui.pluginPageDisabled} />;
  return <PluginPageFrame page={page} />;
}
