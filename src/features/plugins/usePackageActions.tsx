import { useRef, useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AdminAPIError, isConfirmationError } from '@/api/client';
import { changePackage, installPackage, suspendPlugin, uninstallPackage, updatePackage, wakePlugin, type InstallTarget, type Package } from '@/api/packages';
import type { StoreEntry, StorePage } from '@/api/webui';
import { ChangelogDialog } from '@/components/ChangelogDialog';
import { useUI } from '@i18n/UI';
import { packagesKey, packagesQuery } from '@/queries/packages';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { ConfirmDialog, Dialog } from '@/ui/Dialog';
import { toast } from '@/ui/toast';
import { AdapterChoices, adapterEntries, githubPrefix, type Review } from './AdapterChoices';
import { summarizeWarnings } from './sleepText';

interface AdapterResult { target: InstallTarget; installed: boolean }

export type InstallInput = { Source: string; Replace?: boolean; Build?: boolean; Ref?: string } | { archive: File; replace?: boolean };

export type PackageActionKind = 'toggle' | 'restart' | 'reload' | 'suspend' | 'wake' | 'install' | 'update' | 'uninstall';

export interface PackageEffect {
  readonly kind: 'restarted' | 'reloaded';
  readonly seq: number;
}

type Confirmation = { title: string; description?: string; affected: string[]; run: () => Promise<unknown> };
/** 排队中的确认：确认后 run 的结果或取消时的 false 交还给最初的调用方。 */
type Pending = Confirmation & { settle: (done: boolean) => void };

/** 组件显示名：Core 提供 Name 时用 Name，否则用 ID。 */
export function packageName(pkg: Pick<Package, 'ID' | 'Name'>): string {
  return pkg.Name || pkg.ID;
}

/**
 * 组件操作的唯一入口。每个操作先不带确认提交；Core 返回 409 确认对象时弹出受影响列表，
 * 用户确认后带 confirm 重发。启停先乐观更新开关，失败回滚。结果用 toast 告知，
 * 安装或更新的警告与更新说明以对话框展示。dialogs 需要渲染在调用方页面里。
 */
