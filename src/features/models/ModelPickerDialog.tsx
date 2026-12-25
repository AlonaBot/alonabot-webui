import { useState, type JSX } from 'react';
import { Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Dialog } from '../../ui/Dialog';
import { EmptyState, LoadingRows } from '../../ui/EmptyState';
import { Input } from '../../ui/Input';
import { SelectionTools, toggle } from '../../ui/SelectionTools';
import styles from './Models.module.css';
import { discoverAgentModels } from '../../api/agent';
import type { PluginConfig } from '../../api/config';
import { useUI } from '../../i18n/UI';
import { buildReplaceModelsPatch, checkModelReferences, editingConfig, newModels, parseModels, type ConfiguredProvider, type ModelType } from './modelConfig';
import { modelTypeIcons } from './ModelRow';
import { modelBrand } from './providerBrands';
import { BrandLogo } from './ProviderLogo';

type Props = {
  agentId: string;
  pluginConfig: PluginConfig;
  provider: ConfiguredProvider;
  /** 只列出并添加这一类型的模型。 */
  type: ModelType;
  labels: Readonly<Record<ModelType, string>>;
  busy: boolean;
  onClose: () => void;
  onSave: (patch: Record<string, unknown>) => Promise<unknown>;
};

/**
 * 选择某个提供商下某一类型要用的模型：打开即拉取模型列表，已添加的预先勾选，
 * 取消勾选即移除（同时清掉对它的默认模型等引用）。列表未返回或读取失败时仍可手动添加。
 */
