import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminAPIError } from '../api/client';
import { getSecretReveal, secretRevealKey } from '../api/core';
import { useUI } from '../i18n/UI';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';

/** ReauthDialog 再次收取管理令牌；onConfirm 失败时保持打开并显示原因。 */
export function ReauthDialog({ title, description, onConfirm, onClose }: {
  readonly title: string;
  readonly description: string;
  readonly onConfirm: (token: string) => Promise<void>;
  readonly onClose: () => void;
}): JSX.Element {
  const ui = useUI();
  const formID = useId();
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await onConfirm(token);
    } catch (caught) {
      if (caught instanceof AdminAPIError && caught.status === 403) setError(ui.tokenInvalid);
      else setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={open => { if (!open) onClose(); }}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>{ui.cancel}</Button>
          <Button type="submit" form={formID} variant="primary" loading={pending} disabled={!token}>{ui.confirm}</Button>
        </>
      }
    >
      <form id={formID} className="flex flex-col gap-3" onSubmit={event => void submit(event)}>
        {error && <p className="alona-form-error mb-0" role="alert">{error}</p>}
        <Input
          autoFocus
          type="password"
          aria-label={ui.tokenPlaceholder}
          placeholder={ui.tokenPlaceholder}
          autoComplete="off"
          value={token}
          onChange={event => setToken(event.target.value)}
        />
      </form>
    </Dialog>
  );
}

export interface SecretReveal {
  readonly reveal: (path: string[]) => Promise<string>;
  readonly revealMany: (paths: string[][]) => Promise<string[]>;
  /** 需要令牌时显示的对话框，由调用方放在表单之外渲染。 */
  readonly dialog: JSX.Element | null;
}

/**
 * useSecretReveal 读取已保存的密钥：系统设置开启直接查看时立即读取，否则先收取一次管理令牌。
 * scope 标识密钥的归属，变化或卸载时取消未完成的读取，以 AbortError 结束。
 */
export function useSecretReveal(scope: string, read: (path: string[], token?: string) => Promise<{ value: string }>): SecretReveal {
  const ui = useUI();
  const client = useQueryClient();
  const setting = useQuery({ queryKey: secretRevealKey, queryFn: getSecretReveal, retry: false });
  const [asking, setAsking] = useState(false);
  const pending = useRef<{ paths: string[][]; resolve: (values: string[]) => void; reject: (error: Error) => void } | null>(null);

  const cancel = (): void => {
    pending.current?.reject(new DOMException('cancelled', 'AbortError'));
    pending.current = null;
    setAsking(false);
  };
  // 只在归属变化或卸载时取消，不随每次渲染重跑。
  useEffect(() => cancel, [scope]);

  const readAll = async (paths: string[][], token?: string): Promise<string[]> => {
    const values: string[] = [];
    for (const path of paths) values.push((await read(path, token)).value);
    return values;
  };

  const revealMany = async (paths: string[][]): Promise<string[]> => {
    if (setting.data?.direct) {
      try {
        return await readAll(paths);
      } catch (error) {
        // 开关可能刚在别处关闭，此时改为收取令牌。
        if (!(error instanceof AdminAPIError) || error.status !== 403) throw error;
        void client.invalidateQueries({ queryKey: secretRevealKey });
      }
    }
    return new Promise((resolve, reject) => {
      pending.current = { paths, resolve, reject };
      setAsking(true);
    });
  };

  const confirm = async (token: string): Promise<void> => {
    const request = pending.current;
    if (!request) return;
    const values = await readAll(request.paths, token);
    if (pending.current !== request) return;
    pending.current = null;
    setAsking(false);
    request.resolve(values);
  };

  return {
    reveal: async path => (await revealMany([path]))[0],
    revealMany,
    dialog: asking ? <ReauthDialog title={ui.reauthTitle} description={ui.reauthPrompt} onConfirm={confirm} onClose={cancel} /> : null,
  };
}
