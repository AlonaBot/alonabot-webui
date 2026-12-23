import { useId, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Download, MessageCircle, Send } from 'lucide-react';
import { isConfirmationError } from '../../api/client';
import { assignInstanceProfile, listProfiles } from '../../api/profiles';
import { createInstance, getInstanceSchema, listInstances } from '../../api/instances';
import { pluginExampleURL, type Package } from '../../api/packages';
import { ConfigForm, schemaDefaults } from '../../components/ConfigForm';
import { DraftScopeProvider, useCurrentDraftScope, useDraft, useDraftScope, type FormDraft, type FormDraftOwner } from '../../components/UnsavedChanges';
import { applyMergePatch } from '../plugins/pluginConfig';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { ConfirmDialog, Dialog } from '../../ui/Dialog';
import { EmptyState, Skeleton } from '../../ui/EmptyState';
import { Input } from '../../ui/Input';
import { RadioGroup } from '../../ui/RadioGroup';
import { Select } from '../../ui/Select';
import { toast } from '../../ui/toast';
import { profileLabel } from '../profiles/profileLabel';
import { usePackageActions } from '../plugins/usePackageActions';
import { AccountSettingsPage } from './AccountSettingsPage';
import styles from './Accounts.module.css';


/** 官方适配器：未安装时也列在选项里，选中后可一键安装再继续填写。 */
export const officialAdapters = [
  { adapterID: 'telegram', repo: 'AlonaBot/alonabot-adapter-telegram' },
  { adapterID: 'onebot11', repo: 'AlonaBot/alonabot-adapter-onebot11' },
  { adapterID: 'qq', repo: 'AlonaBot/alonabot-adapter-qq' },
] as const;

/** adapterLabel 返回官方适配器面向用户的名称，其他适配器显示自己的标识。 */
export function adapterLabel(ui: Record<string, string>, adapterID: string): string {
  return { telegram: ui.adapterTelegram, onebot11: ui.adapterOneBot, qq: ui.adapterQQ }[adapterID] ?? adapterID;
}

export type AdapterBrandTone = 'telegram' | 'qq' | 'default';

/** 依据适配器标识归类品牌色调，用于账号卡片的图标、纹理与水印装饰。 */
export function adapterBrandTone(adapterID: string): AdapterBrandTone {
  const normalized = adapterID.toLowerCase();
  if (normalized === 'telegram') return 'telegram';
  if (normalized === 'onebot11' || normalized === 'qq' || normalized.includes('qq')) return 'qq';
  return 'default';
}

export function AdapterIcon({ adapterID, size = 22 }: { adapterID: string; size?: number }): JSX.Element {
  const tone = adapterBrandTone(adapterID);
  if (tone === 'telegram') return <Send size={size} className={styles.telegram} aria-hidden />;
  if (tone === 'qq') return <Bot size={size} className={styles.qq} aria-hidden />;
  return <MessageCircle size={size} className={styles.defaultBrand} aria-hidden />;
}

/** 官方 Adapter 的配置字段用面向用户的名称；其他 Adapter 沿用自己的 Schema 文案。 */
export function adapterFieldMessages(ui: Record<string, string>, adapterID: string): Record<string, unknown> {
  return { config: adapterID === 'telegram'
    ? { token: { description: ui.botToken }, api_base_url: { description: ui.apiBaseURL }, proxy_mode: { description: ui.proxyMode, labels: [ui.proxyModeNone, ui.proxyModeCore, ui.proxyModeCustom] }, proxy: { description: ui.proxyURL },
      file_base_url: { description: ui.fileBaseURL, hint: ui.fileBaseURLHint }, auto_sync_commands: { description: ui.autoSyncCommands, hint: ui.autoSyncCommandsHint },
      clear_commands_on_disable: { description: ui.clearCommandsOnDisable, hint: ui.clearCommandsOnDisableHint } }
    : adapterID === 'onebot11' ? { ws_url: { description: ui.webSocketURL }, access_token: { description: ui.accessToken, hint: ui.accessTokenHint },
      mode: { description: ui.connectionMode, labels: [ui.connectionModeForward, ui.connectionModeReverse] }, self_id: { description: ui.selfID },
      media_url_base: { description: ui.mediaURLBase, hint: ui.mediaURLBaseHint },
      media_dir: { description: ui.mediaDir, hint: ui.mediaDirHint, items: { local: { description: ui.mediaDirLocal }, remote: { description: ui.mediaDirRemote, hint: ui.mediaDirRemoteHint } } } }
    : adapterID === 'qq' ? { app_id: { description: ui.qqAppID }, app_secret: { description: ui.qqAppSecret },
      mode: { description: ui.qqMode, hint: ui.qqModeHint, labels: ['Webhook', 'WebSocket'] }, sandbox: { description: ui.qqSandbox },
      guild_messages: { description: ui.qqGuildMessages, labels: [ui.qqGuildMentions, ui.qqGuildAll] } } : {} };
}

