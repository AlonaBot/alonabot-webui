// marked 的 exports 未开放浏览器脚本，按文件路径引用。
import markedURL from '../../node_modules/marked/lib/marked.umd.js?url';
import english from '../../i18n/en-US.json';
import chinese from '../../i18n/zh-CN.json';

// 扩展 HTML 在沙箱中执行；公共资源及其加载顺序由 WebUI 装配。
export type PageResources = {
  styles: readonly string[];
  scripts: readonly string[];
};

export const pageResources: PageResources = {
  styles: ['/page/page.css'],
  scripts: ['/page/page.js', '/page/qrcode.js', markedURL, '/page/elements.js'],
};

const editorLabels = JSON.stringify(Object.fromEntries(
  Object.entries({ 'en-US': english, 'zh-CN': chinese }).map(([locale, { messages }]) => [locale,
    [messages.markdownEdit, messages.markdownSplit, messages.markdownPreview],
  ]),
));

/** 页面首次绘制要用的外观与语言；写进文档本身，避免先画成默认样子再重画。 */
export interface PageAppearance {
  readonly locale: string;
  readonly theme: 'light' | 'dark';
  readonly tokens: Readonly<Record<string, string>>;
}

/** assemblePluginPage 在扩展业务脚本之前插入公共资源，并保留原页面的相对地址。 */
export function assemblePluginPage(html: string, pageURL: string, resources: PageResources, pageID: string, appearance: PageAppearance): string {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const root = page.documentElement;
  root.dataset.page = pageID;
  root.dataset.theme = appearance.theme;
  root.dataset.abLocale = appearance.locale;
  for (const [name, value] of Object.entries(appearance.tokens)) root.style.setProperty(name, value);

  const originalBase = page.querySelector('base[href]');
  const base = originalBase ?? page.createElement('base');
  base.setAttribute('href', new URL(originalBase?.getAttribute('href') ?? '', pageURL).href);

  const styles = resources.styles.map(path => {
    const link = page.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL(path, window.location.href).href;
    return link;
  });
  const scripts = resources.scripts.map(path => {
    const script = page.createElement('script');
    if (path === '/page/elements.js') script.dataset.labels = editorLabels;
    script.src = new URL(path, window.location.href).href;
    return script;
  });
  // 重新解析 srcDoc 时，普通外部脚本按声明顺序执行，先建立公共 API 再解析业务脚本。
  page.head.prepend(base, ...styles, ...scripts);
  return '<!doctype html>\n' + root.outerHTML;
}
