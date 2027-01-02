import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react';
import * as Toast from '@radix-ui/react-toast';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { dismissSlow, isSlow, subscribeSlow } from '@/lib/slowRequests';
import { BrandMark } from './BrandMark';
import { successDurationMs, dismissToast, subscribeToasts, type ToastItem } from './toast';
import styles from './Toaster.module.css';

const icons = { success: CircleCheck, error: CircleAlert, info: Info };
const kindAccent: Record<ToastItem['kind'], string> = {
  success: 'border-l-[var(--color-success)] text-[var(--color-success)]',
  error: 'border-l-[var(--color-danger)] text-[var(--color-danger)]',
  info: 'border-l-[var(--color-accent)] text-[var(--color-accent)]',
};

const toastClassName = 'alona-glass-elevated flex items-start gap-3 rounded-[14px] border-l-[3px] p-3.5 text-sm shadow-[var(--shadow-popover)]';

/** 渲染全局 toast 队列；整个应用只挂载一次。 */
export function Toaster(): JSX.Element {
  const ui = useUI();
  const [items, setItems] = useState<readonly ToastItem[]>([]);
  useEffect(() => subscribeToasts(setItems), []);
  return (
    <Toast.Provider swipeDirection="right" label={ui.notifications}>
      {items.map(item => (
        <ToastCard key={item.id} item={item} />
      ))}
      <SlowRequestToast />
      <Toast.Viewport className={cn(styles.viewport, 'fixed right-4 z-[var(--z-toast)] flex w-[min(390px,calc(100vw-32px))] flex-col gap-2.5 outline-none')} />
    </Toast.Provider>
  );
}

/** SlowRequestToast 在按钮等待过久时说明仍在处理，等待结束后收起；手机端底部空间留给操作入口，不显示。 */
function SlowRequestToast(): JSX.Element {
  const ui = useUI();
  return (
    <Toast.Root
      type="background"
      duration={Number.POSITIVE_INFINITY}
      open={useSyncExternalStore(subscribeSlow, isSlow)}
      onOpenChange={dismissSlow}
      className={cn(styles.toast, styles.slow, toastClassName, 'border-l-[var(--color-accent)] max-md:hidden')}
    >
      <BrandMark size={20} className={cn(styles.mark, 'mt-0.5')} />
      <div className="min-w-0 flex-1 text-[var(--color-ink)]">
        <Toast.Title className="font-semibold leading-snug">
          {ui.slowRequest}
          <span className={styles.dots} aria-hidden="true" />
        </Toast.Title>
        <Toast.Description className="mt-0.5 text-xs text-[var(--color-ink-muted)]">{ui.slowRequestHint}</Toast.Description>
      </div>
      <ToastClose />
    </Toast.Root>
  );
}

function ToastClose(): JSX.Element {
  const ui = useUI();
  return (
    <Toast.Close
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)] cursor-pointer"
      aria-label={ui.close}
    >
      <X size={15} />
    </Toast.Close>
  );
}

function ToastCard({ item }: { item: ToastItem }): JSX.Element {
  const ui = useUI();
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const dismissedRef = useRef(false);
  const Icon = icons[item.kind];

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (!next && !dismissedRef.current) {
        dismissedRef.current = true;
        window.setTimeout(() => dismissToast(item.id), 240);
      }
    },
    [item.id],
  );

  // 由本组件接管自动关闭计时，避免 Radix 在切换为 Infinity 时残留已有定时器；
  // 一旦用户悬浮鼠标或展开详情，即永久取消自动消失，等待用户手动关闭。
  useEffect(() => {
    if (!open || pinned) return;
    const delay = item.kind === 'error' ? 5000 : successDurationMs;
    const timer = window.setTimeout(() => handleOpenChange(false), delay);
    return () => window.clearTimeout(timer);
  }, [open, pinned, item.kind, handleOpenChange]);

  return (
    <Toast.Root
      data-kind={item.kind}
      type={item.kind === 'error' ? 'foreground' : 'background'}
      duration={Number.POSITIVE_INFINITY}
      open={open}
      onOpenChange={handleOpenChange}
      onMouseEnter={() => setPinned(true)}
      className={cn(
        styles.toast,
        toastClassName,
        kindAccent[item.kind],
      )}
    >
      <Icon className="mt-0.5 shrink-0" size={18} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-[var(--color-ink)]">
        <Toast.Title className="font-semibold leading-snug">{item.title || ui.actionFailed}</Toast.Title>
        {item.description && (
          <Toast.Description className="mt-0.5 text-xs text-[var(--color-ink-muted)]">{item.description}</Toast.Description>
        )}
        {item.detail && (
          <>
            <button
              type="button"
              className="mt-1.5 text-xs font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
              aria-expanded={expanded}
              onClick={() => {
                const next = !expanded;
                setExpanded(next);
                if (next) setPinned(true);
              }}
            >
              {ui.actionDetails}
            </button>
            {expanded && (
              <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-[var(--color-surface-2)] p-2 font-mono text-xs whitespace-pre-wrap text-[var(--color-ink-muted)]">
                {item.detail}
              </pre>
            )}
          </>
        )}
      </div>
      <ToastClose />
    </Toast.Root>
  );
}
