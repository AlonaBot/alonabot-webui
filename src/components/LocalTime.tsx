import type { JSX } from 'react';
import { useUISettings } from '../shell/settings';

/** LocalTime 按界面语言显示本地时间，纯日期保留原日历日。 */
export function LocalTime({ value }: { value: string }): JSX.Element {
  const { locale } = useUISettings();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return <>{value}</>;
  return (
    <time dateTime={value} title={value}>
      {/^\d{4}-\d{2}-\d{2}$/.test(value)
        ? date.toLocaleDateString(locale, { timeZone: 'UTC' })
        : date.toLocaleString(locale)}
    </time>
  );
}
