import { useEffect, useLayoutEffect, useRef, useState, useContext, type JSX } from 'react';
import { AdminAPIError, request } from '../api/client';
import type { PackagePage } from '../api/packages';
import { bindPluginPage } from '../bridge/pluginPage';
import { assemblePluginPage, pageResources } from '../bridge/pluginPageDocument';
import { SearchContext } from '../shell/search';
import { useUISettings } from '../shell/settings';

export function PluginPageFrame({ page: { component_id: id, id: pageID, entry, title } }: { page: PackagePage }): JSX.Element {
  const { locale } = useUISettings();
  const { open } = useContext(SearchContext);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<ReturnType<typeof bindPluginPage> | null>(null);
  const localeRef = useRef(locale);
  const key = `${id}:${pageID}:${entry}`;
  const [page, setPage] = useState<{ key: string; error?: string }>();
  const current = page?.key === key ? page : undefined;
  localeRef.current = locale;
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let disposed = false;
    // 在子页脚本运行前绑定，保留 hello 握手后收到的主题与语言订阅。
    bridgeRef.current = bindPluginPage(frame, { id, locale: localeRef.current, openSearch: open });
    void request(entry, {}, async response => {
      const contentType = response.headers.get('content-type') ?? '';
      if (!/^text\/html(?:\s*;|\s*$)/i.test(contentType)) throw new Error(`Expected text/html, received ${contentType}`);
      const encoding = contentType.match(/charset\s*=\s*"?([^;"\s]+)/i)?.[1] ?? 'utf-8';
      return new TextDecoder(encoding).decode(await response.arrayBuffer());
    }).then(html => {
      if (disposed) return;
      const assembled = assemblePluginPage(html, new URL(entry, window.location.href).href, pageResources, pageID);
      frame.srcdoc = assembled;
      setPage({ key });
    }).catch(error => {
      if (disposed) return;
      const message = error instanceof AdminAPIError
        ? `HTTP ${error.status}\n${error.responseBody ?? error.message}`
        : error instanceof Error ? error.message : String(error);
      setPage({ key, error: message });
    });
    return () => { disposed = true; bridgeRef.current?.dispose(); bridgeRef.current = null; };
  }, [id, pageID, entry, key, open]);
  useEffect(() => { bridgeRef.current?.setLocale(locale); }, [locale]);
  return <>
    {current?.error && <pre role="alert" className="alona-form-error">{current.error}</pre>}
    <iframe key={key} ref={frameRef} className="alona-plugin-page-frame" title={title}
      style={current?.error ? { display: 'none' } : undefined} aria-busy={!current}
      sandbox="allow-scripts allow-forms allow-popups" />
  </>;
}
