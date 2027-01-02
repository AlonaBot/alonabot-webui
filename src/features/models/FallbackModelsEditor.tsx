import { useId, useRef, type JSX } from 'react';
import { arrayMove } from '@dnd-kit/sortable';
import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';
import { Select } from '@/ui/Select';
import { checkFallbackModels, type ConfiguredModel } from './modelConfig';

export interface FallbackModelsEditorProps {
  readonly value: readonly string[];
  /** 当前主对话模型，不出现在可添加的候选里。 */
  readonly mainModel: string;
  /** 已配置的对话模型名，作为添加候选。 */
  readonly candidates: readonly ConfiguredModel[];
  readonly onChange: (next: string[]) => void;
}

/** FallbackModelsEditor 按尝试顺序编辑回退对话模型，并标出保存时会自动修正的环路与重复项。 */
export function FallbackModelsEditor({ value, mainModel, candidates, onChange }: FallbackModelsEditorProps): JSX.Element {
  const ui = useUI();
  const hintID = useId();
  const dragging = useRef<number | null>(null);
  const issues = checkFallbackModels(value, mainModel);
  const invalid = issues.mainModel || issues.duplicates.length > 0;
  const labels = new Map(candidates.map(model => [model.name, `${model.provider}/${model.name}`]));
  const addable = [...labels].filter(([name]) => name !== mainModel && !value.includes(name));

  const move = (index: number, offset: number): void => onChange(arrayMove([...value], index, index + offset));

  const controls = (index: number): JSX.Element => (
    <div className="flex shrink-0 items-center gap-0.5">
      <Button
        size="sm"
        variant="ghost"
        iconOnly
        aria-label={`${ui.moveFallbackModelUp} ${value[index]}`}
        disabled={index === 0}
        onClick={() => move(index, -1)}
      >
        <ArrowUp size={13} />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        iconOnly
        aria-label={`${ui.moveFallbackModelDown} ${value[index]}`}
        disabled={index === value.length - 1}
        onClick={() => move(index, 1)}
      >
        <ArrowDown size={13} />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        iconOnly
        aria-label={`${ui.removeRow} ${value[index]}`}
        onClick={() => onChange(value.filter((_, at) => at !== index))}
      >
        <X size={13} />
      </Button>
    </div>
  );

  return (
    <div
      className="space-y-2 py-4 first:pt-1 last:pb-1"
      role="group"
      aria-label={ui.fallbackModels}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? hintID : undefined}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0 flex-1 space-y-1">
          <span className="text-sm font-medium text-[var(--color-ink)]">{ui.fallbackModels}</span>
          <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.fallbackModelsDesc}</p>
        </div>
        <Select
          variant="filled"
          className="w-full min-w-[200px] shrink-0 sm:w-[240px]"
          value=""
          disabled={addable.length === 0}
          aria-label={ui.fallbackModelAdd}
          options={[
            { value: '', label: addable.length > 0 ? ui.fallbackModelAdd : ui.fallbackModelsNoneAvailable },
            ...addable.map(([value, label]) => ({ value, label })),
          ]}
          onValueChange={next => {
            if (next !== '') onChange([...value, next]);
          }}
        />
      </div>
      {value.map((name, index) => (
        <div
          key={index}
          className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/70 p-2"
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            if (dragging.current !== null && dragging.current !== index) move(dragging.current, index - dragging.current);
            dragging.current = null;
          }}
        >
          <span
            className="cursor-grab text-[var(--color-ink-muted)] active:cursor-grabbing"
            draggable
            aria-hidden="true"
            onDragStart={event => {
              dragging.current = index;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', String(index));
            }}
            onDragEnd={() => {
              dragging.current = null;
            }}
          >
            <GripVertical size={15} />
          </span>
          <span className="w-4 shrink-0 text-center text-xs tabular-nums text-[var(--color-ink-muted)]">{index + 1}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--color-ink)]">
            {labels.get(name) ?? `${name} · ${ui.optionNotFound}`}
          </span>
          {controls(index)}
        </div>
      ))}

      {invalid && (
        <div id={hintID} className="space-y-2">
          {issues.mainModel && (
            <p role="alert" className="alona-form-error-inline m-0">
              {ui.fallbackMainModelIncluded.replace('{model}', mainModel)}
            </p>
          )}
          {issues.duplicates.length > 0 && (
            <p role="alert" className="alona-form-error-inline m-0">
              {ui.fallbackDuplicates.replace('{models}', issues.duplicates.join(', '))}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
