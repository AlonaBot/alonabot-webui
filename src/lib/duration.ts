export type DurationUnit = 's' | 'm' | 'h';

export interface DurationParts {
  readonly amount: string;
  readonly unit: DurationUnit;
}

const nanoseconds: Readonly<Record<string, bigint>> = {
  ns: 1n,
  us: 1_000n,
  µs: 1_000n,
  μs: 1_000n,
  ms: 1_000_000n,
  s: 1_000_000_000n,
  m: 60_000_000_000n,
  h: 3_600_000_000_000n,
};
// Go 的 time.Duration 是 int64 纳秒。
const maximum = 2n ** 63n - 1n;

/** 按 Go time.ParseDuration 的写法解析正时长，返回纳秒；非法、不为正或超出范围时返回 null。 */
function parsePositive(text: string): bigint | null {
  if (!/^\+?(?:(?:\d+\.?\d*|\.\d+)(?:ns|us|µs|μs|ms|s|m|h))+$/.test(text)) return null;
  let total = 0n;
  for (const [, whole, fraction, unit] of text.matchAll(/(\d*)\.?(\d*)(ns|us|µs|μs|ms|s|m|h)/g)) {
    total += BigInt(whole) * nanoseconds[unit] + (BigInt(fraction) * nanoseconds[unit]) / 10n ** BigInt(fraction.length);
  }
  return total > 0n && total <= maximum ? total : null;
}

export function isPositiveDuration(text: string): boolean {
  return parsePositive(text) !== null;
}

/** splitDuration 用能整除的最大单位表示时长，不足一秒的部分写成秒的小数；非法时数字为空。 */
export function splitDuration(text: string): DurationParts {
  const total = parsePositive(text);
  if (total === null) return { amount: '', unit: 'm' };
  if (total % nanoseconds.h === 0n) return { amount: String(total / nanoseconds.h), unit: 'h' };
  if (total % nanoseconds.m === 0n) return { amount: String(total / nanoseconds.m), unit: 'm' };
  const fraction = String(total % nanoseconds.s).padStart(9, '0').replace(/0+$/, '');
  return { amount: `${total / nanoseconds.s}${fraction && `.${fraction}`}`, unit: 's' };
}

/** formatDuration 按界面语言显示时长，无法解析时原样返回。 */
export function formatDuration(text: string, locale: string): string {
  const { amount, unit } = splitDuration(text);
  if (!amount) return text;
  const name = { s: 'second', m: 'minute', h: 'hour' }[unit];
  return new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'long', maximumFractionDigits: 9 }).format(Number(amount));
}
