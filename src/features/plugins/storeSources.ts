export const sourcesKey = 'alonabot.webui.sources';
export const mirrorKey = 'alonabot.webui.storeMirror';
export const officialSource = 'AlonaBot/plugin-store';

export function loadSources(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(sourcesKey) ?? 'null');
    if (Array.isArray(parsed) && parsed.every(value => typeof value === 'string')) return parsed;
  } catch {
    // 存储内容损坏时回到官方源。
  }
  return [officialSource];
}

const repositoryPattern = /^[\w.-]+\/[\w.-]+$/;

export const validRepository = (value: string): boolean =>
  repositoryPattern.test(value) && !value.split('/').some(part => part === '.' || part === '..');
