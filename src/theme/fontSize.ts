/** 根字号范围，与 index.html 首屏脚本的取值一致。 */
export const minFontSize = 12;
export const maxFontSize = 20;
export const defaultFontSize = 14;

const fontSizeStorageKey = 'alonabot.webui.fontSize';

/** 读取首屏脚本已应用到根节点的字号。 */
export function currentFontSize(): number {
  return Number.parseFloat(document.documentElement.style.fontSize) || defaultFontSize;
}

/** 把字号保存到当前浏览器并立即应用；--font-scale 供扩展页 iframe 缩放。 */
export function saveFontSize(size: number): void {
  localStorage.setItem(fontSizeStorageKey, String(size));
  document.documentElement.style.fontSize = `${size}px`;
  document.documentElement.style.setProperty('--font-scale', String(size / defaultFontSize));
}
