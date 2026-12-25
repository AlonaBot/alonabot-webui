import { use, type ComponentType, type JSX } from 'react';

export const componentLoadErrors = new WeakSet<Error>();

/** loadComponent 让预取与渲染复用同一次导入，已就绪的组件同步返回，避免闪过 Suspense 占位。 */
export function loadComponent<Props extends object>(importComponent: () => Promise<ComponentType<Props>>) {
  let ready: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;
  function load(): Promise<ComponentType<Props>> {
    if (!pending) {
      pending = importComponent();
      pending.then(component => { ready = component; }, error => componentLoadErrors.add(error));
    }
    return pending;
  }
  function Loaded(props: Props): JSX.Element {
    const Component = ready ?? use(load());
    return <Component {...props} />;
  }
  return Object.assign(Loaded, { load });
}
