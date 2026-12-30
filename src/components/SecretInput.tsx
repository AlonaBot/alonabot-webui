import { useState, type JSX } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { isSecretSet } from '@/schema/patch';
import { Input } from '@/ui/Input';
import type { SavedSecrets } from './SecretReveal';

/** SecretInput 默认遮挡当前行的值，仅管理凭据使用浏览器密码管理。 */
export function SecretInput({
  id, value, autoComplete = 'off', autoFocus, secrets, label, disabled, required, placeholder, invalid, describedBy, className, onChange,
}: {
  readonly id?: string;
  readonly autoComplete?: 'current-password' | 'new-password' | 'off';
  readonly autoFocus?: boolean;
  readonly value: unknown;
  readonly secrets?: SavedSecrets;
  readonly label: string;
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly invalid?: boolean;
  readonly describedBy?: string;
  readonly className?: string;
  readonly onChange: (value: string) => void;
}): JSX.Element {
  const ui = useUI();
  const [cleared, setCleared] = useState(false);
  const [visible, setVisible] = useState(false);
  const [scope, setScope] = useState(secrets?.scope);
  if (scope !== secrets?.scope) {
    setScope(secrets?.scope);
    setVisible(false);
    setCleared(false);
  }
  const stored = isSecretSet(value);
  const result = secrets?.results.get(value);
  const text = typeof value === 'string' ? value : result?.value ?? '';
  const pending = stored && secrets?.scope.paths.has(value) && !result;
  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <Input
        id={id}
        className={`${className ?? ''} alona-own-reveal pr-10 ${!visible && autoComplete === 'off' ? 'alona-masked-value' : ''}`}
        mono
        aria-label={label}
        type={visible || (autoComplete === 'off' && CSS.supports('-webkit-text-security', 'disc')) ? 'text' : 'password'}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        autoFocus={autoFocus}
        spellCheck={false}
        disabled={disabled}
        required={required}
        pattern={required ? '.*\\S.*' : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        aria-busy={pending}
        value={cleared && stored ? '' : text}
        placeholder={result?.error !== undefined ? ui.secretUnavailable : stored ? pending ? ui.loading : ui.secretKeepPlaceholder : placeholder}
        onChange={event => {
          setCleared(event.target.value === '');
          onChange(event.target.value);
        }}
        onBlur={() => {
          if (cleared && stored) setVisible(false);
          setCleared(false);
        }}
      />
      <button
        type="button"
        disabled={disabled || (stored && result?.value === undefined)}
        aria-label={visible ? ui.hideSecret : ui.showSecret}
        aria-pressed={visible}
        onClick={() => setVisible(previous => !previous)}
        className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
      >
        {visible ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
      </button>
    </div>
  );
}
