import React, { useEffect, useState, type JSX } from 'react';

/** 有未保存修改的界面登记离开守卫；pending 为真时由 ask 询问用户，确认后调用 proceed。 */
export interface LeaveGuard {
  readonly pending: () => boolean;
  readonly ask: (proceed: () => void) => void;
}

const leaveGuards = new Set<LeaveGuard>();

/** addLeaveGuard 登记离开守卫，返回注销函数。 */
export function addLeaveGuard(guard: LeaveGuard): () => void {
  leaveGuards.add(guard);
  return () => { leaveGuards.delete(guard); };
}

function pendingGuard(): LeaveGuard | undefined {
  return [...leaveGuards].find(guard => guard.pending());
}

/** leave 在没有未保存修改时立即执行 action，否则逐个询问守卫，全部同意后再执行。 */
export function leave(action: () => void): void {
  const guard = pendingGuard();
  if (guard) guard.ask(() => leave(action));
  else action();
}

// 浏览器前进后退在地址变化后才通知页面；history.state 里的序号给出方向与步数，拦截时据此退回原处。
let historyPosition = 0;

if (typeof window !== 'undefined') {
  const readPosition = (): number => (window.history.state as { position?: number } | null)?.position ?? 0;
  historyPosition = readPosition();
  // 本监听器随模块加载注册，先于各组件的 popstate 监听器执行。
  window.addEventListener('popstate', event => {
    const next = readPosition();
    const steps = next - historyPosition;
    const guard = steps === 0 ? undefined : pendingGuard();
    if (guard) {
      event.stopImmediatePropagation();
      window.history.go(-steps);
      guard.ask(() => window.history.go(steps));
      return;
    }
    historyPosition = next;
  });
  window.addEventListener('beforeunload', event => {
    if (pendingGuard()) event.preventDefault();
  });
}

/**
 * 监听浏览器当前路径的 Hook。
 * 依靠 popstate 与内部导航事件同步，无需额外路由库。
 */
export function usePath(): string {
  const [path, setPath] = useState<string>(() => {
    if (typeof window === 'undefined') {
      return '/';
    }
    return window.location.pathname || '/';
  });

  useEffect(() => {
    const handlePopState = () => {
      setPath(window.location.pathname || '/');
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  return path;
}

/** 读取当前地址的查询参数，地址变化（含仅查询串变化）时更新。 */
export function useQueryParam(name: string): string | null {
  const read = () => typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name);
  const [value, setValue] = useState<string | null>(read);
  useEffect(() => {
    const sync = () => setValue(read());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [name]);
  return value;
}

/** loginDestination 只恢复当前历史条目中的站内绝对路径。 */
export function loginDestination(path: unknown): string {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\\\t\r\n]/.test(path)) {
    return '/overview';
  }
  return path;
}

/**
 * 客户端页面导航，基于 HTML5 History API 实现。
 * 进入新页面时回到顶部；只改查询串（同一页面内切换标签）时保持滚动位置。
 * 有未保存修改时先询问用户；replace 用于登录、卸载等程序跳转，不询问。
 */
export function navigate(path: string, options?: { replace?: boolean; returnTo?: string }): void {
  if (typeof window === 'undefined') {
    return;
  }
  const target = new URL(path, window.location.href);
  const go = (): void => {
    const samePage = target.pathname === window.location.pathname;
    if (options?.replace) {
      window.history.replaceState({ position: historyPosition, returnTo: options.returnTo }, '', path);
    } else {
      window.history.pushState({ position: ++historyPosition }, '', path);
      if (!samePage) window.scrollTo(0, 0);
    }
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  if (options?.replace || target.href === window.location.href) go();
  else leave(go);
}

export interface LinkProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'> {
  readonly to: string;
  readonly 'data-disabled'?: boolean;
  readonly onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  readonly children: React.ReactNode;
}

/**
 * SPA 页面跳转链接组件，拦截常规左键点击使用 pushState 导航。
 * 支持 forwardRef 与透传事件属性，以便 Radix Tooltip 等 asChild 触发器挂接。
 * 因文件为 router.ts（而非 .tsx），使用 React.createElement 创建 DOM 元素。
 */
export const Link = React.forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { to, onClick, 'data-disabled': disabled, children, ...rest },
  ref,
): JSX.Element {
  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };

  return React.createElement(
    'a',
    {
      ...rest,
      ref,
      href: to,
      'aria-disabled': disabled ? true : rest['aria-disabled'],
      'data-disabled': disabled || undefined,
      onClick: handleClick,
    },
    children,
  );
});
