import { useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Trash2 } from 'lucide-react';
import { AdminAPIError } from '@/api/client';
import {
  clearCoreStorage,
  getCoreStorage,
  type CoreStorageItem,
} from '@/api/core';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/Dialog';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { toast } from '@/ui/toast';
import { Row } from './Row';

const storageQueryKey = ['core-storage'];

function formatStorageBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function boolAttr(item: CoreStorageItem, key: string, fallback: boolean): boolean {
  const value = item.attributes?.[key];
  return typeof value === 'boolean' ? value : fallback;
}

function numberAttr(item: CoreStorageItem, key: string): number {
  const value = item.attributes?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** StorageSettingsSection 展示 Core 各存储桶的磁盘占用并提供在线安全清理。 */
export function StorageSettingsSection(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const storage = useQuery({ queryKey: storageQueryKey, queryFn: getCoreStorage });
  const [confirmItem, setConfirmItem] = useState<CoreStorageItem | null>(null);
  const [clearingID, setClearingID] = useState<string | null>(null);

  const runClear = async (id: string): Promise<void> => {
    setConfirmItem(null);
    setClearingID(id);
    try {
      const result = await clearCoreStorage(id);
      toast.success(ui.storageCleared.replace('{size}', formatStorageBytes(result.freed_bytes)));
    } catch (error) {
      const result = error instanceof AdminAPIError ? error.result : undefined;
      const freed = result && typeof result === 'object' && 'freed_bytes' in result ? result.freed_bytes : undefined;
      toast.error(error, typeof freed === 'number' && freed > 0
        ? ui.storagePartiallyCleared.replace('{size}', formatStorageBytes(freed))
        : undefined);
    } finally {
      void client.invalidateQueries({ queryKey: storageQueryKey });
      if (id === 'build_cache') {
        void client.invalidateQueries({ queryKey: ['build-environment'] });
      }
      setClearingID(null);
    }
  };

  const items = storage.data?.items;

  const confirmCopy = (item: CoreStorageItem): { title: string; description: string } => {
    switch (item.id) {
      case 'logs':
        return { title: ui.storageClearLogsConfirmTitle, description: ui.storageClearLogsConfirmDesc };
      case 'trace_db':
        return { title: ui.storageClearTraceConfirmTitle, description: ui.storageClearTraceConfirmDesc };
      case 'build_cache':
        return { title: ui.storageClearBuildCacheConfirmTitle, description: ui.storageClearBuildCacheConfirmDesc };
      default:
        return { title: `${ui.storageClearAction} · ${item.id}`, description: ui.storageSectionDesc };
    }
  };

  const renderBucketRow = (item: CoreStorageItem): JSX.Element => {
    if (item.id === 'logs') {
      const files = item.item_count ?? 0;
      return (
        <Row
          key={item.id}
          setting="storageLogs"
          description={
            <>
              <span className="block">{ui.storageLogsDesc}</span>
              <span className="mt-1.5 inline-flex items-center rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--color-ink)]">
                {ui.storageLogsUsage
                  .replace('{size}', formatStorageBytes(item.bytes))
                  .replace('{count}', String(files))}
              </span>
            </>
          }
        >
          <Button
            size="sm"
            variant="secondary"
            icon={<Trash2 size={14} />}
            loading={clearingID === item.id}
            disabled={clearingID !== null || !item.clearable || item.busy || item.bytes === 0}
            onClick={() => setConfirmItem(item)}
          >
            {ui.storageClearAction}
          </Button>
        </Row>
      );
    }

    if (item.id === 'trace_db') {
      const enabled = boolAttr(item, 'enabled', item.clearable);
      const running = numberAttr(item, 'running');
      return (
        <Row
          key={item.id}
          setting="storageTraceDB"
          description={
            <>
              <span className="block">{ui.storageTraceDBDesc}</span>
              <span className="mt-1.5 inline-flex items-center rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--color-ink)]">
                {!enabled
                  ? ui.storageTraceDBDisabled
                  : running > 0
                    ? ui.storageTraceDBUsageRunning
                        .replace('{size}', formatStorageBytes(item.bytes))
                        .replace('{count}', String(running))
                    : ui.storageUsageSingle.replace('{size}', formatStorageBytes(item.bytes))}
              </span>
            </>
          }
        >
          <Button
            size="sm"
            variant="secondary"
            icon={<Trash2 size={14} />}
            loading={clearingID === item.id}
            disabled={clearingID !== null || !enabled || !item.clearable || item.busy || item.bytes === 0}
            onClick={() => setConfirmItem(item)}
          >
            {ui.storageClearAction}
          </Button>
        </Row>
      );
    }

    if (item.id === 'build_cache') {
      return (
        <Row
          key={item.id}
          setting="storageBuildCache"
          description={
            <>
              <span className="block">{ui.storageBuildCacheDesc}</span>
              <span className="mt-1.5 inline-flex items-center rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--color-ink)]">
                {item.busy
                  ? ui.storageBuildCacheUsageBusy.replace('{size}', formatStorageBytes(item.bytes))
                  : ui.storageUsageSingle.replace('{size}', formatStorageBytes(item.bytes))}
              </span>
            </>
          }
        >
          <Button
            size="sm"
            variant="secondary"
            icon={<Trash2 size={14} />}
            loading={clearingID === item.id}
            disabled={clearingID !== null || !item.clearable || item.busy || item.bytes === 0}
            onClick={() => setConfirmItem(item)}
          >
            {ui.storageClearAction}
          </Button>
        </Row>
      );
    }

    return (
      <div
        key={item.id}
        className="flex flex-col justify-between gap-3 border-t border-[var(--color-line)]/70 py-3.5 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
      >
        <div className="min-w-0 flex-1">
          <strong className="block font-mono text-sm font-semibold text-[var(--color-ink)]">{item.id}</strong>
          <span className="mt-1 inline-flex items-center rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--color-ink)]">
            {ui.storageUsageSingle.replace('{size}', formatStorageBytes(item.bytes))}
          </span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          <Button
            size="sm"
            variant="secondary"
            icon={<Trash2 size={14} />}
            loading={clearingID === item.id}
            disabled={clearingID !== null || !item.clearable || item.busy || item.bytes === 0}
            onClick={() => setConfirmItem(item)}
          >
            {ui.storageClearAction}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <>
      <SpotlightCard id="storage" className="scroll-mt-20 p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold tracking-tight text-[var(--color-ink)]">{ui.storageSection}</h2>
            <p className="mt-1 text-xs text-[var(--color-ink-muted)]">{ui.storageSectionDesc}</p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            disabled={storage.isFetching || clearingID !== null}
            aria-label={ui.refresh}
            title={ui.refresh}
            onClick={() => void storage.refetch()}
          >
            <RefreshCw size={14} className={storage.isFetching ? 'animate-spin' : undefined} />
          </Button>
        </div>

        {storage.isError && !items ? (
          <EmptyState
            size="sm"
            tone="error"
            title={ui.storageLoadFailed}
            description={storage.error.message}
            action={<Button size="sm" onClick={() => void storage.refetch()}>{ui.retry}</Button>}
          />
        ) : !items ? (
          <Skeleton height={168} />
        ) : (
          <>{items.map(renderBucketRow)}</>
        )}
      </SpotlightCard>

      {confirmItem && (
        <ConfirmDialog
          open
          tone="danger"
          title={confirmCopy(confirmItem).title}
          description={confirmCopy(confirmItem).description}
          confirmLabel={ui.storageClearAction}
          onOpenChange={open => {
            if (!open) setConfirmItem(null);
          }}
          onConfirm={() => void runClear(confirmItem.id)}
        />
      )}
    </>
  );
}
