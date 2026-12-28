import type { JSX } from 'react';
import { usePackages, installed } from '@/queries/packages';
import { officialAgentID } from '@/features/plugins/pluginConfig';
import { Bot, Terminal, Users, Wrench } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { navigate } from '@/shell/router';
import { TabBar } from '@/ui/Tabs';
import { useUsers } from '@/features/users/users';

export function PermissionsTabs({
  active,
  userCount,
}: {
  active: 'commands' | 'tools' | 'agent' | 'users';
  userCount?: number | null;
}): JSX.Element {
  const ui = useUI();
  const hasAgent = installed(usePackages({ throwOnError: false }).data).some(pkg => pkg.ID === officialAgentID);
  const usersQuery = useUsers({ enabled: userCount === undefined, throwOnError: false });
  const total = userCount === undefined ? (usersQuery.data?.length ?? null) : userCount;

  const handleTabChange = (next: string): void => {
    if (next === 'commands') navigate('/permissions');
    else if (next === 'tools') navigate('/permissions/tools');
    else if (next === 'agent') navigate('/permissions/agent');
    else if (next === 'users') navigate('/permissions/users');
  };

  return (
    <div className="mb-1">
      <TabBar
        value={active}
        onValueChange={handleTabChange}
        aria-label={ui.permissions}
        items={[
          {
            value: 'commands',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Terminal size={15} aria-hidden="true" />
                {ui.tabCommands}
              </span>
            ),
          },
          {
            value: 'tools',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Wrench size={15} aria-hidden="true" />
                {ui.tabTools}
              </span>
            ),
          },
          ...(hasAgent ? [{
            value: 'agent',
            label: <span className="inline-flex items-center gap-1.5"><Bot size={15} aria-hidden="true" />{ui.agentAccess}</span>,
          }] : []),
          {
            value: 'users',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Users size={15} aria-hidden="true" />
                {ui.users}
              </span>
            ),
            count: total ?? undefined,
          },
        ]}
      />
    </div>
  );
}
