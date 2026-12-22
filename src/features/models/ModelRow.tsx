import type { ModelCapability } from '../../api/agent';
import type { JSX } from 'react';
import { ArrowDownWideNarrow, AudioLines, Boxes, Check, CircleDashed, MessageSquare, Mic, MoreVertical, Pencil, Split, Trash2, TriangleAlert, Zap, type LucideIcon } from 'lucide-react';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Menu, MenuItem, MenuSeparator } from '../../ui/Menu';
import { Tooltip } from '../../ui/Tooltip';
import { INPUT_MODALITIES, type ConfiguredModel, type ModelType } from './modelConfig';
import styles from './Models.module.css';
import { TestState } from './TestState';

/** modelTypeIcons 是各模型类型的图标，用于模型行与空状态。 */
export const modelTypeIcons: Readonly<Record<ModelType, LucideIcon>> = {
  chat: MessageSquare,
  speech_to_text: Mic,
  text_to_speech: AudioLines,
  embedding: Boxes,
  rerank: ArrowDownWideNarrow,
  decision: Split,
};

/** modelActionsID 返回模型行「操作」按钮的元素 id，保存后据此恢复键盘焦点。 */
export function modelActionsID(name: string): string {
  return `model-actions-${encodeURIComponent(name)}`;
}

/** ModelTestResult 保存一次模型测试的进行中状态或返回结果。 */
export interface ModelTestResult {
  readonly testing: boolean;
  readonly ok?: boolean;
  readonly duration_ms?: number;
  readonly description?: string;
}

export interface ModelRowProps {
  readonly model: ConfiguredModel;
  readonly capability?: ModelCapability;
  readonly typeLabel: string;
  readonly isDefault: boolean;
  readonly canWarn: boolean;
  readonly usageText: string;
  readonly result?: ModelTestResult;
  readonly busy: boolean;
  readonly onTest: () => void;
  readonly onEdit: () => void;
  readonly onSetDefault: () => void;
  readonly onDelete: () => void;
}

/** ModelRow 用一行显示已配置模型的类型、能力、今日用量与测试状态，测试说明展开在该行下方。 */
export function ModelRow({ model, capability, typeLabel, isDefault, canWarn, usageText, result, busy, onTest, onEdit, onSetDefault, onDelete }: ModelRowProps): JSX.Element {
  const ui = useUI();
  const TypeIcon = modelTypeIcons[model.type];
  const isChat = model.type === 'chat';
  const contextWindow = model.context_window || capability?.context_window.value;
  const modalities = model.input_modalities?.length ? model.input_modalities : capability?.input_modalities.value;

  return <li className={styles.model} data-testing={result?.testing || undefined}>
    <div className={styles.modelRow}>
      <span className={styles.typeIcon} aria-hidden="true"><TypeIcon size={15} /></span>
      <div className={styles.modelMain}>
        <div className={styles.modelTitle}>
          <h3 className={styles.modelName}>{model.name}</h3>
          {isDefault && <span className={styles.badge} data-tone="accent">{ui.defaultBadge}</span>}
          {model.isPending && <span className={styles.badge} data-tone="warning">{ui.pendingBadge}</span>}
        </div>
        <div className={styles.facts}>
          {model.model !== model.name && <span className={styles.remoteID}>{model.model}</span>}
          <span>{typeLabel}</span>
          {model.type === 'embedding' && !!model.dimensions && <span>{ui.dimensionCount.replace('{count}', String(model.dimensions))}</span>}
          {model.type === 'text_to_speech' && model.voice && <span>{ui.voiceName.replace('{voice}', model.voice)}</span>}
          {isChat && <span>{[ui.textInput, ...INPUT_MODALITIES.filter(mode => modalities?.includes(mode)).map(mode => ui[mode])].join('/')}</span>}
          {isChat && !!contextWindow && <span>{ui.contextWindowSize.replace('{size}', new Intl.NumberFormat('en-US', { notation: 'compact' }).format(contextWindow))}</span>}
          {isChat && canWarn && capability && !contextWindow && <Tooltip content={ui.contextWindowMissingHint}>
            <button type="button" className={styles.contextMissing} disabled={busy} onClick={onEdit}>
              <TriangleAlert size={12} aria-hidden="true" />{ui.contextWindowMissing}
            </button>
          </Tooltip>}
          <span>{usageText}</span>
        </div>
      </div>
      <div className={styles.modelTest}>
        {!result && <span className={styles.untested}><CircleDashed size={14} aria-hidden="true" />{ui.notTested}</span>}
        {/* 常驻的 status 区域，读屏才能读到后来出现的结果。 */}
        <div role="status">{result && <TestState testing={result.testing} ok={result.ok} duration_ms={result.duration_ms} />}</div>
        <Button size="sm" className={styles.testButton} icon={<Zap size={14} />} aria-label={`${ui.testModel} ${model.name}`} loading={result?.testing} disabled={busy || model.isPending} onClick={onTest}>{ui.testModel}</Button>
      </div>
      <Menu align="end" trigger={<Button variant="ghost" iconOnly size="sm" id={modelActionsID(model.name)} className={styles.modelMenu} aria-label={`${ui.actions} ${model.name}`} disabled={busy}><MoreVertical size={16} /></Button>}>
        <MenuItem icon={<Pencil size={16} />} onSelect={onEdit}>{ui.editModel}</MenuItem>
        {isChat && <MenuItem icon={<Check size={16} />} disabled={isDefault} onSelect={onSetDefault}>{ui.setDefaultModel}</MenuItem>}
        <MenuSeparator />
        <MenuItem icon={<Trash2 size={16} />} tone="danger" onSelect={onDelete}>{ui.deleteModel}</MenuItem>
      </Menu>
    </div>
    {result?.description && !result.testing && <p className={`${styles.testDetail} ${styles.modelDetail}`} role={result.ok ? undefined : 'alert'} data-tone={result.ok ? undefined : 'failed'}>{result.description}</p>}
  </li>;
}
