import type { JSX } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { Package } from '@/api/packages';
import { useUI } from '@i18n/UI';
import { useSleepPolicy } from '@/queries/plugins';
import { Button } from '@/ui/Button';
import { MenuItem } from '@/ui/Menu';
import { toast } from '@/ui/toast';
import { Tooltip } from '@/ui/Tooltip';
import { reasonText } from './sleepText';

interface SuspendActionProps {
  readonly pkg: Package;
  readonly busy: boolean;
  /** 收到 Core 返回的常驻路由警告，没有时为空数组。 */
  readonly onSuspend: (warnings: readonly string[]) => void;
}

/** canSuspend 判断是否显示手动休眠入口：仅限正在运行的插件和 Agent。 */
export function canSuspend(pkg: Package): boolean {
  return (pkg.Role === 'plugin' || pkg.Role === 'agent') && pkg.Enabled && pkg.RuntimeState === 'ACTIVE';
}

/** canWake 判断是否显示手动唤醒入口：仅限已启用且处于休眠态的插件和 Agent。 */
export function canWake(pkg: Package): boolean {
  return (pkg.Role === 'plugin' || pkg.Role === 'agent') && pkg.Enabled && pkg.RuntimeState === 'SUSPENDED';
}

function useSuspension(id: string): { eligible: boolean; reason?: string; warnings: readonly string[] } {
  const ui = useUI();
  const { data, error } = useSleepPolicy(id);
  if (error) return { eligible: false, reason: error.message, warnings: [] };
  const suspension = data?.suspension;
  return {
    eligible: suspension?.eligible === true,
    reason: suspension?.reason ? reasonText(suspension.reason, ui) : undefined,
    warnings: suspension?.warnings ?? [],
  };
}

/** SuspendButton 是弹窗控制栏的手动休眠按钮；资格不符时用 aria-disabled 保留焦点，悬停、聚焦或点按都能看到原因。 */
export function SuspendButton({ pkg, busy, onSuspend }: SuspendActionProps): JSX.Element {
  const ui = useUI();
  const { eligible, reason, warnings } = useSuspension(pkg.ID);
  return (
    <Tooltip content={reason}>
      <Button
        size="sm"
        variant="secondary"
        loading={busy}
        disabled={!eligible && !reason}
        aria-disabled={!eligible}
        className={reason && 'cursor-not-allowed opacity-45'}
        icon={<Moon size={13} />}
        onClick={() => {
          if (eligible) onSuspend(warnings);
          else if (reason) toast.info(reason);
        }}
      >
        {ui.actionSuspend}
      </Button>
    </Tooltip>
  );
}

/** SuspendMenuItem 是组件菜单的手动休眠项；菜单内容打开时才挂载，因此只在此时查询策略。 */
export function SuspendMenuItem({ pkg, busy, onSuspend }: SuspendActionProps): JSX.Element {
  const ui = useUI();
  const { eligible, reason, warnings } = useSuspension(pkg.ID);
  return (
    <MenuItem icon={<Moon size={15} />} disabled={!eligible || busy} onSelect={() => onSuspend(warnings)}>
      {ui.actionSuspend}
      {reason && <span className="block max-w-[220px] text-xs whitespace-normal">{reason}</span>}
    </MenuItem>
  );
}

/** WakeButton 是休眠组件的手动唤醒按钮，供卡片底栏、快捷弹窗与详情页共用。 */
export function WakeButton({
  busy,
  loading,
  variant = 'soft',
  onWake,
}: {
  readonly busy: boolean;
  readonly loading?: boolean;
  readonly variant?: 'soft' | 'secondary';
  readonly onWake: () => void;
}): JSX.Element {
  const ui = useUI();
  return (
    <Button
      size="sm"
      variant={variant}
      loading={loading ?? busy}
      disabled={busy}
      icon={<Sun size={13} />}
      onClick={onWake}
      className="disabled:pointer-events-auto"
    >
      {ui.actionWake}
    </Button>
  );
}

/** WakeMenuItem 是组件菜单中的手动唤醒项。 */
export function WakeMenuItem({ busy, onWake }: { readonly busy: boolean; readonly onWake: () => void }): JSX.Element {
  const ui = useUI();
  return (
    <MenuItem icon={<Sun size={15} />} disabled={busy} onSelect={onWake}>
      {ui.actionWake}
    </MenuItem>
  );
}
