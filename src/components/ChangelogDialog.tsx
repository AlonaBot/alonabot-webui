import { LocalTime } from './LocalTime';
import { useEffect, useState, type JSX } from 'react';
import { ExternalLink } from 'lucide-react';
import { AdminAPIError } from '@/api/client';
import { getCoreChangelog, type Changelog } from '@/api/core';
import { getPackageChangelog } from '@/api/packages';
import { getLatestRelease, getSeenVersion, setSeenVersion, type LatestRelease } from '@/api/webui';
import { useUISettings } from '@/shell/settings';
import { useUI } from '@i18n/UI';
import { compareVersions, splitReleaseTitle, unreadEntries } from '@/features/plugins/versions';
import { Dialog as SharedDialog } from '@/ui/Dialog';
import { EmptyState, LoadingRows, Skeleton } from '@/ui/EmptyState';
import { errorMessage } from '@/ui/toast';
import { Markdown, safeLink } from './Markdown';

export function ChangelogDialog({
  component,
  name,
  version,
  open,
  automatic = false,
  onClose,
}: {
  component: string;
  name?: string;
  version: string;
  open: boolean;
  automatic?: boolean;
  onClose: () => void;
}): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const [entries, setEntries] = useState<Changelog['entries']>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [actualLocale, setActualLocale] = useState('');
  const [saving, setSaving] = useState(false);
  const normalizedVersion = version.trim().replace(/^v/i, '');

  useEffect(() => {
    if (!open) return;
    // 本地开发版（如 dev）不是 SemVer，自动检测时跳过弹窗与已读上报，避免每页都弹出校验报错。
    if (automatic && compareVersions(normalizedVersion, normalizedVersion) !== 0) {
      setError('');
      setEntries([]);
      setLoading(false);
      return;
    }
    let active = true;
    setError('');
    setLoading(true);
    setEntries([]);
    (automatic ? getSeenVersion(component) : Promise.resolve({ version: null }))
      .then(async seen => {
        if (!active || (seen.version && compareVersions(normalizedVersion, seen.version) !== 1)) return;
        // 全新安装还没有已读记录：直接记为已读当前版本，不在第一次登录时弹出整段更新说明。
        if (automatic && component === 'core' && seen.version === null) {
          await setSeenVersion(component, normalizedVersion);
          return;
        }
        const value = await (component === 'core' ? getCoreChangelog(locale) : getPackageChangelog(component, locale));
        if (!active) return;
        const installed = value.entries.filter(entry => {
          const compared = compareVersions(entry.version, normalizedVersion);
          return compared === 0 || compared === -1;
        });
        // 只显示最新一版；版本号都无法比较时没有可靠的先后，手动查看就列出全部。
        const latest = unreadEntries(installed, seen.version).slice(0, 1);
        setEntries(installed.length || automatic ? latest : value.entries);
        setActualLocale(value.locale);
      })
      .catch(err => {
        if (!active) return;
        // 开发模式或未包含发行记录的组件会返回 404，按无更新内容处理；自动检测失败不弹出报错框打断页面。
        if (automatic || (err instanceof AdminAPIError && err.status === 404)) {
          setEntries([]);
          setError('');
          return;
        }
        setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [component, normalizedVersion, open, automatic, locale]);

  const visible = open && (!automatic || entries.length > 0);

  async function close(): Promise<void> {
    if (saving) return;
    setSaving(true);
    try {
      const read = entries[0] && compareVersions(entries[0].version, normalizedVersion);
      if (read === 0 || read === -1) await setSeenVersion(component, entries[0].version);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SharedDialog
      open={visible}
      onOpenChange={value => {
        if (!value) void close();
      }}
      title={`${ui.changelog} · ${name ?? component}`}
      size="lg"
      anchorTop
    >
      {error && (
        <pre role="alert" className="alona-form-error whitespace-pre-wrap break-words">
          {error}
        </pre>
      )}
      {loading ? (
        <div className="min-h-[220px]">
          <LoadingRows rows={4} height={46} />
        </div>
      ) : (
        <div className="min-h-[220px] space-y-4 text-sm leading-relaxed text-[var(--color-ink)]" lang={actualLocale}>
          {entries.map(entry => {
            const { date, body } = splitReleaseTitle(entry.version, entry.markdown);
            const released = entry.date || date;
            return (
              <article key={entry.version} className="border-t border-[var(--color-line)]/80 pt-4 first:border-t-0 first:pt-0">
                <h3 className="mb-3 flex items-baseline gap-2.5 text-lg font-semibold text-[var(--color-ink)]">
                  <span>{entry.version}</span>
                  {released && <small className="text-xs font-normal text-[var(--color-ink-muted)]"><LocalTime value={released} /></small>}
                </h3>
                <Markdown text={body} />
              </article>
            );
          })}
          {!entries.length && !error && <EmptyState size="sm" title={ui.noChangelog} />}
        </div>
      )}
    </SharedDialog>
  );
}

export function ReleasePreview({
  repo,
  targetVersion,
  onLoaded,
}: {
  repo: string;
  targetVersion?: string;
  onLoaded?: (release: LatestRelease) => void;
}): JSX.Element | null {
  const ui = useUI();
  const [release, setRelease] = useState<LatestRelease | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setRelease(null);
    setFailed(null);
    setLoading(true);
    getLatestRelease(repo)
      .then(value => {
        if (active) {
          setRelease(value);
          if (value) onLoaded?.(value);
        }
      })
      .catch(error => {
        if (active) setFailed(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repo]);

  if (targetVersion && release?.version !== targetVersion) return null;

  return (
    <section className="space-y-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/55 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--color-ink)]">{ui.releasePreview}</h3>
        <span className="font-mono text-xs text-[var(--color-ink-muted)]">
          {ui.releaseSource}: {repo}
        </span>
      </div>
      {failed && (
        <p role="alert" className="alona-form-error mb-0">
          {ui.updateCheckFailed}
          <br />
          {failed}
        </p>
      )}
      {loading && (
        <div role="status" aria-label={ui.loadingUpdate}>
          <Skeleton height={120} radius={10} />
        </div>
      )}
      {!loading && !release && !failed && <EmptyState size="sm" title={ui.noPublishedRelease} />}
      {release && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-sm font-bold text-[var(--color-accent-strong)]">{release.version}</span>
            {safeLink(release.release_url) && (
              <a
                href={release.release_url}
                target="_blank"
                rel="noreferrer"
                className="alona-link inline-flex items-center gap-1 font-medium text-[var(--color-accent)] hover:underline"
              >
                <span>GitHub</span>
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
          </div>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--color-line)]/70 bg-[var(--color-surface)]/80 p-3 leading-relaxed text-[var(--color-ink-muted)]">
            <Markdown text={release.markdown} />
          </div>
        </div>
      )}
    </section>
  );
}
