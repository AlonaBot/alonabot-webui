import { useState, type JSX } from 'react';
import { AlertTriangle, Bot, Check, Copy, ExternalLink, LayoutGrid, Plug, Puzzle } from 'lucide-react';
import { installPackage, type InstallTarget, type Package } from '@/api/packages';
import { getStore, type StoreEntry } from '@/api/webui';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { Dialog } from '@/ui/Dialog';
import { Disclosure } from '@/ui/Disclosure';
import { toast } from '@/ui/toast';
import { loadSources, mirrorKey, validRepository } from './storeSources';

export interface Review {
  pkg: Package;
  local: Package[];
  entries: StoreEntry[];
  storeEntry?: StoreEntry;
  complete: (selection: InstallTarget[] | null) => void;
}

export const githubPrefix = 'github.com/';
const pageSize = 50;

const roleBadgeStyles: Record<string, string> = {
  plugin: 'border-[var(--color-accent)]/25 bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]',
  adapter: 'border-[var(--color-critical)]/25 bg-[var(--color-critical-soft)] text-[var(--color-critical)]',
  agent: 'border-[var(--color-success)]/25 bg-[var(--color-success-soft)] text-[var(--color-success)]',
  webui: 'border-[var(--color-line)] bg-[var(--color-surface-2)] text-[var(--color-ink)]',
};

const roleIconStyles: Record<string, string> = {
  plugin: 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]',
  adapter: 'bg-[var(--color-critical-soft)] text-[var(--color-critical)]',
  agent: 'bg-[var(--color-success-soft)] text-[var(--color-success)]',
  webui: 'bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]',
};

function RoleGlyph({ role }: { readonly role: string }): JSX.Element {
  switch (role) {
    case 'adapter':
      return <Plug size={20} aria-hidden="true" />;
    case 'agent':
      return <Bot size={20} aria-hidden="true" />;
    case 'webui':
      return <LayoutGrid size={20} aria-hidden="true" />;
    default:
      return <Puzzle size={20} aria-hidden="true" />;
  }
}

function cleanVersion(version: string): string {
  const base = version.split('+')[0] || version;
  return base.startsWith('v') ? base : `v${base}`;
}

function githubRepoURL(source: string): string | null {
  if (!source.startsWith(githubPrefix)) return null;
  const repo = source.slice(githubPrefix.length);
  return validRepository(repo) ? `https://github.com/${repo}` : null;
}

/** 逐页读取已配置商店，单个来源失败时保留其他来源的候选。 */
export async function adapterEntries(): Promise<StoreEntry[]> {
  const entries: StoreEntry[] = [];
  const mirror = localStorage.getItem(mirrorKey) ?? 'auto';
  for (const source of loadSources()) {
    try {
      let offset = 0;
      while (true) {
        const page = await getStore({ source, mirror, role: 'adapter', sort: 'name', q: '', offset, limit: pageSize, refresh: false });
        if (page.error) toast.error(new Error(page.error));
        entries.push(...page.items);
        offset += page.items.length;
        if (!page.items.length || offset >= page.total) break;
      }
    } catch (error) {
      toast.error(error);
    }
  }
  return entries;
}

