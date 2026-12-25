import { useState, type FormEvent, type JSX } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getRenderSettings, getRenderStatus, revealRenderToken, setRenderSettings, testRender, type RenderSettings, type RenderTestResult } from '../../api/core';
import { SecretInput } from '../../components/SecretInput';
import { useSecretReveal } from '../../components/SecretReveal';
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
  const render = useQuery({ queryKey: renderSettingsKey, queryFn: getRenderSettings });
  const status = useQuery({ queryKey: [...renderSettingsKey, 'status'], queryFn: getRenderStatus });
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
  const service = status.data?.service;
  const chromium = service?.engines?.chromium;
  const descriptions = {
    ready: ui.renderReady, disabled: ui.renderDisabled, unconfigured: ui.renderUnconfigured,
    restricted_unsupported: ui.renderUnsupported, unavailable: ui.renderUnavailable,
  };
  const stages = {
    config: ui.renderStageConfig, connect: ui.renderStageConnect, health: ui.renderStageHealth,
    capability: ui.renderStageCapability, request: ui.renderStageRequest, auth: ui.renderStageAuth,
    input: ui.renderStageInput, render: ui.renderStageRender, response: ui.renderStageResponse,
  };

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!changed || saving || testing) return;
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
      setToken('');
      setRevealedToken(undefined);
      setClearToken(false);
      setEnabled(undefined);
      setEndpoint(undefined);
      toast.success(ui.saveSuccess);
      await client.invalidateQueries({ queryKey: renderSettingsKey });
    } catch (error) {
      toast.error(error);
    } finally {
      setSaving(false);
    }
  }

  async function test(): Promise<void> {
    setTesting(true);
    try {
      setResult(await testRender());
    } catch (error) {
      setResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setTesting(false);
      void status.refetch();
    }
  }

  return (
    <section aria-labelledby="render-service" className="min-w-0 space-y-3 pb-4 text-sm text-[var(--color-ink)] [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-3">
        <h3 id="render-service" className="font-semibold">{ui.renderService}</h3>
        {render.data && (
          <Switch aria-labelledby="render-service" checked={enabled ?? render.data.enabled} disabled={saving || testing} onCheckedChange={setEnabled} />
        )}
      </div>
      {render.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-[var(--color-danger)]">
          <span>{render.error.message}</span>
          <Button size="sm" variant="ghost" onClick={() => void render.refetch()}>{ui.retry}</Button>
        </div>
      )}
      {render.data ? (
        <form className="w-full" onSubmit={save}>
          <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={saving || testing}>
            <label className="block space-y-1 text-xs text-[var(--color-ink-muted)]">
              <span className="block">{ui.renderEndpoint}</span>
              <input
                className="alona-input w-full font-mono text-xs"
                value={endpoint ?? render.data.endpoint}
                placeholder={ui.renderEndpointExample}
                spellCheck={false}
                onChange={event => setEndpoint(event.target.value)}
              />
            </label>
            <div className="space-y-1 text-xs text-[var(--color-ink-muted)]">
              <span className="block">{ui.renderToken} · {tokenSet ? ui.secretSet : ui.secretUnset}</span>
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
            </div>
            <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
              {tokenSet && (
                <Button type="button" size="sm" onClick={() => setClearToken(current => !current)}>
                  {clearToken ? ui.cancel : ui.renderTokenClear}
                </Button>
              )}
              <Button type="submit" size="sm" variant="primary" loading={saving} disabled={!changed}>
                {ui.save}
              </Button>
            </div>
          </fieldset>
        </form>
      ) : render.isPending ? <Skeleton height={80} /> : null}
      <div className="space-y-2 rounded-lg bg-[var(--color-surface-2)] p-3 text-xs leading-relaxed">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold">{ui.renderStatus}</h4>
          <Button size="sm" variant="ghost" loading={status.isFetching} disabled={saving} onClick={() => void status.refetch()}>{ui.refresh}</Button>
        </div>
        <div aria-live="polite" className="min-h-[2.75rem] space-y-1">
          {status.error ? <p role="alert">{status.error.message}</p> : status.data ? (
            <>
              <p>{descriptions[status.data.status]}</p>
              {service && (
                <p className="flex flex-wrap gap-x-4 text-[var(--color-ink-muted)]">
                  <span>{ui.version}: {service.version || ui.renderNotReported}</span>
                  <span>{ui.renderChromium}: {chromium?.state || ui.renderNotReported}</span>
                  <span>{ui.renderRestricted}: {service.capabilities?.includes('restricted') ? ui.renderSupported : ui.renderNotSupported}</span>
                </p>
              )}
              {chromium?.error && <p className="whitespace-pre-wrap text-[var(--color-danger)]">{chromium.error}</p>}
              {status.data.error && (
                <p className="whitespace-pre-wrap text-[var(--color-danger)]">{status.data.error_stage && stages[status.data.error_stage]} {status.data.error}</p>
              )}
            </>
          ) : ui.loading}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" loading={testing} disabled={!render.data || changed || saving} aria-describedby={changed ? 'render-save-first' : undefined} onClick={test}>
            {ui.renderTest}
          </Button>
          {changed && <span id="render-save-first" role="status">{ui.renderSaveFirst}</span>}
        </div>
      </div>
      <div aria-live="polite" className="space-y-2 text-xs">
        {result && (
          <>
            <h4 className="font-semibold">{ui.renderLastTest}</h4>
            {result.ok ? (
              <figure className="space-y-2">
                <figcaption>{ui.renderSuccess} · {result.image.width} × {result.image.height} px{result.duration_ms !== undefined && ` · ${result.duration_ms} ms`}</figcaption>
                <img className="h-auto max-w-full rounded-lg" alt={ui.renderPreview} src={`data:${result.image.media_type};base64,${result.image.data_base64}`} />
              </figure>
            ) : (
              <p role="alert" className="whitespace-pre-wrap text-[var(--color-danger)]">{result.error_stage && stages[result.error_stage]} {result.error}</p>
            )}
          </>
        )}
      </div>
      {secrets.dialog}
    </section>
  );
}
