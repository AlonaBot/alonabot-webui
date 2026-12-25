import { createContext, useContext } from 'react';

type Shared<English, Chinese> = Record<keyof English & keyof Chinese, string>;

/** 各业务域的文案键；只有中英文都有的键才能使用。新增业务域时补一行。 */
export type UIMessages =
  & Shared<typeof import('./en-US/accounts.json'), typeof import('./zh-CN/accounts.json')>
  & Shared<typeof import('./en-US/auth.json'), typeof import('./zh-CN/auth.json')>
  & Shared<typeof import('./en-US/common.json'), typeof import('./zh-CN/common.json')>
  & Shared<typeof import('./en-US/conversations.json'), typeof import('./zh-CN/conversations.json')>
  & Shared<typeof import('./en-US/errors.json'), typeof import('./zh-CN/errors.json')>
  & Shared<typeof import('./en-US/logs.json'), typeof import('./zh-CN/logs.json')>
  & Shared<typeof import('./en-US/models.json'), typeof import('./zh-CN/models.json')>
  & Shared<typeof import('./en-US/overview.json'), typeof import('./zh-CN/overview.json')>
  & Shared<typeof import('./en-US/permissions.json'), typeof import('./zh-CN/permissions.json')>
  & Shared<typeof import('./en-US/plugins.json'), typeof import('./zh-CN/plugins.json')>
  & Shared<typeof import('./en-US/profiles.json'), typeof import('./zh-CN/profiles.json')>
  & Shared<typeof import('./en-US/settings.json'), typeof import('./zh-CN/settings.json')>
  & Shared<typeof import('./en-US/shell.json'), typeof import('./zh-CN/shell.json')>
  & Shared<typeof import('./en-US/users.json'), typeof import('./zh-CN/users.json')>;

export const locales = ['en-US', 'zh-CN'];

const domains = import.meta.glob<Partial<UIMessages>>('./*/*.json', { import: 'default' });

/** loadUI 下载一种语言的全部业务域并合并。 */
export async function loadUI(locale: string): Promise<UIMessages> {
  const loads = Object.entries(domains).filter(([path]) => path.startsWith(`./${locale}/`));
  return Object.assign({}, ...await Promise.all(loads.map(([, load]) => load())));
}

// 界面语言与 props.messages 提供的插件字段翻译分别选择。
export const UIContext = createContext<UIMessages | null>(null);
export function useUI(): UIMessages {
  const ui = useContext(UIContext);
  if (!ui) throw new Error('useUI must be used within UIContext');
  return ui;
}