/** 展示实际安装目标，按平台核对用户勾选的适配器。 */
export function AdapterChoices({ pkg, local, entries, storeEntry, complete }: Review): JSX.Element {
  const ui = useUI();
  const [selected, setSelected] = useState(new Map<string, Package>());
  const [pending, setPending] = useState('');
  const [iconFailed, setIconFailed] = useState(false);
  const [copiedCommit, setCopiedCommit] = useState(false);
  const hints = pkg.Target?.Adapters ?? [];

  const roleLabels: Record<string, string> = {
    plugin: ui.filterRolePlugin,
    adapter: ui.filterRoleAdapter,
    agent: ui.filterRoleAgent,
    webui: ui.filterRoleWebUI,
  };

  const displayName = pkg.Name || storeEntry?.name || pkg.ID;
  const displayDescription = pkg.Description || storeEntry?.description;
  const displayAuthor = pkg.Author || storeEntry?.author;
  const iconURL = !iconFailed ? storeEntry?.icon_url : undefined;
  const repoURL = githubRepoURL(pkg.Source);
  const shortSource = pkg.Source.startsWith(githubPrefix) ? pkg.Source.slice(githubPrefix.length) : pkg.Source;
  const commit = pkg.Target?.Commit ?? '';
  const platforms = pkg.Target?.Platforms ?? [];

  async function choose(platform: string, source: string, checked: boolean, version?: string): Promise<void> {
    const next = new Map(selected);
    next.delete(platform);
    if (!checked) return setSelected(next);
    setPending(source);
    try {
      const repo = source.slice(githubPrefix.length);
      if (!source.startsWith(githubPrefix) || !validRepository(repo)) throw new Error(ui.invalidAdapterSource);
      const candidate = await installPackage({ Source: repo, RecommendedVersion: version }, undefined, true);
      if (candidate.Role !== 'adapter' || candidate.AdapterID !== platform || candidate.Source !== source || !candidate.Target) {
        throw new Error(ui.invalidAdapterSource);
      }
      setSelected(next.set(platform, candidate));
    } catch (error) {
      toast.error(error);
    } finally {
      setPending('');
    }
  }

  async function copyCommit(): Promise<void> {
    if (!commit || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(commit);
      setCopiedCommit(true);
      window.setTimeout(() => setCopiedCommit(false), 1600);
    } catch (error) {
      toast.error(error);
    }
  }

  const targets = Array.from(selected.values()).flatMap(item => item.Target ?? []);
  const review = pkg.Target?.Review;
  const downgradeFrom = review?.Downgrade && review.CurrentVersion;
  const affected = new Set([...(pkg.Affected ?? []), ...targets.flatMap(target => target.Review?.Affected ?? [])]);
  const replaced = [...(review?.Replaced ?? []), ...targets.flatMap(target => target.Review?.Replaced ?? [])];
  for (const id of replaced) affected.delete(id);
  return (
    <Dialog
      open
      title={ui.installPreviewTitle}
      onOpenChange={open => { if (!open) complete(null); }}
      footer={
        <>
          <Button onClick={() => complete(null)}>{ui.cancel}</Button>
          <Button variant="primary" disabled={!!pending} onClick={() => complete(targets)}>
            {downgradeFrom ? ui.confirmDowngrade : targets.length ? ui.installSelected : review?.CurrentVersion ? ui.actionUpdate : hints.length ? ui.onlyPlugin : ui.actionInstall}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* 组件摘要 Hero 卡片 */}
        <div className="rounded-2xl border border-[var(--color-line)] bg-[color-mix(in_srgb,var(--color-surface-2)_55%,var(--color-surface))] p-4">
          <div className="flex items-start gap-3.5">
            <div
              className={cn(
                'flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--color-line)]/70',
                iconURL ? 'bg-[var(--color-surface)]' : (roleIconStyles[pkg.Role] ?? roleIconStyles.plugin),
              )}
            >
              {iconURL ? (
                <img
                  src={iconURL}
                  alt=""
                  className="h-full w-full object-cover"
                  onError={() => setIconFailed(true)}
                />
              ) : (
                <RoleGlyph role={pkg.Role} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="m-0 truncate text-base font-semibold text-[var(--color-ink)]">{displayName}</h3>
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
                    roleBadgeStyles[pkg.Role] ?? roleBadgeStyles.webui,
                  )}
                >
                  {roleLabels[pkg.Role] ?? pkg.Role}
                </span>
                {pkg.Version && (
                  <span className="inline-flex items-center rounded-full border border-[var(--color-line)] bg-[var(--color-surface)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--color-ink-muted)]">
                    {cleanVersion(pkg.Version)}
                  </span>
                )}
              </div>
              {displayAuthor && (
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  {ui.installAuthorBy.replace('{author}', displayAuthor)}
                </p>
              )}
              {displayDescription && (
                <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">{displayDescription}</p>
              )}
            </div>
          </div>
        </div>

        {/* 受影响对象提示 */}
        {(affected.size > 0 || replaced.length > 0 || review?.Downgrade) && (
          <div
            role="status"
            className="rounded-xl border border-[color-mix(in_srgb,var(--color-warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_10%,var(--color-surface))] px-3.5 py-3 text-xs text-[var(--color-warning-ink)]"
          >
            <p className="m-0 inline-flex items-center gap-1.5 font-semibold">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{ui.installAffectedNotice}</span>
            </p>
            <ul className="mt-1.5 mb-0 list-disc space-y-0.5 pl-5 font-mono">
              {downgradeFrom && <li>{ui.installDowngrade.replace('{from}', downgradeFrom).replace('{to}', pkg.Version)}</li>}
              {replaced.map(id => <li key={id}>{ui.installReplaceTarget.replace('{id}', id)}</li>)}
              {Array.from(affected, item => <li key={item}>{item}</li>)}
            </ul>
          </div>
        )}

        {/* 推荐适配器卡片区 */}
        {hints.length > 0 && (
          <div className="space-y-2.5">
            <h4 className="m-0 text-xs font-semibold tracking-wide text-[var(--color-ink-muted)]">
              {ui.installAdapterSection}
            </h4>
            {[...new Set(hints.map(h => h.AdapterID))].map(id => {
              const installed = local.find(p => p.AdapterID === id && p.Role === 'adapter' && !p.Uninstalled);
              const rules = hints.filter(h => h.AdapterID === id);
              const repos = entries.filter(e => e.role === 'adapter' && e.adapter_id === id).map(e => githubPrefix + e.repo);
              const sources = new Set(rules.flatMap(h => h.Source ? [h.Source] : repos));
              const range = (source: string) => rules.find(h => h.Source === source)?.Version;
              return (
                <fieldset
                  key={id}
                  className="m-0 space-y-2.5 break-all rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] p-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <legend className="float-left m-0 p-0 text-sm font-semibold text-[var(--color-ink)]">{id}</legend>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
                        installed
                          ? installed.Enabled
                            ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
                            : 'bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]'
                          : 'bg-[var(--color-surface-2)] text-[var(--color-ink-muted)]',
                      )}
                    >
                      {installed
                        ? (installed.Enabled ? ui.adapterPresent : ui.adapterInactive)
                        : (sources.size ? ui.adapterMissing : ui.noAdapterCandidate)}
                    </span>
                  </div>
                  {installed ? (
                    <div className="space-y-1 text-xs text-[var(--color-ink-muted)]">
                      <p className="m-0 font-mono text-[var(--color-ink)]">
                        {installed.Source} · {installed.Version}
                      </p>
                      <p className="m-0">{range(installed.Source) || ui.noVersionRule}</p>
                      {pkg.Incompatible?.includes(installed.ID) && (
                        <p role="alert" className="m-0 font-medium text-[var(--color-warning-ink)]">{ui.adapterMismatch}</p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {[...sources].map(source => {
                        const candidate = selected.get(id);
                        const checked = candidate?.Source === source;
                        return (
                          <div
                            key={source}
                            className={cn(
                              'rounded-lg border px-3 py-2 transition-colors',
                              checked
                                ? 'border-[color-mix(in_srgb,var(--color-accent)_45%,var(--color-line))] bg-[var(--color-accent-soft)]/50'
                                : 'border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/35',
                            )}
                          >
                            <Checkbox
                              disabled={!!pending}
                              checked={checked}
                              onCheckedChange={value => void choose(id, source, value, range(source))}
                              label={
                                <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className="font-mono text-[var(--color-ink)]">{source}</span>
                                  {range(source) && (
                                    <span className="rounded bg-[var(--color-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--color-ink-muted)]">
                                      {range(source)}
                                    </span>
                                  )}
                                  {pending === source && <span className="text-[var(--color-accent)]">{ui.loading}</span>}
                                  {checked && <strong className="font-mono text-[var(--color-accent-strong)]">· {candidate.Version}</strong>}
                                </span>
                              }
                              description={
                                <>
                                  {!repos.includes(source) && (
                                    <span className="block text-xs text-[var(--color-warning-ink)]">{ui.outsideStore}</span>
                                  )}
                                  {checked && candidate.Incompatible?.includes(candidate.ID) && (
                                    <span role="alert" className="block text-xs text-[var(--color-warning-ink)]">{ui.adapterMismatch}</span>
                                  )}
                                </>
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </fieldset>
              );
            })}
          </div>
        )}

        {/* 来源与校验详情（默认折叠，隐藏长哈希与技术元数据） */}
        <Disclosure summary={ui.installSourceDetails} hint={shortSource || pkg.ID}>
          <dl className="m-0 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-xs">
            <dt className="text-[var(--color-ink-muted)]">{ui.installPackageId}</dt>
            <dd className="m-0 min-w-0 break-all font-mono text-[var(--color-ink)]">{pkg.ID}</dd>

            {pkg.Source && (
              <>
                <dt className="text-[var(--color-ink-muted)]">{ui.installSourceRepo}</dt>
                <dd className="m-0 min-w-0 break-all font-mono text-[var(--color-ink)]">
                  {repoURL ? (
                    <a
                      href={repoURL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[var(--color-accent)] hover:text-[var(--color-accent-strong)] hover:underline"
                    >
                      <span>{pkg.Source}</span>
                      <ExternalLink size={11} className="shrink-0" aria-hidden="true" />
                    </a>
                  ) : pkg.Source}
                </dd>
              </>
            )}

            {pkg.Version && (
              <>
                <dt className="text-[var(--color-ink-muted)]">{ui.installVersion}</dt>
                <dd className="m-0 min-w-0 break-all font-mono text-[var(--color-ink)]">{pkg.Version}</dd>
              </>
            )}

            {commit && (
              <>
                <dt className="text-[var(--color-ink-muted)]">{ui.installCommit}</dt>
                <dd className="m-0 flex min-w-0 items-center gap-1.5">
                  <code className="truncate font-mono text-[var(--color-ink)]" title={commit}>
                    {commit.length > 12 ? commit.slice(0, 12) : commit}
                  </code>
                  <button
                    type="button"
                    className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent text-[var(--color-ink-muted)] transition-colors hover:border-[var(--color-line)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]"
                    title={copiedCommit ? ui.copied : ui.installCopyCommit}
                    aria-label={copiedCommit ? ui.copied : ui.installCopyCommit}
                    onClick={() => void copyCommit()}
                  >
                    {copiedCommit ? <Check size={12} className="text-[var(--color-success)]" /> : <Copy size={12} />}
                  </button>
                </dd>
              </>
            )}

            {platforms.length > 0 && (
              <>
                <dt className="text-[var(--color-ink-muted)]">{ui.installPlatforms}</dt>
                <dd className="m-0 flex flex-wrap gap-1.5">
                  {platforms.map(platform => (
                    <span
                      key={platform}
                      className="rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--color-ink-muted)]"
                    >
                      {platform}
                    </span>
                  ))}
                </dd>
              </>
            )}
          </dl>
        </Disclosure>
      </div>
    </Dialog>
  );
}
