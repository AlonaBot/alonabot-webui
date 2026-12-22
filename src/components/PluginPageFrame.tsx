import { useEffect, useLayoutEffect, useRef, useState, useContext, type JSX } from 'react';
import { AdminAPIError } from '../api/client';
import { requestPluginPage } from '../api/packages';
import { bindPluginPage, type InstanceConfigBridge } from '../bridge/pluginPage';
import { assemblePluginPage, pageResources } from '../bridge/pluginPageDocument';
import { SearchContext } from '../shell/search';
import { useUISettings } from '../shell/settings';

export function PluginPageFrame({ id, path, title, className = 'alona-plugin-page-frame', config, active = true }: {
  id: string; path: string; title: string; className?: string; config?: InstanceConfigBridge; active?: boolean;
}): JSX.Element {
  const { locale } = useUISettings();
  const { open } = useContext(SearchContext);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<ReturnType<typeof bindPluginPage> | null>(null);
  const localeRef = useRef(locale);
  const key = `${id}:${path}`;
  const [page, setPage] = useState<{ key: string; error?: string }>();
  const current = page?.key === key ? page : undefined;
  localeRef.current = locale;
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!active || !frame) return;
    let disposed = false;
    // 在子页脚本运行前绑定，保留 hello 握手后收到的主题与语言订阅。
    bridgeRef.current = bindPluginPage(frame, { id, locale: localeRef.current, openSearch: open, config });
    const relative = path.replace(/^\//, '');
    const pageURL = new URL(`/plugins/${encodeURIComponent(id)}/${relative}`, window.location.href).href;
    void requestPluginPage(id, { method: 'GET', path: relative }).then(response => {
      if (disposed) return;
      const contentType = response.headers['content-type'] ?? '';
      const encoding = contentType.match(/charset\s*=\s*"?([^;"\s]+)/i)?.[1] ?? 'utf-8';
      const html = new TextDecoder(encoding).decode(Uint8Array.from(atob(response.body_base64), char => char.charCodeAt(0)));
      if (response.status < 200 || response.status >= 300) throw new AdminAPIError(response.status, `HTTP ${response.status}\n${html}`);
      if (!/^text\/html(?:\s*;|\s*$)/i.test(contentType)) throw new Error(`Expected text/html, received ${contentType}`);
      const assembled = assemblePluginPage(html, pageURL, pageResources);
      frame.srcdoc = assembled;
      setPage({ key });
    }).catch(error => {
      if (!disposed) setPage({ key, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { disposed = true; bridgeRef.current?.dispose(); bridgeRef.current = null; };
  }, [id, path, key, open, config, active]);
  useEffect(() => { bridgeRef.current?.setLocale(locale); }, [locale]);
  return <>
    {current?.error && <pre role="alert" className="alona-form-error">{current.error}</pre>}
    <iframe key={key} ref={frameRef} className={className} title={title}
      style={current?.error ? { display: 'none' } : undefined} aria-busy={!current}
      sandbox="allow-scripts allow-forms allow-popups" />
  </>;
}
