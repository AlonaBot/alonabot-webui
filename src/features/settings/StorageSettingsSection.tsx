import { useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Trash2 } from 'lucide-react';
import {
  clearCoreStorage,
  getCoreStorage,
  type CoreStorageSummary,
  type CoreStorageTarget,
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

/** StorageSettingsSection 展示日志、追踪库与构建缓存的磁盘占用并提供在线安全清理。 */
export function StorageSettingsSection(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const storage = useQuery({ queryKey: storageQueryKey, queryFn: getCoreStorage });
  const [confirmTarget, setConfirmTarget] = useState<CoreStorageTarget | null>(null);
  const [clearingTarget, setClearingTarget] = useState<CoreStorageTarget | null>(null);

  const runClear = async (target: CoreStorageTarget): Promise<void> => {
    setConfirmTarget(null);
    setClearingTarget(target);
    try {
      const result = await clearCoreStorage(target);
      client.setQueryData<CoreStorageSummary>(storageQueryKey, result.storage);
      if (target === 'build_cache') {
        void client.invalidateQueries({ queryKey: ['build-environment'] });
      }
      toast.success(ui.storageCleared.replace('{size}', formatStorageBytes(result.freed_bytes)));
    } catch (error) {
      toast.error(error);
      void client.invalidateQueries({ queryKey: storageQueryKey });
    } finally {
      setClearingTarget(null);
    }
  };

  const data = storage.data;

  const confirmCopy = (target: CoreStorageTarget): { title: string; description: string } => {
    switch (target) {
      case 'logs':
        return { title: ui.storageClearLogsConfirmTitle, description: ui.storageClearLogsConfirmDesc };
      case 'trace_db':
        return { title: ui.storageClearTraceConfirmTitle, description: ui.storageClearTraceConfirmDesc };
      case 'build_cache':
        return { title: ui.storageClearBuildCacheConfirmTitle, description: ui.storageClearBuildCacheConfirmDesc };
    }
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
            disabled={storage.isFetching || clearingTarget !== null}
            aria-label={ui.refresh}
            title={ui.refresh}
            onClick={() => void storage.refetch()}
          >
            <RefreshCw size={14} className={storage.isFetching ? 'animate-spin' : undefined} />
          </Button>
        </div>

        {storage.isError && !data ? (
          <EmptyState
            size="sm"
            tone="error"
            title={ui.storageLoadFailed}
            description={storage.error.message}
            action={<Button size="sm" onClick={() => void storage.refetch()}>{ui.retry}</Button>}
          />
        ) : !data ? (
          <Skeleton height={168} />
        ) : (
          <>
            <Row
              setting="storageLogs"
              description={
                <>
                  <span className="block">{ui.storageLogsDesc}</span>
                  <span className="mt-1.5 inline-flex items-center rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--color-ink)]">
                    {ui.storageLogsUsage
                      .replace('{size}', formatStorageBytes(data.logs.bytes))
                      .replace('{count}', String(data.logs.files))}
                  </span>
                </>
              }
            >
              <Button
                size="sm"
                variant="secondary"
                icon={<Trash2 size={14} />}
                loading={clearingTarget === 'logs'}
                disabled={clearingTarget !== null || data.logs.bytes === 0}
                onClick={() => setConfirmTarget('logs')}
              >
                {ui.storageClearAction}
              </Button>
            </Row>

            <Row
              setting="storageTraceDB"
              description={
                <>
                  <span className="block">{ui.storageTraceDBDesc}</span>
                  <span className="mt-1.5 inline-flex items-center rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--color-ink)]">
                    {!data.trace_db.enabled
                      ? ui.storageTraceDBDisabled
                      : data.trace_db.running > 0
                        ? ui.storageTraceDBUsageRunning
                            .replace('{size}', formatStorageBytes(data.trace_db.bytes))
                            .replace('{count}', String(data.trace_db.running))
                        : ui.storageUsageSingle.replace('{size}', formatStorageBytes(data.trace_db.bytes))}
                  </span>
                </>
              }
            >
              <Button
                size="sm"
                variant="secondary"
                icon={<Trash2 size={14} />}
                loading={clearingTarget === 'trace_db'}
                disabled={clearingTarget !== null || !data.trace_db.enabled || data.trace_db.bytes === 0}
                onClick={() => setConfirmTarget('trace_db')}
              >
                {ui.storageClearAction}
              </Button>
            </Row>

            <Row
              setting="storageBuildCache"
              description={
                <>
                  <span className="block">{ui.storageBuildCacheDesc}</span>
                  <span className="mt-1.5 inline-flex items-center rounded-md border border-[var(--color-line)]/80 bg-[var(--color-surface-2)]/70 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--color-ink)]">
                    {data.build_cache.busy
                      ? ui.storageBuildCacheUsageBusy.replace('{size}', formatStorageBytes(data.build_cache.bytes))
                      : ui.storageUsageSingle.replace('{size}', formatStorageBytes(data.build_cache.bytes))}
                  </span>
                </>
              }
            >
              <Button
                size="sm"
                variant="secondary"
                icon={<Trash2 size={14} />}
                loading={clearingTarget === 'build_cache'}
                disabled={clearingTarget !== null || data.build_cache.busy || data.build_cache.bytes === 0}
                onClick={() => setConfirmTarget('build_cache')}
              >
                {ui.storageClearAction}
              </Button>
            </Row>
          </>
        )}
      </SpotlightCard>

      {confirmTarget && (
        <ConfirmDialog
          open
          tone="danger"
          title={confirmCopy(confirmTarget).title}
          description={confirmCopy(confirmTarget).description}
          confirmLabel={ui.storageClearAction}
          onOpenChange={open => {
            if (!open) setConfirmTarget(null);
          }}
          onConfirm={() => void runClear(confirmTarget)}
        />
      )}
    </>
  );
}
