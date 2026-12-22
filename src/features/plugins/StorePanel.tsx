import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { AlertCircle, AlertTriangle, ArrowRight, ArrowUpCircle, BadgeCheck, Check, ChevronDown, CircleCheck, Download, ExternalLink, FileUp, GitBranch, Globe, Hammer, Loader2, Plus, Repeat, Search, Star, Tag, Trash2, Upload, X } from 'lucide-react';
import { AdminAPIError } from '../../api/client';
import type { Package } from '../../api/packages';
import { checkStoreRepo, type StoreCheck, type StoreEntry, type StoreMirror, type StoreSort } from '../../api/webui';
import { useUI } from '../../i18n/UI';
import { storeCardState } from './storeCards';
import { useStore } from '../../queries/plugins';
import { PageHeader } from '../../shell/PageHeader';
import { navigate } from '../../shell/router';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { EmptyState, Skeleton } from '../../ui/EmptyState';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../../ui/Menu';
import { Pagination } from '../../ui/Pagination';
import { Select } from '../../ui/Select';
import { SpotlightCard } from '../../ui/SpotlightCard';
import { TabBar } from '../../ui/Tabs';
import { toast } from '../../ui/toast';
import { InstallDialog, UpdateDialog, type InstallMode } from './PluginDialogs';
import { usePackageActions } from './usePackageActions';

const sourcesKey = 'alonabot.webui.sources';
const mirrorKey = 'alonabot.webui.storeMirror';
const officialSource = 'AlonaBot/plugin-store';
const pageSize = 9;
const repositoryPattern = /^[\w.-]+\/[\w.-]+$/;

const validRepository = (value: string): boolean =>
  repositoryPattern.test(value) && !value.split('/').some(part => part === '.' || part === '..');