export function ModelPickerDialog({ agentId, pluginConfig, provider, type, labels, busy, onClose, onSave }: Props): JSX.Element {
  const ui = useUI();
  const TypeIcon = modelTypeIcons[type];
  const config = editingConfig(pluginConfig);
  const models = parseModels(config);
  const own = models.filter(model => model.provider === provider.name && model.type === type);
  // 同一模型 ID 只能按一种类型添加，已归入其他类型的不再列出。
  const others = models.filter(model => model.provider === provider.name && model.type !== type);
  const client = useQueryClient();
  const discoveryKey = ['model-discovery', agentId, provider.name, provider.base_url];
  const discovered = useQuery({
    queryKey: discoveryKey,
    queryFn: async ({ signal }) => {
      const result = await discoverAgentModels(agentId, { provider: provider.name }, signal);
      void client.invalidateQueries({ queryKey: ['model-capabilities', agentId] });
      return result;
    },
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
  });
  const [manual, setManual] = useState<readonly string[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(own.map(model => model.model)));
  const [query, setQuery] = useState('');
  const [manualID, setManualID] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  // 列表 = 拉取结果中该类型的 + 手动输入的 + 已配置的，按模型 ID 去重。
  const choices = [...new Set([
    ...(discovered.data?.models ?? []).filter(model => model.type === type).map(model => model.id),
    ...manual,
    ...own.map(model => model.model),
  ])].filter(id => !others.some(model => model.model === id));
  const needle = query.trim().toLowerCase();
  const shown = needle ? choices.filter(id => id.toLowerCase().includes(needle)) : choices;

  const removed = own.filter(model => !selected.has(model.model));
  const references = removed.flatMap(model => checkModelReferences(model.name, config).map(location => `${model.name} → ${location}`));

  const addManual = () => {
    const id = manualID.trim();
    if (!id) return;
    const other = others.find(model => model.model === id);
    if (other) {
      setManualError(ui.modelIdDuplicate.replace('{model}', id).replace('{type}', labels[other.type]));
      return;
    }
    if (!choices.includes(id)) setManual(current => [...current, id]);
    setSelected(current => toggle(current, id, true));
    setManualID('');
    // 让刚加入的模型留在列表里可见。
    setQuery('');
  };

  const save = () => {
    // 保留的模型原位不动，新增的排在最后。
    const kept = models.filter(model => !own.includes(model) || selected.has(model.model));
    const added = choices.filter(id => selected.has(id) && !own.some(model => model.model === id)).map(id => ({ id, type }));
    void onSave(buildReplaceModelsPatch(pluginConfig, [...kept, ...newModels(pluginConfig, provider.name, kept, added)]));
  };

  const changed = removed.length > 0 || choices.some(id => selected.has(id) && !own.some(model => model.model === id));
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }} title={`${ui.manageTypeModels.replace('{type}', labels[type])} · ${provider.name}`} size="lg" dismissible={!busy}
    footer={<>
      <span className={`${styles.badge} ${styles.footerStart}`}>{ui.selectedCount.replace('{selected}', String(selected.size)).replace('{total}', String(choices.length))}</span>
      <Button onClick={onClose} disabled={busy}>{ui.cancel}</Button>
      <Button variant="primary" loading={busy} disabled={!changed} onClick={save}>{ui.save}</Button>
    </>}>
    <div className={styles.form}>
      <div className={styles.picker}>
        <div className={styles.pickerHead}>
          <label className={styles.search}>
            <Search size={16} className={styles.searchIcon} aria-hidden />
            <Input className="pl-9" placeholder={ui.searchModels} aria-label={ui.searchModels} value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <div className={styles.pickerTools}>
            <SelectionTools keys={shown} selected={selected} disabled={busy} onChange={setSelected} />
            <Button size="sm" variant="ghost" iconOnly aria-label={ui.fetchModels} disabled={busy} loading={discovered.isFetching} icon={<RefreshCw size={15} />} onClick={() => void discovered.refetch()} />
          </div>
        </div>

        {/* 固定弹窗列表区高度，避免首次拉取或点击刷新时弹窗整体上下跳动。 */}
        <div className={styles.pickerBody}>
          {shown.length > 0 ? <div className={styles.choices} role="group" aria-label={ui.models}>
            {shown.map(id => <label key={id} className={styles.choice} data-selected={selected.has(id) || undefined}>
              <Checkbox checked={selected.has(id)} disabled={busy} aria-label={id} onCheckedChange={on => setSelected(current => toggle(current, id, on))} />
              <BrandLogo brand={modelBrand(id)} fallback={<TypeIcon size={15} />} />
              <span className={styles.choiceID}>{id}</span>
              {own.some(model => model.model === id) && <span className={styles.tag}>{ui.addedBadge}</span>}
            </label>)}
          </div> : discovered.isFetching ? (
            <div className={styles.pickerLoading}>
              <LoadingRows rows={4} height={44} />
            </div>
          ) : (discovered.isSuccess || choices.length > 0) ? (
            <div className={styles.pickerEmpty}>
              <EmptyState size="sm" icon={<TypeIcon size={22} />}
                title={choices.length > 0 ? ui.noMatchingModels : discovered.data?.models.length ? ui.pickerTypeEmpty.replace('{type}', labels[type]) : ui.noDiscoveredModels}
                description={choices.length === 0 && discovered.data?.models.length ? ui.pickerTypeEmptyHint : undefined} />
            </div>
          ) : (
            <div className={styles.pickerEmpty} />
          )}

          <div role="status" className={styles.pickerStatus}>
            {discovered.isFetching ? <div className={styles.discovering}>
              <Loader2 size={15} className="shrink-0 animate-spin" aria-hidden="true" />
              <span className={styles.discoveringText}>{ui.discoveringModels.replace('{url}', provider.base_url)}</span>
              <Button size="sm" variant="ghost" onClick={() => void client.cancelQueries({ queryKey: discoveryKey })}>{ui.stopDiscovering}</Button>
            </div> : discovered.isPending && <div className={styles.discovering}>
              <span className={styles.discoveringText}>{ui.discoverModelsCanceled}</span>
              <Button size="sm" variant="ghost" onClick={() => void discovered.refetch()}>{ui.retry}</Button>
            </div>}
          </div>
        </div>

        <div className={styles.pickerFoot}>
          <div className={styles.manual}>
            <Input mono disabled={busy} aria-label={ui.manualModelId} placeholder={ui.manualModelId} value={manualID}
              invalid={manualError !== null} aria-describedby={manualError ? 'manual-model-error' : undefined}
              onChange={event => { setManualID(event.target.value); setManualError(null); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addManual(); } }} />
            <Button icon={<Plus size={14} />} disabled={busy || !manualID.trim()} onClick={addManual}>{ui.addManualModel}</Button>
          </div>
          {manualError && <p id="manual-model-error" role="alert" className={styles.quickError}>{manualError}</p>}
        </div>
      </div>

      {discovered.isError && !discovered.isFetching && <Alert compact tone="danger" title={ui.discoverModelsFailed} description={discovered.error.message}
        action={<Button size="sm" onClick={() => void discovered.refetch()}>{ui.retry}</Button>} />}
      {discovered.isSuccess && discovered.data.description && <p className={styles.note}>{discovered.data.description}</p>}
      {references.length > 0 && <div className={styles.warning} role="alert">
        <p className={styles.warningText}>{ui.removeReferencedWarning}</p>
        <ul className={styles.warningList}>{references.map(reference => <li key={reference}><code>{reference}</code></li>)}</ul>
      </div>}
    </div>
  </Dialog>;
}