export function usePackageActions(): {
  toggle: (pkg: Package) => Promise<void>;
  restart: (pkg: Package) => Promise<void>;
  reload: (pkg: Package) => Promise<void>;
  /** 立即休眠；warnings 非空时先说明影响并等待确认。 */
  suspend: (pkg: Package, warnings: readonly string[]) => Promise<void>;
  /** 立即唤醒处于休眠态的组件。 */
  wake: (pkg: Package) => Promise<void>;
  install: (input: InstallInput, onLog?: (log: string) => void) => Promise<boolean>;
  update: (pkg: Package, archive?: File) => Promise<boolean>;
  uninstall: (pkg: Package, purge: 0 | 1 | 2) => Promise<boolean>;
  busy: ReadonlySet<string>;
  pendingActions: ReadonlyMap<string, PackageActionKind>;
  lastEffects: ReadonlyMap<string, PackageEffect>;
  installing: boolean;
  dialogs: JSX.Element;
} {
  const ui = useUI();
  const client = useQueryClient();
  const { locale } = useUISettings();
  const [confirmation, setConfirmation] = useState<Pending | null>(null);
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [changelog, setChangelog] = useState<{ id: string; name: string; version: string } | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [pendingActions, setPendingActions] = useState<ReadonlyMap<string, PackageActionKind>>(new Map());
  const [lastEffects, setLastEffects] = useState<ReadonlyMap<string, PackageEffect>>(new Map());
  const effectSeqRef = useRef(0);

  const mark = (id: string, kind: PackageActionKind | null) => {
    setBusy(previous => {
      const next = new Set(previous);
      if (kind !== null) next.add(id); else next.delete(id);
      return next;
    });
    setPendingActions(previous => {
      const next = new Map(previous);
      if (kind !== null) next.set(id, kind); else next.delete(id);
      return next;
    });
  };

  const emitEffect = (id: string, kind: PackageEffect['kind']) => {
    const seq = ++effectSeqRef.current;
    setLastEffects(previous => {
      const next = new Map(previous);
      next.set(id, { kind, seq });
      return next;
    });
  };

  /**
   * 执行 attempt(confirm)。需要确认时（409 确认对象，或 onError 给出的替换询问）排队等待用户，
   * 确认后返回确认执行的结果，取消时返回 false；其他错误提示后返回 false。onFailure 在没有完成时调用，用于回滚乐观更新。
   */
  async function withConfirm(id: string, kind: PackageActionKind, attempt: (confirm: boolean) => Promise<void>, options: { confirm?: boolean; onFailure?: () => void; onError?: (error: unknown) => Confirmation | null } = {}): Promise<boolean> {
    mark(id, kind);
    try {
      await attempt(options.confirm ?? false);
      return true;
    } catch (error) {
      const next = isConfirmationError(error)
        ? { title: ui.confirmAffectedTitle, affected: error.affected, run: () => withConfirm(id, kind, attempt, { ...options, confirm: true }) }
        : options.onError?.(error) ?? null;
      if (!next) {
        toast.error(error);
        options.onFailure?.();
        void client.invalidateQueries({ queryKey: packagesKey });
        void client.invalidateQueries({ queryKey: ['instances'] });
        return false;
      }
      return new Promise<boolean>(resolve => setConfirmation({ ...next, settle: done => {
        if (!done) options.onFailure?.();
        resolve(done);
      } }));
    } finally {
      mark(id, null);
    }
  }

  async function toggle(pkg: Package) {
    const enable = !pkg.Enabled;
    const snapshot = { Enabled: pkg.Enabled, State: pkg.State, RuntimeState: pkg.RuntimeState };
    const patch = (next: Partial<Package>) =>
      client.setQueryData<Package[]>(packagesKey, list => list?.map(item => (item.ID === pkg.ID ? { ...item, ...next } : item)));
    // 乐观启用时同步进入 WAKING 过渡态，避免原 Stopped 状态瞬时触发故障排序跳位与异常红框。
    const optimistic: Partial<Package> = enable
      ? { Enabled: true, State: pkg.State === 'Stopped' ? 'Installed' : pkg.State, RuntimeState: 'WAKING' }
      : { Enabled: false, State: 'Stopped', RuntimeState: 'STOPPED' };
    patch(optimistic);
    await withConfirm(pkg.ID, 'toggle', async confirm => {
      patch(optimistic);
      await changePackage(enable ? 'enable' : 'disable', pkg.ID, confirm);
    }, { onFailure: () => patch(snapshot) });
  }

  async function restart(pkg: Package) {
    await withConfirm(pkg.ID, 'restart', async () => {
      await changePackage('restart', pkg.ID);
      emitEffect(pkg.ID, 'restarted');
      toast.success(ui.packageRestarted.replace('{name}', packageName(pkg)));
    });
  }

  async function reload(pkg: Package) {
    await withConfirm(pkg.ID, 'reload', async () => {
      await changePackage('reload', pkg.ID);
      emitEffect(pkg.ID, 'reloaded');
      toast.success(ui.packageReloaded.replace('{name}', packageName(pkg)));
    });
  }

  async function suspend(pkg: Package, warnings: readonly string[]) {
    const run = () => withConfirm(pkg.ID, 'suspend', async () => {
      await suspendPlugin(pkg.ID);
      void client.invalidateQueries({ queryKey: packagesKey });
      void client.invalidateQueries({ queryKey: ['core-telemetry'] });
      void client.invalidateQueries({ queryKey: ['sleep-policy', pkg.ID] });
    });
    if (!warnings.length) {
      await run();
      return;
    }
    setConfirmation({
      title: ui.suspendConfirmTitle.replace('{name}', packageName(pkg)),
      description: ui.suspendConfirmDesc,
      affected: summarizeWarnings(warnings, ui, locale),
      run,
      settle: () => {},
    });
  }

  async function wake(pkg: Package) {
    const snapshot = { RuntimeState: pkg.RuntimeState };
    const patch = (next: Partial<Package>) =>
      client.setQueryData<Package[]>(packagesKey, list => list?.map(item => (item.ID === pkg.ID ? { ...item, ...next } : item)));
    patch({ RuntimeState: 'WAKING' });
    await withConfirm(pkg.ID, 'wake', async () => {
      await wakePlugin(pkg.ID);
      void client.invalidateQueries({ queryKey: packagesKey });
      void client.invalidateQueries({ queryKey: ['core-telemetry'] });
      void client.invalidateQueries({ queryKey: ['sleep-policy', pkg.ID] });
      toast.success(ui.packageWoken.replace('{name}', packageName(pkg)));
    }, { onFailure: () => patch(snapshot) });
  }

  const [review, setReview] = useState<Review | null>(null);
  const [results, setResults] = useState<AdapterResult[]>([]);
  const [installing, setInstalling] = useState(false);

  async function install(input: InstallInput, onLog?: (log: string) => void): Promise<boolean> {
    const key = 'archive' in input ? input.archive.name : input.Source;
    setInstalling(true);
    mark(key, 'install');
    try {
      let preview: Package;
      if ('archive' in input) {
        const form = new FormData();
        form.append('archive', input.archive);
        preview = await installPackage(form, onLog, true);
      } else {
        preview = await installPackage(input, onLog, true);
      }
      if (!preview.Target) throw new Error(ui.reviewAgain);
      const hints = preview.Target.Adapters ?? [];
      const local = hints.length ? await client.fetchQuery(packagesQuery) : [];
      const missing = hints.some(h => !local.some(p => p.Role === 'adapter' && p.AdapterID === h.AdapterID && !p.Uninstalled));
      const hasAffected = Boolean(preview.Affected?.length);
      const hasIncompatible = Boolean(preview.Incompatible?.length);
      const needsReview = missing || hasAffected || hasIncompatible;

      // 无缺失推荐适配器、无版本不兼容且无受影响对象时直接安装，不再弹出额外确认框。
      let selected: InstallTarget[] = [];
      if (needsReview) {
        const entries = missing ? await adapterEntries() : [];
        const normalizedSource = preview.Source.toLowerCase();
        const cachedStoreEntries = client.getQueriesData<StorePage>({ queryKey: ['store'] })
          .flatMap(([, page]) => page?.items ?? []);
        const storeEntry: StoreEntry | undefined = [...cachedStoreEntries, ...entries].find(
          entry => entry.id === preview.ID || (githubPrefix + entry.repo).toLowerCase() === normalizedSource,
        );
        const choice = await new Promise<InstallTarget[] | null>(resolve => setReview({
          pkg: preview, local, entries, storeEntry, complete: value => { setReview(null); resolve(value); },
        }));
        if (!choice) return false;
        selected = choice;
      }

      if (!await commit(input, preview.Target, onLog, undefined, false, hasAffected)) return false;
      const completed: AdapterResult[] = [];
      for (const target of selected) {
        completed.push({ target, installed: await installAdapter(target) });
      }
      setResults(completed);
      return true;
    } catch (error) {
      toast.error(error);
      return false;
    } finally {
      mark(key, null);
      setInstalling(false);
    }
  }

  function installAdapter(target: InstallTarget): Promise<boolean> {
    return commit({ Source: target.Source.slice(githubPrefix.length) }, target, undefined, false, true);
  }

  async function retry(target: InstallTarget): Promise<void> {
    const installed = await installAdapter(target);
    setResults(previous => previous.map(row => row.target === target ? { target, installed } : row));
  }

  function commit(
    input: InstallInput,
    expected: InstallTarget,
    onLog?: (log: string) => void,
    replace = 'archive' in input ? input.replace === true : input.Replace === true,
    optional = false,
    confirmed = false,
  ): Promise<boolean> {
    const key = 'archive' in input ? input.archive.name : input.Source;
    return withConfirm(key, 'install', async confirm => {
      let result: Package;
      if ('archive' in input) {
        const form = new FormData();
        form.append('archive', input.archive);
        form.append('expected', JSON.stringify(expected));
        form.append('confirm', String(confirm));
        form.append('replace', String(replace));
        result = await installPackage(form);
      } else {
        result = await installPackage({ ...input, Expected: expected, Replace: replace, Confirm: confirm }, onLog);
      }
      toast.success(ui.packageInstalled.replace('{name}', packageName(result)).replace('{version}', result.Version));
      const messages = result.Warnings;
      if (messages?.length) setWarnings(previous => [...(previous ?? []), ...messages]);
    }, {
      confirm: confirmed,
      // 同类组件已存在时 Core 返回不带 affected 的 ALREADY_EXISTS；询问后带 Replace 重发。
      onError: error => !optional && !replace && error instanceof AdminAPIError && error.status === 409 && error.code === 'ALREADY_EXISTS'
        ? { title: ui.replaceComponent, affected: [error.message], run: () => commit(input, expected, onLog, true) }
        : null,
    });
  }

  async function update(pkg: Package, archive?: File): Promise<boolean> {
    return withConfirm(pkg.ID, 'update', async confirm => {
      let result: { warnings?: string[] };
      if (archive) {
        const form = new FormData();
        form.append('archive', archive);
        form.append('confirm', String(confirm));
        result = await updatePackage(pkg.ID, form);
      } else {
        result = await updatePackage(pkg.ID, { confirm });
      }
      const after = (await client.fetchQuery(packagesQuery)).find(item => item.ID === pkg.ID);
      toast.success(ui.packageUpdated.replace('{name}', packageName(pkg)).replace('{version}', after?.Version ?? ''));
      if (after) setChangelog({ id: after.ID, name: packageName(after), version: after.Version });
      if (result.warnings?.length) setWarnings(result.warnings);
    });
  }

  async function uninstall(pkg: Package, purge: 0 | 1 | 2): Promise<boolean> {
    return withConfirm(pkg.ID, 'uninstall', async confirm => {
      await uninstallPackage(pkg.ID, purge, confirm);
      toast.success(ui.packageUninstalled.replace('{name}', packageName(pkg)));
    });
  }

  const dialogs = <>
    {review && <AdapterChoices {...review} />}
    {results.length > 0 && <Dialog open title={ui.adapterResults} onOpenChange={open => { if (!open) setResults([]); }}
      footer={<Button onClick={() => setResults([])}>{ui.done}</Button>}>
      {results.map(({ target, installed }) => <div key={target.ID} className="flex items-center justify-between gap-3 py-2 text-sm">
        <span className="break-all">{target.Source} · {target.Version} · {installed ? ui.adapterPresent : ui.adapterSkipped}</span>
        {!installed && <Button loading={busy.has(target.Source.slice(githubPrefix.length))} onClick={() => void retry(target)}>{ui.retry}</Button>}
      </div>)}
    </Dialog>}
    {confirmation && <ConfirmDialog open onOpenChange={open => { if (!open) { confirmation.settle(false); setConfirmation(null); } }} title={confirmation.title}
      description={confirmation.description ?? ui.confirmAffectedDesc} confirmLabel={ui.confirmContinue}
      onConfirm={() => { const { run, settle } = confirmation; setConfirmation(null); void run().then(result => settle(result !== false), () => settle(false)); }}>
      <ul className="list-disc space-y-1 rounded-xl bg-[var(--color-surface-2)] py-3 pr-4 pl-7 font-mono text-xs text-[var(--color-ink)]">{confirmation.affected.map(item => <li key={item}>{item}</li>)}</ul>
    </ConfirmDialog>}
    {warnings && !installing && !confirmation && !results.length && <Dialog open onOpenChange={open => { if (!open) setWarnings(null); }} title={ui.warningsTitle} size="sm"
      footer={<Button variant="primary" onClick={() => setWarnings(null)}>{ui.done}</Button>}>
      <ul className="list-disc space-y-1 rounded-xl bg-[var(--color-surface-2)] py-3 pr-4 pl-7 font-mono text-xs text-[var(--color-ink)]">{warnings.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
    </Dialog>}
    {changelog && <ChangelogDialog component={changelog.id} name={changelog.name} version={changelog.version} open automatic onClose={() => setChangelog(null)} />}
  </>;

  return { toggle, restart, reload, suspend, wake, install, installing, update, uninstall, busy, pendingActions, lastEffects, dialogs };
}
