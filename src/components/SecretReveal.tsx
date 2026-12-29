import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { AdminAPIError } from '@/api/client';
import { isSecretSet, equalConfigValue } from '@/schema/patch';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';

export type ReadSecret = (signal: AbortSignal, path: string[]) => Promise<{ value: string }>;

interface SecretResult {
  readonly value?: string;
  readonly error?: string;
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
export function useSavedSecrets(
  source: unknown,
  read?: ReadSecret,
  revision?: number,
  verify?: (signal: AbortSignal) => Promise<void>,
): SavedSecrets {
  const scope = useMemo(() => {
    const paths = new Map<unknown, string[]>();
    if (read) collectPaths(source, [], paths);
    return { paths, read, revision, verify };
  }, [source, read, revision, verify]);
  const retryBatch = useRef<(paths: Map<unknown, string[]>) => void>(null);
  const [state, setState] = useState(() => ({ scope, results: new Map<unknown, SecretResult>() }));
  if (scope !== state.scope) setState({ scope, results: new Map() });

  useEffect(() => {
    const load = scope.read;
    if (!load || !scope.paths.size) return;
    const controller = new AbortController();
    const { signal } = controller;
    const update = (batch: Map<unknown, SecretResult>): void => {
      if (signal.aborted) return;
      setState(previous => {
        if (previous.scope !== scope) return previous;
        const results = new Map(previous.results);
        for (const [marker, result] of batch) results.set(marker, result);
        return { scope, results };
      });
    };
    const failure = (error: unknown): SecretResult => ({ error: error instanceof AdminAPIError ? `HTTP ${error.status}` : '' });
    const loadBatch = async (paths: Map<unknown, string[]>): Promise<void> => {
      const batch = new Map<unknown, SecretResult>();
      await Promise.all([...paths].map(async ([marker, path]) => {
        let result: SecretResult;
        try {
          const { value } = await load(signal, path);
          if (typeof value !== 'string') throw new Error('invalid secret response');
          result = { value };
        } catch (error) {
          result = failure(error);
        }
        if (scope.verify) batch.set(marker, result);
        else update(new Map([[marker, result]]));
      }));
      // 按下标读取的提供商凭据须先核对所属快照，再一起交给表单。
      if (scope.verify && !signal.aborted && batch.size) {
        try {
          await scope.verify(signal);
        } catch (error) {
          for (const marker of batch.keys()) batch.set(marker, failure(error));
        }
        update(batch);
      }
    };
    retryBatch.current = loadBatch;
    void loadBatch(scope.paths);
    return () => {
      retryBatch.current = null;
      controller.abort();
    };
  }, [scope]);

  const retry = (): void => {
    const paths = new Map([...scope.paths].filter(([marker]) => state.results.get(marker)?.error !== undefined));
    setState(previous => ({ scope, results: new Map([...previous.results].filter(([marker]) => !paths.has(marker))) }));
    retryBatch.current?.(paths);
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
