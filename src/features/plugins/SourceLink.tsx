import type { JSX } from 'react';
import { ExternalLink } from 'lucide-react';
import { useUI } from '../../i18n/UI';
import { Tooltip } from '../../ui/Tooltip';
import { repository } from './versions';

/** SourceLink 把组件来源渲染为 GitHub 仓库外链；来源不是有效仓库时显示原文字，iconOnly 时不渲染。 */
export function SourceLink({ source, iconOnly = false }: { source: string; iconOnly?: boolean }): JSX.Element | null {
  const ui = useUI();
  const repo = repository(source);
  if (!repo) return iconOnly ? null : <>{source}</>;
  const label = ui.openRepository.replace('{repo}', repo);
  return (
    <Tooltip content={label}>
      <a
        href={`https://github.com/${repo}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        className={
          iconOnly
            ? 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)]'
            : 'alona-link inline-flex max-w-full items-center gap-1 align-bottom transition-colors hover:text-[var(--color-accent)] hover:underline'
        }
      >
        {!iconOnly && <span className="truncate">{source}</span>}
        <ExternalLink size={iconOnly ? 15 : 11} className="shrink-0" aria-hidden="true" />
      </a>
    </Tooltip>
  );
}
