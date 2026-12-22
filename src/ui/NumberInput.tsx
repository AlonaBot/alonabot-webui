import { useRef, type JSX } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../lib/cn';
import { Input, type InputProps } from './Input';

export interface NumberInputProps extends Omit<InputProps, 'type' | 'ref'> {
  /** className 控制整体宽度，inputClassName 控制输入框外观。 */
  readonly inputClassName?: string;
}

/** NumberInput 渲染带主题步进按钮的数字输入框，校验、步长与键盘上下键沿用浏览器行为。 */
export function NumberInput({ className, inputClassName, disabled, readOnly, ...props }: NumberInputProps): JSX.Element {
  const input = useRef<HTMLInputElement>(null);

  const step = (direction: 'up' | 'down'): void => {
    const element = input.current;
    if (!element) return;
    // step="any" 时浏览器拒绝按步长增减，临时按 1 计算。
    const declared = element.step;
    if (declared === 'any') element.step = '1';
    if (direction === 'up') element.stepUp(); else element.stepDown();
    element.step = declared;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  };

  return (
    <span className={cn('relative inline-flex w-full min-w-0', className)}>
      <Input
        {...props}
        ref={input}
        type="number"
        disabled={disabled}
        readOnly={readOnly}
        className={cn('tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none', inputClassName, 'pr-9')}
      />
      {/* 读屏与键盘用户直接用输入框的上下键。 */}
      {!readOnly && (
        <span className="absolute inset-y-1 right-1.5 flex w-6 flex-col justify-center" aria-hidden="true">
          {(['up', 'down'] as const).map(direction => (
            <button
              key={direction}
              type="button"
              tabIndex={-1}
              disabled={disabled}
              className="flex max-h-3.5 flex-1 cursor-pointer items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors disabled:pointer-events-none disabled:opacity-50 hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent)]"
              onClick={() => step(direction)}
            >
              {direction === 'up' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
