import { useState, type JSX } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { isSecretSet } from '@/schema/patch';
import { toast } from '@/ui/toast';

/** SecretInput 是带显示开关的密钥输入框；value 为掩码时，点击显示先经 onReveal 读取已保存的原值。 */
export function SecretInput({
  value,
  revealed,
  label,
  disabled,
  required,
  placeholder,
  invalid,
  describedBy,
  className,
  onReveal,
  onChange,
}: {
  readonly value: unknown;
  /** 已读取的原值，value 仍为掩码时显示。 */
  readonly revealed?: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly invalid?: boolean;
  readonly describedBy?: string;
  readonly className: string;
  readonly onReveal?: () => Promise<void>;
  readonly onChange: (value: string) => void;
}): JSX.Element {
  const ui = useUI();
  const [visible, setVisible] = useState(false);
  const [reading, setReading] = useState(false);
  const stored = isSecretSet(value);
  const text = typeof value === 'string' ? value : (stored && revealed) || '';
  const readable = stored && revealed === undefined && onReveal !== undefined;

  const toggle = async (): Promise<void> => {
    if (!visible && readable) {
      setReading(true);
      try {
        await onReveal();
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) toast.error(error);
        return;
      } finally {
        setReading(false);
      }
    }
    setVisible(!visible);
  };

  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <input
        className={cn(className, 'alona-own-reveal pr-10 font-mono text-sm')}
        aria-label={label}
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        spellCheck={false}
        disabled={disabled}
        required={required}
        pattern={required ? '.*\\S.*' : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        value={text}
        placeholder={stored ? ui.secretKeep : placeholder}
        onChange={event => onChange(event.target.value)}
      />
      <button
        type="button"
        disabled={disabled || reading || (!text && !readable)}
        aria-label={visible ? ui.hideSecret : ui.showSecret}
        aria-pressed={visible}
        onClick={() => void toggle()}
        className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
      >
        {visible ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
      </button>
    </div>
  );
}
