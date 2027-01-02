/** 按钮等待期间，请求超过这个时长仍未返回时提示响应较慢。 */
const SLOW_MS = 3000;
/** 等待全部结束后再安静这么久才收起，连续的请求不会让提示反复进出。 */
const QUIET_MS = 1000;

let requests = 0;
let buttons = 0;
let visible = false;
let dismissed = false;
let quietTimer: number | undefined;
const listeners = new Set<() => void>();

function setVisible(next: boolean): void {
  if (visible === next) return;
  visible = next;
  for (const listener of listeners) listener();
}

function settle(): void {
  window.clearTimeout(quietTimer);
  if (requests > 0 && buttons > 0) return;
  quietTimer = window.setTimeout(() => {
    dismissed = false;
    setVisible(false);
  }, QUIET_MS);
}

/** trackRequest 登记一个进行中的请求，返回的函数在请求结束时调用。 */
export function trackRequest(): () => void {
  requests++;
  settle();
  const slowTimer = window.setTimeout(() => {
    if (buttons > 0 && !dismissed) setVisible(true);
  }, SLOW_MS);
  return () => {
    window.clearTimeout(slowTimer);
    requests--;
    settle();
  };
}

/** trackBusyButton 登记一个正在等待结果的按钮，返回的函数在等待结束时调用；没有按钮等待时，后台刷新再慢也不提示。 */
export function trackBusyButton(): () => void {
  buttons++;
  settle();
  return () => {
    buttons--;
    settle();
  };
}

/** isSlow 返回当前是否应显示响应较慢的提示。 */
export function isSlow(): boolean {
  return visible;
}

/** dismissSlow 收起提示，本批请求全部结束前不再出现。 */
export function dismissSlow(): void {
  dismissed = true;
  setVisible(false);
}

/** subscribeSlow 订阅提示的出现与收起，返回取消订阅函数。 */
export function subscribeSlow(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
