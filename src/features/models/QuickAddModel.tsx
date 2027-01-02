import { useId, useState, type FormEvent, type JSX } from 'react';
import { ListChecks, Plus } from 'lucide-react';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Select } from '@/ui/Select';
import { inferModelType, MODEL_TYPES, supportsModelType, type ConfiguredModel, type ConfiguredProvider, type ModelChoice, type ModelType } from './modelConfig';
import styles from './Models.module.css';

/** 模型 ID 输入框的元素 id，保存后据此恢复键盘焦点。 */
export const QUICK_ADD_INPUT_ID = 'model-quick-add';

export interface QuickAddModelProps {
  readonly provider: ConfiguredProvider;
  /** 该提供商已有的全部模型，不受类型标签影响。 */
  readonly models: readonly ConfiguredModel[];
  /** 页面当前的类型标签；停在具体类型时只添加该类型，不再显示类型选择。 */
  readonly tab: ModelType | 'all';
  readonly labels: Readonly<Record<ModelType, string>>;
  readonly busy: boolean;
  /** 待应用的连接还不能读取模型列表。 */
  readonly canPick: boolean;
  /** 添加模型，返回是否已保存。 */
  readonly onAdd: (choice: ModelChoice) => Promise<boolean>;
  /** 打开模型列表，只列出给定类型。 */
  readonly onPick: (type: ModelType) => void;
}

/** QuickAddModel 直接按模型 ID 添加模型，不依赖上游模型列表。 */
export function QuickAddModel({ provider, models, tab, labels, busy, canPick, onAdd, onPick }: QuickAddModelProps): JSX.Element {
  const ui = useUI();
  const errorID = useId();
  const [modelID, setModelID] = useState('');
  const [picked, setPicked] = useState<ModelType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const inferred = inferModelType(modelID);
  const type = tab !== 'all' ? tab : picked ?? (supportsModelType(provider.protocol, inferred) ? inferred : 'chat');
  const options = MODEL_TYPES.filter(value => supportsModelType(provider.protocol, value)).map(value => ({ value, label: labels[value] }));

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const id = modelID.trim();
    const existing = models.find(model => model.model === id);
    if (!id || existing) {
      setError(existing ? ui.modelIdDuplicate.replace('{model}', id).replace('{type}', labels[existing.type]) : ui.modelIdRequired);
      return;
    }
    setAdding(true);
    if (await onAdd({ id, type })) {
      setModelID('');
      setPicked(null);
    }
    setAdding(false);
  };

  return <form className={styles.quickAdd} aria-label={ui.addModel} noValidate onSubmit={event => void submit(event)}>
    <div className={styles.quickFields}>
      <Input id={QUICK_ADD_INPUT_ID} mono className={styles.quickID} aria-label={ui.quickModelId} placeholder={ui.quickModelId} disabled={busy} value={modelID}
        autoComplete="off" autoCapitalize="none" spellCheck={false} invalid={error !== null} aria-describedby={error ? errorID : undefined}
        onChange={event => { setModelID(event.target.value); setError(null); }} />
      {tab === 'all' && options.length > 1 && <Select className={styles.quickType} aria-label={ui.modelType} disabled={busy} value={type} options={options}
        onValueChange={next => setPicked(next as ModelType)} />}
      <Button type="submit" variant="primary" icon={<Plus size={15} />} loading={adding} disabled={busy}>{ui.add}</Button>
      <Button variant="ghost" className={styles.quickPick} icon={<ListChecks size={15} />} disabled={busy || !canPick} onClick={() => onPick(type)}>{ui.pickFromList}</Button>
    </div>
    {error && <p id={errorID} role="alert" className={styles.quickError}>{error}</p>}
  </form>;
}
