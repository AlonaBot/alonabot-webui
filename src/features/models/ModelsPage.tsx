import { todayUsage } from './usageFormat';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bot, Download, MoreVertical, Pencil, Plus, Power, Settings2, Trash2 } from 'lucide-react';
import { useModelCapabilities } from './useModelCapabilities';
import { testAgentModel } from '@/api/agent';
import { applyPluginConfig, listConfigOptions, resolveConfigOptions, ConfigApplyError, discardPluginConfig, revealPluginSecret } from '@/api/config';
import type { PluginConfig } from '@/api/config';
import { useUISettings } from '@/shell/settings';
import { officialAgentID } from '@/features/plugins/pluginConfig';
import { ProfileConfigEditor } from '@/features/plugins/PluginConfigPanel';
import { fieldsFromSchema } from '@/schema/model';
import { DraftSection } from '@/components/UnsavedChanges';
import type { ReadSecret } from '@/components/SecretReveal';
import { ConfigForm } from '@/components/ConfigForm';
import { useUI } from '@i18n/UI';
import { usePluginConfig, usePluginTranslation } from '@/queries/resources';
import { buildAddModelPatch, buildDefaultModelPatch, buildDeleteModelPatch, checkModelReferences, editingConfig, filterModelsByType, groupModelsByProvider, hasProviderKey, isGenerationConflict, isMissingModelRoute, modelFieldKeys, modelSchema, modelsForPluginConfig, parseProviders, supportsModelType, MODEL_TYPES, type ConfiguredModel, type ConfiguredProvider, type ModelType } from './modelConfig';
import { ModelPickerDialog } from './ModelPickerDialog';
import { checkModelConfig, invalidatedProfileModelReferences, saveModelConfig, StaleConfigError } from './modelSave';
import { installed, usePackages } from '@/queries/packages';
import { PageHeader } from '@/shell/PageHeader';
import { navigate, useQueryParam } from '@/shell/router';
import { SearchContext, type SearchItem } from '@/shell/search';
import { Alert } from '@/ui/Alert';
import { Button } from '@/ui/Button';
import { ContentSwap } from '@/ui/ContentSwap';
import { ConfirmDialog } from '@/ui/Dialog';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { Menu, MenuItem } from '@/ui/Menu';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { TabBar } from '@/ui/Tabs';
import { toast } from '@/ui/toast';
import { usePackageActions } from '@/features/plugins/usePackageActions';
import { EmptyProvidersCard } from './EmptyProvidersCard';
import { ModelDialog } from './ModelDialog';
import { modelActionsID, modelTypeIcons, ModelRow, type ModelTestResult } from './ModelRow';
import { ProviderDialog } from './ProviderDialog';
import { cn } from '@/lib/cn';
import { ProviderList } from './ProviderList';
import { ProviderLogo } from './ProviderLogo';
import { QUICK_ADD_INPUT_ID, QuickAddModel } from './QuickAddModel';
import styles from './Models.module.css';

const officialAgent = 'AlonaBot/alonabot-agent';

/** 当前提供商标题与「操作」按钮的元素 id，用于恢复键盘焦点。 */
const PROVIDER_HEADING_ID = 'model-provider';
const PROVIDER_ACTIONS_ID = 'model-provider-actions';

/** 当前提供商记在地址里，刷新后仍能恢复。 */
const PROVIDER_PARAM = 'provider';
const serviceFields = ['embedding_model', 'proxy_url', 'cooldown_enabled'];

function selectProvider(name: string | undefined, options?: { replace?: boolean }): void {
  const url = new URL(window.location.href);
  if (name === undefined) url.searchParams.delete(PROVIDER_PARAM);
  else url.searchParams.set(PROVIDER_PARAM, name);
  navigate(url.pathname + url.search, options);
}

interface SaveOutcome {
  /** 保存后要选中的提供商；undefined 表示没有剩余的提供商，省略时保持当前选择。 */
  readonly provider?: string | undefined;
  /** 保存后获得焦点的元素 id，代替打开弹窗的按钮。 */
  readonly focus?: string;
  /** 打开编辑时的配置，默认为当前配置。 */
  readonly base?: PluginConfig;
}

