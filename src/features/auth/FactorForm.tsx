import { useEffect, useId, useRef, useState, type JSX } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, CheckCircle2, Copy, Download, ShieldCheck } from 'lucide-react';
import { AdminAPIError } from '../../api/client';
import { factor, type FactorReply } from '../../api/totp';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';

type Mode = 'setup' | 'disable' | 'recover' | 'confirm';

interface Props {
  readonly mode: Mode;
  readonly done: () => void;
  readonly cancel: () => void;
}

interface QR {
  AlonaBot: { renderQRCode: (node: HTMLElement, text: string) => void };
}

interface FactorFlowState {
  readonly formId: string;
  readonly step: Mode;
  readonly result: FactorReply | undefined;
  readonly code: string;
  readonly busy: boolean;
  readonly error: string;
  readonly copiedCodes: boolean;
  readonly copiedSecret: boolean;
  readonly setCode: (value: string) => void;
  readonly submit: () => Promise<void>;
  readonly copyCodes: (text: string) => Promise<void>;
  readonly copySecret: (secret: string) => Promise<void>;
}

function useFactorFlow(mode: Mode, done: () => void): FactorFlowState {
  const ui = useUI();
  const formId = useId();
  const [step, setStep] = useState<Mode>(mode);
  const [result, setResult] = useState<FactorReply>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  function change(next: Mode): void {
    setStep(next);
    setCode('');
    setError('');
    setResult(undefined);
    setCopiedCodes(false);
    setCopiedSecret(false);
  }

  async function submit(): Promise<void> {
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
      } else if (step === 'disable' && reply.enabled === false) {
        done();
      } else {
        setError(ui.totpFailed);
      }
    } catch (e) {
      const status = e instanceof AdminAPIError ? e.status : 0;
      setError(status === 429 ? ui.totpWait : status === 403 ? ui.totpInvalid : status === 409 ? ui.totpExpired : ui.totpFailed);
    } finally {
      setBusy(false);
    }
  }

  async function copyCodes(text: string): Promise<void> {
    setError('');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCodes(true);
      window.setTimeout(() => setCopiedCodes(false), 1800);
    } catch {
      setError(ui.totpCopyError);
    }
  }

  async function copySecret(secret: string): Promise<void> {
    setError('');
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      setError(ui.totpCopyError);
    }
  }

  return {
    formId,
    step,
    result,
    code,
    busy,
    error,
    copiedCodes,
    copiedSecret,
    setCode,
    submit,
    copyCodes,
    copySecret,
  };
}

function FactorBody({ flow, autoFocusInput }: { readonly flow: FactorFlowState; readonly autoFocusInput: boolean }): JSX.Element {
  const ui = useUI();
  const qrRef = useRef<HTMLDivElement>(null);
  const secret = flow.result?.secret;

  useEffect(() => {
    const node = qrRef.current;
    if (!node || !secret) return;
    node.replaceChildren();
    (window as unknown as QR).AlonaBot.renderQRCode(
      node,
      `otpauth://totp/AlonaBot:${encodeURIComponent(location.host)}?secret=${secret}&issuer=AlonaBot&algorithm=SHA1&digits=6&period=30`,
    );
  }, [secret]);

  if (flow.result?.codes) {
    const codes = flow.result.codes;
    const text = codes.join('\n');
    return (
      <div className="space-y-4 py-1 text-sm">
        <div className="flex items-start gap-2.5 rounded-xl border border-[color-mix(in_srgb,var(--color-success)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-success)_8%,transparent)] p-3.5 text-xs leading-relaxed text-[var(--color-ink)]">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--color-success)]" aria-hidden="true" />
          <p>{ui.totpSaved}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {codes.map((item) => (
            <code
              key={item}
              className="tabular-nums select-all rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-2.5 py-2 text-center font-mono text-xs tracking-wide text-[var(--color-ink)]"
            >
              {item}
            </code>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="soft"
            icon={flow.copiedCodes ? <Check size={14} /> : <Copy size={14} />}
            onClick={() => void flow.copyCodes(text)}
          >
            {flow.copiedCodes ? ui.totpCopied : ui.totpCopy}
          </Button>
          <a
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-control-line)] bg-[var(--color-surface)] px-3 text-xs font-medium text-[var(--color-ink)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]"
            download="alonabot-recovery.txt"
            href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}
          >
            <Download size={14} aria-hidden="true" />
            <span>{ui.download}</span>
          </a>
        </div>
        {flow.error && (
          <p role="alert" className="text-xs text-[var(--color-danger)]">
            {flow.error}
          </p>
        )}
      </div>
    );
  }

  const recovery = flow.step === 'recover';
  const disabling = flow.step === 'disable';
  return (
    <form
      id={flow.formId}
      className="space-y-4 py-1 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        void flow.submit();
      }}
    >
      {recovery && <p className="text-center text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.totpRecovery}</p>}
      {flow.step === 'setup' && (
        <div className="flex items-start gap-3 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 p-4">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
            <ShieldCheck size={18} aria-hidden="true" />
          </span>
          <div className="space-y-1.5 text-xs leading-relaxed">
            <p className="font-medium text-[var(--color-ink)]">{ui.totpSetup}</p>
            <p className="text-[var(--color-ink-muted)]">{ui.totpSetupHint}</p>
          </div>
        </div>
      )}
      {disabling && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[color-mix(in_srgb,var(--color-danger)_32%,transparent)] bg-[color-mix(in_srgb,var(--color-danger)_8%,transparent)] p-3.5 text-xs leading-relaxed text-[var(--color-ink)]">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[var(--color-danger)]" aria-hidden="true" />
          <p>{ui.totpDisableWarning}</p>
        </div>
      )}
      {secret && (
        <div className="space-y-3 text-center">
          <p className="text-xs text-[var(--color-ink-muted)]">{ui.totpScan}</p>
          <div
            ref={qrRef}
            className="mx-auto flex size-[188px] items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-line)] bg-white p-1 shadow-sm [&>*]:!size-[180px]"
          />
          <div className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/80 px-3 py-2 text-left">
            <code className="min-w-0 flex-1 select-all break-all font-mono text-xs tracking-wider text-[var(--color-ink)]">
              {secret}
            </code>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="shrink-0"
              icon={flow.copiedSecret ? <Check size={13} /> : <Copy size={13} />}
              onClick={() => void flow.copySecret(secret)}
            >
              {flow.copiedSecret ? ui.totpCopied : ui.totpCopySecret}
            </Button>
          </div>
        </div>
      )}
      {flow.step !== 'setup' && (
        <label className="block space-y-1.5">
          <span className="block text-xs font-medium text-[var(--color-ink-muted)]">
            {recovery ? ui.totpRecovery : ui.totpCode}
          </span>
          <input
            key={flow.step}
            autoFocus={autoFocusInput || flow.step === 'confirm' || disabling}
            placeholder={recovery ? undefined : '000000'}
            maxLength={recovery ? undefined : 6}
            className={cn(
              'block h-11 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)]/85 px-3 font-mono text-[var(--color-ink)] transition-all focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-soft)]',
              recovery
                ? 'text-sm'
                : 'text-center text-lg tracking-[0.5em] indent-[0.5em] placeholder:text-[var(--color-ink-muted)]/45',
            )}
            required
            autoComplete="one-time-code"
            inputMode={recovery ? 'text' : 'numeric'}
            pattern={recovery ? undefined : '[0-9]{6}'}
            value={flow.code}
            onChange={(e) => flow.setCode(e.target.value)}
          />
        </label>
      )}
      {flow.error && (
        <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">
          {flow.error}
        </p>
      )}
    </form>
  );
}

