import { describe, expect, it } from 'vitest';
import type { ToolPolicy } from '../../api/policies';
import { buildProfileToolRows, canWriteToolPolicy, profileToolUpdate, toolPolicyState } from './profileTools';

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
});
