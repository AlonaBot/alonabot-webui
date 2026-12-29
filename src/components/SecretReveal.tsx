import { useEffect, useMemo, useState, type JSX } from 'react';
import { AdminAPIError } from '@/api/client';
import { isSecretSet, equalConfigValue } from '@/schema/patch';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';

export type ReadSecret = (signal: AbortSignal, path: string[]) => Promise<{ value: string }>;

interface SecretResult {
  readonly value?: string;
  readonly error?: string;
  readonly retry?: () => void;
}

export interface SavedSecrets {
  readonly scope: { readonly paths: ReadonlyMap<unknown, string[]> };
  readonly results: ReadonlyMap<unknown, SecretResult>;
  readonly retry: () => void;
}

// 只在原始快照中解析路径。编辑时掩码对象随行移动，不能再按新下标读取。
function collectPaths(value: unknown, path: string[], paths: Map<unknown, string[]>): void {
  if (isSecretSet(value)) paths.set(value, path);
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) collectPaths(child, [...path, key], paths);
  }
}

/** useSavedSecrets 将已保存的原值留在当前表单中，切换快照时立即隔离旧结果并取消读取。 */
export function useSavedSecrets(source: unknown, read?: ReadSecret, revision?: number): SavedSecrets {
  const scope = useMemo(() => {
    const paths = new Map<unknown, string[]>();
    if (read) collectPaths(source, [], paths);
    return { paths, read, revision };
  }, [source, read, revision]);
  const [state, setState] = useState(() => ({ scope, results: new Map<unknown, SecretResult>() }));
  if (scope !== state.scope) setState({ scope, results: new Map() });

  useEffect(() => {
    const load = scope.read;
    if (!load) return;
    const controller = new AbortController();
    const { signal } = controller;
    const update = (marker: unknown, result?: SecretResult): void => {
      if (signal.aborted) return;
      setState(previous => {
        if (previous.scope !== scope) return previous;
        const results = new Map(previous.results);
        if (result) results.set(marker, result);
        else results.delete(marker);
        return { scope, results };
      });
    };
    for (const [marker, path] of scope.paths) {
      const readValue = async (): Promise<void> => {
        try {
          const { value } = await load(signal, path);
          if (typeof value !== 'string') throw new Error('invalid secret response');
          update(marker, { value });
        } catch (error) {
          update(marker, {
            error: error instanceof AdminAPIError ? `HTTP ${error.status}` : '',
            retry: () => { update(marker); void readValue(); },
          });
        }
      };
      void readValue();
    }
    return () => controller.abort();
  }, [scope]);

  const retry = (): void => {
    for (const result of state.results.values()) result.retry?.();
  };
  return { scope, results: state.results, retry };
}

/** SecretReadError 提供独立重试入口，不将服务端响应正文带入页面或通知。 */
export function SecretReadError({ secrets }: { secrets: SavedSecrets }): JSX.Element | null {
  const ui = useUI();
  const failures = [...secrets.results.values()].flatMap(result => result.error === undefined ? [] : [result.error]);
  if (!failures.length) return null;
  return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-[var(--color-danger)]">
    {ui.secretReadFailed} {[...new Set(failures)].join(', ')}
    <Button size="sm" variant="ghost" onClick={secrets.retry}>{ui.retry}</Button>
  </div>;
}

/** resolveChangedSecrets 只在提交时补齐整体替换的数组和移位的密钥，未读取到的掩码交由 buildPatch 报错。 */
export function resolveChangedSecrets(original: unknown, edited: unknown, secrets: SavedSecrets): unknown {
  if (equalConfigValue(original, edited)) return edited;
  if (isSecretSet(edited)) return secrets.results.get(edited)?.value ?? edited;
  if (Array.isArray(edited)) return edited.map(entry => resolveChangedSecrets(undefined, entry, secrets));
  if (edited && typeof edited === 'object') {
    const before = original as Record<string, unknown> | undefined;
    return Object.fromEntries(Object.entries(edited).map(([key, value]) => [key, resolveChangedSecrets(before?.[key], value, secrets)]));
  }
  return edited;
}
