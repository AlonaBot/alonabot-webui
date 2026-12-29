import { createContext, useContext, useRef, useState, type JSX, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Folder, Link2 } from 'lucide-react';
import { AdminAPIError, isAbortError, isConfirmationError } from '@/api/client';
import { changePackage, installPackage, suspendPlugin, uninstallPackage, updatePackage, wakePlugin, type InstallTarget, type Package } from '@/api/packages';
import type { StoreEntry, StorePage } from '@/api/webui';
import { ChangelogDialog } from '@/components/ChangelogDialog';
import { useUI } from '@i18n/UI';
import { packagesKey, packagesQuery } from '@/queries/packages';
import { useUISettings } from '@/shell/settings';
import { Button } from '@/ui/Button';
import { ConfirmDialog, Dialog } from '@/ui/Dialog';
import { errorMessage, toast } from '@/ui/toast';
import { AdapterChoices, adapterEntries, githubPrefix, type Review } from './AdapterChoices';
import {
  beginPackageActivity,
  dismissPackageActivity,
  finishPackageActivity,
  setPackageActivityLog,
  updatePackageActivity,
} from './installActivity';
import { summarizeWarnings } from './sleepText';

interface AdapterResult { target: InstallTarget; installed: boolean }

export type InstallInput = { Source: string; Replace?: boolean; Build?: boolean; Ref?: string } | { archive: File; replace?: boolean };

export type PackageActionKind = 'toggle' | 'restart' | 'reload' | 'suspend' | 'wake' | 'install' | 'update' | 'uninstall';

export interface PackageEffect {
  readonly kind: 'restarted' | 'reloaded';
  readonly seq: number;
}

type Confirmation = {
  title: string;
  description?: string;
  affected: string[];
  tone?: 'default' | 'danger';
  run: () => Promise<unknown>;
};

/** 排队中的确认：确认后 run 的结果或取消时的 false 交还给最初的调用方。 */
type QueuedConfirmation = Confirmation & {
  queueID: number;
  settle: (done: boolean) => void;
};

type QueuedReview = Review & {
  queueID: number;
};

export interface PackageActions {
  toggle: (pkg: Package) => Promise<void>;
  restart: (pkg: Package) => Promise<void>;
  reload: (pkg: Package) => Promise<void>;
  /** 立即休眠；warnings 非空时先说明影响并等待确认。 */
  suspend: (pkg: Package, warnings: readonly string[]) => Promise<void>;
  /** 立即唤醒处于休眠态的组件。 */
  wake: (pkg: Package) => Promise<void>;
  install: (input: InstallInput, onLog?: (log: string) => void, signal?: AbortSignal) => Promise<boolean>;
  update: (pkg: Package, archive?: File, signal?: AbortSignal) => Promise<boolean>;
  uninstall: (pkg: Package, purge: 0 | 1 | 2) => Promise<boolean>;
  busy: ReadonlySet<string>;
  pendingActions: ReadonlyMap<string, PackageActionKind>;
  lastEffects: ReadonlyMap<string, PackageEffect>;
  installing: boolean;
  dialogs: JSX.Element;
}

const PackageActionsContext = createContext<PackageActions | null>(null);

/** 组件显示名：Core 提供 Name 时用 Name，否则用 ID。 */
export function packageName(pkg: Pick<Package, 'ID' | 'Name'>): string {
  return pkg.Name || pkg.ID;
}

/**
 * PackageActionsProvider 在 AppShell 根节点维护全局唯一的组件操作状态与对话框队列，
 * 保证切页不中断安装/确认流程，并支持同时并行安装多个组件。
 */
export function PackageActionsProvider({ children }: { readonly children: ReactNode }): JSX.Element {
  const { actions, dialogs } = usePackageActionsController();
  return (
    <PackageActionsContext.Provider value={actions}>
      {children}
      {dialogs}
    </PackageActionsContext.Provider>
  );
}

