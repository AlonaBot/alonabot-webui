import { useInstanceResource, useResources } from '@/queries/resources';
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type JSX, type MouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, Plus, Power } from 'lucide-react';
import { listChats } from '@/api/conversations';
import { changeInstance, getInstanceConfig, listInstances, pruneInstanceConfig, revealInstanceSecret, updateInstanceConfig, type AdapterInstance } from '@/api/instances';
import { listInstanceOptions, resolveInstanceOptions } from '@/api/config';
import { ConfigForm } from '@/components/ConfigForm';
import { DraftScopeProvider, LeavePrompt, useCurrentDraftScope, useDraft, useDraftScope, type FormDraft, type FormDraftOwner } from '@/components/UnsavedChanges';
import { useUISettings } from '@/shell/settings';
import { changePackage, pluginExampleURL } from '@/api/packages';
import { getProfileAssignments, listProfiles } from '@/api/profiles';
import { useUI } from '@i18n/UI';
import { installed, usePackages } from '@/queries/packages';
import { useInstances } from '@/queries/plugins';
import { PageHeader } from '@/shell/PageHeader';
import { SearchContext } from '@/shell/search';
import { Button } from '@/ui/Button';
import { ContentSwap, useLoadingPlaceholder } from '@/ui/ContentSwap';
import { ConfirmDialog } from '@/ui/Dialog';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { Pagination } from '@/ui/Pagination';
import { Sheet } from '@/ui/Sheet';
import { toast } from '@/ui/toast';
import { usePackageActions } from '@/features/plugins/usePackageActions';
import { AddAccountDialog, adapterFieldMessages, adapterLabel, officialAdapters } from './AddAccountDialog';
import { AccountAvatar, AccountCard, AccountCardFrame, AccountIssueLine, AccountStatus, type AccountIssue } from './AccountCard';
import { AccountSessionsDialog } from './AccountSessionsDialog';
import { adapterReady } from './accountState';
import { instanceConfigForSave } from './instanceConfig';
import styles from './Accounts.module.css';

const pageSize = 12;

/** PendingPlaceholder 在异步查询尚未返回时向 ContentSwap 登记占位，避免首屏分阶段撑开。 */
function PendingPlaceholder(): null {
  useLoadingPlaceholder();
  return null;
}

