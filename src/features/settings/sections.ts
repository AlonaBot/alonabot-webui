import { ClipboardList, Globe, HardDrive, Palette, Shield, Sliders, Wrench } from 'lucide-react';
import type { UIMessages } from '@i18n/UI';
import { navigate } from '@/shell/router';
import type { SearchItem } from '@/shell/search';

type Message = keyof UIMessages;

export const captures = [
  ['capture_context', 'executionContext', 'executionContextHint'],
  ['capture_response', 'executionResponse', 'executionResponseHint'],
  ['capture_tools', 'executionTools', 'executionToolsHint'],
] as const;
export const periods = [
  ['execution_max_age_days', 'executionDays', 'executionUsageHint'],
  ['body_max_age_days', 'executionBodyDays', undefined],
  ['preview_max_age_days', 'executionPreviewDays', undefined],
] as const;

export const settingsSections = [
  {
    id: 'general', label: 'general', icon: Palette,
    fields: ['uiLanguage', 'themeMode', 'fontSize'],
  },
  {
    id: 'core-lifecycle', label: 'coreLifecycleSection', icon: Wrench,
    fields: ['coreVersionStatus', 'viewChangelog', 'coreLifecycleControls', 'coreRestartButton', 'coreShutdownButton'],
  },
  {
    id: 'security', label: 'security', icon: Shield,
    fields: ['totpTitle', 'rotateToken', 'directSecretReveal', 'accessControl', 'currentSession'],
  },
  {
    id: 'network', label: 'networkAndDownloads', icon: Globe,
    fields: ['networkProxy', 'githubMirror', 'githubAPIBase', 'githubToken', 'storeRoute', 'sourceBuildSettings', 'goDownloadBase', 'goProxy', 'buildEnvironment'],
  },
  {
    id: 'system', label: 'system', icon: Sliders,
    fields: ['renderService', 'renderEndpoint', 'renderToken', 'renderStatus', 'renderTest', 'globalLogLevel', 'logMessageContent', 'coreDefaultLocale', 'sleepMode', 'sleepGlobalTimeout', 'corrections'],
  },
  {
    id: 'execution', label: 'executionSettings', icon: ClipboardList,
    fields: ['executionCaptureGroup', 'executionOnly', ...captures.map(([, label]) => label), 'executionRetentionGroup', ...periods.map(([, label]) => label)],
  },
  {
    id: 'storage', label: 'storageSection', icon: HardDrive,
    fields: ['storageLogs', 'storageTraceDB', 'storageBuildCache'],
  },
] as const;

export type SettingKey = (typeof settingsSections)[number]['fields'][number];

const aliases: Partial<Record<Message, Message[]>> = {
  totpTitle: ['factorSearchTerms', 'totpEnable', 'totpDisable'],
  coreLifecycleSection: ['lifecycleSearchTerms', 'coreUpdateButton', 'coreReleaseNotesLink', 'coreHostUpgradeCommand'],
  rotateToken: ['rotateTokenButton'], accessControl: ['manageUsers'], currentSession: ['logout'],
  buildEnvironment: ['clearBuildEnvironment'], corrections: ['pruneConfig'], renderToken: ['renderTokenClear'],
};

/** settingsSearch 以当前语言显示名称，另一种语言加载后补充搜索词。 */
export function settingsSearch(ui: UIMessages, other?: UIMessages): SearchItem[] {
  return settingsSections.flatMap(({ id, label, icon, fields }) => [label, ...fields].map(key => {
    const anchor = key === label || id === 'core-lifecycle' ? id
      : key.startsWith('render') ? 'render-service'
      : ['goDownloadBase', 'goProxy', 'buildEnvironment'].includes(key) ? 'sourceBuildSettings'
      : key;
    return {
      id: `setting-${key}`, title: ui[key], section: ui.settings, icon,
      context: key === label ? undefined : ui[label],
      keywords: [key, ...(aliases[key] ?? [])].flatMap(name => other ? [ui[name], other[name]] : [ui[name]]),
      run: () => navigate(`/settings#${anchor}`),
    };
  }));
}
