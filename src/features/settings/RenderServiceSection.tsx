import { useCallback, useState, type FormEvent, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getRenderSettings, revealRenderToken, setRenderSettings, testRender, type RenderSettings, type RenderTestResult } from '../../api/core';
import { SecretInput } from '../../components/SecretInput';
import { useSecretReveal } from '../../components/SecretReveal';
import { useCurrentDraftScope, useDraft } from '../../components/UnsavedChanges';
import { useUI } from '../../i18n/UI';
import { isSecretSet } from '../../schema/patch';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/EmptyState';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/toast';

const renderSettingsKey = ['core-render'];

export function RenderServiceSection(): JSX.Element {
  const ui = useUI();
  const client = useQueryClient();
  const drafts = useCurrentDraftScope();
  const render = useQuery({ queryKey: renderSettingsKey, queryFn: getRenderSettings });
  const [enabled, setEnabled] = useState<boolean>();
  const [endpoint, setEndpoint] = useState<string>();
  const [token, setToken] = useState('');
  const [revealedToken, setRevealedToken] = useState<string>();
  const secrets = useSecretReveal('render', (_, secret) => revealRenderToken(secret));
  const [clearToken, setClearToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<RenderTestResult>();
  const tokenSet = isSecretSet(render.data?.token);
  const patch = {
    enabled: enabled === render.data?.enabled ? undefined : enabled,
    endpoint: endpoint === render.data?.endpoint ? undefined : endpoint,
    token: clearToken ? null : token || undefined,
  };
  const changed = Object.values(patch).some(value => value !== undefined);
  const isEnabled = enabled ?? render.data?.enabled ?? false;
  const stages = {
    config: ui.renderStageConfig, connect: ui.renderStageConnect, health: ui.renderStageHealth,
    capability: ui.renderStageCapability, request: ui.renderStageRequest, auth: ui.renderStageAuth,
    input: ui.renderStageInput, render: ui.renderStageRender, response: ui.renderStageResponse,
  };

  const resetDraft = useCallback((): void => {
    setToken('');
    setRevealedToken(undefined);
    setClearToken(false);
    setEnabled(undefined);
    setEndpoint(undefined);
  }, []);

  const commitSave = async (): Promise<boolean> => {
    if (!changed || saving || testing) return false;
    setSaving(true);
    try {
      await setRenderSettings(patch);
      // 在途查询仍对应旧设置；先取消并写入已保存的值，回读失败时表单也与 Core 一致。
      await client.cancelQueries({ queryKey: renderSettingsKey });
      client.setQueryData<RenderSettings>(renderSettingsKey, current => current && {
        enabled: patch.enabled ?? current.enabled,
        endpoint: patch.endpoint ?? current.endpoint,
        token: patch.token === undefined ? current.token : { $secret_set: patch.token !== null },
      });
      setResult(undefined);
      resetDraft();
      toast.success(ui.saveSuccess);
      await client.invalidateQueries({ queryKey: renderSettingsKey });
      return true;
    } catch (error) {
      toast.error(error);
      return false;
    } finally {
      setSaving(false);
    }
  };

  useDraft(changed, { save: commitSave, discard: resetDraft });

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    drafts.save();
  }

  async function test(): Promise<void> {
    setTesting(true);
    try {
      setResult(await testRender());
    } catch (error) {
      setResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setTesting(false);
    }
  }

  return (
    <section aria-labelledby="render-service" className="min-w-0 space-y-3 pb-4 text-sm text-[var(--color-ink)] [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-3">
        <h3 id="render-service" className="font-semibold">{ui.renderService}</h3>
        {render.data && (
          <Switch aria-labelledby="render-service" checked={isEnabled} disabled={saving || testing} onCheckedChange={setEnabled} />
        )}
      </div>
      {render.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-[var(--color-danger)]">
          <span>{render.error.message}</span>
          <Button size="sm" variant="ghost" onClick={() => void render.refetch()}>{ui.retry}</Button>
        </div>
      )}
      {render.data ? (
        <>
          {isEnabled ? (
            <>
              <form className="w-full" onSubmit={handleSubmit}>
                <fieldset className="max-w-lg min-w-0 space-y-3" disabled={saving || testing}>
                  <div className="space-y-1 text-xs text-[var(--color-ink-muted)]">
                    <label htmlFor="render-endpoint" className="block">{ui.renderEndpoint}</label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        id="render-endpoint"
                        className="alona-input min-w-0 flex-1 font-mono text-xs"
                        value={endpoint ?? render.data.endpoint}
                        placeholder={ui.renderEndpointExample}
                        spellCheck={false}
                        onChange={event => setEndpoint(event.target.value)}
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="shrink-0 sm:h-9"
                        loading={testing}
                        disabled={!render.data || changed || saving}
                        onClick={test}
                      >
                        {ui.renderTest}
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1 text-xs text-[var(--color-ink-muted)]">
                    <span className="block">{ui.renderToken} · {tokenSet ? ui.secretSet : ui.secretUnset}</span>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <SecretInput
                        label={ui.renderToken}
                        className="alona-input w-full font-mono text-xs"
                        value={clearToken ? '' : token || render.data.token}
                        revealed={revealedToken}
                        placeholder={clearToken ? ui.renderTokenWillClear : undefined}
                        disabled={clearToken}
                        onReveal={async () => setRevealedToken(await secrets.reveal([]))}
                        onChange={value => {
                          setRevealedToken(undefined);
                          setToken(value);
                        }}
                      />
                      {tokenSet && (
                        <Button type="button" size="sm" className="shrink-0 sm:h-9" onClick={() => setClearToken(current => !current)}>
                          {clearToken ? ui.cancel : ui.renderTokenClear}
                        </Button>
                      )}
                    </div>
                  </div>
                </fieldset>
              </form>
              <div aria-live="polite" className="space-y-2 text-xs">
                {result && (
                  <div className="space-y-2.5 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-2)]/60 p-3.5">
                    <h4 className="font-semibold text-[var(--color-ink)]">{ui.renderLastTest}</h4>
                    {result.ok ? (
                      <figure className="space-y-2.5">
                        <figcaption className="text-[var(--color-ink-muted)]">
                          {ui.renderSuccess} · {result.image.width} × {result.image.height} px{result.duration_ms !== undefined && ` · ${result.duration_ms} ms`}
                        </figcaption>
                        <img
                          className="h-auto max-w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] shadow-sm"
                          alt={ui.renderPreview}
                          src={`data:${result.image.media_type};base64,${result.image.data_base64}`}
                        />
                      </figure>
                    ) : (
                      <p role="alert" className="whitespace-pre-wrap text-[var(--color-danger)]">{result.error_stage && stages[result.error_stage]} {result.error}</p>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--color-ink-muted)]">{ui.renderDisabled}</p>
          )}
        </>
      ) : render.isPending ? <Skeleton height={80} /> : null}
      {secrets.dialog}
    </section>
  );
}