interface AddAccountDialogProps {
  readonly packages: readonly Package[];
  readonly onClose: () => void;
}

/**
 * 添加机器人账号：选适配器 → 填名称与适配器表单 → 选配置文件。
 * 账号建好后再指定配置文件；后一步失败时账号保留并提示。
 */
export function AddAccountDialog(props: AddAccountDialogProps): JSX.Element {
  const drafts = useDraftScope();
  return <DraftScopeProvider scope={drafts}><AddAccountForm {...props} /></DraftScopeProvider>;
}

function AddAccountForm({ packages, onClose }: AddAccountDialogProps): JSX.Element {
  const ui = useUI();
  const drafts = useCurrentDraftScope();
  const client = useQueryClient();
  const actions = usePackageActions();
  const formId = useId();
  const nameId = useId();
  const adapters = packages.filter(item => item.Role === 'adapter');
  const choices = useMemo(() => {
    const list = adapters.map(item => ({ adapterID: item.AdapterID, pkg: item as Package | undefined, repo: '' }));
    for (const official of officialAdapters) if (!list.some(item => item.adapterID === official.adapterID)) list.push({ adapterID: official.adapterID, pkg: undefined, repo: official.repo });
    return list;
  }, [adapters]);
  const [adapterID, setAdapterID] = useState(choices[0]?.adapterID ?? '');
  const choice = choices.find(item => item.adapterID === adapterID);
  const pkg = choice?.pkg;
  const [name, setName] = useState('');
  const [profile, setProfile] = useState('default');
  const [pending, setPending] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirm, setConfirm] = useState<{ affected: string[]; patch: Record<string, unknown> } | null>(null);

  const schema = useQuery({ queryKey: ['instance-schema', adapterID], queryFn: () => getInstanceSchema(adapterID), enabled: !!choice?.pkg });
  const profiles = useQuery({ queryKey: ['profiles'], queryFn: listProfiles });
  const instanceID = name.trim();
  const messages = adapterFieldMessages(ui, adapterID);
  // 新建表单带上 Schema 缺省值，依赖它的条件字段（如连接模式）一开始就能显示。
  const initial = useMemo(() => schema.data === undefined ? {} : schemaDefaults(schema.data), [schema.data]);
  const settingsPage = choice?.pkg?.pages?.find(page => page.purpose === 'instance_config');
  const formReady = Boolean(choice && pkg && !schema.isPending && !schema.isError && schema.data !== undefined);

  /** 返回账号是否已建好。 */
  const create = async (patch: Record<string, unknown>, confirmed = false): Promise<boolean> => {
    if (!choice?.pkg || !instanceID) return false;
    setPending(true);
    let created = false;
    try {
      const existed = (await listInstances()).some(item => item.instance_id === instanceID);
      let startError: unknown;
      try {
        await createInstance({ package_id: choice.pkg.ID, instance_id: instanceID, config: patch, confirm: confirmed });
      } catch (error) {
        // 账号保存后才启动，启动失败也会报错；此时账号已在列表里，再次添加只会提示重名。
        if (existed || isConfirmationError(error) || !(await listInstances()).some(item => item.instance_id === instanceID)) throw error;
        startError = error;
      }
      created = true;
      if (profile !== 'default') await assignInstanceProfile(instanceID, profile);
      if (startError) toast.error(startError, ui.accountStartFailed.replace('{name}', instanceID));
      else toast.success(ui.accountAdded.replace('{name}', instanceID));
      onClose();
    } catch (error) {
      if (!created && isConfirmationError(error)) setConfirm({ affected: error.affected, patch });
      else if (created) { toast.error(error, ui.accountProfileFailed.replace('{instance}', instanceID)); onClose(); }
      else toast.error(error);
    } finally {
      setPending(false);
      void client.invalidateQueries({ queryKey: ['instances'] });
      void client.invalidateQueries({ queryKey: ['profile-assignments'] });
    }
    return created;
  };

  const nameInput = useRef<HTMLInputElement>(null);
  const form = useRef<FormDraft>(null);
  const [formDirty, setFormDirty] = useState(false);
  const save = async (): Promise<boolean> => {
    if (!instanceID) {
      nameInput.current?.focus();
      return false;
    }
    const patch = form.current?.patch();
    if (!patch) return false;
    const base = form.current?.base;
    return create(base ? (applyMergePatch(base, patch) as Record<string, unknown>) : patch);
  };
  useDraft(name !== '' || profile !== 'default' || formDirty, {
    save,
    discard: () => { setName(''); setProfile('default'); form.current?.reset(); },
  });
  const latestSave = useRef(save);
  useLayoutEffect(() => { latestSave.current = save; });
  const draft = useMemo<FormDraftOwner>(() => ({ form, onDirtyChange: setFormDirty, save: () => void latestSave.current() }), []);
  const close = (): void => drafts.guard(onClose);

  const install = async (): Promise<void> => {
    if (!choice?.repo) return;
    setInstalling(true);
    await actions.install({ Source: choice.repo });
    setInstalling(false);
  };

  return (
    <Dialog
      open
      onOpenChange={open => { if (!open && !pending) close(); }}
      title={ui.addBotAccount}
      dismissible={!pending}
      size="lg"
      footer={
        formReady ? (
          <>
            <Button variant="secondary" onClick={close} disabled={pending}>
              {ui.cancel}
            </Button>
            <Button type="submit" form={formId} variant="primary" loading={pending} disabled={!instanceID}>
              {settingsPage ? ui.save : ui.add}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <section className="space-y-2.5">
          <h3 className="m-0 text-xs font-semibold text-[var(--color-ink-muted)]">{ui.accountSectionPlatform}</h3>
          <RadioGroup
            variant="card"
            columns={Math.min(choices.length, 2)}
            value={adapterID}
            onValueChange={setAdapterID}
            aria-label={ui.selectAdapter}
            options={choices.map(item => ({
              value: item.adapterID,
              label: adapterLabel(ui, item.adapterID),
              icon: <AdapterIcon adapterID={item.adapterID} />,
              description: item.pkg ? undefined : ui.adapterNotInstalled,
            }))}
          />
        </section>

        {!choice ? (
          <EmptyState title={ui.adapterRequired} />
        ) : !pkg ? (
          <div className={styles.installPrompt}>
            <p className={styles.installHint}>{ui.adapterInstallPrompt.replace('{name}', adapterLabel(ui, adapterID))}</p>
            <Button variant="primary" icon={<Download size={16} />} loading={installing} onClick={() => void install()}>
              {ui.installAdapter.replace('{name}', adapterLabel(ui, adapterID))}
            </Button>
          </div>
        ) : schema.isPending ? (
          <div className={styles.formSkeleton}>
            <Skeleton height={40} />
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        ) : schema.isError ? (
          <EmptyState tone="error" title={ui.noInstanceSchema} description={schema.error.message} />
        ) : (
          <>
            <section className="space-y-3 border-t border-[var(--color-line)]/80 pt-4">
              <h3 className="m-0 text-xs font-semibold text-[var(--color-ink-muted)]">{ui.accountSectionBasics}</h3>
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={nameId} className="text-[13px] font-semibold text-[var(--color-ink)]">
                    {ui.instanceName}
                    <span className="alona-required-mark ml-1.5">· {ui.required}</span>
                  </label>
                  <Input
                    ref={nameInput}
                    id={nameId}
                    value={name}
                    placeholder={ui.instanceNamePlaceholder}
                    disabled={pending}
                    onChange={event => setName(event.target.value)}
                    autoFocus
                  />
                  <small className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{ui.instanceNameHint}</small>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-[var(--color-ink)]">{ui.configProfile}</span>
                  <Select
                    variant="outline"
                    size="md"
                    className="h-9 w-full rounded-[var(--radius-sm)]"
                    aria-label={ui.configProfile}
                    value={profile}
                    onValueChange={setProfile}
                    options={(profiles.data ?? [{ id: 'default', name: ui.defaultProfile }]).map(item => ({
                      value: item.id,
                      label: profileLabel(item, ui.defaultProfile),
                    }))}
                  />
                </div>
              </div>
            </section>

            <section className="space-y-3 border-t border-[var(--color-line)]/80 pt-4">
              <h3 className="m-0 text-xs font-semibold text-[var(--color-ink-muted)]">{ui.accountSectionConnection}</h3>
              {adapterID === 'telegram' && <p className={styles.tip}>{ui.botTokenHint}</p>}
              {adapterID === 'qq' && <p className={styles.tip}>{ui.qqAppHint}</p>}
              <fieldset disabled={pending} className={styles.schema}>
                {/* 实例选项端点要求实例已存在，创建前沿用表单的普通文本输入。 */}
                <ConfigForm
                  key={pkg.ID}
                  draft={draft}
                  formId={formId}
                  layout="compact"
                  schema={schema.data}
                  value={initial}
                  messages={messages}
                  exampleImageURL={image => pluginExampleURL(pkg.ID, image)}
                  collapseOptional
                  draftAction={
                    settingsPage &&
                    ((draft, applyPatch) => (
                      <AccountSettingsPage
                        id={pkg.ID}
                        page={settingsPage}
                        mode="create"
                        instanceID={instanceID}
                        schema={schema.data}
                        draft={draft}
                        applyPatch={applyPatch}
                      />
                    ))
                  }
                />
              </fieldset>
            </section>
          </>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={open => { if (!open) setConfirm(null); }}
          title={ui.confirmAffectedTitle}
          description={ui.confirmAffectedDesc}
          confirmLabel={ui.confirmContinue}
          onConfirm={() => { const patch = confirm.patch; setConfirm(null); void create(patch, true); }}
        >
          <ul className={styles.affected}>
            {confirm.affected.map(item => <li key={item}>{item}</li>)}
          </ul>
        </ConfirmDialog>
      )}
      {actions.dialogs}
    </Dialog>
  );
}