/** 将用户粘贴的 GitHub 仓库 URL 或 owner/repo 规范化为 owner/repo。 */
export function normalizeRepository(raw: string): string {
  let value = raw.trim();
  value = value.replace(/^https?:\/\/(?:www\.)?github\.com\//i, '');
  value = value.replace(/\/+$/, '');
  value = value.replace(/\.git$/i, '');
  const parts = value.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`;
  }
  return value;
}

const roleBadgeStyles: Record<string, string> = {
  plugin: 'border-[var(--color-accent)]/25 bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]',
  adapter: 'border-[var(--color-critical)]/25 bg-[var(--color-critical-soft)] text-[var(--color-critical)]',
  agent: 'border-[var(--color-success)]/25 bg-[var(--color-success-soft)] text-[var(--color-success)]',
  webui: 'border-[var(--color-line)] bg-[var(--color-surface-2)] text-[var(--color-ink)]',
};

function loadSources(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(sourcesKey) ?? 'null');
    if (Array.isArray(parsed) && parsed.every(value => typeof value === 'string')) return parsed;
  } catch {
    // 存储内容损坏时回到官方源。
  }
  return [officialSource];
}

function persist(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (error: unknown) {
    toast.error(error);
  }
}

/** 返回受信任的 GitHub 仓库地址；仓库名按 owner/repo 严格校验。 */
export function repositoryURL(repo: string): string | null {
  if (!validRepository(repo)) return null;
  return `https://github.com/${repo}`;
}

/** 切换标签筛选条件（按大小写不敏感去重，已存在则移除，否则追加）。 */
export function toggleStoreTag(current: readonly string[], tag: string): string[] {
  const normalized = tag.trim().replace(/^#/, '');
  if (!normalized) return [...current];
  const lower = normalized.toLowerCase();
  const exists = current.some(item => item.toLowerCase() === lower);
  if (exists) {
    return current.filter(item => item.toLowerCase() !== lower);
  }
  return [...current, normalized];
}

/** GitHub 收录申请地址；仓库名按 owner/repo 严格校验。 */
export function issueURL(source: string, fields: [string, string][]): string | null {
  if (!validRepository(source)) return null;
  const query = fields.map(([key, value], i) => `${i === 0 ? 'template=submit-plugin.yml&' : ''}${key}=${encodeURIComponent(value)}`).join('&');
  return `https://github.com/${source}/issues/new?${query}`;
}

/** 插件商店面板。 */
export function StorePanel({ packages }: { readonly packages: readonly Package[] }): JSX.Element {
  const ui = useUI();
  const actions = usePackageActions();
  const [sources, setSources] = useState(loadSources);
  const [source, setSource] = useState(() => loadSources()[0] ?? '');
  const [mirror, setMirror] = useState<StoreMirror>(() => localStorage.getItem(mirrorKey) ?? 'auto');
  const [role, setRole] = useState('');
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState<StoreSort>('stars');
  const [page, setPage] = useState(1);
  const [token, setToken] = useState(() => Date.now());
  const [installMode, setInstallMode] = useState<InstallMode | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [addingSource, setAddingSource] = useState(false);
  const [customMirror, setCustomMirror] = useState(false);
  const [updating, setUpdating] = useState<Package | null>(null);

  const selectedTagSet = useMemo(() => new Set(tags.map(tag => tag.toLowerCase())), [tags]);
  const store = useStore({ source, mirror, role, q: query, tags, sort, offset: (page - 1) * pageSize, limit: pageSize }, token);
  const data = store.data;
  const sourceLabel = (value: string): string => (value === officialSource ? ui.officialSource : value);

  const chooseSource = (value: string): void => {
    setSource(value);
    setPage(1);
    setQuery('');
    setTags([]);
  };
  const toggleTag = (tag: string): void => {
    setTags(current => toggleStoreTag(current, tag));
    setPage(1);
  };
  const clearTags = (): void => {
    setTags([]);
    setPage(1);
  };
  const saveSources = (next: string[]): void => {
    setSources(next);
    persist(sourcesKey, JSON.stringify(next));
  };
  const chooseMirror = (value: StoreMirror): void => {
    setMirror(value);
    persist(mirrorKey, value);
    setToken(Date.now());
  };

  const counts = data?.counts;
  const roleItems = [
    { value: '', label: ui.filterRoleAll, count: counts?.all },
    { value: 'plugin', label: ui.filterRolePlugin, count: counts?.plugin },
    { value: 'adapter', label: ui.filterRoleAdapter, count: counts?.adapter },
    { value: 'agent', label: ui.filterRoleAgent, count: counts?.agent },
    { value: 'webui', label: ui.filterRoleWebUI, count: counts?.webui },
  ];
  const mirrorLabel = mirror === 'auto' ? ui.mirrorAuto : mirror === 'github' ? 'GitHub' : mirror === 'jsdelivr' ? 'jsDelivr' : ui.mirrorCustom;
  const error = store.error ?? (data?.error ? new Error(data.error) : null);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        right={
          <>
            <Menu
              align="end"
              trigger={
                <Button size="sm" icon={<Download size={15} />}>
                  {ui.manualInstall}
                  <ChevronDown size={13} aria-hidden="true" />
                </Button>
              }
            >
              <MenuItem icon={<GitBranch size={15} />} onSelect={() => setInstallMode('repo')}>
                {ui.installFromRepo}
              </MenuItem>
              <MenuItem icon={<Hammer size={15} />} onSelect={() => setInstallMode('build')}>
                {ui.installFromSource}
              </MenuItem>
              <MenuItem icon={<FileUp size={15} />} onSelect={() => setInstallMode('upload')}>
                {ui.uploadInstall}
              </MenuItem>
            </Menu>
            <Button size="sm" variant="primary" icon={<Upload size={15} />} onClick={() => setPublishing(true)}>
              {ui.publishPlugin}
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Menu
          trigger={
            <button
              type="button"
              className="inline-flex h-9 items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--color-surface)] px-3.5 text-xs transition-colors hover:border-[var(--color-accent)] cursor-pointer"
            >
              <Globe size={14} className="text-[var(--color-accent)]" aria-hidden="true" />
              <span className="text-[var(--color-ink-muted)]">{ui.pluginSources}</span>
              <strong className="font-semibold text-[var(--color-ink)]">{source ? sourceLabel(source) : ui.noSources}</strong>
              <ChevronDown size={13} className="text-[var(--color-ink-muted)]" aria-hidden="true" />
            </button>
          }
        >
          <MenuLabel>{ui.pluginSources}</MenuLabel>
          {sources.map(value => (
            <MenuItem key={value} icon={value === source ? <Check size={15} /> : <span className="inline-block w-4" />} onSelect={() => chooseSource(value)}>
              {sourceLabel(value)}
            </MenuItem>
          ))}
          <MenuItem icon={<Plus size={15} />} onSelect={() => setAddingSource(true)}>
            {ui.addSource}
          </MenuItem>
          {source && sources.length > 1 && (
            <MenuItem
              icon={<Trash2 size={15} />}
              tone="danger"
              onSelect={() => {
                const next = sources.filter(value => value !== source);
                saveSources(next);
                chooseSource(next[0] ?? '');
              }}
            >
              {ui.removeSource}
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuLabel>
            {ui.storeRoute} · {mirrorLabel}
          </MenuLabel>
          {(['auto', 'github', 'jsdelivr'] as const).map(value => (
            <MenuItem key={value} icon={mirror === value ? <Check size={15} /> : <span className="inline-block w-4" />} onSelect={() => chooseMirror(value)}>
              {value === 'auto' ? ui.mirrorAuto : value === 'github' ? 'GitHub' : 'jsDelivr'}
            </MenuItem>
          ))}
          <MenuItem icon={!['auto', 'github', 'jsdelivr'].includes(mirror) ? <Check size={15} /> : <span className="inline-block w-4" />} onSelect={() => setCustomMirror(true)}>
            {ui.mirrorCustom}…
          </MenuItem>
        </Menu>

        <TabBar
          variant="pill"
          value={role}
          onValueChange={value => {
            setRole(value);
            setPage(1);
          }}
          items={roleItems}
          aria-label={ui.filterByRole}
        />
        <span className="hidden flex-1 xl:inline" />
        <label className="flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-full border border-[var(--color-control-line)] bg-[var(--color-surface)] px-3.5 text-sm focus-within:border-[var(--color-accent)] sm:max-w-[260px] sm:flex-initial">
          <Search size={14} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
          <input
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder={ui.searchStore}
            aria-label={ui.searchStore}
            className="w-full bg-transparent text-xs text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)]"
          />
        </label>
        <Select
          variant="pill"
          size="sm"
          value={sort}
          onValueChange={value => {
            setSort(value as StoreSort);
            setPage(1);
          }}
          aria-label={ui.sortBy}
          options={[
            { value: 'stars', label: ui.storeSortStars },
            { value: 'name', label: ui.storeSortName },
          ]}
        />
      </div>

      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs" role="region" aria-label={ui.storeTagFilters}>
          <span className="inline-flex items-center gap-1 font-medium text-[var(--color-ink-muted)]">
            <Tag size={12} aria-hidden="true" />
            {ui.storeTagFilters}
          </span>
          {tags.map(tag => (
            <button
              key={tag}
              type="button"
              onClick={() => toggleTag(tag)}
              aria-label={ui.removeTagFilter.replace('{tag}', tag)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-accent)]/35 bg-[var(--color-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-accent-strong)] transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-accent)]/15"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-accent)]" aria-hidden="true" />
              <span>{tag}</span>
              <X size={11} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={clearTags}
            className="cursor-pointer px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)] hover:underline"
          >
            {ui.clearTagFilters}
          </button>
        </div>
      )}

      {!source ? (
        <div className="alona-glass rounded-[18px]">
          <EmptyState
            icon={<Globe size={22} />}
            title={ui.noSources}
            action={
              <Button variant="primary" icon={<Plus size={15} />} onClick={() => setAddingSource(true)}>
                {ui.addSource}
              </Button>
            }
          />
        </div>
      ) : error && !data?.items.length ? (
        <div className="alona-glass rounded-[18px]">
          <EmptyState
            tone="error"
            icon={<AlertTriangle size={22} />}
            title={error instanceof AdminAPIError && error.code === 'SOURCE_INDEX_MISSING' ? ui.sourceIndexMissing : ui.storeFetchFailed}
            description={
              <>
                {error.message}
                <br />
                {ui.storeFetchHint}
              </>
            }
            action={
              <Button variant="primary" loading={store.isFetching} onClick={() => setToken(Date.now())}>
                {ui.retry}
              </Button>
            }
          />
        </div>
      ) : store.isPending ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="alona-glass flex flex-col gap-3 rounded-[18px] p-4">
              <Skeleton height={42} width="65%" />
              <Skeleton height={16} />
              <Skeleton height={24} width="45%" />
            </div>
          ))}
        </div>
      ) : data && data.items.length === 0 ? (
        <div className="alona-glass rounded-[18px]">
          <EmptyState
            icon={<Search size={22} />}
            title={ui.noEntries}
            action={
              tags.length > 0 ? (
                <Button size="sm" onClick={clearTags}>
                  {ui.clearTagFilters}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-refreshing={store.isPlaceholderData || undefined}>
          {data?.items.map(entry => (
            <StoreCard
              key={entry.repo}
              entry={entry}
              packages={packages}
              busy={actions.busy.has(entry.repo)}
              selectedTags={selectedTagSet}
              onToggleTag={toggleTag}
              onInstall={replace => void actions.install({ Source: entry.repo, Replace: replace })}
              onUpdate={pkg => setUpdating(pkg)}
            />
          ))}
        </div>
      )}

      {data && <Pagination page={page} total={data.total} size={pageSize} onChange={setPage} disabled={store.isFetching} />}
      {data?.stale && <p className="text-center text-xs text-[var(--color-ink-muted)]">{ui.storeStale}</p>}

      {installMode && <InstallDialog initialMode={installMode} onClose={() => setInstallMode(null)} onInstall={actions.install} />}
      {updating && <UpdateDialog pkg={updating} onClose={() => setUpdating(null)} onUpdate={archive => actions.update(updating, archive)} />}
      {addingSource && (
        <TextDialog
          title={ui.addSource}
          label={ui.sourceRepository}
          placeholder="owner/repo"
          validate={value => (validRepository(value) ? null : ui.repositoryInvalid)}
          onClose={() => setAddingSource(false)}
          onSubmit={value => {
            saveSources([...new Set([...sources, value])]);
            chooseSource(value);
          }}
        />
      )}
      {customMirror && (
        <TextDialog
          title={ui.mirrorCustom}
          label={ui.mirrorPrefix}
          placeholder="https://ghfast.top/"
          description={ui.mirrorPrefixHint}
          initial={['auto', 'github', 'jsdelivr'].includes(mirror) ? '' : mirror}
          validate={value => (/^https:\/\/[^\s/?#]+(\/[^\s?#]*)?$/.test(value) ? null : ui.mirrorPrefixInvalid)}
          onClose={() => setCustomMirror(false)}
          onSubmit={chooseMirror}
        />
      )}
      {publishing && <PublishDialog sources={sources.length ? sources : [officialSource]} source={source || officialSource} onClose={() => setPublishing(false)} />}
      {actions.dialogs}
    </div>
  );
}

interface StoreCardProps {
  readonly entry: StoreEntry;
  readonly packages: readonly Package[];
  readonly busy: boolean;
  readonly selectedTags: ReadonlySet<string>;
  readonly onToggleTag: (tag: string) => void;
  readonly onInstall: (replace: boolean) => void;
  readonly onUpdate: (pkg: Package) => void;
}

function StoreCard({
  entry,
  packages,
  busy,
  selectedTags,
  onToggleTag,
  onInstall,
  onUpdate,
}: StoreCardProps): JSX.Element {
  const ui = useUI();
  const state = storeCardState(entry, [...packages]);
  const { installed } = state;
  const official = entry.repo.split('/')[0].toLowerCase() === 'alonabot';
  const occupant = !state.installed && (entry.role === 'agent' || entry.role === 'webui') ? packages.find(item => item.Role === entry.role) : undefined;
  const roleLabel =
    ({ plugin: ui.filterRolePlugin, adapter: ui.filterRoleAdapter, agent: ui.filterRoleAgent, webui: ui.filterRoleWebUI } as Record<string, string>)[entry.role] ?? entry.role;
  const repoURL = repositoryURL(entry.repo);

  return (
    <SpotlightCard className="flex h-full flex-col p-4">
      <div className="flex h-full flex-col gap-3">
        <header className="flex items-start gap-3">
          <div className="inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface-2)] font-bold text-[var(--color-accent)]">
            {entry.icon_url ? <img src={entry.icon_url} alt="" className="h-full w-full object-cover" /> : <span aria-hidden="true">{(entry.name || entry.repo).slice(0, 1).toUpperCase()}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold text-[var(--color-ink)]">{entry.name || entry.repo}</span>
              {official && <BadgeCheck size={15} className="shrink-0 text-[var(--color-accent)]" aria-label={ui.officialVerified} />}
            </div>
            {repoURL ? (
              <a
                href={repoURL}
                target="_blank"
                rel="noopener noreferrer"
                title={ui.openRepository.replace('{repo}', entry.repo)}
                className="alona-link group/repo inline-flex max-w-full items-center gap-1 font-mono text-[11px] text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-accent)] hover:underline"
              >
                <span className="truncate">{entry.repo}</span>
                <ExternalLink
                  size={11}
                  className="shrink-0 opacity-60 transition-opacity group-hover/repo:opacity-100 group-focus-visible/repo:opacity-100"
                  aria-hidden="true"
                />
              </a>
            ) : (
              <span className="block truncate font-mono text-[11px] text-[var(--color-ink-muted)]">{entry.repo}</span>
            )}
          </div>
          <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${roleBadgeStyles[entry.role] ?? roleBadgeStyles.plugin}`}>
            {roleLabel}
          </span>
        </header>

        <p className="line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-[var(--color-ink-muted)]">
          {entry.description || ui.unknownMetadata}
        </p>

        {entry.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {entry.tags.map(tag => {
              const active = selectedTags.has(tag.toLowerCase());
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onToggleTag(tag)}
                  aria-pressed={active}
                  title={active ? ui.removeTagFilter.replace('{tag}', tag) : ui.addTagFilter.replace('{tag}', tag)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-[var(--color-accent)]/40 bg-[var(--color-accent-soft)] font-semibold text-[var(--color-accent-strong)]'
                      : 'border-[var(--color-line)] bg-[var(--color-surface-2)]/75 text-[var(--color-ink)] hover:border-[var(--color-accent)]/40 hover:bg-[var(--color-accent-soft)]/70 hover:text-[var(--color-accent-strong)]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                      active ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-accent)]/65'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{tag}</span>
                </button>
              );
            })}
          </div>
        )}

        <footer className="mt-auto flex items-center gap-2 border-t border-[var(--color-line)]/65 pt-3 text-xs text-[var(--color-ink-muted)]">
          <span className="tabular-nums inline-flex items-center gap-1 font-mono">
            <Star size={13} className="text-[var(--color-warning)]" aria-hidden="true" />
            {entry.stars !== undefined ? compact(entry.stars) : '—'}
          </span>
          <span className="tabular-nums inline-flex items-center gap-1 font-mono">
            {state.installed && state.canUpdate ? (
              <>
                v{state.installed.Version}
                <ArrowRight size={11} aria-hidden="true" />
                <span className="font-semibold text-[var(--color-accent)]">v{entry.version}</span>
              </>
            ) : (
              `v${entry.version}`
            )}
          </span>
          <span className="flex-1" />
          {state.canUpdate && installed ? (
            <Button size="sm" variant="soft" icon={<ArrowUpCircle size={13} />} onClick={() => onUpdate(installed)}>
              {ui.actionUpdate}
            </Button>
          ) : installed ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-success)] hover:underline cursor-pointer"
              onClick={() => navigate(`/components/${encodeURIComponent(installed.ID)}`)}
            >
              <CircleCheck size={14} />
              {ui.installed}
            </button>
          ) : occupant ? (
            <Button size="sm" variant="secondary" icon={<Repeat size={13} />} loading={busy} onClick={() => onInstall(true)}>
              {entry.role === 'agent' ? ui.replaceCurrentAgent : ui.replaceComponent}
            </Button>
          ) : (
            <Button size="sm" variant="primary" icon={<Download size={13} />} loading={busy} onClick={() => onInstall(false)}>
              {ui.actionInstall}
            </Button>
          )}
        </footer>
      </div>
    </SpotlightCard>
  );
}

function compact(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k` : String(value);
}

function TextDialog({
  title,
  label,
  placeholder,
  description,
  initial = '',
  validate,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  placeholder: string;
  description?: string;
  initial?: string;
  validate: (value: string) => string | null;
  onClose: () => void;
  onSubmit: (value: string) => void;
}): JSX.Element {
  const ui = useUI();
  const [value, setValue] = useState(initial);
  const [touched, setTouched] = useState(false);
  const problem = validate(value.trim());
  const submit = (): void => {
    setTouched(true);
    if (!problem) {
      onSubmit(value.trim());
      onClose();
    }
  };
  return (
    <Dialog
      open
      onOpenChange={open => { if (!open) onClose(); }}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>{ui.cancel}</Button>
          <Button variant="primary" disabled={!value.trim()} onClick={submit}>
            {ui.confirm}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3 py-1"
        onSubmit={event => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
          <span>{label}</span>
          <input
            className="alona-input font-mono"
            value={value}
            placeholder={placeholder}
            autoFocus
            spellCheck={false}
            onChange={event => setValue(event.target.value)}
            aria-invalid={touched && problem ? true : undefined}
          />
          {touched && problem && <small className="text-xs font-normal text-[var(--color-danger)]">{problem}</small>}
        </label>
      </form>
    </Dialog>
  );
}

const AUTO_CHECK_DEBOUNCE_MS = 550;

type PublishInspectState =
  | { status: 'idle' }
  | { status: 'debouncing'; repo: string }
  | { status: 'checking'; repo: string }
  | { status: 'ok'; data: StoreCheck }
  | { status: 'error'; repo: string; message: string };

function PublishDialog({
  sources,
  source,
  onClose,
}: {
  sources: readonly string[];
  source: string;
  onClose: () => void;
}): JSX.Element {
  const ui = useUI();
  const [repo, setRepo] = useState('');
  const [repoTouched, setRepoTouched] = useState(false);
  const [inspectState, setInspectState] = useState<PublishInspectState>({ status: 'idle' });
  const [retryNonce, setRetryNonce] = useState(0);
  const [tags, setTags] = useState('');
  const [target, setTarget] = useState(source);
  const cacheRef = useRef<Map<string, StoreCheck>>(new Map());
  const seqRef = useRef(0);
  const skipDebounceRef = useRef(false);

  const normalizedRepo = useMemo(() => normalizeRepository(repo), [repo]);
  const repoValid = validRepository(normalizedRepo);
  const repoFormatError = repoTouched && Boolean(repo.trim()) && !repoValid;

  useEffect(() => {
    if (!repoValid) {
      skipDebounceRef.current = false;
      setInspectState({ status: 'idle' });
      return;
    }
    const cacheKey = normalizedRepo.toLowerCase();
    const skipDebounce = skipDebounceRef.current;
    skipDebounceRef.current = false;

    if (!skipDebounce) {
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        setInspectState({ status: 'ok', data: cached });
        return;
      }
    }

    const seq = ++seqRef.current;
    setInspectState({ status: skipDebounce ? 'checking' : 'debouncing', repo: normalizedRepo });

    const timer = window.setTimeout(() => {
      setInspectState({ status: 'checking', repo: normalizedRepo });
      checkStoreRepo(normalizedRepo)
        .then(result => {
          if (seqRef.current !== seq) return;
          cacheRef.current.set(cacheKey, result);
          setInspectState({ status: 'ok', data: result });
        })
        .catch((error: unknown) => {
          if (seqRef.current !== seq) return;
          const message =
            error instanceof AdminAPIError && error.code === 'NO_RELEASE'
              ? ui.noPublishedRelease
              : error instanceof Error
                ? error.message
                : String(error);
          setInspectState({ status: 'error', repo: normalizedRepo, message });
        });
    }, skipDebounce ? 0 : AUTO_CHECK_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [normalizedRepo, repoValid, retryNonce, ui.noPublishedRelease]);

  const tagList = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of tags.split(/[,，\s]+/)) {
      const cleaned = raw.trim().replace(/^#+/, '');
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      result.push(cleaned);
    }
    return result;
  }, [tags]);

  const check = inspectState.status === 'ok' ? inspectState.data : null;
  const isChecking = inspectState.status === 'debouncing' || inspectState.status === 'checking';

  const fields = useMemo(
    () =>
      check
        ? ([
            ['title', `[Index] ${check.repo}`],
            ['repo', check.repo],
            ...(tagList.length ? ([['tags', tagList.join(',')]] as [string, string][]) : []),
          ] as [string, string][])
        : [],
    [check, tagList],
  );

  const handleRetry = (): void => {
    if (!repoValid) return;
    cacheRef.current.delete(normalizedRepo.toLowerCase());
    skipDebounceRef.current = true;
    setRetryNonce(value => value + 1);
  };

  const submit = (): void => {
    if (!check) return;
    const url = issueURL(target, fields);
    if (!url) {
      toast.error(ui.repositoryInvalid);
      return;
    }
    window.open(url, '_blank', 'noreferrer');
    toast.info(ui.storeSubmitted);
    onClose();
  };

  const role = check
    ? ({ plugin: ui.filterRolePlugin, adapter: ui.filterRoleAdapter, agent: ui.filterRoleAgent, webui: ui.filterRoleWebUI } as Record<string, string>)[check.role] ?? check.role
    : '';

  return (
    <Dialog
      open
      onOpenChange={open => { if (!open) onClose(); }}
      title={ui.publishPlugin}
      description={ui.publishInstructions}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {ui.cancel}
          </Button>
          <Button variant="primary" disabled={!check} onClick={submit}>
            {ui.storeSubmit}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3.5 py-1"
        onSubmit={event => {
          event.preventDefault();
          if (check) submit();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[var(--color-ink)]">{ui.storeCheckRepo}</span>
          <div className="relative flex items-center">
            <input
              className="alona-input w-full pr-9 font-mono"
              value={repo}
              placeholder="owner/repo"
              spellCheck={false}
              autoFocus
              aria-label={ui.storeCheckRepo}
              aria-invalid={repoFormatError || inspectState.status === 'error' ? true : undefined}
              onChange={event => {
                const next = event.target.value;
                setRepo(next);
                if (!next.trim()) setRepoTouched(false);
              }}
              onBlur={() => {
                if (repo.trim()) setRepoTouched(true);
              }}
            />
            {isChecking ? (
              <span className="pointer-events-none absolute right-2.5 inline-flex text-[var(--color-accent)]" aria-hidden="true">
                <Loader2 size={15} className="animate-spin" />
              </span>
            ) : check ? (
              <span className="pointer-events-none absolute right-2.5 inline-flex text-[var(--color-success)]" aria-hidden="true">
                <Check size={15} />
              </span>
            ) : repoFormatError || inspectState.status === 'error' ? (
              <span className="pointer-events-none absolute right-2.5 inline-flex text-[var(--color-danger)]" aria-hidden="true">
                <AlertCircle size={15} />
              </span>
            ) : null}
          </div>
          {repoValid && normalizedRepo !== repo.trim() && (
            <p className="text-[11px] text-[var(--color-ink-muted)]">
              {ui.publishRepoNormalized.replace('{repo}', normalizedRepo)}
            </p>
          )}
          {repoFormatError && (
            <p className="text-xs text-[var(--color-danger)]" role="alert">
              {ui.repositoryInvalid}
            </p>
          )}
        </div>

        {isChecking && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 px-3 py-2.5 text-xs text-[var(--color-ink-muted)]" role="status" aria-live="polite">
            <Loader2 size={14} className="shrink-0 animate-spin text-[var(--color-accent)]" aria-hidden="true" />
            <span>{ui.storeCheckPending}</span>
          </div>
        )}

        {inspectState.status === 'error' && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--color-danger)]/35 bg-[var(--color-danger-soft)]/60 p-3" role="alert">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-semibold text-[var(--color-danger)]">{inspectState.message}</p>
              <p className="text-[11px] text-[var(--color-ink-muted)]">{ui.publishBlockedHint}</p>
            </div>
            <Button size="sm" onClick={handleRetry}>
              {ui.publishRetryCheck}
            </Button>
          </div>
        )}

        {check && (
          <section className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-success)]/35 bg-[var(--color-success-soft)]/45 p-3 text-xs" role="status" aria-live="polite">
            <header className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-success-soft)] text-[var(--color-success)]" aria-hidden="true">
                  <Check size={13} />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <strong className="truncate text-[13px] text-[var(--color-ink)]">{check.name || check.repo}</strong>
                  <code className="truncate font-mono text-[11px] text-[var(--color-ink-muted)]">{check.id}</code>
                </div>
              </div>
              <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${roleBadgeStyles[check.role] ?? roleBadgeStyles.plugin}`}>
                {role}
              </span>
            </header>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-line)]/70 pt-2 text-[11px]">
              <span className="text-[var(--color-ink-muted)]">{ui.publishLatestRelease.replace('{version}', check.version)}</span>
              <a
                href={check.release_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--color-accent-strong)] hover:underline"
              >
                <span>v{check.version}</span>
                <ExternalLink size={11} aria-hidden="true" />
              </a>
            </div>
            {check.warnings.length > 0 && (
              <ul className="flex flex-col gap-1 border-t border-dashed border-[var(--color-line)] pt-2">
                {check.warnings.map(warning => (
                  <li key={warning} className="flex items-start gap-1.5 text-[11px] text-[var(--color-warning-ink)]">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0 text-[var(--color-warning)]" />
                    <span>{warning}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
          <span>{ui.storeCheckTags}</span>
          <input className="alona-input" value={tags} placeholder={ui.publishTagsPlaceholder} onChange={event => setTags(event.target.value)} />
          {tagList.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {tagList.map(tag => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)]/80 px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-ink)]"
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-accent)]/75" aria-hidden="true" />
                  <span>{tag}</span>
                </span>
              ))}
            </div>
          )}
        </label>

        {sources.length > 1 && (
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
            <span>{ui.pluginSources}</span>
            <Select variant="filled" value={target} onValueChange={setTarget} options={sources.map(value => ({ value, label: value }))} />
          </label>
        )}
      </form>
    </Dialog>
  );
}
