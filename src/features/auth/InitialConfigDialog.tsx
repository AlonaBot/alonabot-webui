import { SecretInput } from "@/components/SecretInput";
import { useState, type FormEvent, type JSX } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { configureBootstrap, confirmBootstrap } from "../../api/auth";
import { useUI } from "../../i18n/UI";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { Dialog } from "../../ui/Dialog";
import { toast } from "../../ui/toast";

/** 首次配置管理密钥，可保留初始密钥或提交两次一致的新密钥。 */
export function InitialConfigDialog({
  claimedToken,
  onComplete,
}: {
  claimedToken: string | null;
  onComplete: () => void;
}): JSX.Element {
  const ui = useUI();
  const [mode, setMode] = useState<"choice" | "custom">("choice");
  const [token, setToken] = useState("");
  const [confirmation, setConfirmation] = useState("");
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
        mode === "choice" ? (
          <>
            <Button
              variant="secondary"
              disabled={pending || Boolean(claimedToken && !saved)}
              loading={pending}
              onClick={() => void complete("")}
            >
              {ui.initialConfigKeep}
            </Button>
            <Button
              variant="primary"
              disabled={pending}
              onClick={() => setMode("custom")}
            >
              {ui.initialConfigChange}
            </Button>
          </>
        ) : (
          <>
            <Button disabled={pending} onClick={() => setMode("choice")}>
              {ui.cancel}
            </Button>
            <Button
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
      {claimedToken && (
        <div className="mb-4 space-y-3">
          <p className="text-sm text-[var(--color-ink-muted)]">
            {ui.bootstrapHelp}
          </p>
          <div className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)] p-3">
            <code className="min-w-0 flex-1 break-all font-mono text-xs font-semibold text-[var(--color-ink)] select-all">
              {claimedToken}
            </code>
            <Button
              variant={copied ? "soft" : "secondary"}
              iconOnly
              aria-label={ui.copyToken}
              onClick={() => void copy()}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </Button>
          </div>
          {mode === "choice" && (
            <Checkbox
              checked={saved}
              onCheckedChange={setSaved}
              label={ui.tokenSavedConfirm}
            />
          )}
        </div>
      )}
      {mode === "choice" ? (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/50 p-4 text-sm text-[var(--color-ink-muted)]">
          <KeyRound size={18} className="shrink-0 text-[var(--color-accent)]" />
          {ui.initialConfigChoiceHelp}
        </div>
      ) : (
        <form id="initial-config" className="space-y-3" onSubmit={submit}>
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
