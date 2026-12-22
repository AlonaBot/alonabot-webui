import { useId, useState, type JSX } from 'react';
import { useUI } from '../i18n/UI';
import { isPositiveDuration, splitDuration, type DurationParts, type DurationUnit } from '../lib/duration';
import { NumberInput } from '../ui/NumberInput';
import { Select } from '../ui/Select';

/** DurationInput 以数字和单位编辑 Go duration 字符串；数字无效时就地说明，由调用方用 isPositiveDuration 禁用保存。 */
export function DurationInput({
  value,
  onChange,
  disabled,
  'aria-label': label,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  'aria-label': string;
}): JSX.Element {
  const ui = useUI();
  const errorID = useId();
  const [typed, setTyped] = useState<DurationParts | null>(null);
  // 编辑中保留用户选的单位，否则输入 60 分钟会立刻变成 1 小时。
  const shown = typed && typed.amount + typed.unit === value ? typed : splitDuration(value);
  const invalid = !isPositiveDuration(value);

  const change = (next: DurationParts): void => {
    setTyped(next);
    onChange(next.amount + next.unit);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <NumberInput
          min={0}
          step="any"
          className="w-20 flex-1"
          aria-label={label}
          aria-describedby={invalid ? errorID : undefined}
          invalid={invalid}
          disabled={disabled}
          value={shown.amount}
          onChange={event => change({ ...shown, amount: event.target.value })}
        />
        <Select
          aria-label={`${label} · ${ui.durationUnit}`}
          className="min-w-[88px]"
          disabled={disabled}
          value={shown.unit}
          options={[
            { value: 's', label: ui.durationSeconds },
            { value: 'm', label: ui.durationMinutes },
            { value: 'h', label: ui.durationHours },
          ]}
          onValueChange={unit => change({ ...shown, unit: unit as DurationUnit })}
        />
      </div>
      {invalid && (
        <p id={errorID} role="alert" className="text-xs text-[var(--color-danger)]">
          {ui.durationInvalid}
        </p>
      )}
    </div>
  );
}
