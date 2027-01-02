import { useState, type FormEvent, type JSX } from 'react';
import { Check, Copy } from 'lucide-react';
import { configureBootstrap, confirmBootstrap } from '@/api/auth';
import { SecretInput } from '@/components/SecretInput';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { CodeText } from '@/ui/CodeText';
import { Dialog } from '@/ui/Dialog';
import { toast } from '@/ui/toast';

/** InitialConfigDialog 负责首次配置管理令牌，支持保留初始令牌或立即更换为新令牌。 */
export function InitialConfigDialog({
  claimedToken,
  onComplete,
}: {
  claimedToken: string | null;
  onComplete: () => void;
}): JSX.Element {
  const ui = useUI();
  const [mode, setMode] = useState<'choice' | 'custom'>('choice');
  const [token, setToken] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const copy = async (): Promise<void> => {
    if (!claimedToken) return;
    try {
      await navigator.clipboard.writeText(claimedToken);
      setCopied(true);
    } catch (copyError: unknown) {
      toast.error(copyError, ui.copyFailed);
    }
  };

  const complete = async (value: string): Promise<void> => {
    setPending(true);
    setError(null);
    try {
      if (value) await configureBootstrap(value, confirmation.trim());
      else await confirmBootstrap();
      onComplete();
    } catch (submitError: unknown) {
      toast.error(submitError);
      setPending(false);
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const next = token.trim();
    if (!next) {
      setError(ui.tokenRequired);
      return;
    }
    if (next !== confirmation.trim()) {
      setError(ui.tokenConfirmationMismatch);
      return;
    }
    void complete(next);
  };

  return (
    <Dialog
      open
      onOpenChange={() => undefined}
      dismissible={false}
      title={ui.initialConfigTitle}
      description={ui.initialConfigDescription}
      footer={
        mode === 'choice' ? (
          <>
            <Button
              key="choice-keep"
              type="button"
              variant="secondary"
              disabled={pending || Boolean(claimedToken && !saved)}
              loading={pending}
              onClick={() => complete('')}
            >
              {ui.initialConfigKeep}
            </Button>
            <Button
              key="choice-change"
              type="button"
              variant="primary"
              disabled={pending}
              onClick={() => {
                setError(null);
                setMode('custom');
              }}
            >
              {ui.initialConfigChange}
            </Button>
          </>
        ) : (
          <>
            <Button
              key="custom-cancel"
              type="button"
              disabled={pending}
              onClick={() => {
                setError(null);
                setMode('choice');
              }}
            >
              {ui.cancel}
            </Button>
            <Button
              key="custom-save"
              type="submit"
              form="initial-config"
              variant="primary"
              loading={pending}
            >
              {ui.initialConfigSave}
            </Button>
          </>
        )
      }
    >
      {mode === 'choice' ? (
        claimedToken ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-[var(--color-ink-muted)]">
              <CodeText text={ui.bootstrapHelp} />
            </p>
            <div className="alona-code-block flex items-center gap-2 p-3">
              <code className="alona-code-block-code min-w-0 flex-1 break-all font-semibold select-all">
                {claimedToken}
              </code>
              <Button
                variant={copied ? 'soft' : 'secondary'}
                iconOnly
                aria-label={ui.copyToken}
                onClick={() => void copy()}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </Button>
            </div>
            <Checkbox
              checked={saved}
              onCheckedChange={setSaved}
              label={ui.tokenSavedConfirm}
            />
          </div>
        ) : (
          <p className="text-sm text-[var(--color-ink-muted)]">
            {ui.initialConfigChoiceHelp}
          </p>
        )
      ) : (
        <form id="initial-config" className="space-y-3" onSubmit={submit}>
          <p className="text-xs text-[var(--color-ink-muted)]">
            {ui.initialConfigChoiceHelp}
          </p>
          <SecretInput label={ui.newToken} placeholder={ui.newToken} autoComplete="new-password" value={token} onChange={setToken} />
          <SecretInput label={ui.confirmToken} placeholder={ui.confirmToken} autoComplete="new-password" value={confirmation} onChange={setConfirmation} />
          {error && (
            <p className="text-sm text-[var(--color-danger)]" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}
