import type { JSX, ReactNode } from 'react';
import { HelpCircle } from 'lucide-react';
import { useUI } from '../../i18n/UI';
import { Tooltip } from '../../ui/Tooltip';
import type { SettingKey } from './sections';

/** scrollToSetting 在异步加载的设置项挂载后补定位。 */
export function scrollToSetting(node: HTMLElement | null): void {
  if (node?.id && window.location.hash === '#' + node.id) node.scrollIntoView({ block: 'start' });
}

interface RowProps {
  setting: SettingKey;
  htmlFor?: string;
  description?: ReactNode;
  hint?: string;
  children: ReactNode;
}

export function Row({ setting, htmlFor, description, hint, children }: RowProps): JSX.Element {
  const ui = useUI();
  return (
    <div id={setting} ref={scrollToSetting} className="scroll-mt-20 flex flex-col justify-between gap-3 border-t border-[var(--color-line)]/70 py-3.5 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <strong className="block text-sm font-semibold text-[var(--color-ink)]">
          {htmlFor ? <label htmlFor={htmlFor}>{ui[setting]}</label> : ui[setting]}
          {hint && (
            <Tooltip content={hint}>
              <button type="button" aria-label={ui[setting]} className="ml-1 inline-flex align-middle text-[var(--color-ink-muted)]">
                <HelpCircle size={14} aria-hidden="true" />
              </button>
            </Tooltip>
          )}
        </strong>
        {description && <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-ink-muted)]">{description}</span>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}
