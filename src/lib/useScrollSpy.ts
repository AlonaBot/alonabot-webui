import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

interface ScrollSpyOptions {
  /** 需要追踪的稳定区块/字段标识列表（按页面从上到下的顺序）。 */
  readonly ids: readonly string[];
  /** 包含目标节点的容器引用；会自动定位该容器或其最近的纵向滚动祖先。 */
  readonly containerRef: RefObject<HTMLElement | null>;
  /** 根据标识解析对应 DOM 元素；默认按 `document.getElementById(id)` 查找。 */
  readonly resolveElement?: (id: string, container: HTMLElement | null) => HTMLElement | null;
  /** 判定区块已进入当前阅读位置时距离滚动容器顶部的偏移像素。 */
  readonly offsetTop?: number;
  /** 点击跳转时目标元素与滚动容器顶部的留白像素。 */
  readonly scrollOffset?: number;
  /** 为 false 时暂不挂载滚动监听（例如占位骨架尚未切换为真实内容时）。 */
  readonly enabled?: boolean;
  /** 初始高亮标识（例如带 hash 进入页面时的目标区块）。 */
  readonly initialActiveId?: string | null;
}

interface ScrollSpyResult {
  readonly activeId: string | null;
  readonly setActiveId: (id: string | null) => void;
  readonly jumpTo: (id: string, options?: { behavior?: ScrollBehavior }) => void;
}