/** 机器人账号：每个适配器实例一张卡片，显示运行状态、最近会话或报错，并可直接启停和更换配置文件。 */
export function AccountsPage(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const { register } = useContext(SearchContext);
  const actions = usePackageActions();
  const packagesQuery = usePackages();
  const packages = installed(packagesQuery.data);
  const instances = useInstances();
  // 提前取好各平台的表单定义，打开弹窗和切换平台时无需等待。
  useResources(packages.some(pkg => pkg.Role === 'adapter'));
  const chats = useQuery({ queryKey: ['chats'], queryFn: listChats });
  const profiles = useQuery({ queryKey: ['profiles'], queryFn: listProfiles });
  const assignments = useQuery({ queryKey: ['profile-assignments'], queryFn: getProfileAssignments });
  const [adding, setAdding] = useState(false);
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState<AdapterInstance | null>(null);
  const [inspecting, setInspecting] = useState<{ instance: AdapterInstance; view: 'connection' | 'sessions' } | null>(null);

  useEffect(() => register([{ id: 'accounts-add', title: ui.addAccount, section: ui.searchActions, icon: Plus, keywords: ['add', 'account', 'bot'], run: () => setAdding(true) }]), [register, ui]);

  const list = instances.data ?? [];
  const pages = Math.max(1, Math.ceil((list.length + 1) / pageSize));
  const current = Math.min(page, pages);
  const directory = chats.data && profiles.data && assignments.data ? { chats: chats.data, profiles: profiles.data, assignments: assignments.data } : undefined;
  const directoryError = chats.error ?? profiles.error ?? assignments.error;
  const directoryIssue = !directory && directoryError ? {
    text: directoryError.message,
    action: <Button size="sm" variant="ghost" onClick={() => Promise.all([chats, profiles, assignments].filter(query => query.isError).map(query => query.refetch()))}>{ui.retry}</Button>,
  } : null;
  // 弹窗跟随最新的账号状态；账号暂时不在列表里时沿用打开时的内容，避免丢掉未保存的修改。
  const inspected = inspecting && (list.find(item => item.instance_id === inspecting.instance.instance_id) ?? inspecting.instance);

  const change = async (action: 'start' | 'stop' | 'delete', instance: AdapterInstance) => {
    setPending(previous => new Set(previous).add(instance.instance_id));
    if (action !== 'delete') client.setQueryData<AdapterInstance[]>(['instances'], items => items?.map(item => item.instance_id === instance.instance_id ? { ...item, state: action === 'start' ? 'running' : 'stopped' } : item));
    try {
      await changeInstance(action, instance.instance_id);
      if (action === 'delete') toast.success(ui.accountDeleted.replace('{name}', instance.instance_id));
    } catch (error) {
      toast.error(error);
    } finally {
      setPending(previous => { const next = new Set(previous); next.delete(instance.instance_id); return next; });
      void client.invalidateQueries({ queryKey: ['instances'] });
    }
  };

  /** 从账号卡片重新安装适配器：装好后一并启用，账号随即恢复运行。 */
  const reinstall = async (repo: string, packageID: string) => {
    if (!await actions.install({ Source: repo })) return;
    try { await changePackage('enable', packageID); }
    catch (error) { toast.error(error); }
  };

  /** 适配器组件停用或未安装时给出提示与一键处理，否则返回账号自己的报错。 */
  const accountIssue = (instance: AdapterInstance): AccountIssue | null => {
    const label = adapterLabel(ui, instance.adapter_id);
    if (instance.package_state === 'disabled') {
      const pkg = packages.find(item => item.ID === instance.package_id);
      return { text: ui.adapterDisabledNotice.replace('{name}', label), action: pkg && <Button size="sm" variant="soft" icon={<Power size={14} />} onClick={() => actions.toggle(pkg)}>{ui.actionEnable}</Button> };
    }
    if (instance.package_state === 'not_installed') {
      const repo = officialAdapters.find(item => item.adapterID === instance.adapter_id)?.repo;
      return { text: ui.adapterMissingNotice.replace('{name}', label), action: repo && <Button size="sm" variant="soft" icon={<Download size={14} />} loading={actions.busy.has(repo)} onClick={() => reinstall(repo, instance.package_id)}>{ui.actionInstall}</Button> };
    }
    return instance.safe_error ? { text: instance.safe_error } : null;
  };

  return <>
    <PageHeader right={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>{ui.addAccount}</Button>} />
    <ContentSwap
      id="accounts"
      placeholder={
        <div className={styles.grid}>
          {Array.from({ length: 2 }, (_, i) => (
            <AccountCardFrame key={i}>
              <Skeleton height={40} width="60%" />
              <Skeleton height={14} />
              <Skeleton height={28} width="45%" />
            </AccountCardFrame>
          ))}
        </div>
      }
    >
      {packagesQuery.isPending && <PendingPlaceholder />}
      {instances.isError && !instances.data
        ? <EmptyState tone="error" icon={<AlertTriangle size={22} />} title={ui.accountsLoadFailed} description={instances.error.message}
          action={<Button variant="primary" onClick={() => instances.refetch()}>{ui.retry}</Button>} />
        : <div className={styles.grid}>
          {instances.isPending && <PendingPlaceholder />}
          {list.slice((current - 1) * pageSize, current * pageSize).map(instance => {
            const { instance_id: id } = instance;
            return <AccountCard key={id} instance={instance} directory={directory} directoryIssue={directoryIssue}
              issue={accountIssue(instance)} pending={pending.has(id)} onPower={on => void change(on ? 'start' : 'stop', instance)}
              onConnection={() => setInspecting({ instance, view: 'connection' })} onSessions={() => setInspecting({ instance, view: 'sessions' })}
              onDelete={() => setDeleting(instance)} />;
          })}
          {!instances.isPending && (
            <AddAccountCard
              label={ui.addAccount}
              hint={list.length === 0 ? ui.addAccountHint : undefined}
              onClick={() => setAdding(true)}
            />
          )}
        </div>}
      <Pagination page={current} total={list.length + 1} size={pageSize} onChange={setPage} />
    </ContentSwap>

    {adding && <AddAccountDialog packages={packages} onClose={() => setAdding(false)} />}
    {deleting && <ConfirmDialog open tone="danger" onOpenChange={open => { if (!open) setDeleting(null); }} title={ui.deleteAccountTitle.replace('{name}', deleting.instance_id)}
      description={ui.deleteAccountDesc} confirmLabel={ui.actionDelete} onConfirm={() => { const target = deleting; setDeleting(null); void change('delete', target); }} />}
    {inspecting?.view === 'connection' && inspected && <ConnectionDialog instance={inspected} issue={accountIssue(inspected)} onClose={() => setInspecting(null)} />}
    {inspecting?.view === 'sessions' && inspected && directory && <AccountSessionsDialog instance={inspected} directory={directory} onClose={() => setInspecting(null)} />}
    {actions.dialogs}
  </>;
}

