import { useState, type JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AdminAPIError } from '../../api/client';
import { factor, type FactorReply } from '../../api/totp';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';

type Mode = 'setup' | 'disable' | 'recover' | 'confirm';
interface Props {
  mode: Mode;
  done: () => void;
  cancel: () => void;
}
interface QR {
  AlonaBot: { renderQRCode: (node: HTMLElement, text: string) => void };
}

export function FactorSettings(): JSX.Element {
  const ui = useUI();
  const [open, setOpen] = useState(false);
  const status = useQuery({ queryKey: ['totp'], queryFn: () => factor('status'), retry: false });
  const close = () => {
    setOpen(false);
    void status.refetch();
  };
  if (status.isError) return <Button onClick={close}>{ui.refresh}</Button>;
  const title = status.data?.enabled ? ui.totpDisable : ui.totpEnable;
  return (
    <>
      <Button size="sm" loading={status.isPending} onClick={() => setOpen(true)}>
        {title}
      </Button>
      {open && (
        <Dialog open size="sm" anchorTop title={title} onOpenChange={close}>
          <FactorForm mode={status.data?.enabled ? 'disable' : 'setup'} done={close} cancel={close} />
        </Dialog>
      )}
    </>
  );
}

export function FactorForm({ mode, done, cancel }: Props): JSX.Element {
  const ui = useUI();
  const [step, setStep] = useState(mode);
  const [result, setResult] = useState<FactorReply>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  function change(next: Mode) {
    setStep(next);
    setCode('');
    setError('');
    setResult(undefined);
  }
  async function submit() {
    setBusy(true);
    setError('');
    try {
      const reply = await factor(step, code.trim(), result?.ticket);
      if (reply.secret && reply.ticket) {
        change('confirm');
        setResult(reply);
      } else if (reply.codes) {
        setResult(reply);
        setCode('');
      } else if ((step === 'disable' && reply.enabled === false)) done();
      else setError(ui.totpFailed);
    } catch (e) {
      const status = e instanceof AdminAPIError ? e.status : 0;
      setError(status === 429 ? ui.totpWait : status === 403 ? ui.totpInvalid : status === 409 ? ui.totpExpired : ui.totpFailed);
    } finally {
      setBusy(false);
    }
  }
  if (result?.codes) {
    const text = result.codes.join('\n');
    return (
      <div className="space-y-4 text-sm">
        <p>{ui.totpSaved}</p>
        <pre className="select-all overflow-auto rounded-lg bg-[var(--color-surface-2)] p-3">{text}</pre>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopied(true);
              } catch {
                setError(ui.totpCopyError);
              }
            }}
          >
            {copied ? ui.totpCopied : ui.totpCopy}
          </Button>
          <a
            className="underline"
            download="alonabot-recovery.txt"
            href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}
          >
            {ui.download}
          </a>
          <Button variant="primary" onClick={done}>
            {ui.confirm}
          </Button>
        </div>
        <p role="status">{error}</p>
      </div>
    );
  }
  const recovery = step === 'recover';
  const secret = result?.secret;
  return (
    <form
      className={mode === 'recover' ? 'flex flex-col gap-4 text-sm' : 'space-y-5 pb-4 text-sm'}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {recovery && <p className="text-center text-sm text-[var(--color-ink-muted)]">{ui.totpRecovery}</p>}
      {step === 'setup' && <p>{ui.totpSetup}</p>}
      {secret && (
        <>
          <div className="space-y-3 text-center">
            <p className="text-[var(--color-ink-muted)]">{ui.totpScan}</p>
            <div
              className="mx-auto flex size-[188px] items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-line)] bg-white shadow-sm [&>*]:!size-[180px]"
              ref={(node) => {
                if (node)
                  (window as unknown as QR).AlonaBot.renderQRCode(
                    node,
                    `otpauth://totp/AlonaBot:${encodeURIComponent(location.host)}?secret=${secret}&issuer=AlonaBot&algorithm=SHA1&digits=6&period=30`,
                  );
              }}
            />
            <code className="block select-all break-all font-mono text-sm tracking-wide text-[var(--color-ink)]">{secret}</code>
          </div>
        </>
      )}
      {step !== 'setup' && (
        <label className="block">
          <span className="sr-only">{recovery ? ui.totpRecovery : ui.totpCode}</span>
          <input
            key={step}
            autoFocus={mode === 'recover'}
            placeholder={recovery ? undefined : '000000'}
            maxLength={recovery ? undefined : 6}
            className={`block h-12 w-full rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-3 font-mono focus:border-[var(--color-accent)] focus:outline-none focus:ring-4 focus:ring-[var(--color-accent-soft)] ${recovery ? '' : 'text-center text-xl tracking-[0.55em] indent-[0.55em] placeholder:text-[var(--color-ink-muted)]/45'}`}
            required
            autoComplete="one-time-code"
            inputMode={recovery ? 'text' : 'numeric'}
            pattern={recovery ? undefined : '[0-9]{6}'}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-[var(--color-danger)]">
          {error}
        </p>
      )}
        <div className="flex flex-row-reverse flex-wrap items-center gap-2">
          <Button type="submit" className="min-w-24" variant="primary" loading={busy}>
            {step === 'setup' ? ui.totpEnable : step === 'disable' ? ui.totpDisable : ui.confirm}
          </Button>
          <Button type="button" disabled={busy} onClick={cancel}>{ui.cancel}</Button>
        </div>
    </form>
  );
}