function isScrollableElement(element: HTMLElement): boolean {
  const overflowY = window.getComputedStyle(element).overflowY;
  return (
    (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
    element.scrollHeight > element.clientHeight + 1
  );
}

/** 优先命中自身可滚动容器，否则向上找到最近的可滚动祖先（如 AppShell 内容区），最终兜底 window。 */
function findScrollParent(start: HTMLElement | null): HTMLElement | Window {
  let current: HTMLElement | null = start;
  while (current && current !== document.body && current !== document.documentElement) {
    if (isScrollableElement(current)) return current;
    current = current.parentElement;
  }
  return window;
}

/** 即使容器当前未溢出，也找到声明了纵向滚动的最近祖先，以便挂载手动滚动解锁事件。 */
function findScrollHost(start: HTMLElement | null): HTMLElement | Window {
  let current: HTMLElement | null = start;
  while (current && current !== document.body && current !== document.documentElement) {
    const overflowY = window.getComputedStyle(current).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return current;
    }
    current = current.parentElement;
  }
  return window;
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/**
 * useScrollSpy 为带侧栏目录的配置页提供滚动位置追踪与点击选中锁定：
 * - 滚动时实时高亮当前所在区块（滚到底部自动落到末项）；
 * - 点击导航项后立即高亮并锁定，直到用户主动滚动页面（滚轮/触摸/拖动滚动条/按键）才恢复自动跟随。
 */
export function useScrollSpy({
  ids,
  containerRef,
  resolveElement,
  offsetTop = 88,
  scrollOffset = 16,
  enabled = true,
  initialActiveId = null,
}: ScrollSpyOptions): ScrollSpyResult {
  const [activeId, setActiveIdState] = useState<string | null>(() => initialActiveId ?? ids[0] ?? null);
  const lockedIdRef = useRef<string | null>(initialActiveId);
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const resolveRef = useRef(resolveElement);
  resolveRef.current = resolveElement;

  const getElement = useCallback(
    (id: string): HTMLElement | null => {
      const container = containerRef.current;
      if (resolveRef.current) return resolveRef.current(id, container);
      return document.getElementById(id);
    },
    [containerRef],
  );

  const computeActive = useCallback((): string | null => {
    const currentIds = idsRef.current;
    if (currentIds.length === 0) return null;
    const scroller = findScrollParent(containerRef.current);
    const isWin = scroller === window;
    const containerTop = isWin ? 0 : (scroller as HTMLElement).getBoundingClientRect().top;
    const scrollTop = isWin ? window.scrollY : (scroller as HTMLElement).scrollTop;
    const clientHeight = isWin ? window.innerHeight : (scroller as HTMLElement).clientHeight;
    const scrollHeight = isWin ? document.documentElement.scrollHeight : (scroller as HTMLElement).scrollHeight;

    const present: Array<{ id: string; top: number }> = [];
    for (const id of currentIds) {
      const el = getElement(id);
      if (!el) continue;
      present.push({ id, top: el.getBoundingClientRect().top - containerTop });
    }
    if (present.length === 0) return currentIds[0] ?? null;

    if (scrollHeight > clientHeight + 4 && scrollTop + clientHeight >= scrollHeight - 6) {
      return present[present.length - 1].id;
    }

    let chosen = present[0].id;
    for (const item of present) {
      if (item.top <= offsetTop) chosen = item.id;
      else break;
    }
    return chosen;
  }, [containerRef, getElement, offsetTop]);

  const setActiveId = useCallback((id: string | null): void => {
    lockedIdRef.current = id;
    setActiveIdState(id);
  }, []);

  const jumpTo = useCallback(
    (id: string, options?: { behavior?: ScrollBehavior }): void => {
      const target = getElement(id);
      lockedIdRef.current = id;
      setActiveIdState(id);
      if (!target) return;

      const behavior = options?.behavior ?? 'smooth';
      const scroller = findScrollParent(containerRef.current);
      if (scroller === window) {
        target.scrollIntoView({ behavior, block: 'start' });
        return;
      }
      const host = scroller as HTMLElement;
      const top = target.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop - scrollOffset;
      host.scrollTo({ top: Math.max(0, top), behavior });
    },
    [containerRef, getElement, scrollOffset],
  );

  // 当可用项列表变化时，若当前高亮项已不在列表中则回退到计算结果。
  const idsSignature = ids.join('\u0000');
  useEffect(() => {
    if (!enabled) return;
    if (lockedIdRef.current && idsRef.current.includes(lockedIdRef.current)) {
      setActiveIdState(lockedIdRef.current);
      return;
    }
    lockedIdRef.current = null;
    const next = computeActive();
    if (next !== null) setActiveIdState(next);
  }, [enabled, idsSignature, computeActive]);

  useEffect(() => {
    if (!enabled) return;
    const container = containerRef.current;
    const scroller = findScrollHost(container);
    let rafId: number | null = null;

    const sync = (): void => {
      rafId = null;
      if (lockedIdRef.current !== null) return;
      const next = computeActive();
      if (next !== null) {
        setActiveIdState(previous => (previous === next ? previous : next));
      }
    };

    const scheduleSync = (): void => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(sync);
    };

    const unlockByUser = (): void => {
      if (lockedIdRef.current !== null) {
        lockedIdRef.current = null;
        scheduleSync();
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (SCROLL_KEYS.has(event.key)) unlockByUser();
    };

    const onPointerDown = (event: Event): void => {
      // 点击侧栏导航按钮本身时不提前解除锁定。
      if (event.target instanceof Element && event.target.closest('[data-scrollspy-nav]')) return;
      unlockByUser();
    };

    const target: EventTarget = scroller;
    target.addEventListener('scroll', scheduleSync, { passive: true });
    target.addEventListener('wheel', unlockByUser, { passive: true });
    target.addEventListener('touchstart', unlockByUser, { passive: true });
    target.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });
    window.addEventListener('resize', scheduleSync, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && container) {
      resizeObserver = new ResizeObserver(scheduleSync);
      resizeObserver.observe(container);
    }

    if (lockedIdRef.current === null) {
      scheduleSync();
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      target.removeEventListener('scroll', scheduleSync);
      target.removeEventListener('wheel', unlockByUser);
      target.removeEventListener('touchstart', unlockByUser);
      target.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', scheduleSync);
      resizeObserver?.disconnect();
    };
  }, [enabled, containerRef, computeActive, idsSignature]);

  return { activeId, setActiveId, jumpTo };
}
