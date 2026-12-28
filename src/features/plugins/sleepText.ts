import type { useUI } from '@i18n/UI';

type Messages = ReturnType<typeof useUI>;

/** reasonText 返回休眠资格或运行记录原因的说明，未知原因原样返回。 */
export function reasonText(reason: string, ui: Messages): string {
  const known: Record<string, string> = {
    always_on: ui.sleepReasonAlwaysOn,
    manifest_requires_resident: ui.sleepReasonManifest,
    development: ui.sleepReasonDevelopment,
    in_process: ui.sleepReasonInProcess,
    policy_never: ui.sleepReasonNever,
    route_requires_resident: ui.sleepReasonRoutes,
    route_snapshot_unavailable: ui.sleepReasonSnapshot,
    starting: ui.runtimeReasonStarting,
    activated: ui.runtimeReasonActivated,
    resume: ui.runtimeReasonResume,
    idle: ui.runtimeReasonIdle,
    installed: ui.runtimeReasonInstalled,
    uninstalled: ui.runtimeReasonUninstalled,
    'core startup': ui.runtimeReasonCoreStartup,
    STOP_REASON_DISABLE: ui.runtimeReasonDisable,
    STOP_REASON_RESTART: ui.runtimeReasonRestart,
    STOP_REASON_RELOAD: ui.runtimeReasonReload,
    STOP_REASON_UPDATE: ui.runtimeReasonUpdate,
    STOP_REASON_CORE_SHUTDOWN: ui.runtimeReasonCoreShutdown,
    STOP_REASON_IDLE: ui.runtimeReasonIdle,
  };
  return Object.hasOwn(known, reason) ? known[reason] : reason;
}

// Hook 和 Bus 订阅不会唤醒休眠组件，其余种类会。
const missedKinds: readonly string[] = ['Hook', 'Bus subscription'];

function parseWarning(warning: string): { route: string; kind: string } | null {
  const match =
    /^route (.+): (HTTP|Hook|Bus subscription|Raw|unfiltered message event|continuous event listener) may cause frequent wakeups$/.exec(
      warning,
    );
  return match && { route: match[1], kind: match[2] };
}

function kindText(kind: string, ui: Messages): string {
  const kinds: Record<string, string> = {
    HTTP: ui.sleepWarningHTTP,
    Hook: ui.sleepWarningHook,
    'Bus subscription': ui.sleepWarningBus,
    Raw: ui.sleepWarningRaw,
    'unfiltered message event': ui.sleepWarningMessage,
    'continuous event listener': ui.sleepWarningListener,
  };
  return kinds[kind];
}

/** warningText 说明单条路由对休眠的影响，无法识别的警告原样返回。 */
export function warningText(warning: string, ui: Messages): string {
  const parsed = parseWarning(warning);
  if (!parsed) return warning;
  const source = ui.sleepWarningRoute.replace(/\{route\}|\{kind\}/g, token => (token === '{route}' ? parsed.route : kindText(parsed.kind, ui)));
  return (missedKinds.includes(parsed.kind) ? ui.sleepWarningMissed : ui.sleepWarningWakes).replace('{source}', () => source);
}

/** summarizeWarnings 按影响把警告归成最多两句，只列去重后的种类；无法识别的警告附在最后。 */
export function summarizeWarnings(warnings: readonly string[], ui: Messages, locale: string): string[] {
  const wakes = new Set<string>();
  const missed = new Set<string>();
  const unknown = new Set<string>();
  for (const warning of warnings) {
    const parsed = parseWarning(warning);
    if (!parsed) unknown.add(warning);
    else (missedKinds.includes(parsed.kind) ? missed : wakes).add(kindText(parsed.kind, ui));
  }
  const list = new Intl.ListFormat(locale);
  return [
    ...(wakes.size ? [ui.sleepWarningWakes.replace('{source}', list.format(wakes))] : []),
    ...(missed.size ? [ui.sleepWarningMissed.replace('{source}', list.format(missed))] : []),
    ...unknown,
  ];
}
