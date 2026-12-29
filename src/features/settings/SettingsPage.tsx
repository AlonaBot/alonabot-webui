import { FactorSettings } from '@/features/auth/FactorForm';
import { useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HardDrive, KeyRound, Laptop, LogOut, Moon, Sun, Trash2 } from 'lucide-react';
import { rotateAdminToken } from '@/api/auth';
import {
  clearBuildEnvironment,
  getBuildEnvironment,
  getCore,
  getCoreConfigDiagnostics,
  getCoreSleep,
  getDefaultLocale,
  getDownloadSettings,
  getGitHubSettings,
  getSecretReveal,
  pruneCoreConfig,
  revealGitHubToken,
  setCoreSleep,
  setDefaultLocale,
  setDownloadSettings,
  setGitHubSettings,
  secretRevealKey,
  setSecretReveal,
  type CoreSleep,
  type DownloadSettings,
  type GitHubSettings,
  type GitHubSettingsUpdate,
} from '@/api/core';
import { getLogLevels, getLogMessageContent, setGlobalLogLevel, setLogMessageContent } from '@/api/logs';
import type { GlobalLogLevel } from '@/api/logs';
import { useCoreLatestRelease } from '@/queries/plugins';
import { ChangelogDialog } from '@/components/ChangelogDialog';
import { DurationInput } from '@/components/DurationInput';
import { SecretInput } from '@/components/SecretInput';
import { ReauthDialog, useSecretReveal } from '@/components/SecretReveal';
import { DraftScopeProvider, SaveBar, useCurrentDraftScope, useDraft, useDraftScope } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { isPositiveDuration } from '@/lib/duration';
import { useScrollSpy } from '@/lib/useScrollSpy';
import { isSecretSet } from '@/schema/patch';
import { Link } from '@/shell/router';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { ContentSwap, useLoadingPlaceholder } from '@/ui/ContentSwap';
import { ConfirmDialog, Dialog } from '@/ui/Dialog';
import { Disclosure } from '@/ui/Disclosure';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { Select } from '@/ui/Select';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { Switch } from '@/ui/Switch';
import { TabBar } from '@/ui/Tabs';
import { toast } from '@/ui/toast';
import { CoreLifecycleSection } from './CoreLifecycleSection';
import { ExecutionSettingsSection } from './ExecutionSettingsSection';
import { FontSizeSetting } from './FontSizeSetting';
import { RenderServiceSection } from './RenderServiceSection';
import { StorageSettingsSection } from './StorageSettingsSection';
import { settingsSections } from './sections';
import { Row, scrollToSetting } from './Row';

const storeMirrorKey = 'alonabot.webui.storeMirror';
const custom = '\u0000custom';

/** PendingPlaceholder 在本地设置查询尚未返回时向 ContentSwap 登记占位，避免首屏分批撑开。 */
function PendingPlaceholder(): null {
  useLoadingPlaceholder();
  return null;
}

function PresetField({
  value,
  presets,
  placeholder,
  onCommit,
  ariaLabel,
}: {
  value: string;
  presets: { value: string; label: string }[];
  placeholder: string;
  onCommit: (value: string, explicit?: boolean) => Promise<void>;
  ariaLabel: string;
}): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const known = presets.some(item => item.value === value);
  const [mode, setMode] = useState(known ? value : custom);
  const [draft, setDraft] = useState(known ? '' : value);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setMode(known ? value : custom);
    setDraft(known ? '' : value);
  }, [value, known]);

  const commit = async (next: string, explicit = false): Promise<boolean> => {
    setPending(true);
    try {
      await onCommit(next, explicit);
      return true;
    } catch {
      return false;
    } finally {
      setPending(false);
    }
  };

  const dirty = mode === custom && draft.trim() !== value;
  useDraft(dirty, {
    save: () => commit(draft.trim(), true),
    discard: () => {
      setMode(known ? value : custom);
      setDraft(known ? '' : value);
    },
  });

  return (
    <div className="flex flex-col items-end gap-2">
      <Select
        aria-label={ariaLabel}
        value={mode}
        disabled={pending || drafts.busy}
        options={[...presets, { value: custom, label: ui.customValue }]}
        onValueChange={next => {
          setMode(next);
          if (next !== custom) void commit(next);
        }}
      />
      {mode === custom && (
        <form
          className="flex items-center gap-2"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            drafts.save();
          }}
        >
          <input
            className="alona-input w-56 font-mono text-xs"
            value={draft}
            placeholder={placeholder}
            aria-label={ariaLabel}
            disabled={pending || drafts.busy}
            spellCheck={false}
            onChange={event => setDraft(event.target.value)}
          />
        </form>
      )}
    </div>
  );
}

