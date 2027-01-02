import { useEffect, useRef, useState, type ChangeEvent, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MessageSquareReply, Plus, RotateCcw, Terminal, X } from 'lucide-react';
import { getProfilePlatform, putProfilePlatform, type ProfilePlatform } from '@/api/profiles';
import { useCurrentDraftScope, useDraft } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { equalConfigValue } from '@/schema/patch';
import { Button } from '@/ui/Button';
import { CodeText } from '@/ui/CodeText';
import { EmptyState, Skeleton } from '@/ui/EmptyState';
import { SpotlightCard } from '@/ui/SpotlightCard';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast';

/** ProfilePlatformSection 负责展示与编辑配置文件的平台命令前缀与消息回复偏好。 */
export function ProfilePlatformSection({ profileID }: { profileID: string }): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const drafts = useCurrentDraftScope();
  const element = useRef<HTMLFormElement>(null);

  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [defaultPlatform, setDefaultPlatform] = useState<ProfilePlatform | null>(null);
  const [currentPlatform, setCurrentPlatform] = useState<ProfilePlatform | null>(null);

  const [prefixes, setPrefixes] = useState<string[] | null>(null);
  const [newPrefix, setNewPrefix] = useState('');
  const [prefixError, setPrefixError] = useState<string | null>(null);

  const [mentionSender, setMentionSender] = useState<boolean | null>(null);
  const [quote, setQuote] = useState<boolean | null>(null);
  const [commandDenied, setCommandDenied] = useState<boolean | null>();
  const [replyPrefix, setReplyPrefix] = useState<string | null>(null);
  const [forwardThreshold, setForwardThreshold] = useState<number | null>(null);

  const show = (platform: ProfilePlatform): void => {
    setPrefixError(null);
    setNewPrefix('');
    setPrefixes(platform.command_prefixes);
    setMentionSender(platform.reply.mention_sender);
    setQuote(platform.reply.quote);
    setCommandDenied(platform.reply.command_denied);
    setReplyPrefix(platform.reply.prefix);
    setForwardThreshold(platform.reply.forward_threshold);
  };

  const loadData = async (): Promise<void> => {
    setLoading(true);
    try {
      const current = await getProfilePlatform(profileID);
      setCurrentPlatform(current);

      let def = current;
      if (profileID !== 'default') {
        def = await getProfilePlatform('default');
      }
      setDefaultPlatform(def);

      show(current);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [profileID]);

  const effectivePrefixes = prefixes ?? defaultPlatform?.command_prefixes ?? [];
  const isPrefixOverridden = profileID === 'default' || prefixes !== null;

  const handleAddPrefix = (): void => {
    const candidate = newPrefix;
    setPrefixError(null);
    const baseList = prefixes ?? [...(defaultPlatform?.command_prefixes ?? [])];
    if (baseList.includes(candidate)) {
      setNewPrefix('');
      return;
    }
    setPrefixes([...baseList, candidate]);
    setNewPrefix('');
  };

  const handleRemovePrefix = (prefixToRemove: string): void => {
    const baseList = prefixes ?? [...(defaultPlatform?.command_prefixes ?? [])];
    if (baseList.length <= 1) {
      setPrefixError(ui.atLeastOnePrefix);
      return;
    }
    setPrefixError(null);
    setPrefixes(baseList.filter(p => p !== prefixToRemove));
  };

  const handleResetPrefixes = (): void => {
    setPrefixError(null);
    setPrefixes(null);
  };

  // 没按回车的前缀也算未保存修改，保存时一并加入。
  const typedPrefix = isPrefixOverridden && newPrefix !== '' && !effectivePrefixes.includes(newPrefix);

  const hasChanges =
    currentPlatform !== null &&
    (typedPrefix ||
      !equalConfigValue(prefixes, currentPlatform.command_prefixes) ||
      mentionSender !== currentPlatform.reply.mention_sender ||
      quote !== currentPlatform.reply.quote ||
      commandDenied !== currentPlatform.reply.command_denied ||
      replyPrefix !== currentPlatform.reply.prefix ||
      forwardThreshold !== currentPlatform.reply.forward_threshold);

  const save = async (): Promise<boolean> => {
    if (!element.current?.reportValidity()) return false;
    const nextPrefixes = typedPrefix ? [...effectivePrefixes, newPrefix] : prefixes;
    if (nextPrefixes === null ? profileID === 'default' : nextPrefixes.length === 0) {
      setPrefixError(ui.atLeastOnePrefix);
      return false;
    }
    const payload: ProfilePlatform = {
      command_prefixes: nextPrefixes,
      reply: {
        mention_sender: mentionSender,
        quote,
        command_denied: commandDenied,
        prefix: replyPrefix,
        forward_threshold: forwardThreshold,
      },
    };

    setBusy(true);
    try {
      await putProfilePlatform(profileID, payload);
      if (profileID === 'default') void client.invalidateQueries({ queryKey: ['default-platform'] });
      setCurrentPlatform(payload);
      show(payload);
      toast.success(ui.saveSuccess);
      await loadData();
      return true;
    } catch (err: unknown) {
      toast.error(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  useDraft(hasChanges, {
    save,
    discard: () => {
      if (currentPlatform) show(currentPlatform);
    },
  });

  if (!currentPlatform || !defaultPlatform) {
    return (
      <SpotlightCard className="p-5">
        {loading ? <Skeleton height={160} /> : (
          <EmptyState size="sm" tone="error" title={ui.configLoadFailed}
            action={<Button size="sm" onClick={() => loadData()}>{ui.retry}</Button>} />
        )}
      </SpotlightCard>
    );
  }

  const defMention = defaultPlatform.reply.mention_sender ?? false;
  const defQuote = defaultPlatform.reply.quote ?? false;
  const defPrefix = defaultPlatform.reply.prefix ?? '';
  const defThreshold = defaultPlatform.reply.forward_threshold ?? 0;

  const inheritBadge = (overridden: boolean, onReset: () => void): JSX.Element | null => {
    if (profileID === 'default') return null;
    if (!overridden) {
      return (
        <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-xs font-medium text-[var(--color-ink-muted)]">
          {ui.followDefault}
        </span>
      );
    }
    return (
      <button
        type="button"
        onClick={onReset}
        className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-accent)_35%,transparent)] bg-[var(--color-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-accent-strong)] transition-colors hover:brightness-105 cursor-pointer disabled:cursor-not-allowed"
      >
        <RotateCcw size={11} aria-hidden="true" />
        {ui.followDefault}
      </button>
    );
  };

  return (
    <form
      ref={element}
      onSubmit={event => {
        event.preventDefault();
        drafts.save();
      }}
    >
      <fieldset disabled={busy || loading} className="m-0 space-y-5 border-0 p-0">
        {/* 命令前缀卡片 */}
        <SpotlightCard className="p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
              <Terminal size={16} aria-hidden="true" />
            </span>
            <h3 className="text-base font-semibold text-[var(--color-ink)]">{ui.sectionCommand}</h3>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-sm font-medium text-[var(--color-ink)]">{ui.commandPrefixes}</span>
              {inheritBadge(isPrefixOverridden, handleResetPrefixes)}
            </div>

            <div className="flex flex-col items-stretch gap-2.5 sm:items-end">
              <div className="flex flex-wrap gap-1.5 sm:justify-end">
                {effectivePrefixes.map(prefix => (
                  <span
                    key={prefix}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-[var(--color-surface-2)] py-1 pr-1.5 pl-3 font-mono text-xs font-medium text-[var(--color-ink)]"
                  >
                    <span>{prefix === '' ? ui.emptyCommandPrefix : prefix}</span>
                    {isPrefixOverridden && (
                      <button
                        type="button"
                        aria-label={`${ui.removeRow} ${prefix || ui.emptyCommandPrefix}`}
                        onClick={() => handleRemovePrefix(prefix)}
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--color-ink-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--color-danger)_16%,transparent)] hover:text-[var(--color-danger)] cursor-pointer disabled:cursor-not-allowed"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </span>
                ))}
              </div>

              {!isPrefixOverridden && profileID !== 'default' ? (
                <Button
                  size="sm"
                  variant="soft"
                  icon={<Plus size={14} />}
                  onClick={() => setPrefixes([...effectivePrefixes])}
                >
                  {ui.addPrefix}
                </Button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label={ui.addPrefix}
                    value={newPrefix}
                    placeholder={ui.addPrefix}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setNewPrefix(e.currentTarget.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddPrefix();
                      }
                    }}
                    className="h-9 min-w-[160px] flex-1 rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] px-3 font-mono text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
                  />
                  <Button
                    size="sm"
                    variant="soft"
                    iconOnly
                    aria-label={newPrefix ? ui.addPrefix : ui.emptyCommandPrefix}
                    onClick={handleAddPrefix}
                  >
                    <Plus size={14} />
                  </Button>
                </div>
              )}
            </div>
          </div>

          {prefixError && (
            <p className="alona-form-error mt-3 mb-0" role="alert">
              {prefixError}
            </p>
          )}
        </SpotlightCard>

        {/* 回复设置卡片 */}
        <SpotlightCard className="p-5">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
              <MessageSquareReply size={16} aria-hidden="true" />
            </span>
            <h3 className="text-base font-semibold text-[var(--color-ink)]">{ui.sectionReply}</h3>
          </div>

          <div className="divide-y divide-[var(--color-line)]/70">
            <div className="flex items-center justify-between gap-4 py-3.5 first:pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-[var(--color-ink)]">{ui.mentionSender}</span>
                {inheritBadge(mentionSender !== null, () => setMentionSender(null))}
              </div>
              <Switch
                aria-label={ui.mentionSender}
                checked={mentionSender !== null ? mentionSender : defMention}
                onCheckedChange={setMentionSender}
              />
            </div>

            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-[var(--color-ink)]">{ui.quoteOriginal}</span>
                {inheritBadge(quote !== null, () => setQuote(null))}
              </div>
              <Switch
                aria-label={ui.quoteOriginal}
                checked={quote !== null ? quote : defQuote}
                onCheckedChange={setQuote}
              />
            </div>

            {commandDenied !== undefined && (
              <div className="flex items-center justify-between gap-4 py-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[var(--color-ink)]">{ui.commandDenied}</span>
                    {inheritBadge(commandDenied !== null, () => setCommandDenied(null))}
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-ink-muted)]">{ui.commandDeniedDesc}</p>
                </div>
                <Switch
                  aria-label={ui.commandDenied}
                  checked={commandDenied ?? defaultPlatform.reply.command_denied ?? false}
                  onCheckedChange={setCommandDenied}
                />
              </div>
            )}

            <div className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-[var(--color-ink)]">{ui.replyPrefix}</span>
                {inheritBadge(replyPrefix !== null, () => setReplyPrefix(null))}
              </div>
              <input
                type="text"
                aria-label={ui.replyPrefix}
                placeholder={
                  profileID !== 'default' && replyPrefix === null
                    ? defPrefix || ui.replyPrefixPlaceholder
                    : ui.replyPrefixPlaceholder
                }
                value={replyPrefix !== null ? replyPrefix : defPrefix}
                onChange={e => setReplyPrefix(e.currentTarget.value)}
                className="h-9 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] px-3 font-mono text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)] sm:w-[220px]"
              />
            </div>

            <div className="flex flex-col gap-2.5 py-3.5 last:pb-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-[var(--color-ink)]">{ui.forwardThreshold}</span>
                  {inheritBadge(forwardThreshold !== null, () => setForwardThreshold(null))}
                </div>
                <p className="text-xs text-[var(--color-ink-muted)]"><CodeText text={ui.forwardThresholdDesc} /></p>
              </div>
              <input
                inputMode="numeric"
                pattern="[0-9]*"
                aria-label={ui.forwardThreshold}
                required
                value={forwardThreshold ?? defThreshold}
                onChange={event =>
                  setForwardThreshold(event.target.value === '' ? 0 : Number(event.target.value))
                }
                className="tabular-nums h-9 w-full rounded-xl border border-[var(--color-control-line)] bg-[var(--color-surface-2)] px-3 font-mono text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)] sm:w-[140px]"
              />
            </div>
          </div>
        </SpotlightCard>
      </fieldset>
    </form>
  );
}
