import { useState, type JSX } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ShieldCheck, Bot, Box, LayoutDashboard, MessageSquare, Puzzle, ScrollText, Settings, Shield, SlidersHorizontal } from 'lucide-react';
import { ConfigForm } from './components/ConfigForm';
import { useUI } from './i18n/UI';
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
import chinese from '../i18n/zh-CN.json';
import collections from '../fixtures/collections.plugin_config_schema.json';
import examplesFixture from '../fixtures/examples.plugin_config_schema.json';
import pluginChinese from '../fixtures/i18n/zh-CN.json';
import nested from '../fixtures/nested.plugin_config_schema.json';
import secrets from '../fixtures/secrets.plugin_config_schema.json';
import templates from '../fixtures/templates.plugin_config_schema.json';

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

const secretSet = { $secret_set: true };

/** fixtureCardDataURI 为 /dev/forms 示例图片生成矢量数据地址，避免仓库存放二进制测试图。 */
function fixtureCardDataURI(theme: 'midnight' | 'frost'): string {
  const dark = theme === 'midnight';
  const bg1 = dark ? '#152238' : '#FFFFFF';
  const bg2 = dark ? '#1F3557' : '#EEF5FB';
  const title = dark ? '#EEF4FA' : '#1F2A44';
  const muted = dark ? '#8FA2BF' : '#5A6B86';
  const line = dark ? '#2B4268' : '#D4E1EE';
  const pillBg = dark ? 'rgba(34,184,207,0.18)' : '#E5F7FA';
  const pillText = dark ? '#4DD0E1' : '#118499';
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="220" viewBox="0 0 520 220">',
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>`,
    '<rect width="520" height="220" rx="14" fill="url(#bg)"/>',
    '<rect width="520" height="6" fill="#22B8CF"/>',
    `<text x="32" y="54" fill="${title}" font-family="system-ui,sans-serif" font-size="20" font-weight="700">AlonaBot / AlonaBot</text>`,
    `<text x="32" y="78" fill="${muted}" font-family="system-ui,sans-serif" font-size="13">Multi-platform Bot Core &amp; Plugin Ecosystem</text>`,
    `<rect x="32" y="102" width="456" height="1" fill="${line}"/>`,
    `<text x="32" y="138" fill="${title}" font-family="monospace" font-size="15" font-weight="600">Stars 1,280   Forks 142   Go 1.24</text>`,
    `<rect x="32" y="164" width="136" height="28" rx="8" fill="${pillBg}" stroke="#22B8CF"/>`,
    `<text x="100" y="182" text-anchor="middle" fill="${pillText}" font-family="system-ui,sans-serif" font-size="12" font-weight="600">Theme: ${theme}</text>`,
    '</svg>',
  ].join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const fixtureExampleImages: Readonly<Record<string, string>> = {
  'examples/card-midnight.png': fixtureCardDataURI('midnight'),
  'examples/card-frost.png': fixtureCardDataURI('frost'),
};

const formExamples = [
  {
    key: 'nested',
    label: 'fixtureNested',
    schema: nested,
    value: { welcome: 'Hello', reply: { prefix: '> ', mode: 'fast' }, level: 3, advanced: false, template: '' },
  },
  {
    key: 'secrets',
    label: 'fixtureSecrets',
    schema: secrets,
    value: { token: secretSet, backup: '', internal: 'v1', endpoint: 'https://example.com' },
  },
  {
    key: 'collections',
    label: 'fixtureCollections',
    schema: collections,
    value: { tags: ['news'], keywords: [], accounts: [{ name: 'demo', api_key: secretSet }], headers: {}, ratio: 0.5 },
  },
  {
    key: 'templates',
    label: 'fixtureTemplates',
    schema: templates,
    value: {
      music: { netease: { cookie: secretSet } },
      sources: [{ rss: { url: 'https://example.com/feed', every_minutes: 30 } }, { webhook: { token: secretSet } }],
    },
  },
  {
    key: 'examples',
    label: 'fixtureExamples',
    schema: examplesFixture,
    value: {
      timeout_seconds: 15,
      greeting: 'Hi there',
      card_theme: 'midnight',
      reply_mode: 'detailed',
      webhook_template:
        'Webhook triggered: https://api.alonabot.example.com/v2/webhooks/notifications/very-long-unbroken-token-segment-without-spaces-1234567890abcdef',
    },
  },
] as const;

/** FormPreview 展示配置表单及提交生成的 Merge Patch。 */
function FormPreview(): JSX.Element {
  const ui = useUI();
  const [selected, setSelected] = useState(0);
  const [patch, setPatch] = useState<Record<string, unknown> | null>(null);
  const currentExample = formExamples[selected];

  return (
    <div className="dev-form-workspace">
      <div className="page-heading">
        <h1>{ui.pageTitle}</h1>
        <p>{ui.pageIntro}</p>
      </div>

      <nav className="fixture-tabs" aria-label={ui.fixtureLabel}>
        {formExamples.map((item, index) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={selected === index}
            onClick={() => {
              setSelected(index);
              setPatch(null);
            }}
          >
            {ui[item.label]}
          </button>
        ))}
      </nav>

      <div className="workspace">
        <section className="form-panel" aria-label={ui[currentExample.label]}>
          <ConfigForm
            key={currentExample.key}
            layout="page"
            schema={currentExample.schema}
            value={currentExample.value}
            messages={ui === chinese.messages ? pluginChinese : {}}
            commandPrefix="/"
            exampleImageURL={image => fixtureExampleImages[image] ?? ''}
            onSubmit={setPatch}
          />
        </section>
        <aside className="patch-panel">
          <h2>{ui.patchTitle}</h2>
          <p className="file-label">application/merge-patch+json</p>
          {patch === null ? (
            <p className="empty-patch">{ui.patchEmpty}</p>
          ) : (
            <pre aria-live="polite">{JSON.stringify(patch, null, 2)}</pre>
          )}
        </aside>
      </div>
    </div>
  );
}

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
  ...(import.meta.env.DEV
    ? [
        {
          id: 'dev-forms',
          path: '/dev/forms',
          label: 'pageTitle',
          icon: SlidersHorizontal,
          group: 'main' as const,
          render: () => <FormPreview />,
        },
      ]
    : []),
];
