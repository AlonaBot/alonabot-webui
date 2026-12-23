import { useRef, type RefObject } from 'react';

function currentOpener(): HTMLElement | null {
  const element = document.activeElement;
  // 菜单项随菜单一起移除，改为记住打开菜单的按钮。
  const trigger = element?.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const opener = trigger ? document.getElementById(trigger) : element;
  return opener instanceof HTMLElement ? opener : null;
}

/**
 * useReturnFocus 返回弹窗的 onCloseAutoFocus，关闭后把焦点还给 target，未指定时还给打开弹窗的控件。
 * Radix 只会还给 Dialog.Trigger，这里的弹窗由状态控制，没有 Trigger。
 */
export function useReturnFocus(open: boolean, target?: RefObject<HTMLElement | null>): (event: Event) => void {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  // 须在渲染时读取：提交后焦点可能已移到弹窗内的 autoFocus 输入框。
  if (open && !wasOpen.current) opener.current = currentOpener();
  wasOpen.current = open;

  return event => {
    const element = target?.current ?? opener.current;
    // 焦点已被移到别处（例如接着打开的弹窗）时不再抢回。
    if (!element?.isConnected || document.activeElement !== document.body) return;
    event.preventDefault();
    element.focus();
  };
}
