import { createContext, useCallback, useContext, useLayoutEffect, useReducer, useRef, useState, type JSX, type ReactNode } from 'react';
import { cn } from '../lib/cn';

const PlaceholderContext = createContext<((delta: 1 | -1) => void) | null>(null);

/** useLoadingPlaceholder 向所在的 ContentSwap 登记一个加载占位，卸载时撤销。 */
export function useLoadingPlaceholder(): void {
  const report = useContext(PlaceholderContext);
  useLayoutEffect(() => {
    report?.(1);
    return () => report?.(-1);
  }, [report]);
}

interface Content {
  readonly id: string;
  readonly node: ReactNode;
}

/**
 * ContentSwap 切换整块内容时避免高度反复变化：新内容先在不可见处加载，其中的占位全部消失后一次换上。
 * 等待期间保留旧内容并禁止操作；首次显示没有旧内容，改用 placeholder。
 */
export function ContentSwap({ id, placeholder, children }: { id: string; placeholder: ReactNode; children: ReactNode }): JSX.Element {
  const [settled, setSettled] = useState<string | null>(null);
  const shown = useRef<Content | null>(null);
  const waiting = settled !== id;
  useLayoutEffect(() => {
    if (!waiting) shown.current = { id, node: children };
  });

  const current: Content = { id, node: children };
  const previous = waiting ? shown.current : null;
  return (
    <div className="relative" aria-busy={waiting}>
      {waiting && !previous && placeholder}
      {(previous ? [previous, current] : [current]).map(content => (
        <Stage key={content.id} role={!waiting ? 'shown' : content === previous ? 'leaving' : 'loading'} onSettled={() => setSettled(content.id)}>
          {content.node}
        </Stage>
      ))}
    </div>
  );
}

function Stage({ role, onSettled, children }: { role: 'shown' | 'leaving' | 'loading'; onSettled: () => void; children: ReactNode }): JSX.Element {
  const placeholders = useRef(0);
  const [, check] = useReducer((count: number) => count + 1, 0);
  const report = useCallback((delta: 1 | -1) => {
    placeholders.current += delta;
    check();
  }, []);
  // 子组件先于这里登记；同一次提交里的占位交接不会误判为加载完成。
  useLayoutEffect(() => {
    if (role === 'loading' && placeholders.current === 0) onSettled();
  });
  return (
    <div
      inert={role !== 'shown'}
      className={cn(
        'space-y-5',
        // 保留真实宽度供内部测量，高度为零避免撑大页面。
        role === 'loading' && 'invisible absolute inset-x-0 top-0 h-0 overflow-hidden',
        // 等待较久时才变淡，快速切换看不到变化。
        role === 'leaving' && 'opacity-50 transition-opacity delay-300 duration-200',
      )}
    >
      <PlaceholderContext.Provider value={report}>{children}</PlaceholderContext.Provider>
    </div>
  );
}
