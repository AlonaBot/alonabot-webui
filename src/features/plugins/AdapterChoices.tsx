import { useState, type JSX } from 'react';
import { installPackage, type InstallTarget, type Package } from '../../api/packages';
import { getStore, type StoreEntry } from '../../api/webui';
import { useUI } from '../../i18n/UI';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Dialog } from '../../ui/Dialog';
import { toast } from '../../ui/toast';
import { loadSources, mirrorKey, validRepository } from './storeSources';

export interface Review {
  pkg: Package;
  local: Package[];
  entries: StoreEntry[];
  complete: (selection: InstallTarget[] | null) => void;
}

export const githubPrefix = 'github.com/';
const pageSize = 50;

/** 逐页读取已配置商店，单个来源失败时保留其他来源的候选。 */
export async function adapterEntries(): Promise<StoreEntry[]> {
  const entries: StoreEntry[] = [];
  const mirror = localStorage.getItem(mirrorKey) ?? 'auto';
  for (const source of loadSources()) {
    try {
      let offset = 0;
      while (true) {
        const page = await getStore({ source, mirror, role: 'adapter', sort: 'name', q: '', offset, limit: pageSize, refresh: false });
        if (page.error) toast.error(new Error(page.error));
        entries.push(...page.items);
        offset += page.items.length;
        if (!page.items.length || offset >= page.total) break;
      }
    } catch (error) {
      toast.error(error);
    }
  }
  return entries;
}

/** 展示实际安装目标，按平台核对用户勾选的适配器。 */
export function AdapterChoices({ pkg, local, entries, complete }: Review): JSX.Element {
  const ui = useUI();
  const [selected, setSelected] = useState(new Map<string, Package>());
  const [pending, setPending] = useState('');
  const hints = pkg.Target?.Adapters ?? [];

  async function choose(platform: string, source: string, checked: boolean, version?: string): Promise<void> {
    const next = new Map(selected);
    next.delete(platform);
    if (!checked) return setSelected(next);
    setPending(source);
    try {
      const repo = source.slice(githubPrefix.length);
      if (!source.startsWith(githubPrefix) || !validRepository(repo)) throw new Error(ui.invalidAdapterSource);
      const candidate = await installPackage({ Source: repo, RecommendedVersion: version }, undefined, true);
      if (candidate.Role !== 'adapter' || candidate.AdapterID !== platform || candidate.Source !== source || !candidate.Target) {
        throw new Error(ui.invalidAdapterSource);
      }
      setSelected(next.set(platform, candidate));
    } catch (error) {
      toast.error(error);
    } finally {
      setPending('');
    }
  }

  const targets = Array.from(selected.values()).flatMap(item => item.Target ?? []);
  return <Dialog open title={pkg.Name || pkg.ID} onOpenChange={open => { if (!open) complete(null); }}
    footer={<>
      <Button onClick={() => complete(null)}>{ui.cancel}</Button>
      <Button variant="primary" disabled={!!pending} onClick={() => complete(targets)}>
        {targets.length ? ui.installSelected : hints.length ? ui.onlyPlugin : ui.actionInstall}
      </Button>
    </>}>
    <div className="space-y-1 break-all text-sm">
      <p>{pkg.ID} · {pkg.Version} · {pkg.Role}</p>
      <p>{pkg.Source}</p>
      {pkg.Target?.Commit && <p className="font-mono text-xs">{pkg.Target.Commit}</p>}
      {!!pkg.Target?.Platforms?.length && <p>{pkg.Target.Platforms.join(', ')}</p>}
      {pkg.Affected?.map(item => <p key={item}>{item}</p>)}
    </div>
    {[...new Set(hints.map(h => h.AdapterID))].map(id => {
      const installed = local.find(p => p.AdapterID === id && p.Role === 'adapter' && !p.Uninstalled);
      const rules = hints.filter(h => h.AdapterID === id);
      const repos = entries.filter(e => e.role === 'adapter' && e.adapter_id === id).map(e => githubPrefix + e.repo);
      const sources = new Set(rules.flatMap(h => h.Source ? [h.Source] : repos));
      const range = (source: string) => rules.find(h => h.Source === source)?.Version;
      return <fieldset key={id} className="mt-4 space-y-2 break-all border-t border-[var(--color-line)] pt-3 text-sm">
        <legend className="pr-2 font-semibold">{id}</legend>
        {installed ? <>
          <p>{installed.Source} · {installed.Version} · {installed.Enabled ? ui.adapterPresent : ui.adapterInactive}</p>
          <p>{range(installed.Source) || ui.noVersionRule}</p>
          {pkg.Incompatible?.includes(installed.ID) && <p role="alert" className="text-amber-600">{ui.adapterMismatch}</p>}
        </> : <>
          <p>{sources.size ? ui.adapterMissing : ui.noAdapterCandidate}</p>
          {[...sources].map(source => {
            const candidate = selected.get(id);
            const checked = candidate?.Source === source;
            return <Checkbox key={source} disabled={!!pending} checked={checked}
              onCheckedChange={value => void choose(id, source, value, range(source))}
              label={<>{source} {range(source)} {pending === source && ui.loading}{checked && <strong> · {candidate.Version}</strong>}</>}
              description={<>
                {!repos.includes(source) && <span className="block text-amber-600">{ui.outsideStore}</span>}
                {checked && candidate.Incompatible?.includes(candidate.ID) && <span role="alert" className="block text-amber-600">{ui.adapterMismatch}</span>}
              </>} />;
          })}
        </>}
      </fieldset>;
    })}
  </Dialog>;
}
