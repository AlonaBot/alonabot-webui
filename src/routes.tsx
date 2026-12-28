import { useEffect, type JSX } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ShieldCheck, Bot, Box, ChartColumn, LayoutDashboard, MessageSquare, Puzzle, ScrollText, Settings, Shield, SlidersHorizontal } from 'lucide-react';
import type { UIMessages } from './i18n/UI';
import { loadComponent } from './ui/loadComponent';

const OverviewPage = loadComponent(() => import('./features/overview/OverviewPage').then(module => module.OverviewPage));
const PluginsPage = loadComponent(() => import('./features/plugins/PluginsPage').then(module => module.PluginsPage));
const UsersPage = loadComponent(() => import('./features/users/UsersPage').then(module => module.UsersPage));
const AccountsPage = loadComponent(() => import('./features/accounts/AccountsPage').then(module => module.AccountsPage));
const PermissionsPage = loadComponent(() => import('./features/permissions/PermissionsPage').then(module => module.PermissionsPage));
const ConversationsPage = loadComponent(() => import('./features/conversations/ConversationsPage').then(module => module.ConversationsPage));
const SettingsPage = loadComponent(() => import('./features/settings/SettingsPage').then(module => module.SettingsPage));
const ModelsPage = loadComponent(() => import('./features/models/ModelsPage').then(module => module.ModelsPage));
const UsagePage = loadComponent(() => import('./features/models/UsagePage').then(module => module.UsagePage));
const ProfilesPage = loadComponent(() => import('./features/profiles/ProfilesPage').then(module => module.ProfilesPage));
const LogsPage = loadComponent(() => import('./features/logs/LogsPage').then(module => module.LogsPage));
const PluginDetailPage = loadComponent(() => import('./features/plugins/PluginDetailPage').then(module => module.PluginDetailPage));
const PluginPageView = loadComponent(() => import('./features/plugins/PluginPageView').then(module => module.PluginPageView));

/** PagePrefetch 在当前页面提交后安排空闲预取，离开时撤销尚未执行的任务。 */
export function PagePrefetch(): null {
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    const prefetch = (): void => {
      for (const page of pages) void page.load();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(prefetch);
      return () => window.cancelIdleCallback(idle);
    }
    const frame = requestAnimationFrame(() => { task = window.setTimeout(prefetch); });
    let task: number | undefined;
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(task);
    };
  }, []);
  return null;
}

/** 路由条目定义。 */
export interface RouteEntry {
  id: string;
  path: string;
  label: keyof UIMessages;
  icon: LucideIcon;
  group: 'main' | 'bottom';
  navigation?: boolean;
  component: ReturnType<typeof loadComponent<object>>;
  render?: () => JSX.Element;
}

/** routes 登记官方 WebUI 页面（避开 Core 保留的 /plugins 路径）。 */
export const routes: RouteEntry[] = [
  {
    id: 'overview',
    path: '/overview',
    label: 'overview',
    icon: LayoutDashboard,
    group: 'main',
    component: OverviewPage,
  },
  {
    id: 'plugins',
    path: '/components',
    label: 'plugins',
    icon: Puzzle,
    group: 'main',
    component: PluginsPage,
  },
  {
    id: 'accounts',
    path: '/accounts',
    label: 'accounts',
    icon: Bot,
    group: 'main',
    component: AccountsPage,
  },
  {
    id: 'models',
    path: '/models',
    label: 'models',
    icon: Box,
    group: 'main',
    component: ModelsPage,
  },
  {
    id: 'usage',
    path: '/usage',
    label: 'modelUsageNav',
    icon: ChartColumn,
    group: 'main',
    component: UsagePage,
  },
  {
    id: 'profiles',
    path: '/profiles',
    label: 'profiles',
    icon: SlidersHorizontal,
    group: 'main',
    component: ProfilesPage,
  },
  {
    id: 'conversations',
    path: '/conversations',
    label: 'conversations',
    icon: MessageSquare,
    group: 'main',
    component: ConversationsPage,
  },
  { id: 'agent-access', path: '/permissions/agent', label: 'agentAccess', icon: Shield, group: 'main', navigation: false, component: PermissionsPage, render: () => <PermissionsPage tab="agent" /> },
  { id: 'tool-policies', path: '/permissions/tools', label: 'tabTools', icon: Shield, group: 'main', navigation: false, component: PermissionsPage, render: () => <PermissionsPage tab="tools" /> },
  { id: 'users', path: '/permissions/users', label: 'users', icon: ShieldCheck, group: 'main', navigation: false, component: UsersPage },
  {
    id: 'logs',
    path: '/logs',
    label: 'logs',
    icon: ScrollText,
    group: 'main',
    component: LogsPage,
  },
  {
    id: 'permissions',
    path: '/permissions',
    label: 'permissions',
    icon: Shield,
    group: 'main',
    component: PermissionsPage,
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'settings',
    icon: Settings,
    group: 'bottom',
    component: SettingsPage,
  },
];

const pages = new Set([...routes.map(route => route.component), PluginDetailPage, PluginPageView]);

interface PageMatch {
  readonly load: () => Promise<unknown>;
  readonly render: () => JSX.Element;
  readonly id?: string;
}

/** matchPage 让启动加载和页面渲染共用同一条路由及其参数。 */
export function matchPage(path: string): PageMatch | undefined {
  const route = routes.find(entry => entry.path === path);
  if (route) {
    const Page = route.component;
    return { id: route.id, load: Page.load, render: route.render ?? (() => <Page />) };
  }
  const detail = '/components/';
  if (path.startsWith(detail) && path.length > detail.length) {
    return {
      load: PluginDetailPage.load,
      render: () => <PluginDetailPage id={decodeURIComponent(path.slice(detail.length))} />,
    };
  }
  const page = /^\/pages\/([^/]+)\/([^/]+)$/.exec(path);
  if (page) {
    return {
      load: PluginPageView.load,
      render: () => <PluginPageView id={decodeURIComponent(page[1])} pageID={decodeURIComponent(page[2])} />,
    };
  }
}