/**
 * 组件操作的唯一入口。在 AppShell 下共享全局状态与全局对话框队列；
 * 每个操作先不带确认提交，Core 返回 409 时按先进先出顺序弹出受影响列表并支持并发互不覆盖。
 */
export function usePackageActions(): PackageActions {
  const shared = useContext(PackageActionsContext);
  if (!shared) {
    throw new Error('usePackageActions must be used within PackageActionsProvider');
  }
  return shared;
}

function usePackageActionsController(): { actions: PackageActions; dialogs: JSX.Element } {
  const ui = useUI();
  const client = useQueryClient();
  const { locale } = useUISettings();
  const [confirmationQueue, setConfirmationQueue] = useState<readonly QueuedConfirmation[]>([]);
  const [reviewQueue, setReviewQueue] = useState<readonly QueuedReview[]>([]);
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [changelog, setChangelog] = useState<{ id: string; name: string; version: string } | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [pendingActions, setPendingActions] = useState<ReadonlyMap<string, PackageActionKind>>(new Map());
  const [lastEffects, setLastEffects] = useState<ReadonlyMap<string, PackageEffect>>(new Map());
  const [results, setResults] = useState<AdapterResult[]>([]);
  const [installingCount, setInstallingCount] = useState(0);

  const busyCountsRef = useRef(new Map<string, number>());
  const effectSeqRef = useRef(0);
  const queueSeqRef = useRef(0);

  const mark = (id: string, kind: PackageActionKind | null) => {
    const counts = busyCountsRef.current;
    if (kind !== null) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      setBusy(previous => {
        if (previous.has(id)) return previous;
        const next = new Set(previous);
        next.add(id);
        return next;
      });
      setPendingActions(previous => {
        const next = new Map(previous);
        next.set(id, kind);
        return next;
      });
      return;
    }

    const remaining = (counts.get(id) ?? 1) - 1;
    if (remaining > 0) {
      counts.set(id, remaining);
      return;
    }
    counts.delete(id);
    setBusy(previous => {
      if (!previous.has(id)) return previous;
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
    setPendingActions(previous => {
      if (!previous.has(id)) return previous;
      const next = new Map(previous);
      next.delete(id);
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

  const enqueueConfirmation = (
    item: Confirmation,
    options: { signal?: AbortSignal; onWaiting?: () => void } = {},
  ): Promise<boolean> => {
    if (options.signal?.aborted) return Promise.resolve(false);
    options.onWaiting?.();
    const queueID = ++queueSeqRef.current;
    return new Promise<boolean>(resolve => {
      let finished = false;
      const finish = (done: boolean): void => {
        if (finished) return;
        finished = true;
        options.signal?.removeEventListener('abort', onAbort);
        resolve(done);
      };
      const onAbort = (): void => {
        setConfirmationQueue(previous => previous.filter(entry => entry.queueID !== queueID));
        finish(false);
      };
      options.signal?.addEventListener('abort', onAbort, { once: true });
      setConfirmationQueue(previous => [...previous, { ...item, queueID, settle: finish }]);
    });
  };

  /**
   * 执行 attempt(confirm)。需要确认时（409 确认对象，或 onError 给出的替换询问）排队等待用户，
   * 确认后返回确认执行的结果，取消时返回 false；其他错误提示后返回 false。onFailure 在没有完成时调用，用于回滚乐观更新。
   */
  async function withConfirm(
    id: string,
    kind: PackageActionKind,
    attempt: (confirm: boolean) => Promise<void>,
    options: {
      confirm?: boolean;
      tone?: 'default' | 'danger';
      signal?: AbortSignal;
      onWaiting?: () => void;
      onFailure?: () => void;
      onError?: (error: unknown) => Confirmation | null;
    } = {},
  ): Promise<boolean> {
    mark(id, kind);
    try {
      await attempt(options.confirm ?? false);
      return true;
    } catch (error) {
      if (isAbortError(error) || options.signal?.aborted) {
        options.onFailure?.();
        void client.invalidateQueries({ queryKey: packagesKey });
        void client.invalidateQueries({ queryKey: ['instances'] });
        return false;
      }
      const next = isConfirmationError(error)
        ? { title: ui.confirmAffectedTitle, affected: error.affected, tone: options.tone, run: () => withConfirm(id, kind, attempt, { ...options, confirm: true }) }
        : options.onError?.(error) ?? null;
      if (!next) {
        toast.error(error);
        options.onFailure?.();
        void client.invalidateQueries({ queryKey: packagesKey });
        void client.invalidateQueries({ queryKey: ['instances'] });
        return false;
      }
      const confirmed = await enqueueConfirmation(next, { signal: options.signal, onWaiting: options.onWaiting });
      if (!confirmed) options.onFailure?.();
      return confirmed;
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

  async function suspend(pkg: Package, warningsList: readonly string[]) {
    const run = () => withConfirm(pkg.ID, 'suspend', async () => {
      await suspendPlugin(pkg.ID);
      void client.invalidateQueries({ queryKey: packagesKey });
      void client.invalidateQueries({ queryKey: ['core-telemetry'] });
      void client.invalidateQueries({ queryKey: ['sleep-policy', pkg.ID] });
    });
    if (!warningsList.length) {
      await run();
      return;
    }
    await enqueueConfirmation({
      title: ui.suspendConfirmTitle.replace('{name}', packageName(pkg)),
      description: ui.suspendConfirmDesc,
      affected: summarizeWarnings(warningsList, ui, locale),
      run,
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

  async function install(input: InstallInput, onLog?: (log: string) => void, externalSignal?: AbortSignal): Promise<boolean> {
    const key = 'archive' in input ? input.archive.name : input.Source;
    if (busyCountsRef.current.has(key)) return false;

    const cachedStoreEntries = client.getQueriesData<StorePage>({ queryKey: ['store'] })
      .flatMap(([, page]) => page?.items ?? []);
    const matchedStore = 'archive' in input
      ? undefined
      : cachedStoreEntries.find(entry => entry.repo.toLowerCase() === input.Source.toLowerCase());
    const initialName = matchedStore?.name || ('archive' in input ? input.archive.name : input.Source.split('/').pop() || input.Source);
    const controller = new AbortController();
    const forwardAbort = (): void => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', forwardAbort, { once: true });
    }
    const activityID = beginPackageActivity({
      kind: 'install',
      name: initialName,
      source: key,
      stage: 'checking',
      onCancel: () => controller.abort(),
    });
    const forwardLog = (log: string): void => {
      setPackageActivityLog(activityID, log);
      onLog?.(log);
    };

    setInstallingCount(count => count + 1);
    mark(key, 'install');
    let settled = false;
    let displayName = initialName;
    try {
      let preview: Package;
      if ('archive' in input) {
        const form = new FormData();
        form.append('archive', input.archive);
        preview = await installPackage(form, forwardLog, true, controller.signal);
      } else {
        preview = await installPackage(input, forwardLog, true, controller.signal);
      }
      if (!preview.Target) throw new Error(ui.reviewAgain);
      displayName = packageName(preview);

      const hints = preview.Target.Adapters ?? [];
      const local = hints.length ? await client.fetchQuery(packagesQuery) : [];
      const missing = hints.some(h => !local.some(p => p.Role === 'adapter' && p.AdapterID === h.AdapterID && !p.Uninstalled));
      const hasAffected = Boolean(preview.Affected?.length);
      const hasIncompatible = Boolean(preview.Incompatible?.length);
      const needsReview = missing || hasAffected || hasIncompatible;

      updatePackageActivity(activityID, {
        packageID: preview.ID,
        name: displayName,
        version: preview.Version,
        stage: needsReview ? 'waiting' : !('archive' in input) && input.Build ? 'building' : 'downloading',
      });

      // 无缺失推荐适配器、无版本不兼容且无受影响对象时直接安装，不再弹出额外确认框。
      let selected: InstallTarget[] = [];
      if (needsReview) {
        const entries = missing ? await adapterEntries() : [];
        if (controller.signal.aborted) {
          finishPackageActivity(activityID, { cancelled: true });
          settled = true;
          toast.info(ui.installActivityCancelledToast.replace('{name}', displayName));
          return false;
        }
        const normalizedSource = preview.Source.toLowerCase();
        const storeEntry: StoreEntry | undefined = [...cachedStoreEntries, ...entries].find(
          entry => entry.id === preview.ID || (githubPrefix + entry.repo).toLowerCase() === normalizedSource,
        );
        const queueID = ++queueSeqRef.current;
        const choice = await new Promise<InstallTarget[] | null>(resolve => {
          let resolved = false;
          const finish = (value: InstallTarget[] | null): void => {
            if (resolved) return;
            resolved = true;
            controller.signal.removeEventListener('abort', onReviewAbort);
            setReviewQueue(previous => previous.filter(entry => entry.queueID !== queueID));
            resolve(value);
          };
          const onReviewAbort = (): void => finish(null);
          if (controller.signal.aborted) {
            finish(null);
            return;
          }
          controller.signal.addEventListener('abort', onReviewAbort, { once: true });
          setReviewQueue(previous => [
            ...previous,
            {
              queueID,
              pkg: preview,
              local,
              entries,
              storeEntry,
              complete: finish,
            },
          ]);
        });
        if (!choice) {
          if (controller.signal.aborted) {
            finishPackageActivity(activityID, { cancelled: true });
            toast.info(ui.installActivityCancelledToast.replace('{name}', displayName));
          } else {
            dismissPackageActivity(activityID);
          }
          settled = true;
          return false;
        }
        selected = choice;
      }

      const installed = await commit(input, preview.Target, forwardLog, undefined, false, hasAffected, activityID, controller.signal, displayName);
      settled = true;
      if (!installed) return false;
      const completed: AdapterResult[] = [];
      for (const target of selected) {
        if (controller.signal.aborted) break;
        completed.push({ target, installed: await installAdapter(target) });
      }
      if (completed.length > 0) setResults(previous => [...previous, ...completed]);
      return true;
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        if (!settled) finishPackageActivity(activityID, { cancelled: true });
        toast.info(ui.installActivityCancelledToast.replace('{name}', displayName));
        void client.invalidateQueries({ queryKey: packagesKey });
        return false;
      }
      if (!settled) finishPackageActivity(activityID, { error: errorMessage(error) });
      toast.error(error);
      return false;
    } finally {
      externalSignal?.removeEventListener('abort', forwardAbort);
      mark(key, null);
      setInstallingCount(count => Math.max(0, count - 1));
    }
  }

  function installAdapter(target: InstallTarget): Promise<boolean> {
    const repo = target.Source.slice(githubPrefix.length);
    const controller = new AbortController();
    const displayName = target.ID || repo;
    const activityID = beginPackageActivity({
      kind: 'install',
      name: displayName,
      source: repo,
      packageID: target.ID,
      stage: 'downloading',
      onCancel: () => controller.abort(),
    });
    return commit({ Source: repo }, target, undefined, false, true, false, activityID, controller.signal, displayName);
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
    activityID?: string,
    signal?: AbortSignal,
    displayName?: string,
  ): Promise<boolean> {
    const key = 'archive' in input ? input.archive.name : input.Source;
    let lastError: string | undefined;
    let aborted = false;
    return withConfirm(key, 'install', async confirm => {
      if (activityID) {
        updatePackageActivity(activityID, { stage: !('archive' in input) && input.Build ? 'building' : 'installing' });
      }
      let result: Package;
      try {
        if ('archive' in input) {
          const form = new FormData();
          form.append('archive', input.archive);
          form.append('expected', JSON.stringify(expected));
          form.append('confirm', String(confirm));
          form.append('replace', String(replace));
          result = await installPackage(form, undefined, false, signal);
        } else {
          result = await installPackage({ ...input, Expected: expected, Replace: replace, Confirm: confirm }, onLog, false, signal);
        }
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) {
          aborted = true;
        } else if (!isConfirmationError(err)) {
          lastError = errorMessage(err);
        }
        throw err;
      }
      if (activityID) {
        finishPackageActivity(activityID, {
          packageID: result.ID,
          name: packageName(result),
          version: result.Version,
        });
      }
      toast.success(ui.packageInstalled.replace('{name}', packageName(result)).replace('{version}', result.Version));
      const messages = result.Warnings;
      if (messages?.length) setWarnings(previous => [...(previous ?? []), ...messages]);
    }, {
      confirm: confirmed,
      signal,
      onWaiting: () => {
        if (activityID) updatePackageActivity(activityID, { stage: 'waiting' });
      },
      onFailure: () => {
        if (!activityID) return;
        if (aborted || signal?.aborted) {
          finishPackageActivity(activityID, { cancelled: true });
          toast.info(ui.installActivityCancelledToast.replace('{name}', displayName || expected.ID || key));
        } else if (lastError) {
          finishPackageActivity(activityID, { error: lastError });
        } else {
          dismissPackageActivity(activityID);
        }
      },
      // 同类组件已存在时 Core 返回不带 affected 的 ALREADY_EXISTS；询问后带 Replace 重发。
      onError: error => !optional && !replace && error instanceof AdminAPIError && error.status === 409 && error.code === 'ALREADY_EXISTS'
        ? { title: ui.replaceComponent, affected: [error.message], run: () => commit(input, expected, onLog, true, optional, confirmed, activityID, signal, displayName) }
        : null,
    });
  }

  async function update(pkg: Package, archive?: File, externalSignal?: AbortSignal): Promise<boolean> {
    if (busyCountsRef.current.has(pkg.ID)) return false;

    const controller = new AbortController();
    const forwardAbort = (): void => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', forwardAbort, { once: true });
    }
    const displayName = packageName(pkg);
    const activityID = beginPackageActivity({
      kind: 'update',
      name: displayName,
      source: archive ? archive.name : pkg.Source || pkg.ID,
      packageID: pkg.ID,
      stage: 'downloading',
      onCancel: () => controller.abort(),
    });
    let lastError: string | undefined;
    let aborted = false;
    try {
      return await withConfirm(pkg.ID, 'update', async confirm => {
        updatePackageActivity(activityID, { stage: 'downloading' });
        let result: { warnings?: string[] };
        try {
          if (archive) {
            const form = new FormData();
            form.append('archive', archive);
            form.append('confirm', String(confirm));
            result = await updatePackage(pkg.ID, form, controller.signal);
          } else {
            result = await updatePackage(pkg.ID, { confirm }, controller.signal);
          }
        } catch (err) {
          if (isAbortError(err) || controller.signal.aborted) {
            aborted = true;
          } else if (!isConfirmationError(err)) {
            lastError = errorMessage(err);
          }
          throw err;
        }
        const after = (await client.fetchQuery(packagesQuery)).find(item => item.ID === pkg.ID);
        finishPackageActivity(activityID, {
          packageID: pkg.ID,
          name: packageName(after ?? pkg),
          version: after?.Version ?? pkg.Version,
        });
        toast.success(ui.packageUpdated.replace('{name}', displayName).replace('{version}', after?.Version ?? ''));
        if (after) setChangelog({ id: after.ID, name: packageName(after), version: after.Version });
        if (result.warnings?.length) setWarnings(result.warnings);
      }, {
        signal: controller.signal,
        onWaiting: () => updatePackageActivity(activityID, { stage: 'waiting' }),
        onFailure: () => {
          if (aborted || controller.signal.aborted) {
            finishPackageActivity(activityID, { cancelled: true });
            toast.info(ui.installActivityUpdateCancelledToast.replace('{name}', displayName));
          } else if (lastError) {
            finishPackageActivity(activityID, { error: lastError });
          } else {
            dismissPackageActivity(activityID);
          }
        },
      });
    } finally {
      externalSignal?.removeEventListener('abort', forwardAbort);
    }
  }

  async function uninstall(pkg: Package, purge: 0 | 1 | 2): Promise<boolean> {
    return withConfirm(pkg.ID, 'uninstall', async confirm => {
      await uninstallPackage(pkg.ID, purge, confirm);
      toast.success(ui.packageUninstalled.replace('{name}', packageName(pkg)));
    }, { tone: 'danger' });
  }

  const currentReview = reviewQueue[0] ?? null;
  const currentConfirmation = confirmationQueue[0] ?? null;
  const installing = installingCount > 0;

  const dialogs = <>
    {currentReview && <AdapterChoices key={currentReview.queueID} {...currentReview} />}
    {results.length > 0 && <Dialog open title={ui.adapterResults} onOpenChange={open => { if (!open) setResults([]); }}
      footer={<Button onClick={() => setResults([])}>{ui.done}</Button>}>
      {results.map(({ target, installed }) => <div key={target.ID} className="flex items-center justify-between gap-3 py-2 text-sm">
        <span className="break-all">{target.Source} · {target.Version} · {installed ? ui.adapterPresent : ui.adapterSkipped}</span>
        {!installed && <Button loading={busy.has(target.Source.slice(githubPrefix.length))} onClick={() => void retry(target)}>{ui.retry}</Button>}
      </div>)}
    </Dialog>}
    {currentConfirmation && (
      <ConfirmDialog
        key={currentConfirmation.queueID}
        open
        size="md"
        raised
        tone={currentConfirmation.tone}
        onOpenChange={open => {
          if (!open) {
            const { queueID, settle } = currentConfirmation;
            setConfirmationQueue(previous => previous.filter(entry => entry.queueID !== queueID));
            settle(false);
          }
        }}
        title={currentConfirmation.title}
        description={currentConfirmation.description ?? ui.confirmAffectedDesc}
        confirmLabel={ui.confirmContinue}
        onConfirm={() => {
          const { queueID, run, settle } = currentConfirmation;
          setConfirmationQueue(previous => previous.filter(entry => entry.queueID !== queueID));
          void run().then(result => settle(result !== false), () => settle(false));
        }}
      >
        <div className="space-y-2 py-1">
          <p className="m-0 text-xs font-medium text-[var(--color-ink-muted)]">
            {ui.confirmAffectedCount.replace('{count}', String(currentConfirmation.affected.length))}
          </p>
          <ul className="m-0 max-h-60 list-none divide-y divide-[var(--color-line)]/65 overflow-y-auto overflow-x-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/65 p-0">
            {currentConfirmation.affected.map(item => {
              const isPath = item.startsWith('/') || item.includes('\\') || item.includes('/packages/');
              const isBinding = !isPath && item.includes(':');
              return (
                <li key={item} className="flex items-start gap-2.5 px-3.5 py-2.5">
                  <span className="mt-0.5 inline-flex shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true">
                    {isPath ? <Folder size={14} /> : isBinding ? <Link2 size={14} /> : <AlertTriangle size={14} />}
                  </span>
                  <span className="min-w-0 flex-1 break-all font-mono text-xs leading-relaxed text-[var(--color-ink)]">
                    {item}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </ConfirmDialog>
    )}
    {warnings && !installing && !currentConfirmation && !currentReview && !results.length && <Dialog open onOpenChange={open => { if (!open) setWarnings(null); }} title={ui.warningsTitle} size="sm"
      footer={<Button variant="primary" onClick={() => setWarnings(null)}>{ui.done}</Button>}>
      <ul className="list-disc space-y-1 rounded-xl bg-[var(--color-surface-2)] py-3 pr-4 pl-7 font-mono text-xs text-[var(--color-ink)]">{warnings.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
    </Dialog>}
    {changelog && <ChangelogDialog component={changelog.id} name={changelog.name} version={changelog.version} open automatic onClose={() => setChangelog(null)} />}
  </>;

  const actions: PackageActions = {
    toggle,
    restart,
    reload,
    suspend,
    wake,
    install,
    installing,
    update,
    uninstall,
    busy,
    pendingActions,
    lastEffects,
    dialogs: <></>,
  };

  return { actions, dialogs };
}
