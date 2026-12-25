import { useEffect, useLayoutEffect, useMemo, useRef, useState, useContext, type JSX } from 'react';
import { AdminAPIError, request } from '../api/client';
import type { PackagePage } from '../api/packages';
import { bindPluginPage, themeState } from '../bridge/pluginPage';
import { assemblePluginPage, pageResources } from '../bridge/pluginPageDocument';
import { SearchContext } from '../shell/search';
import { useUI } from '../i18n/UI';
import { useUISettings } from '../shell/settings';
import { LoadingRows } from '../ui/EmptyState';

// 首轮请求迟迟没有结果的页面（例如一打开就长轮询）最多再等这么久就显示。
const revealDelay = 1000;

export function PluginPageFrame({ page: { component_id: id, id: pageID, entry, title } }: { page: PackagePage }): JSX.Element {
  const { locale } = useUISettings();
  const { open } = useContext(SearchContext);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<ReturnType<typeof bindPluginPage> | null>(null);
  const ui = useUI();
  const language = useMemo(() => ({ locale, editorLabels: [ui.markdownEdit, ui.markdownSplit, ui.markdownPreview] }), [locale, ui]);
  const languageRef = useRef(language);
  const key = `${id}:${pageID}:${entry}`;
  const [page, setPage] = useState<{ key: string; error?: string }>();
  const current = page?.key === key ? page : undefined;
  const [readyKey, setReadyKey] = useState<string>();
  const ready = readyKey === key;
  const revealTimer = useRef<number>(undefined);
  languageRef.current = language;
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let disposed = false;
    // 在子页脚本运行前绑定，保留 hello 握手后收到的主题与语言订阅。
    bridgeRef.current = bindPluginPage(frame, { id, language: languageRef.current, openSearch: open, onReady: () => setReadyKey(key) });
    void request(entry, {}, async response => {
      const contentType = response.headers.get('content-type') ?? '';
      if (!/^text\/html(?:\s*;|\s*$)/i.test(contentType)) throw new Error(`Expected text/html, received ${contentType}`);
      const encoding = contentType.match(/charset\s*=\s*"?([^;"\s]+)/i)?.[1] ?? 'utf-8';
      return new TextDecoder(encoding).decode(await response.arrayBuffer());
    }).then(html => {
      if (disposed) return;
      const assembled = assemblePluginPage(html, new URL(entry, window.location.href).href, pageResources, pageID, { ...languageRef.current, ...themeState() });
      frame.srcdoc = assembled;
      setPage({ key });
    }).catch(error => {
      if (disposed) return;
      const message = error instanceof AdminAPIError
        ? `HTTP ${error.status}\n${error.responseBody ?? error.message}`
        : error instanceof Error ? error.message : String(error);
      setPage({ key, error: message });
    });
    return () => { disposed = true; window.clearTimeout(revealTimer.current); setReadyKey(undefined); bridgeRef.current?.dispose(); bridgeRef.current = null; };
  }, [id, pageID, entry, key, open]);
  useEffect(() => { bridgeRef.current?.setLocale(language); }, [language]);
  return <>
    {current?.error && <pre role="alert" className="alona-form-error">{current.error}</pre>}
    <div className="alona-plugin-page" hidden={Boolean(current?.error)}>
      {!ready && !current?.error && <LoadingRows rows={4} />}
      <iframe key={key} ref={frameRef} className="alona-plugin-page-frame" title={title} aria-busy={!ready}
        onLoad={() => {
          // 写入文档前的空白页也会触发 load。
          if (!frameRef.current?.srcdoc) return;
          window.clearTimeout(revealTimer.current);
          revealTimer.current = window.setTimeout(() => setReadyKey(key), revealDelay);
        }}
        sandbox="allow-scripts allow-forms allow-popups" />
    </div>
  </>;
}
