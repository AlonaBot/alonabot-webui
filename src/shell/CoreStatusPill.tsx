import type { JSX } from 'react';
import { AlertCircle, ArrowUpCircle } from 'lucide-react';
import { useUI } from '../i18n/UI';
import { cn } from '../lib/cn';
import { Tooltip } from '../ui/Tooltip';
import { navigate } from './router';

export interface CoreStatusPillProps {
  readonly version: string;
  readonly startedAt?: string;
  readonly collapsed: boolean;
  readonly coreUpdate?: { readonly version: string; readonly releaseURL: string };
  readonly coreUpdateFailed?: boolean;
  readonly onOpenAbout: () => void;
}

/**
 * CoreStatusPill 侧栏底部精简版本栏：展示当前 Core 版本号，
 * 并在存在新版本时提供一键直达更新区的快捷按钮。
 */
export function CoreStatusPill({
  version,
  collapsed,
  coreUpdate,
  coreUpdateFailed,
  onOpenAbout,
}: CoreStatusPillProps): JSX.Element {
  const ui = useUI();
  const cleanVersion = `v${version.replace(/^v/, '')}`;
  const cleanUpdateVersion = coreUpdate ? `v${coreUpdate.version.replace(/^v/, '')}` : '';

  if (collapsed) {
    const tooltipText = coreUpdate
      ? `${cleanVersion} · ${ui.newVersionAvailable}: ${cleanUpdateVersion}`
      : coreUpdateFailed
        ? `AlonaBot ${cleanVersion} · ${ui.updateCheckFailed}`
        : `AlonaBot ${cleanVersion}`;

    return (
      <div className="flex flex-col items-center pt-1.5">
        <Tooltip content={tooltipText} side="right">
          <button
            type="button"
            onClick={coreUpdate ? () => navigate('/settings#core-lifecycle') : onOpenAbout}
            aria-label={coreUpdate ? `${ui.newVersionAvailable}: ${cleanUpdateVersion}` : `${ui.about} (${cleanVersion})`}
            className={cn(
              'relative flex h-8 w-full items-center justify-center rounded-xl px-1 transition-colors hover:bg-[var(--color-surface-2)] cursor-pointer',
              coreUpdateFailed && !coreUpdate
                ? 'text-[var(--color-warning-ink)]'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
            )}
          >
            {coreUpdate ? (
              <ArrowUpCircle size={16} className="text-[var(--color-accent)]" aria-hidden="true" />
            ) : (
              <span className="tabular-nums max-w-[54px] truncate font-mono text-[10.5px] font-medium tracking-tight">
                {cleanVersion}
              </span>
            )}
          </button>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="mt-0.5 flex items-center justify-between gap-2 px-1.5 pt-1">
      <button
        type="button"
        onClick={onOpenAbout}
        aria-label={`${ui.about} (${cleanVersion})`}
        className="group inline-flex min-w-0 items-center rounded-lg px-2 py-1 text-left transition-colors hover:bg-[var(--color-surface-2)]/85 cursor-pointer"
      >
        <span className="tabular-nums truncate font-mono text-[11.5px] font-medium text-[var(--color-ink-muted)] transition-colors group-hover:text-[var(--color-ink)]">
          {cleanVersion}
        </span>
      </button>

      {coreUpdate && (
        <Tooltip content={`${ui.newVersionAvailable}: ${cleanUpdateVersion}`} side="right">
          <button
            type="button"
            onClick={() => navigate('/settings#core-lifecycle')}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_38%,transparent)] bg-[var(--color-accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--color-accent-strong)] transition-all hover:brightness-105 cursor-pointer"
            aria-label={`${ui.newVersionAvailable}: ${cleanUpdateVersion}`}
          >
            <ArrowUpCircle size={12} aria-hidden="true" />
            <span>{cleanUpdateVersion}</span>
          </button>
        </Tooltip>
      )}
      {coreUpdateFailed && !coreUpdate && (
        <Tooltip content={ui.updateCheckFailed} side="right">
          <span className="inline-flex pr-1 text-[var(--color-warning)]" role="status" aria-label={ui.updateCheckFailed}>
            <AlertCircle size={14} />
          </span>
        </Tooltip>
      )}
    </div>
  );
}
