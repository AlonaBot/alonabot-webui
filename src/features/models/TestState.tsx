import type { JSX } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { useUI } from '../../i18n/UI';
import { useUISettings } from '../../shell/settings';
import styles from './Models.module.css';

export interface TestStateProps {
  readonly testing: boolean;
  readonly ok?: boolean;
  readonly duration_ms?: number;
  /** 替换完成后的默认结论文字。 */
  readonly label?: string;
  /** 请求成功但没能得出结论。 */
  readonly inconclusive?: boolean;
  /** 跟在耗时后面的补充，例如可用模型数。 */
  readonly note?: string;
}

/** TestState 显示一次模型或连接测试的进行中、成功与失败状态。 */
export function TestState({ testing, ok = false, duration_ms, label, inconclusive = false, note }: TestStateProps): JSX.Element {
  const ui = useUI();
  const { locale } = useUISettings();
  const Icon = inconclusive ? AlertTriangle : ok ? CheckCircle2 : XCircle;
  return (
    <span className={styles.testState} data-tone={testing || inconclusive ? 'testing' : ok ? 'ok' : 'failed'}>
      {testing ? <span className={styles.testingDot} aria-hidden="true" /> : <Icon size={14} className={styles.stateIcon} aria-hidden="true" />}
      {testing ? ui.testing : (label ?? (ok ? ui.testSuccess : ui.testFailed))}
      {!testing && duration_ms !== undefined && ` · ${ui.modelDuration.replace('{ms}', new Intl.NumberFormat(locale).format(duration_ms))}`}
      {!testing && note && ` · ${note}`}
    </span>
  );
}