function AddAccountCard({ label, hint, onClick }: { label: string; hint?: string; onClick: () => void }): JSX.Element {
  const handleMove = (event: MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--spot-x', `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty('--spot-y', `${event.clientY - rect.top}px`);
  };
  return (
    <button type="button" className={styles.add} onMouseMove={handleMove} onClick={onClick}>
      <span className={styles.addSpotlight} aria-hidden="true" />
      <span className={styles.addIconWrap} aria-hidden="true">
        <span className={styles.addRipple} />
        <span className={styles.addIcon}>
          <Plus size={20} className={styles.addPlus} />
        </span>
      </span>
      <span className={styles.addLabel}>{label}</span>
      {hint && <small className={styles.addHint}>{hint}</small>}
    </button>
  );
}

interface ConnectionDialogProps {
  readonly issue: AccountIssue | null;
  readonly instance: AdapterInstance;
  readonly onClose: () => void;
}

/** 连接设置弹窗：与添加账号复用同一套表单，保存后以新配置重启该账号；有未保存的修改时在底部询问。 */
function ConnectionDialog(props: ConnectionDialogProps): JSX.Element {
  const drafts = useDraftScope();
  return <DraftScopeProvider scope={drafts} inline><ConnectionSheet key={props.instance.instance_id} {...props} /></DraftScopeProvider>;
}

