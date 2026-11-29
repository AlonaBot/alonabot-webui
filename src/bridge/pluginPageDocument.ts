// 扩展 HTML 在沙箱中执行；公共资源及其加载顺序由 WebUI 装配。
export type PageResources = {
  styles: readonly string[];
  scripts: readonly string[];
};

export const pageResources: PageResources = {
  styles: ['/page/page.css'],
  scripts: ['/page/page.js', '/page/qrcode.js'],
};

/** assemblePluginPage 在扩展业务脚本之前插入公共资源，并保留原页面的相对地址。 */
export function assemblePluginPage(html: string, pageURL: string, resources: PageResources): string {
  const page = new DOMParser().parseFromString(html, 'text/html');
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
    script.src = new URL(path, window.location.href).href;
    return script;
  });
  // 重新解析 srcDoc 时，普通外部脚本按声明顺序执行，先建立公共 API 再解析业务脚本。
  page.head.prepend(base, ...styles, ...scripts);
  return '<!doctype html>\n' + page.documentElement.outerHTML;
}
