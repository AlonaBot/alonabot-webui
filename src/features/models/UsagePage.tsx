import type { JSX } from 'react';
import { AlertTriangle, Bot, Download } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { installed, usePackages } from '@/queries/packages';
import { Button } from '@/ui/Button';
import { EmptyState, LoadingRows } from '@/ui/EmptyState';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { usePackageActions } from '@/features/plugins/usePackageActions';
import { UsageStatisticsView } from './UsageStatisticsView';

const officialAgent = 'AlonaBot/alonabot-agent';

/** 模型用量独立一级页面；仅当 Agent 已安装时出现在侧栏导航中，直达访问时同样优雅处理未安装态。 */
export function UsagePage(): JSX.Element {
  const ui = useUI();
  const packages = usePackages();
  const actions = usePackageActions();
  const agent = installed(packages.data).find(item => item.Role === 'agent');

  if (packages.isError) {
    return (
      <SpotlightCard className="mx-auto max-w-2xl p-6">
        <EmptyState
          tone="error"
          icon={<AlertTriangle size={22} />}
          title={ui.usageError}
          description={packages.error.message}
          action={<Button variant="primary" onClick={() => void packages.refetch()}>{ui.retry}</Button>}
        />
      </SpotlightCard>
    );
  }

  if (packages.isPending) {
    return <LoadingRows height={110} />;
  }

  if (!agent) {
    return (
      <>
        <SpotlightCard className="mx-auto max-w-2xl p-6">
          <EmptyState
            icon={<Bot size={22} />}
            title={ui.noAgentInstalled}
            description={ui.noAgentDesc}
            action={
              <Button
                variant="primary"
                icon={<Download size={16} />}
                loading={actions.busy.has(officialAgent)}
                onClick={() => void actions.install({ Source: officialAgent })}
              >
                {ui.installAgent}
              </Button>
            }
          />
        </SpotlightCard>
        {actions.dialogs}
      </>
    );
  }

  return <UsageStatisticsView agentID={agent.ID} />;
}