function FactorDialog({
  mode,
  title,
  onClose,
}: {
  readonly mode: 'setup' | 'disable';
  readonly title: string;
  readonly onClose: () => void;
}): JSX.Element {
  const ui = useUI();
  const flow = useFactorFlow(mode, onClose);
  const submitLabel = flow.step === 'setup' ? ui.totpEnable : flow.step === 'disable' ? ui.totpDisable : ui.confirm;
  const footer = flow.result?.codes ? (
    <Button variant="primary" onClick={onClose}>
      {ui.confirm}
    </Button>
  ) : (
    <>
      <Button type="button" disabled={flow.busy} onClick={onClose}>
        {ui.cancel}
      </Button>
      <Button
        type="submit"
        form={flow.formId}
        className="min-w-24"
        variant={flow.step === 'disable' ? 'danger' : 'primary'}
        loading={flow.busy}
      >
        {submitLabel}
      </Button>
    </>
  );

  return (
    <Dialog open size="sm" anchorTop title={title} dismissible={!flow.busy} onOpenChange={onClose} footer={footer}>
      <FactorBody flow={flow} autoFocusInput={false} />
    </Dialog>
  );
}

/** FactorSettings 在系统设置安全区提供双重验证开关与设置对话框入口。 */
export function FactorSettings(): JSX.Element {
  const ui = useUI();
  const [open, setOpen] = useState(false);
  const status = useQuery({ queryKey: ['totp'], queryFn: () => factor('status'), retry: false });
  const close = (): void => {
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
      {open && <FactorDialog mode={status.data?.enabled ? 'disable' : 'setup'} title={title} onClose={close} />}
    </>
  );
}

/** FactorForm 渲染内嵌式双重验证与恢复码换绑表单（供登录页恢复流程复用）。 */
export function FactorForm({ mode, done, cancel }: Props): JSX.Element {
  const ui = useUI();
  const flow = useFactorFlow(mode, done);
  const submitLabel = flow.step === 'setup' ? ui.totpEnable : flow.step === 'disable' ? ui.totpDisable : ui.confirm;
  return (
    <div className="space-y-4">
      <FactorBody flow={flow} autoFocusInput={mode === 'recover'} />
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {flow.result?.codes ? (
          <Button variant="primary" onClick={done}>
            {ui.confirm}
          </Button>
        ) : (
          <>
            <Button type="button" disabled={flow.busy} onClick={cancel}>
              {ui.cancel}
            </Button>
            <Button
              type="submit"
              form={flow.formId}
              className="min-w-24"
              variant={flow.step === 'disable' ? 'danger' : 'primary'}
              loading={flow.busy}
            >
              {submitLabel}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