function ConnectionSheet({ instance, issue, onClose }: ConnectionDialogProps): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const { locale } = useUISettings();
  const client = useQueryClient();
  const formId = useId();
  const config = useQuery({ queryKey: ['instance-config', instance.instance_id], queryFn: () => getInstanceConfig(instance.instance_id), gcTime: 0, refetchOnWindowFocus: false });
  const schema = useInstanceResource(instance.package_id, locale);
  const readSecret = useCallback((signal: AbortSignal, path: string[]) => revealInstanceSecret(instance.instance_id, path, signal), [instance.instance_id]);
  const [busy, setBusy] = useState(false);
  // 表单以打开时读到的配置为准，每次写入后换成最新配置并重建表单。
  const [saved, setSaved] = useState<{ revision: number; data?: Awaited<ReturnType<typeof getInstanceConfig>> }>({ revision: 0 });
  const data = saved.data ?? config.data;
  /** Core 只保存配置，不会应用到运行中的账号；已停用的账号保持停用。 */
  const saveAndRestart = async (next: Record<string, unknown>): Promise<void> => {
    const before = (await listInstances()).find(item => item.instance_id === instance.instance_id);
    await updateInstanceConfig(instance.instance_id, next);
    if (before?.package_state !== 'enabled' || before.state === 'stopped') {
      toast.success(ui.accountConfigSaved);
      return;
    }
    try {
      if (before.state !== 'failed') await changeInstance('stop', instance.instance_id);
      await changeInstance('start', instance.instance_id);
      toast.success(ui.accountConfigSaved);
    } catch (error) {
      toast.error(error, ui.accountRestartFailed);
    }
  };
  const run = async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      const latest = await config.refetch();
      setSaved(previous => ({ revision: previous.revision + 1, data: latest.isSuccess ? latest.data : undefined }));
      void client.invalidateQueries({ queryKey: ['instances'] });
      return true;
    } catch (error) {
      toast.error(error);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const form = useRef<FormDraft>(null);
  const [dirty, setDirty] = useState(false);
  const save = async (): Promise<boolean> => {
    const patch = form.current?.patch();
    if (!data || !patch) return false;
    const next = instanceConfigForSave(data.config, patch, schema.data?.instance_schema);
    return run(() => saveAndRestart(next));
  };
  useDraft(dirty, { save, discard: () => form.current?.reset() });
  const latestSave = useRef(save);
  useLayoutEffect(() => { latestSave.current = save; });
  // 没有修改时也能保存，用来让连接失败的账号按原配置重新启动。
  const draft = useMemo<FormDraftOwner>(() => ({ form, onDirtyChange: setDirty, save: () => void latestSave.current() }), []);
  const close = (): void => { drafts.guard(onClose); };
  const options = useMemo(() => ({
    list: (path: string, q: string) => listInstanceOptions(instance.instance_id, path, q, locale),
    resolve: (path: string, values: string[]) => resolveInstanceOptions(instance.instance_id, path, values, locale),
  }), [instance.instance_id, locale]);
  useEffect(() => {
    if (dirty && schema.error && schema.data) toast.error(schema.error);
  }, [dirty, schema.error, schema.data]);
  const error = config.error ?? (dirty && schema.data ? null : schema.error);
  const ready = Boolean(data && schema.data && !error);

  return (
    <Sheet
      open
      onOpenChange={open => { if (!open && !busy) close(); }}
      centered
      dismissible={!busy}
      title={
        <span className="flex items-center gap-2.5">
          <AccountAvatar instance={instance} size={32} />
          <span className="truncate">{ui.accountConnectionTitle.replace('{name}', instance.instance_id)}</span>
        </span>
      }
      description={<AccountStatus instance={instance} />}
      footer={drafts.asking ? <LeavePrompt scope={drafts} /> : (
        <>
          {dirty && <Button variant="secondary" onClick={drafts.discard} disabled={busy}>{ui.discardChanges}</Button>}
          <Button type="submit" form={formId} variant="primary" loading={busy} disabled={!ready}>
            {adapterReady(instance) && instance.state !== 'stopped' ? ui.saveAndReconnect : ui.saveChanges}
          </Button>
        </>
      )}
    >
      {issue && <div className="mb-4"><AccountIssueLine issue={issue} danger={adapterReady(instance) && instance.state === 'failed'} /></div>}
      {error ? (
        <EmptyState
          tone="error"
          icon={<AlertTriangle size={22} />}
          title={ui.configLoadFailed}
          description={error.message}
          action={
            <Button size="sm" onClick={() => Promise.all([config.refetch(), schema.refetch()])}>
              {ui.retry}
            </Button>
          }
        />
      ) : !data || !schema.data ? (
        <div className="space-y-3">
          <Skeleton height={44} />
          <Skeleton height={44} />
          <Skeleton height={96} />
        </div>
      ) : (
        <div className={styles.form}>
          {data.corrections.length > 0 && (
            <div className={styles.notice} data-tone="warning">
              <strong>{ui.corrections}</strong>
              <ul className={styles.noticeList}>
                {data.corrections.map(item => (
                  <li key={item.path}>
                    <code className="alona-code">{item.path}</code> {ui[item.reason]}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.unknown.length > 0 && (
            <div className={styles.notice} data-tone="danger">
              <strong>{ui.unknownKeys}</strong>
              <ul className={styles.noticeList}>
                {data.unknown.map(key => (
                  <li key={key}>
                    <code className="alona-code">{key}</code>
                  </li>
                ))}
              </ul>
              <Button size="sm" variant="danger" loading={busy} onClick={() => drafts.guard(() => void run(async () => { await pruneInstanceConfig(instance.instance_id); toast.success(ui.pruneDone); }))}>
                {ui.pruneConfig}
              </Button>
            </div>
          )}
          <fieldset disabled={busy} className={styles.schema}>
            <ConfigForm
              key={saved.revision}
              draft={draft}
              formId={formId}
              layout="compact"
              searchable
              schema={schema.data.instance_schema}
              value={data.config}
              messages={adapterFieldMessages(ui, instance.adapter_id, schema.data.config)}
              options={options}
              exampleImageURL={image => pluginExampleURL(instance.package_id, image)}
              readSecret={readSecret}
            />
          </fieldset>
        </div>
      )}
    </Sheet>
  );
}