function SettingsDraftBinding({
  dirty,
  onSave,
  onDiscard,
}: {
  readonly dirty: boolean;
  readonly onSave: () => Promise<boolean>;
  readonly onDiscard: () => void;
}): null {
  useDraft(dirty, { save: onSave, discard: onDiscard });
  return null;
}

function GitHubTokenField({ value, onCommit }: {
  value: GitHubSettings['github_token'];
  onCommit: (token: string | null) => Promise<void>;
}): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const secrets = useSecretReveal('github', (_, token) => revealGitHubToken(token));
  const [draft, setDraft] = useState('');
  const [revealed, setRevealed] = useState<string>();
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);

  const reset = (): void => {
    setDraft('');
    setRevealed(undefined);
    setRevision(current => current + 1);
  };
  const commit = async (token: string | null): Promise<boolean> => {
    setPending(true);
    try {
      await onCommit(token);
      reset();
      return true;
    } catch (error) {
      toast.error(error);
      return false;
    } finally {
      setPending(false);
    }
  };
  useDraft(Boolean(draft.trim()), { save: () => commit(draft.trim()), discard: reset });

  return (
    <>
      <form className="flex w-full items-center gap-2 sm:w-auto" onSubmit={event => {
        event.preventDefault();
        drafts.save();
      }}>
        <SecretInput
          key={revision}
          label={ui.githubToken}
          className="alona-input w-full sm:w-88"
          value={draft || value}
          revealed={revealed}
          placeholder={ui.secretUnset}
          disabled={pending || drafts.busy}
          onReveal={async () => {
            setPending(true);
            try {
              setRevealed(await secrets.reveal([]));
            } finally {
              setPending(false);
            }
          }}
          onChange={next => {
            setRevealed(undefined);
            setDraft(next);
          }}
        />
        {isSecretSet(value) && (
          <Button type="button" size="sm" variant="ghost" aria-label={ui.renderTokenClear} disabled={pending || drafts.busy} onClick={() => void commit(null)}>
            {ui.clear}
          </Button>
        )}
      </form>
      {secrets.dialog}
    </>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 系统设置：左侧快速锚点 + 外观、Core 版本与生命周期、安全、网络与下载、系统运行、执行记录卡片。 */
export function SettingsPage(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const drafts = useDraftScope();
  const { locale, setLocale, theme, setTheme, logout, tokenRotated } = useUISettings();

  const core = useQuery({ queryKey: ['core-info'], queryFn: getCore });
  const latestRelease = useCoreLatestRelease();
  const logs = useQuery({ queryKey: ['log-levels'], queryFn: getLogLevels });
  const messageContent = useQuery({ queryKey: ['log-message-content'], queryFn: getLogMessageContent });
  const coreLocale = useQuery({ queryKey: ['core-locale'], queryFn: getDefaultLocale });
  const diagnostics = useQuery({ queryKey: ['core-diagnostics'], queryFn: getCoreConfigDiagnostics });
  const sleep = useQuery({ queryKey: ['core-sleep'], queryFn: getCoreSleep });
  const downloads = useQuery({ queryKey: ['core-downloads'], queryFn: getDownloadSettings });
  const secretReveal = useQuery({ queryKey: secretRevealKey, queryFn: getSecretReveal, retry: false });
  const github = useQuery({ queryKey: ['core-github'], queryFn: getGitHubSettings });
  const build = useQuery({ queryKey: ['build-environment'], queryFn: getBuildEnvironment });

  const [storeMirror, setStoreMirror] = useState(() => localStorage.getItem(storeMirrorKey) ?? 'auto');
  const [sleepDraft, setSleepDraft] = useState<Pick<CoreSleep, 'mode' | 'idle_timeout'> | null>(null);
  const [rotating, setRotating] = useState(false);
  const [enablingReveal, setEnablingReveal] = useState(false);
  const [revealPending, setRevealPending] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [messageContentPending, setMessageContentPending] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);

  // 开关与下拉框的新值就是保存结果，不传 success；由按钮提交或需要后续操作时才提示。
  const write = async (action: () => Promise<unknown>, keys: string[][], success?: string): Promise<void> => {
    try {
      await action();
      if (success) toast.success(success);
    } catch (error: unknown) {
      toast.error(error);
      throw error;
    } finally {
      for (const key of keys) void client.invalidateQueries({ queryKey: key });
    }
  };
  const saveDownload = async (patch: Partial<DownloadSettings>, note?: string): Promise<void> => {
    await write(() => setDownloadSettings(patch), [['core-downloads']], note);
    client.setQueryData<DownloadSettings>(['core-downloads'], current => (current ? { ...current, ...patch } : current));
  };
  const saveGitHub = async (patch: Partial<GitHubSettingsUpdate>, note?: string): Promise<void> => {
    const current = client.getQueryData<GitHubSettings>(['core-github']) ?? github.data;
    if (!current) return;
    const { github_api_base, github_download_prefix } = current;
    const { github_token, ...addresses } = patch;
    const update = { github_api_base, github_download_prefix, ...patch };
    if (github_token === undefined) {
      await write(() => setGitHubSettings(update), [['core-github']], note);
      client.setQueryData<GitHubSettings>(['core-github'], previous => previous && { ...previous, ...addresses });
      return;
    }
    await setGitHubSettings(update);
    await client.cancelQueries({ queryKey: ['core-github'] });
    client.setQueryData<GitHubSettings>(['core-github'], previous => previous && {
      ...previous, ...addresses, github_token: { $secret_set: github_token !== null },
    });
    for (const key of ['core-github', 'latest-release', 'latest-releases', 'core-latest-release']) {
      void client.invalidateQueries({ queryKey: [key] });
    }
    toast.success(ui.saveSuccess);
  };
  const sleepValue = sleepDraft ?? sleep.data;
  const sleepDirty = Boolean(
    sleepDraft && sleep.data && (sleepDraft.mode !== sleep.data.mode || sleepDraft.idle_timeout !== sleep.data.idle_timeout),
  );
  const sleepInvalid = Boolean(
    sleepDraft && sleepDraft.mode === 'component_idle' && !isPositiveDuration(sleepDraft.idle_timeout),
  );
  const saveSleep = async (): Promise<boolean> => {
    if (!sleepDraft || (sleepDraft.mode === 'component_idle' && !isPositiveDuration(sleepDraft.idle_timeout))) {
      return false;
    }
    try {
      await write(() => setCoreSleep(sleepDraft), [['core-sleep']], ui.saveSuccess);
      setSleepDraft(null);
      return true;
    } catch {
      return false;
    }
  };

  const [buildOpen, setBuildOpen] = useState(window.location.hash === '#sourceBuildSettings');
  const [settled, setSettled] = useState(false);
  const contentContainerRef = useRef<HTMLDivElement>(null);
  const sectionIDs = useMemo(() => settingsSections.map(section => section.id), []);

  const sectionForAnchor = (anchor: string): string | null => {
    if (!anchor) return null;
    const direct = settingsSections.find(section => section.id === anchor);
    if (direct) return direct.id;
    if (anchor === 'render-service') return 'system';
    const byField = settingsSections.find(section => (section.fields as readonly string[]).includes(anchor));
    return byField?.id ?? null;
  };

  const { activeId: activeSection, setActiveId: setActiveSection, jumpTo: jumpToSection } = useScrollSpy({
    ids: sectionIDs,
    containerRef: contentContainerRef,
    offsetTop: 104,
    scrollOffset: 20,
    enabled: settled,
    initialActiveId: sectionForAnchor(window.location.hash.slice(1)),
  });

  useEffect(() => {
    if (!settled) return;
    let frameId: number | null = null;
    // 等 ContentSwap 真正展示后再执行 hash 定位，避免隐藏占位期间滚动落空。
    const locate = (): void => {
      if (window.location.pathname !== '/settings') return;
      const anchor = window.location.hash.slice(1);
      if (!anchor) return;
      const mapped = sectionForAnchor(anchor);
      if (mapped) setActiveSection(mapped);
      if (anchor === 'sourceBuildSettings') {
        setBuildOpen(true);
        if (frameId !== null) window.cancelAnimationFrame(frameId);
        frameId = window.requestAnimationFrame(() => {
          frameId = null;
          document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
        });
        return;
      }
      document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
    };
    locate();
    window.addEventListener('popstate', locate);
    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      window.removeEventListener('popstate', locate);
    };
  }, [settled, setActiveSection]);

  const initialPending =
    core.isPending ||
    secretReveal.isPending ||
    github.isPending ||
    logs.isPending ||
    coreLocale.isPending ||
    sleep.isPending ||
    diagnostics.isPending;

  return (
    <DraftScopeProvider scope={drafts}>
      <SettingsDraftBinding dirty={sleepDirty} onSave={saveSleep} onDiscard={() => setSleepDraft(null)} />
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      {/* 桌面端左侧锚点导航 */}
      <aside className="hidden w-52 shrink-0 lg:sticky lg:top-20 lg:block" data-scrollspy-nav>
        <nav aria-label={ui.settings} className="alona-glass flex flex-col gap-1 rounded-[18px] p-2">
          {settingsSections.map(anchor => {
            const active = (activeSection ?? sectionIDs[0]) === anchor.id;
            return (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                aria-current={active ? 'location' : undefined}
                onClick={event => {
                  event.preventDefault();
                  jumpToSection(anchor.id);
                  const nextURL = `${window.location.pathname}${window.location.search}#${anchor.id}`;
                  window.history.replaceState(window.history.state, '', nextURL);
                }}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition-colors',
                  active
                    ? 'bg-[var(--color-accent-soft)]/80 font-semibold text-[var(--color-accent-strong)]'
                    : 'font-medium text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-2)]/75 hover:text-[var(--color-ink)]',
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 bottom-2 left-0 w-[2.5px] rounded-r-full bg-[var(--color-accent-bright)]"
                  />
                )}
                <anchor.icon size={15} aria-hidden="true" />
                <span>{ui[anchor.label]}</span>
              </a>
            );
          })}
        </nav>
      </aside>

      <div ref={contentContainerRef} className="flex min-w-0 flex-1 flex-col gap-5">
        <ContentSwap
          id="settings"
          className="flex flex-col gap-5"
          onSettled={() => setSettled(true)}
          placeholder={
            <div className="flex flex-col gap-5">
              <SpotlightCard className="space-y-4 p-5 sm:p-6">
                <Skeleton height={22} width="24%" />
                <Skeleton height={44} />
                <Skeleton height={44} />
              </SpotlightCard>
              <SpotlightCard className="space-y-4 p-5 sm:p-6">
                <Skeleton height={22} width="32%" />
                <Skeleton height={64} />
                <Skeleton height={44} />
              </SpotlightCard>
              <SpotlightCard className="space-y-4 p-5 sm:p-6">
                <Skeleton height={22} width="28%" />
                <Skeleton height={120} />
              </SpotlightCard>
            </div>
          }
        >
          {initialPending && <PendingPlaceholder />}
          <SpotlightCard id="general" className="scroll-mt-20 p-5 sm:p-6">
          <h2 className="mb-4 text-base font-bold tracking-tight text-[var(--color-ink)]">{ui.general}</h2>
          <Row setting="uiLanguage" description={ui.uiLanguageDesc}>
            <Select
              aria-label={ui.uiLanguage}
              value={locale}
              onValueChange={setLocale}
              options={[
                { value: 'zh-CN', label: ui.languageChinese },
                { value: 'en-US', label: ui.languageEnglish },
              ]}
            />
          </Row>
          <Row setting="themeMode" description={ui.themeModeDesc}>
            <TabBar
              variant="pill"
              value={theme}
              onValueChange={value => setTheme(value as typeof theme)}
              aria-label={ui.themeMode}
              items={[
                { value: 'light', label: <><Sun size={13} /> {ui.themeLight}</> },
                { value: 'dark', label: <><Moon size={13} /> {ui.themeDark}</> },
                { value: 'system', label: <><Laptop size={13} /> {ui.themeSystem}</> },
              ]}
            />
          </Row>
          <FontSizeSetting />
        </SpotlightCard>

        {/* Core 生命周期与在线更新中心 */}
        <CoreLifecycleSection
          core={core.data}
          latestRelease={latestRelease.isError ? null : latestRelease.data}
          onOpenChangelog={() => setChangelogOpen(true)}
          onCoreRestored={async () => {
            await client.invalidateQueries();
          }}
        />

        <SpotlightCard id="security" className="scroll-mt-20 p-5 sm:p-6">
          <h2 className="mb-4 text-base font-bold tracking-tight text-[var(--color-ink)]">{ui.security}</h2>
          <Row setting="totpTitle" description={ui.totpDescription}><FactorSettings /></Row>
          <Row setting="rotateToken" description={ui.rotateTokenDesc}>
            <Button size="sm" icon={<KeyRound size={14} />} onClick={() => setRotating(true)}>
              {ui.rotateTokenButton}
            </Button>
          </Row>
          {secretReveal.data && (
            <Row setting="directSecretReveal" description={ui.directSecretRevealDesc}>
              <Switch
                aria-label={ui.directSecretReveal}
                checked={secretReveal.data.direct}
                pending={revealPending}
                onCheckedChange={checked => {
                  if (checked) {
                    setEnablingReveal(true);
                    return;
                  }
                  setRevealPending(true);
                  void write(() => setSecretReveal(false), [secretRevealKey])
                    .catch(() => undefined)
                    .finally(() => setRevealPending(false));
                }}
              />
            </Row>
          )}
          <Row setting="accessControl" description={ui.accessControlDesc}>
            <Link to="/permissions/users" className="alona-link text-sm font-semibold text-[var(--color-accent)] hover:underline">
              {ui.manageUsers}
            </Link>
          </Row>
          <Row setting="currentSession" description={ui.currentSessionDesc}>
            <Button variant="danger" size="sm" icon={<LogOut size={14} />} onClick={() => void logout().catch(error => toast.error(error))}>
              {ui.logout}
            </Button>
          </Row>
        </SpotlightCard>

        <SpotlightCard id="network" className="scroll-mt-20 p-5 sm:p-6">
          <h2 className="mb-4 text-base font-bold tracking-tight text-[var(--color-ink)]">{ui.networkAndDownloads}</h2>
          {downloads.isError && !downloads.data ? (
            <EmptyState
              size="sm"
              tone="error"
              title={ui.configLoadFailed}
              description={downloads.error.message}
              action={<Button size="sm" onClick={() => void downloads.refetch()}>{ui.retry}</Button>}
            />
          ) : !downloads.data ? (
            <Skeleton height={120} />
          ) : (
            <>
              <Row setting="networkProxy" description={ui.networkProxyDesc}>
                <PresetField
                  ariaLabel={ui.networkProxy}
                  value={downloads.data.proxy ?? ''}
                  placeholder="http://127.0.0.1:7890"
                  presets={[
                    { value: '', label: ui.directConnection },
                    { value: 'http://host.docker.internal:7890', label: ui.proxyHostDocker },
                  ]}
                  onCommit={value => saveDownload({ proxy: value }, ui.proxySavedRestart)}
                />
              </Row>
              {github.data && (
                <>
                  <Row setting="githubMirror" description={ui.githubMirrorDesc}>
                    <PresetField
                      ariaLabel={ui.githubMirror}
                      value={github.data.github_download_prefix}
                      placeholder="https://ghfast.top/"
                      presets={[
                        { value: '', label: ui.directConnection },
                        { value: 'https://ghfast.top/', label: 'ghfast.top' },
                      ]}
                      onCommit={(value, explicit) => saveGitHub({ github_download_prefix: value }, explicit ? ui.saveSuccess : undefined)}
                    />
                  </Row>
                  <Row setting="githubAPIBase" description={ui.githubAPIBaseTrust}>
                    <PresetField
                      ariaLabel={ui.githubAPIBase}
                      value={github.data.github_api_base}
                      placeholder="https://api.github.com"
                      presets={[{ value: '', label: ui.officialAPI }]}
                      onCommit={(value, explicit) => saveGitHub({ github_api_base: value }, explicit ? ui.saveSuccess : undefined)}
                    />
                  </Row>
                  <Row setting="githubToken" hint={ui.githubTokenHint}>
                    <GitHubTokenField value={github.data.github_token} onCommit={github_token => saveGitHub({ github_token })} />
                  </Row>
                </>
              )}
              <Row setting="storeRoute" description={ui.storeRouteDesc}>
                <Select
                  aria-label={ui.storeRoute}
                  value={['auto', 'github', 'jsdelivr'].includes(storeMirror) ? storeMirror : 'auto'}
                  onValueChange={value => {
                    localStorage.setItem(storeMirrorKey, value);
                    setStoreMirror(value);
                  }}
                  options={[
                    { value: 'auto', label: ui.mirrorAuto },
                    { value: 'github', label: 'GitHub' },
                    { value: 'jsdelivr', label: 'jsDelivr' },
                  ]}
                />
              </Row>
              <div id="sourceBuildSettings" className="mt-4 scroll-mt-20" ref={scrollToSetting}>
                <Disclosure open={buildOpen} onOpenChange={setBuildOpen} summary={ui.sourceBuildSettings} hint={ui.sourceBuildSettingsHint}>
                  <Row setting="goDownloadBase" description={ui.goDownloadBaseDesc}>
                    <PresetField
                      ariaLabel={ui.goDownloadBase}
                      value={downloads.data.go_download_base}
                      placeholder="https://golang.google.cn/dl/"
                      presets={[
                        { value: 'https://go.dev/dl/', label: 'go.dev' },
                        { value: 'https://golang.google.cn/dl/', label: 'golang.google.cn' },
                      ]}
                      onCommit={(value, explicit) => saveDownload({ go_download_base: value }, explicit ? ui.saveSuccess : undefined)}
                    />
                  </Row>
                  <Row setting="goProxy" description={ui.goProxyDesc}>
                    <PresetField
                      ariaLabel={ui.goProxy}
                      value={downloads.data.goproxy}
                      placeholder="https://goproxy.cn,direct"
                      presets={[
                        { value: 'https://proxy.golang.org,direct', label: 'proxy.golang.org' },
                        { value: 'https://goproxy.cn,direct', label: 'goproxy.cn' },
                      ]}
                      onCommit={(value, explicit) => saveDownload({ goproxy: value }, explicit ? ui.saveSuccess : undefined)}
                    />
                  </Row>
                  <Row
                    setting="buildEnvironment"
                    description={
                      build.data
                        ? build.data.go_version
                          ? (build.data.go_source === 'host' ? ui.buildEnvironmentHost : ui.buildEnvironmentUsage)
                              .replace('{version}', build.data.go_version.replace(/^go/, ''))
                              .replace('{size}', formatBytes(build.data.toolchain_bytes + build.data.cache_bytes))
                          : ui.buildEnvironmentEmpty
                        : undefined
                    }
                  >
                    <Button
                      size="sm"
                      icon={<HardDrive size={14} />}
                      disabled={!build.data || build.data.toolchain_bytes + build.data.cache_bytes === 0}
                      onClick={() => setClearing(true)}
                    >
                      {ui.clearBuildEnvironment}
                    </Button>
                  </Row>
                </Disclosure>
              </div>
            </>
          )}
        </SpotlightCard>

        <SpotlightCard id="system" className="scroll-mt-20 p-5 sm:p-6">
          <h2 className="mb-4 text-base font-bold tracking-tight text-[var(--color-ink)]">{ui.system}</h2>
          <RenderServiceSection />
          <Row setting="globalLogLevel" description={ui.globalLogLevelDesc}>
            <Select
              aria-label={ui.globalLogLevel}
              value={logs.data?.global ?? ''}
              disabled={!logs.data}
              placeholder="…"
              onValueChange={value => void write(() => setGlobalLogLevel(value as GlobalLogLevel), [['log-levels']]).catch(() => undefined)}
              options={(['debug', 'info', 'warn', 'error', 'critical'] as const).map(level => ({
                value: level,
                label: ui[`log${level[0].toUpperCase()}${level.slice(1)}` as 'logDebug'],
              }))}
            />
          </Row>
          <Row setting="logMessageContent" description={ui.logMessageContentDesc}>
            {messageContent.error && (
              <span role="alert" className="inline-flex items-center gap-2 text-sm text-[var(--color-danger)]">
                <span>{messageContent.error.message}</span>
                <Button size="sm" variant="ghost" onClick={() => void messageContent.refetch()}>{ui.retry}</Button>
              </span>
            )}
            {messageContent.data ? (
              <Switch
                aria-label={ui.logMessageContent}
                checked={messageContent.data.message_content}
                pending={messageContentPending}
                onCheckedChange={checked => {
                  setMessageContentPending(true);
                  void write(() => setLogMessageContent(checked), [['log-message-content']])
                    .catch(() => undefined)
                    .finally(() => setMessageContentPending(false));
                }}
              />
            ) : !messageContent.error && <Skeleton width={44} height={24} />}
          </Row>
          <Row setting="coreDefaultLocale" description={ui.coreDefaultLocaleDesc}>
            {(() => {
              const currentLocale = coreLocale.data?.default_locale ?? '';
              const baseLocaleOptions = [
                { value: 'zh-CN', label: `${ui.languageChinese} (zh-CN)` },
                { value: 'zh-TW', label: `${ui.localeChineseTW} (zh-TW)` },
                { value: 'en-US', label: `${ui.languageEnglish} (en-US)` },
                { value: 'ja-JP', label: `${ui.localeJapanese} (ja-JP)` },
                { value: 'ko-KR', label: `${ui.localeKorean} (ko-KR)` },
              ];
              const localeOptions =
                currentLocale && !baseLocaleOptions.some(item => item.value === currentLocale)
                  ? [{ value: currentLocale, label: currentLocale }, ...baseLocaleOptions]
                  : baseLocaleOptions;
              return (
                <Select
                  aria-label={ui.coreDefaultLocale}
                  value={currentLocale}
                  disabled={!coreLocale.data}
                  placeholder="…"
                  options={localeOptions}
                  onValueChange={value =>
                    void write(() => setDefaultLocale(value), [['core-locale']]).catch(() => undefined)
                  }
                />
              );
            })()}
          </Row>
          {sleepValue && (
            <>
              <Row setting="sleepMode" description={ui.sleepModeDesc}>
                <Select
                  aria-label={ui.sleepMode}
                  value={sleepValue.mode}
                  onValueChange={value => setSleepDraft({ ...sleepValue, mode: value as CoreSleep['mode'] })}
                  options={[
                    { value: 'always_on', label: ui.sleepModeAlwaysOn },
                    { value: 'component_idle', label: ui.sleepModeComponentIdle },
                  ]}
                />
              </Row>
              {sleepValue.mode === 'component_idle' && (
                <>
                  <Row setting="sleepGlobalTimeout" description={ui.sleepGlobalTimeoutDesc}>
                    <DurationInput
                      aria-label={ui.sleepGlobalTimeout}
                      value={sleepValue.idle_timeout}
                      onChange={value => setSleepDraft({ ...sleepValue, idle_timeout: value })}
                    />
                  </Row>
                  {sleepInvalid && (
                    <p role="alert" className="mt-2 text-right text-xs text-[var(--color-danger)]">
                      {ui.patchError}
                    </p>
                  )}
                </>
              )}
            </>
          )}
          {diagnostics.data && (diagnostics.data.corrections.length > 0 || diagnostics.data.unknown.length > 0) && (
            <Row setting="corrections" description={ui.correctionsDesc}>
              <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => setPruning(true)}>
                {ui.pruneConfig}
              </Button>
            </Row>
          )}
        </SpotlightCard>

        <ExecutionSettingsSection />
        <StorageSettingsSection />
        </ContentSwap>
        <SaveBar scope={drafts} floating />
      </div>

      {core.data && (
        <ChangelogDialog component="core" version={core.data.version} open={changelogOpen} onClose={() => setChangelogOpen(false)} />
      )}
      {rotating && <RotateDialog onClose={() => setRotating(false)} onRotated={tokenRotated} />}
      {enablingReveal && (
        <ReauthDialog
          title={ui.directSecretReveal}
          description={ui.directSecretRevealConfirm}
          onClose={() => setEnablingReveal(false)}
          onConfirm={async token => {
            await setSecretReveal(true, token);
            client.setQueryData(secretRevealKey, { direct: true });
            setEnablingReveal(false);
          }}
        />
      )}
      {pruning && (
        <ConfirmDialog
          open
          tone="danger"
          title={ui.pruneConfig}
          description={ui.pruneConfigConfirm}
          onOpenChange={setPruning}
          onConfirm={() => {
            setPruning(false);
            void write(pruneCoreConfig, [['core-diagnostics']], ui.pruneDone).catch(() => undefined);
          }}
        >
          <ul className="list-disc pl-5 font-mono text-xs text-[var(--color-ink-muted)]">
            {diagnostics.data?.unknown.map(path => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
      {clearing && (
        <ConfirmDialog
          open
          tone="danger"
          title={ui.clearBuildEnvironment}
          description={ui.clearBuildEnvironmentConfirm}
          onOpenChange={setClearing}
          onConfirm={() => {
            setClearing(false);
            void write(clearBuildEnvironment, [['build-environment']], ui.buildEnvironmentCleared).catch(() => undefined);
          }}
        />
      )}
      </div>
    </DraftScopeProvider>
  );
}

function RotateDialog({ onClose, onRotated }: { onClose: () => void; onRotated: (token: string) => void }): JSX.Element {
  const ui = useUI();
  const [token, setToken] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setPending(true);
    try {
      const result = await rotateAdminToken(token);
      onClose();
      onRotated(result.token);
    } catch (error: unknown) {
      toast.error(error);
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={open => { if (!open && !pending) onClose(); }}
      title={ui.rotateTokenModalTitle}
      description={ui.rotateReauthenticate}
      size="sm"
      dismissible={!pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {ui.cancel}
          </Button>
          <Button type="submit" form="rotate-token" variant="primary" loading={pending} disabled={!token}>
            {ui.rotateTokenButton}
          </Button>
        </>
      }
    >
      <form id="rotate-token" onSubmit={event => void submit(event)}>
        <input
          className="alona-input font-mono"
          type="password"
          autoComplete="current-password"
          aria-label={ui.currentToken}
          placeholder={ui.currentToken}
          value={token}
          onChange={event => setToken(event.target.value)}
          autoFocus
        />
      </form>
    </Dialog>
  );
}
