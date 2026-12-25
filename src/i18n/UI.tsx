import { createContext, useContext } from 'react';

export type UIMessages = typeof import('./en-US').ui;

export const catalogs = {
  'en-US': () => import('./en-US'),
  'zh-CN': () => import('./zh-CN'),
};

export async function loadUI(locale: string): Promise<UIMessages> {
  return (await catalogs[locale as keyof typeof catalogs]()).ui;
}

// 界面语言与 props.messages 提供的插件字段翻译分别选择。
export const UIContext = createContext<UIMessages | null>(null);
export function useUI(): UIMessages {
  const ui = useContext(UIContext);
  if (!ui) throw new Error('useUI must be used within UIContext');
  return ui;
}
