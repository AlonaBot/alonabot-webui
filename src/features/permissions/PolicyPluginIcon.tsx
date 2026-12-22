import type { JSX } from 'react';
import { Package as PackageIcon } from 'lucide-react';
import { packageIconURL } from '../../api/packages';

export function PolicyPluginIcon({ id }: { id: string }): JSX.Element {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)]">
      <img
        src={packageIconURL(id)}
        alt=""
        className="h-full w-full object-cover"
        onError={e => {
          e.currentTarget.style.display = 'none';
          const fallback = e.currentTarget.nextElementSibling;
          if (fallback instanceof HTMLElement) fallback.style.display = 'flex';
        }}
      />
      <span className="hidden items-center justify-center text-[var(--color-ink-muted)]">
        <PackageIcon size={14} />
      </span>
    </span>
  );
}
