import type { EffectiveToolPolicy, ToolPolicy } from '../../api/policies';
import type { useUI } from '../../i18n/UI';

type Messages = ReturnType<typeof useUI>;

export function effectivePolicyLabels(ui: Messages): Record<EffectiveToolPolicy, string> {
  return { allow: ui.policyAllow, confirm: ui.policyConfirm, deny: ui.policyDeny };
}

export function toolEffectLabels(ui: Messages): Record<ToolPolicy['effect'], string> {
  return {
    read_only: ui.catReadOnly,
    write: ui.catWrite,
    destructive: ui.catDestructive,
    unspecified: ui.catUnspecified,
  };
}
