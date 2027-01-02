// 全局主题、基础样式、代码装饰与共享面板层最先引入。
import './styles/theme.css';
import './styles/base.css';
import './styles/code.css';
import './styles/panels.css';
import { Suspense, useEffect, useMemo, useState, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { ChartCanvas } from './components/charts/EChart';
import { LanguageSwitch } from './components/LanguageSwitch';
import { loadUI, locales, UIContext, type UIMessages } from './i18n/UI';
import { pickLocale } from './i18n/catalog';
import { Button } from './ui/Button';
import { toast, errorMessage } from './ui/toast';
import { matchPage, PagePrefetch, routes } from './routes';
import { AppShell } from './shell/AppShell';
import { loginDestination, navigate, usePath } from './shell/router';
import { UISettingsContext, type UISettings } from './shell/settings';
import { checkFactor } from './api/totp';
import { logout, restoreSession } from './api/auth';
import { AdminAPIError, onSessionExpired, setClientLocale } from './api/client';
import { getCore } from './api/core';
import { InitialConfigDialog } from './features/auth/InitialConfigDialog';
import { LoginPage } from './features/auth/LoginPage';
import { useCoreLatestRelease } from './queries/plugins';
import { updateCheckError } from './features/plugins/packageState';
import { compareVersions } from './features/plugins/versions';
import { ChangelogDialog } from './components/ChangelogDialog';
import { useTheme } from './theme/theme';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { packagesKey } from './queries/packages';
import { queryClient } from './queries/client';
import { Toaster } from './ui/Toaster';
import { TooltipProvider } from './ui/Tooltip';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { LoadingRows, Spinner } from './ui/EmptyState';
import { StatusPage } from './features/errors/StatusPage';

const languageStorageKey = 'alonabot.webui.locale';
const saved = localStorage.getItem(languageStorageKey);
const initialLocale = pickLocale(locales, saved ? [saved] : navigator.languages);
setClientLocale(initialLocale);
const initialPath = window.location.pathname === '/' ? loginDestination(null) : window.location.pathname;
const initialPage = matchPage(initialPath);
const initialPageLoad = initialPage?.load();
if (initialPage?.id === 'overview') void ChartCanvas.load();

function AdminApp() {
  const [starting, setStarting] = useState(Boolean(initialPageLoad));

  useEffect(() => {
    // 导入失败时也结束启动等待，由页面错误边界展示原始错误。
    const finish = (): void => setStarting(false);
    void initialPageLoad?.then(finish, finish);
  }, []);
  const [theme, setTheme] = useTheme();
  const [{ locale, ui }, setLanguage] = useState<{ locale: string; ui?: UIMessages }>({ locale: initialLocale });
  const [languageError, setLanguageError] = useState<string>();
  const currentPath = usePath();

  const [sessionState, setSessionState] = useState<'checking' | 'authenticated' | 'unauthenticated' | 'factor' | 'configure' | 'failed'>('checking');
  // 外壳和页面共用 Core 快照，重连刷新后同时更新版本、运行时间与更新提示。
  const coreQuery = useQuery({ queryKey: ['core-info'], queryFn: getCore, enabled: sessionState === 'authenticated', retry: false, throwOnError: false });
  const coreInfo = sessionState === 'authenticated' ? coreQuery.data : undefined;
  const coreError = coreQuery.error instanceof Error ? coreQuery.error.message : coreQuery.error ? String(coreQuery.error) : null;

  const { data: latestCore, error: coreUpdateError } = useCoreLatestRelease(sessionState === 'authenticated');
  const [showCoreContent, setShowCoreContent] = useState(true);
  const [appError, setAppError] = useState<string | null>(null);

  // 令牌轮换后持有结果对话框，独立于已认证页面展示
  const [rotatedToken, setRotatedToken] = useState<string | null>(null);
  // 登录成功后短暂触发主界面平滑入场动效
  const [justAuthenticated, setJustAuthenticated] = useState(false);

  const restore = async (onVerified?: () => void): Promise<boolean> => {
    if (!onVerified) setSessionState('checking');
    setAppError(null);
    try {
      const session = await restoreSession();
      if (session.bootstrap_pending) setSessionState('unauthenticated');
      else if (!(await checkFactor(session.expires_at_unix_ms))) {
        setSessionState('factor');
        return true;
      }
      else if (session.first_config_pending) setSessionState('configure');
      else if (onVerified) onVerified();
      else setSessionState('authenticated');
    } catch (error) {
      if (error instanceof AdminAPIError && error.status === 401) {
        setSessionState('unauthenticated');
      } else {
        setAppError(error instanceof Error ? error.message : String(error));
        setSessionState('failed');
      }
    }
    return false;
  };

  useEffect(() => {
    const unsubscribe = onSessionExpired(() => {
      queryClient.removeQueries({ queryKey: ['core-info'] });
      setSessionState('unauthenticated');
    });
    void loadUI(initialLocale).then(
      ui => setLanguage({ locale: initialLocale, ui }),
      error => setLanguageError(errorMessage(error)),
    );
    void restore();
    return unsubscribe;
  }, []);

  // 路由跳转与鉴权保护
  useEffect(() => {
    if (sessionState === 'authenticated') {
      if (currentPath === '/' || currentPath === '' || currentPath === '/login') {
        navigate(loginDestination(currentPath === '/login' && window.history.state?.returnTo), { replace: true });
      }
    } else if (sessionState === 'unauthenticated' || sessionState === 'factor') {
      if (currentPath !== '/login') {
        const { pathname, search, hash } = window.location;
        navigate('/login', { replace: true, returnTo: pathname + search + hash });
      }
    }
  }, [sessionState, currentPath]);

  // 设置页面语言与标题
  useEffect(() => {
    if (!ui) return;
    document.documentElement.lang = locale;
    if (currentPath === '/login') {
      document.title = `${ui.loginTitle} · AlonaBot`;
    } else if (currentPath === '/403') {
      document.title = `403 · ${ui.status403Title} · AlonaBot`;
    } else if (currentPath.startsWith('/components/') || currentPath.startsWith('/pages/')) {
      document.title = `${ui.plugins} · AlonaBot`;
    } else {
      const activeRoute = routes.find(r => r.path === currentPath);
      const title = activeRoute ? ui[activeRoute.label] : `404 · ${ui.status404Title}`;
      document.title = `${title} · AlonaBot`;
    }
  }, [locale, currentPath, ui]);

  useEffect(() => {
    if (sessionState !== 'authenticated') return;
    const refresh = () => { void checkFactorStatus(); };
    let active = true;
    async function checkFactorStatus() {
      try {
        const session = await restoreSession();
        if (!active) return;
        const verified = await checkFactor(session.expires_at_unix_ms);
        if (active && !verified) setSessionState('factor');
      } catch {
        // 会话失效由 onSessionExpired 处理；Core 暂时不可用时保留当前页面和未保存的修改，下次再检查。
      }
    }
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.clearInterval(timer);
    };
  }, [sessionState]);
  const handleAuthenticated = () => {
    setAppError(null);
    setJustAuthenticated(true);
    setSessionState('authenticated');
    window.setTimeout(() => setJustAuthenticated(false), 750);
  };

  const handleLogout = useCallback(async () => {
    try {
      await logout();
      queryClient.removeQueries({ queryKey: ['core-info'] });
      setSessionState('unauthenticated');
      navigate('/login', { replace: true });
    } catch (error) {
      setAppError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const handleTokenRotated = useCallback((token: string | null) => {
    setRotatedToken(token);
    queryClient.removeQueries({ queryKey: ['core-info'] });
    setSessionState('unauthenticated');
  }, []);

  const handleSetLocale = useCallback(async (tag: string) => {
    try {
      const messages = await loadUI(tag);
      localStorage.setItem(languageStorageKey, tag);
      setClientLocale(tag);
      setLanguage({ locale: tag, ui: messages });
      void queryClient.invalidateQueries({ queryKey: packagesKey });
    } catch (error) {
      toast.error(error);
    }
  }, []);

  const uiSettingsValue = useMemo<UISettings>(() => ({
    locale,
    setLocale: handleSetLocale,
    theme,
    setTheme,
    logout: handleLogout,
    tokenRotated: handleTokenRotated,
  }), [locale, handleSetLocale, theme, setTheme, handleLogout, handleTokenRotated]);

  if (!ui) return languageError ? <p role="alert">{languageError}</p> : null;

  const renderContent = () => {
    if (sessionState === 'checking' || sessionState === 'failed' || (sessionState === 'authenticated' && starting && (currentPath === initialPath || currentPath === '/'))) {
      return (
        <div className="alona-shell-empty-view">
          {appError ? (
            <>
              <p role="alert">{appError}</p>
              <button type="button" className="cursor-pointer" onClick={() => void restore()}>{ui.refresh}</button>
            </>
          ) : (
            <Spinner size={28} />
          )}
        </div>
      );
    }

    if (sessionState === 'configure') return <InitialConfigDialog claimedToken={null} onComplete={() => void restore()} />;

    if (sessionState === 'factor' || sessionState === 'unauthenticated') {
      return <LoginPage rotatedToken={rotatedToken} onRotationSaved={() => setRotatedToken(null)} needsFactor={sessionState === 'factor'} onTokenAccepted={restore} onAuthenticated={handleAuthenticated} onBack={handleLogout} locale={locale} onLocaleChange={handleSetLocale} theme={theme} onThemeChange={setTheme} />;
    }

    if (currentPath === '/login') return null;

    const matchedRoute = matchPage(currentPath);

    return (
      <UISettingsContext.Provider value={uiSettingsValue}>
        <AppShell
          version={coreInfo?.version ?? '—'}
          coreStartedAt={coreInfo?.started_at}
          entering={justAuthenticated}
          onLogout={handleLogout}
          coreUpdateError={updateCheckError(coreUpdateError, ui, locale)}
          coreUpdate={latestCore && coreInfo && compareVersions(latestCore.version, coreInfo.version) === 1 ? { version: latestCore.version, releaseURL: latestCore.release_url } : undefined}
        >
          {coreInfo && <ChangelogDialog component="core" version={coreInfo.version} open={showCoreContent} automatic onClose={() => setShowCoreContent(false)} />}
          {(appError || coreError) && (
            <div className="alona-plugins-error-banner" role="alert">
              <span>{appError || coreError}</span>
              <Button size="sm" variant="ghost" onClick={() => { setAppError(null); return coreQuery.refetch(); }}>{ui.refresh}</Button>
            </div>
          )}
          {import.meta.env.DEV && matchedRoute?.id === 'dev-forms' ? (
            <div className="alona-dev-form-toolbar">
              <LanguageSwitch
                value={locale}
                onChange={handleSetLocale}
              />
            </div>
          ) : null}

          <ErrorBoundary key={currentPath} path={currentPath} onReauthenticate={() => void handleLogout()}>
            <Suspense fallback={<LoadingRows />}>
              {currentPath === '/403' ? (
                <StatusPage code={403} path={currentPath} onReauthenticate={() => void handleLogout()} />
              ) : matchedRoute ? (
                matchedRoute.render()
              ) : (
                <StatusPage code={404} path={currentPath} />
              )}
              <PagePrefetch />
            </Suspense>
          </ErrorBoundary>
        </AppShell>
      </UISettingsContext.Provider>
    );
  };

  return (
    <UIContext value={ui}>
      {renderContent()}
      <Toaster />

    </UIContext>
  );
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <AdminApp />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
