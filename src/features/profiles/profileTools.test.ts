import { describe, expect, it } from 'vitest';
import type { ToolPolicy } from '@/api/policies';
import { boundProfileAdapters, buildProfileToolRows, canWriteToolPolicy, profileToolUpdate, toolPolicyState } from './profileTools';

describe('adapter action tool policies', () => {
  const pluginID = 'alonabot-adapter-telegram';
  const first = 'adapter.action/telegram.get_chat@1';
  const second = 'adapter.action/telegram.get_chat@2';
  const adapter = { Role: 'adapter', Uninstalled: false, Enabled: true } as const;
  const declaration = (service: string): ToolPolicy => ({
    plugin_id: pluginID, service, identities: ['operation'], default: 'allow', override: 'inherit', effect: 'read_only',
  });

  it('preserves versions and the operation identity when saving profile overrides', () => {
    const saved = profileToolUpdate(pluginID, first, 'operation', 'confirm');
    const rows = buildProfileToolRows([declaration(first), declaration(second)], [saved], false);
    expect(saved).toEqual({ operation: { plugin_id: pluginID, name: first }, policy: 'confirm' });
    expect(rows.map(row => [row.service, row.identities, row.override, row.globalPolicy])).toEqual([
      [first, ['operation'], 'confirm', 'allow'],
      [second, ['operation'], 'inherit', 'allow'],
    ]);
    expect(canWriteToolPolicy(adapter, first, 'operation')).toBe(true);
    expect(canWriteToolPolicy(adapter, first, 'tool')).toBe(false);
  });

  it('shows the effective default independently from whether the provider is available', () => {
    expect(toolPolicyState(adapter, true, 'inherit', 'allow', false)).toBe('allow');
    expect(toolPolicyState(adapter, true, 'deny', 'allow', false)).toBe('deny');
    expect(toolPolicyState({ ...adapter, Enabled: false }, true, 'deny', 'allow', false)).toBe('unavailable');
  });

  it('derives bound adapters for scoped profiles and leaves default or unbound profiles empty', () => {
    const instances = [
      { instance_id: 'ob-main', adapter_id: 'onebot11' },
      { instance_id: 'tg-main', adapter_id: 'telegram' },
    ];
    const assignments = {
      instances: { 'ob-main': 'work' },
      sessions: [{ session: 'tg-main:group:-1001', profile: 'mixed' }],
    };
    expect([...boundProfileAdapters('default', assignments, instances)]).toEqual([]);
    expect([...boundProfileAdapters('work', assignments, instances)]).toEqual(['onebot11']);
    expect([...boundProfileAdapters('mixed', assignments, instances)]).toEqual(['telegram']);
    expect([...boundProfileAdapters('unbound', assignments, instances)]).toEqual([]);
  });
});