/**
 * 模型：Agent 的提供商与模型配置、连接测试与当天用量。
 * 没有 Agent 或 Agent 未启用时，页面直接给出安装或启用入口。
 */
export function ModelsPage(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const { register } = useContext(SearchContext);
  const actions = usePackageActions();
  const packages = usePackages();
  const agent = installed(packages.data).find(item => item.Role === 'agent');
  const ready = !!agent?.Enabled;
  const { locale } = useUISettings();
  const config = usePluginConfig(ready ? agent?.ID : undefined);
  const translation = usePluginTranslation(ready ? agent?.ID : undefined, locale);
  const usage = useQuery({ queryKey: ['model-usage'], queryFn: ready && agent && config.data ? ({ signal }) => todayUsage(signal) : skipToken, retry: false, throwOnError: false });
  const { capabilities, capabilityFor } = useModelCapabilities(ready && config.data ? agent?.ID : undefined);
  const [formBase, setFormBase] = useState<{ id: string; config: PluginConfig }>();
  const pluginConfig = formBase && formBase.id === agent?.ID ? formBase.config : config.data;
  useEffect(() => {
    if (config.data && config.error) toast.error(config.error);
    if (translation.data && translation.error) toast.error(translation.error);
  }, [config.data, config.error, translation.data, translation.error]);
  const hasRoutes = !(capabilities.error && isMissingModelRoute(capabilities.error));
  const [tests, setTests] = useState<Record<string, ModelTestResult>>({});
  const [tab, setTab] = useState<ModelType | 'all'>('all');
  const type = tab;
  const [providerDialog, setProviderDialog] = useState<{ agentId: string; config: PluginConfig; provider?: ConfiguredProvider; initialTemplateKey?: string; deleting?: boolean } | null>(null);
  const closeProvider = useCallback(() => setProviderDialog(null), []);
  // 当前查询切换 Agent、代次、修订或 Pending 后，旧表单必须在绘制前卸载。
  if (providerDialog && (!ready || providerDialog.agentId !== agent?.ID || providerDialog.config !== config.data)) {
    setProviderDialog(null);
  }
  const [picking, setPicking] = useState<{ type: ModelType; provider: ConfiguredProvider; config: PluginConfig } | null>(null);
  const [editing, setEditing] = useState<{ model: ConfiguredModel; config: PluginConfig } | null>(null);
  const [deleting, setDeleting] = useState<{ model: ConfiguredModel; config: PluginConfig } | null>(null);
  const [discardingPending, setDiscardingPending] = useState<PluginConfig | null>(null);
  const [busy, setBusy] = useState(false);
  // 本次保存自己产生、正在自动应用的 Pending 不提示，否则横幅一闪会顶动整页。
  const [applyingSave, setApplyingSave] = useState(false);
  const selectedProvider = useQueryParam(PROVIDER_PARAM);
  const hasSettings = agent?.ID === officialAgentID && Object.keys(pluginConfig?.schema ?? {}).some(key => serviceFields.includes(key));
  const settings = useQueryParam('settings') === '1' && hasSettings;
  const returnFocus = useRef<(() => HTMLElement | null) | null>(null);
  const mounted = useRef(false);

  const schema = useMemo(() => modelSchema(pluginConfig?.schema), [pluginConfig?.schema]);
  const supportsContextWindow = useMemo(() => modelFieldKeys(schema).has('context_window'), [schema]);
  const value = useMemo(() => pluginConfig ? editingConfig(pluginConfig) : {}, [pluginConfig]);
  const agentID = agent?.ID;
  const options = useMemo(() => agentID ? {
    list: (path: string, q: string) => listConfigOptions(agentID, path, q, locale),
    resolve: (path: string, values: string[]) => resolveConfigOptions(agentID, path, values, locale),
  } : undefined, [agentID, locale]);
  const readSecret = useMemo<ReadSecret | undefined>(() => agentID
    ? (signal, path) => revealPluginSecret(agentID, path, signal)
    : undefined, [agentID]);
  const formValue = useMemo(() => Object.fromEntries(Object.keys(schema).map(key => [key, value[key]])), [schema, value]);
  const messages = { config: translation.data?.config };
  const models = useMemo(() => pluginConfig ? modelsForPluginConfig(pluginConfig) : [], [pluginConfig]);
  const grouped = groupModelsByProvider(filterModelsByType(models, type));
  const providers = pluginConfig ? parseProviders(editingConfig(pluginConfig)) : [];
  const current = providers.find(provider => provider.name === selectedProvider) ?? providers[0];
  const rows = current ? grouped.get(current.name) ?? [] : [];
  const canAddModel = !!current && (type === 'all' || supportsModelType(current.protocol, type));
  const EmptyIcon = type === 'all' ? Bot : modelTypeIcons[type];
  const labels = { all: ui.tabAll, chat: ui.tabChat, speech_to_text: ui.tabSpeechToText, text_to_speech: ui.tabTextToSpeech, embedding: ui.tabEmbedding, rerank: ui.tabRerank, decision: ui.tabDecision };
  const unsupportedType = current && ui.protocolTypeUnsupported.replace('{protocol}', current.protocol).replace('{type}', labels[type]);
  const counts = Object.fromEntries(['all', ...MODEL_TYPES].map(key => [key, filterModelsByType(models, key).length]));

  useEffect(() => {
    const items: SearchItem[] = [];
    if (agentID && pluginConfig && hasRoutes && !settings) {
      items.push({ id: 'models-add-provider', title: ui.addProvider, section: ui.searchActions, icon: Plus, run: () => { setTab('all'); setProviderDialog({ agentId: agentID, config: pluginConfig }); } });
      for (const model of models) items.push({ id: 'models-' + model.name, title: `${model.provider}/${model.name}`, section: ui.models, context: `${model.provider} · ${labels[model.type]}`, keywords: [model.model, model.provider], run: () => { setTab('all'); selectProvider(model.provider); } });
    }
    return register(items);
  }, [agentID, pluginConfig, models, hasRoutes, settings, ui, register]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  /** 记下操作结束后要恢复焦点的元素；从菜单打开弹窗时菜单项已消失，改传菜单按钮的 id。 */
  const rememberFocus = (id?: string): void => {
    const opener = document.activeElement;
    returnFocus.current = () => id ? document.getElementById(id) : opener instanceof HTMLElement ? opener : null;
  };
  const dialogOpen = !!providerDialog || !!picking || !!editing || !!deleting || discardingPending;
  // 保存期间控件禁用，等恢复可用且弹窗关闭后再聚焦。
  useEffect(() => {
    if (busy || dialogOpen) return;
    returnFocus.current?.()?.focus();
    returnFocus.current = null;
  }, [busy, dialogOpen]);

  const addProvider = (initialTemplateKey?: string): void => {
    if (!agent || !pluginConfig) return;
    rememberFocus();
    setProviderDialog({ agentId: agent.ID, config: pluginConfig, initialTemplateKey });
  };

  const closeDialogs = () => { setProviderDialog(null); setPicking(null); setEditing(null); setDeleting(null); };

  /** 保存补丁后关闭含明文密钥的表单，再确认配置应用结果；返回补丁是否已保存，应用失败时仍为 true。 */
  const save = async (patch: Record<string, unknown>, outcome?: SaveOutcome): Promise<boolean> => {
    const base = outcome?.base ?? pluginConfig;
    if (!agent || !base || Object.keys(patch).length === 0) return false;
    let persisted = false;
    let refreshed = false;
    setBusy(true);
    setApplyingSave(!base.pending);
    try {
      const references = await invalidatedProfileModelReferences(agent.ID, base, patch);
      if (references.length > 0) {
        toast.error(ui.modelReferencesBlocked.replace('{references}', references.join(', ')));
        return false;
      }
      const next = await saveModelConfig(agent.ID, base, patch, saved => {
        closeDialogs();
        // 保存与生效分开记账，操作确认前保留 Pending。
        client.setQueryData<PluginConfig>(['plugin-config', agent.ID], previous => previous && { ...previous, pending: saved });
        setTests({});
        persisted = true;
        if (outcome?.focus) rememberFocus(outcome.focus);
        // 保存期间用户可能已离开本页，不改动其他页面的地址。
        if (mounted.current && outcome && Object.hasOwn(outcome, 'provider')) selectProvider(outcome.provider, { replace: true });
      });
      await client.cancelQueries({ queryKey: ['plugin-config', agent.ID] });
      client.setQueryData(['plugin-config', agent.ID], next);
      refreshed = true;
      toast.success(ui.modelsConfigSaved);
    } catch (error) {
      if (error instanceof StaleConfigError || isGenerationConflict(error)) { closeDialogs(); toast.error(error, ui.staleGenerationConflict); }
      else if (error instanceof ConfigApplyError) toast.error(`${error.operation.state === 'unknown' ? ui.configApplyUnknown : error.operation.state === 'applied' ? ui.configAppliedWithError : ui.configApplyFailed} (${error.operation.operation_id}): ${error.message}`);
      else toast.error(error);
    } finally {
      setBusy(false);
      setApplyingSave(false);
      if (persisted) setFormBase(undefined);
      if (!refreshed) void client.invalidateQueries({ queryKey: ['plugin-config', agent.ID] });
      void client.invalidateQueries({ queryKey: ['model-capabilities', agent.ID] });
      void client.invalidateQueries({ queryKey: ['model-usage'] });
    }
    return persisted;
  };

  const saveProvider = (patch: Record<string, unknown>, name?: string): Promise<boolean> => {
    const edited = providerDialog?.provider?.name;
    const index = providers.findIndex(provider => provider.name === edited);
    // 删除后选中相邻的提供商。
    const next = name ?? (providers[index + 1] ?? providers[index - 1])?.name;
    return save(patch, { provider: next, focus: edited === undefined ? QUICK_ADD_INPUT_ID : PROVIDER_HEADING_ID, base: providerDialog?.config });
  };

  const apply = async (): Promise<void> => {
    if (!agent || !pluginConfig) return;
    setBusy(true);
    try {
      await checkModelConfig(agent.ID, pluginConfig);
      const operation = await applyPluginConfig(agent.ID, pluginConfig);
      setTests({});
      if (operation.state !== 'applied' || operation.error_message) throw new ConfigApplyError(operation);
      toast.success(ui.modelsConfigSaved);
    } catch (error) {
      toast.error(error, error instanceof StaleConfigError ? ui.staleGenerationConflict : undefined);
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: ['plugin-config', agent.ID] });
      void client.invalidateQueries({ queryKey: ['model-capabilities', agent.ID] });
    }
  };

  const discardPending = async (): Promise<void> => {
    if (!agent || !discardingPending) return;
    setBusy(true);
    try {
      await checkModelConfig(agent.ID, discardingPending);
      await discardPluginConfig(agent.ID);
      setTests({});
      toast.success(ui.pendingDiscarded);
      setDiscardingPending(null);
    } catch (error) {
      if (error instanceof StaleConfigError) setDiscardingPending(null);
      toast.error(error, error instanceof StaleConfigError ? ui.staleGenerationConflict : undefined);
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: ['plugin-config', agent.ID] });
      void client.invalidateQueries({ queryKey: ['model-capabilities', agent.ID] });
    }
  };

  const test = async (model: ConfiguredModel) => {
    if (!agent) return;
    const started = { testing: true };
    setTests(current => ({ ...current, [model.name]: started }));
    const finish = (result: ModelTestResult): void => {
      setTests(current => current[model.name] === started ? { ...current, [model.name]: result } : current);
    };
    try {
      const result = await testAgentModel(agent.ID, model.name);
      finish({ testing: false, ...result });
    } catch (error) {
      finish({ testing: false, ok: false, description: error instanceof Error ? error.message : String(error) });
    }
  };

  const showTypeTabs = hasRoutes && ready && providers.length > 0;
  const header = (
    <PageHeader
      right={ready && hasSettings && (
        <Button size="sm" icon={<Settings2 size={15} />} disabled={busy} onClick={() => {
          const url = new URL(window.location.href);
          if (settings) url.searchParams.delete('settings');
          else url.searchParams.set('settings', '1');
          navigate(url.pathname + url.search);
        }}>{settings ? ui.models : ui.modelServiceSettings}</Button>
      )}
      left={
        settings ? <h2 className="font-semibold">{ui.modelServiceSettings}</h2> : showTypeTabs ? (
          <TabBar
            variant="pill"
            value={tab}
            onValueChange={next => setTab(next as ModelType | 'all')}
            aria-label={ui.modelType}
            items={(['all', ...MODEL_TYPES] as const).map(key => ({
              value: key,
              label: labels[key],
              count: counts[key],
            }))}
          />
        ) : undefined
      }
    />
  );

  const modelsPlaceholder = (
    <div className={styles.page}>
      <div className={styles.columns}>
        <aside className={styles.providerAside} aria-hidden="true">
          <SpotlightCard contentClassName="space-y-2.5 p-3">
            <Skeleton height={28} />
            <Skeleton height={48} />
            <Skeleton height={48} />
            <Skeleton height={48} />
          </SpotlightCard>
        </aside>
        <SpotlightCard className={cn(styles.providerCard, 'p-5')}>
          <div className="space-y-3">
            <Skeleton height={36} />
            <Skeleton height={60} />
            <Skeleton height={60} />
            <Skeleton height={60} />
          </div>
        </SpotlightCard>
      </div>
    </div>
  );

  const configEditor = <fieldset disabled={busy} className={styles.fieldset}>
    <ConfigForm key={agentID} options={options} schema={schema} value={formValue} messages={messages} readSecret={readSecret}
      onDirtyChange={dirty => {
        if (dirty && agent && pluginConfig && formBase?.id !== agent.ID) setFormBase({ id: agent.ID, config: pluginConfig });
        if (!dirty && formBase) setFormBase(undefined);
      }} onSubmit={patch => void save(patch)} />
  </fieldset>;

  const modelsBody = packages.isError ? (
    <SpotlightCard className="mx-auto max-w-2xl p-6">
      <EmptyState
        tone="error"
        icon={<AlertTriangle size={22} />}
        title={ui.modelsLoadFailed}
        description={packages.error.message}
        action={<Button variant="primary" onClick={() => void packages.refetch()}>{ui.retry}</Button>}
      />
    </SpotlightCard>
  ) : packages.isPending ? (
    <Skeleton height={240} />
  ) : !agent ? (
    <SpotlightCard className="mx-auto max-w-2xl p-6">
      <EmptyState
        icon={<Bot size={22} />}
        title={ui.noAgentInstalled}
        description={ui.noAgentDesc}
        action={<Button variant="primary" icon={<Download size={16} />} loading={actions.busy.has(officialAgent)} onClick={() => void actions.install({ Source: officialAgent })}>{ui.installAgent}</Button>}
      />
    </SpotlightCard>
  ) : !agent.Enabled ? (
    <SpotlightCard className="mx-auto max-w-2xl p-6">
      <EmptyState
        icon={<Power size={22} />}
        title={ui.agentDisabledTitle}
        description={ui.agentDisabledDesc}
        action={<Button variant="primary" icon={<Power size={16} />} loading={actions.busy.has(agent.ID)} onClick={() => void actions.toggle(agent)}>{ui.enableAgent}</Button>}
      />
    </SpotlightCard>
  ) : (config.error && !config.data) || (translation.error && !translation.data) ? (
    <SpotlightCard className="mx-auto max-w-2xl p-6">
      <EmptyState
        tone="error"
        icon={<AlertTriangle size={22} />}
        title={ui.modelsLoadFailed}
        description={config.error?.message ?? translation.error?.message}
        action={<Button variant="primary" onClick={() => void (config.error ? config : translation).refetch()}>{ui.retry}</Button>}
      />
    </SpotlightCard>
  ) : !pluginConfig || !translation.data ? (
    <Skeleton height={240} />
  ) : settings ? (
    <DraftSection>
      <SpotlightCard className="p-5">
        <ProfileConfigEditor id={agent.ID} presetID="default" configObserved renderForm={form => (
          <ConfigForm {...form} fields={fieldsFromSchema(form.schema).filter(field => serviceFields.includes(field.key))} />
        )} />
      </SpotlightCard>
    </DraftSection>
  ) : (
    <>
      {pluginConfig.pending && !applyingSave && (
        <Alert
          compact
          tone="warning"
          title={ui.modelsPending}
          action={
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => { rememberFocus(); setDiscardingPending(pluginConfig); }}>
                {ui.discardPending}
              </Button>
              <Button size="sm" variant="soft" loading={busy} onClick={() => void apply()}>
                {ui.applyChanges}
              </Button>
            </div>
          }
        />
      )}

      {!hasRoutes ? <><p className={styles.hint}>{ui.noModelManagementRoute}</p>{configEditor}</>
        : !current ? (
          <EmptyProvidersCard
            pluginConfig={pluginConfig}
            messages={messages}
            disabled={busy || !schema.providers}
            onSelectTemplate={addProvider}
          />
        )
        : <div className={styles.page}><div className={styles.columns}>
          <ProviderList providers={providers} current={current.name} countOf={name => grouped.get(name)?.length ?? 0}
            canAdd={!busy && !!schema.providers} onSelect={selectProvider} onAdd={() => addProvider()} />
          <SpotlightCard className={cn(styles.providerCard, 'overflow-clip')}>
            <header className={styles.providerHead}>
              <div className={styles.providerMeta}>
                <ProviderLogo provider={current} />
                <h2 id={PROVIDER_HEADING_ID} tabIndex={-1} className={styles.providerName}>{current.name}</h2>
                <span className={styles.url}>{current.base_url}</span>
                <span className={styles.badge}>{current.protocol}</span>
                {!hasProviderKey(current) && <span className={styles.badge}>{ui.providerNoKey}</span>}
              </div>
              <div className={styles.providerActions}>
                <Button size="sm" icon={<Pencil size={14} />} disabled={busy} onClick={() => { rememberFocus(); setProviderDialog({ agentId: agent.ID, config: pluginConfig, provider: current }); }}>{ui.editConnection}</Button>
                <Menu align="end" trigger={<Button id={PROVIDER_ACTIONS_ID} size="sm" variant="ghost" iconOnly aria-label={`${ui.actions} ${current.name}`} disabled={busy}><MoreVertical size={16} /></Button>}>
                  <MenuItem icon={<Trash2 size={16} />} tone="danger" onSelect={() => { rememberFocus(PROVIDER_ACTIONS_ID); setProviderDialog({ agentId: agent.ID, config: pluginConfig, provider: current, deleting: true }); }}>{ui.deleteProvider}</MenuItem>
                </Menu>
              </div>
            </header>
            {rows.length > 0 ? <ul className={styles.models} aria-label={ui.models}>{rows.map(model => <ModelRow key={model.name}
              model={model}
              typeLabel={labels[model.type]}
              isDefault={model.type === 'chat' && value.chat_model === model.name}
              capability={capabilityFor(model)}
              canWarn={supportsContextWindow && capabilities.isSuccess && capabilities.fetchStatus === 'idle'}
              usageText={usage.isError ? ui.usageUnavailable : usage.isPending ? ui.loading : ui.todayUsage.replace('{tokens}', new Intl.NumberFormat(locale, { notation: 'compact' }).format(usage.data?.get(model.name) ?? 0))}
              result={tests[model.name]}
              busy={busy}
              onTest={() => void test(model)}
              onEdit={() => { rememberFocus(modelActionsID(model.name)); setEditing({ model, config: pluginConfig }); }}
              onSetDefault={() => { rememberFocus(modelActionsID(model.name)); void save(buildDefaultModelPatch(pluginConfig, model.name)); }}
              onDelete={() => { rememberFocus(modelActionsID(model.name)); setDeleting({ model, config: pluginConfig }); }}
            />)}</ul> : <EmptyState icon={<EmptyIcon size={22} />}
              title={!canAddModel ? unsupportedType : type === 'all' ? ui.providerNoModels : ui.typeTabEmpty.replace('{type}', labels[type])}
              description={canAddModel ? undefined : ui.protocolTypeUnsupportedHint} />}
            {canAddModel ? <QuickAddModel key={current.name} provider={current} models={models.filter(model => model.provider === current.name)} tab={type} labels={labels}
              busy={busy} canPick={!pluginConfig.pending} onPick={picked => { rememberFocus(); setPicking({ type: picked, provider: current, config: pluginConfig }); }}
              onAdd={choice => save(buildAddModelPatch(pluginConfig, current.name, choice), { focus: QUICK_ADD_INPUT_ID })} />
              : rows.length > 0 && <p className={styles.modelsNote}>{unsupportedType}</p>}
          </SpotlightCard>
        </div></div>}
    </>
  );

  return <>
    {header}

    <ContentSwap id="models" placeholder={modelsPlaceholder}>
      {modelsBody}
    </ContentSwap>

    {providerDialog && <ProviderDialog agentId={providerDialog.agentId} pluginConfig={providerDialog.config} messages={messages} modelType={type} initialTemplateKey={providerDialog.initialTemplateKey} provider={providerDialog.provider} deleting={providerDialog.deleting} busy={busy} onClose={closeProvider} onSave={saveProvider} />}
    {agent && picking && <ModelPickerDialog agentId={agent.ID} pluginConfig={picking.config} provider={picking.provider} type={picking.type} labels={labels} busy={busy} onClose={() => setPicking(null)} onSave={patch => save(patch, { base: picking.config })} />}
    {editing && <ModelDialog messages={messages} key={editing.model.name} model={editing.model} capability={capabilityFor(editing.model)} typeLabel={labels[editing.model.type]} pluginConfig={editing.config} busy={busy} error={null} onClose={() => setEditing(null)} onSave={(patch, name, provider) => save(patch, { base: editing.config, provider, focus: modelActionsID(name) })} />}
    {deleting && <ConfirmDialog open tone="danger" pending={busy} onOpenChange={open => { if (!open) setDeleting(null); }} title={ui.deleteModelConfirmTitle} confirmLabel={ui.deleteModelConfirm}
      onConfirm={() => void save(buildDeleteModelPatch(deleting.config, deleting.model.name), { base: deleting.config, focus: PROVIDER_HEADING_ID })}>
      <p className={styles.mono}>{deleting.model.name} ({deleting.model.model})</p>
      {checkModelReferences(deleting.model.name, editingConfig(deleting.config)).length > 0 && <div className={styles.warning} role="alert">
        <p className={styles.warningText}>{ui.deleteModelReferencedWarning}</p>
        <ul className={styles.warningList}>{checkModelReferences(deleting.model.name, editingConfig(deleting.config)).map(location => <li key={location}><code>{location}</code></li>)}</ul>
      </div>}
    </ConfirmDialog>}
    {discardingPending && (
      <ConfirmDialog
        open
        tone="danger"
        pending={busy}
        title={ui.discardPending}
        confirmLabel={ui.discardPending}
        onOpenChange={open => { if (!open && !busy) setDiscardingPending(null); }}
        onConfirm={() => void discardPending()}
      >
        <p className="text-sm leading-relaxed text-[var(--color-ink-muted)]">{ui.discardPendingConfirm}</p>
      </ConfirmDialog>
    )}
    {actions.dialogs}
  </>;
}
