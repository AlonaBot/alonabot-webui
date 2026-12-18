import type { JSX } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ShieldCheck, Bot, Box, LayoutDashboard, MessageSquare, Puzzle, ScrollText, Settings, Shield, SlidersHorizontal } from 'lucide-react';
import { OverviewPage } from './features/overview/OverviewPage';
import { PluginsPage } from './features/plugins/PluginsPage';
import { UsersPage } from './features/users/UsersPage';
import { AccountsPage } from './features/accounts/AccountsPage';
import { PermissionsPage } from './features/permissions/PermissionsPage';
import { ConversationsPage } from './features/conversations/ConversationsPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { ModelsPage } from './features/models/ModelsPage';
import { ProfilesPage } from './features/profiles/ProfilesPage';
import { LogsPage } from './features/logs/LogsPage';

/** 路由条目定义。 */
export type RouteEntry = {
  id: string;
  path: string;
  label: string; /* 文案键 */
  icon: LucideIcon;
  group: 'main' | 'bottom';
  navigation?: boolean;
  render: () => JSX.Element;
};

/** routes 登记官方 WebUI 页面（避开 Core 保留的 /plugins 路径）。 */
export const routes: RouteEntry[] = [
  {
    id: 'overview',
    path: '/overview',
    label: 'overview',
    icon: LayoutDashboard,
    group: 'main',
    render: () => <OverviewPage />,
  },
  {
    id: 'plugins',
    path: '/components',
    label: 'plugins',
    icon: Puzzle,
    group: 'main',
    render: () => <PluginsPage />,
  },
  {
    id: 'accounts',
    path: '/accounts',
    label: 'accounts',
    icon: Bot,
    group: 'main',
    render: () => <AccountsPage />,
  },
  {
    id: 'models',
    path: '/models',
    label: 'models',
    icon: Box,
    group: 'main',
    render: () => <ModelsPage />,
  },
  {
    id: 'profiles',
    path: '/profiles',
    label: 'profiles',
    icon: SlidersHorizontal,
    group: 'main',
    render: () => <ProfilesPage />,
  },
  {
    id: 'conversations',
    path: '/conversations',
    label: 'conversations',
    icon: MessageSquare,
    group: 'main',
    render: () => <ConversationsPage />,
  },
  { id: 'tool-policies', path: '/permissions/tools', label: 'tabTools', icon: Shield, group: 'main', navigation: false, render: () => <PermissionsPage tab="tools" /> },
  { id: 'users', path: '/permissions/users', label: 'users', icon: ShieldCheck, group: 'main', navigation: false, render: () => <UsersPage /> },
  {
    id: 'logs',
    path: '/logs',
    label: 'logs',
    icon: ScrollText,
    group: 'main',
    render: () => <LogsPage />,
  },
  {
    id: 'permissions',
    path: '/permissions',
    label: 'permissions',
    icon: Shield,
    group: 'main',
    render: () => <PermissionsPage />,
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'settings',
    icon: Settings,
    group: 'bottom',
    render: () => <SettingsPage />,
  },
];
