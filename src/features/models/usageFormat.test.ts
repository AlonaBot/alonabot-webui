import { describe, expect, it } from 'vitest';
import { bucketLabels, compactNumber, customRange, latency, presetRange } from './usageFormat';

describe('usageFormat time ranges and formatting', () => {
  it('computes expected buckets for all presets including 30d, 90d, and 1y', () => {
    const now = new Date(2026, 11, 26, 14, 30, 0, 0);
    expect(presetRange('today', now).bucket).toBe('hour');
    expect(presetRange('7d', now).bucket).toBe('day');
    expect(presetRange('30d', now).bucket).toBe('day');
    expect(presetRange('90d', now).bucket).toBe('day');

    const year = presetRange('1y', now);
    expect(year.bucket).toBe('month');
    const yearStart = new Date(year.from);
    expect(yearStart.getFullYear()).toBe(2026);
    expect(yearStart.getMonth()).toBe(0);
    expect(yearStart.getDate()).toBe(1);
  });

  it('infers hour, day, and month buckets for custom ranges', () => {
    expect(customRange('2026-12-26T00:00', '2026-12-26T12:00')?.bucket).toBe('hour');
    expect(customRange('2026-12-01T00:00', '2026-12-26T00:00')?.bucket).toBe('day');
    expect(customRange('2026-01-01T00:00', '2026-12-26T00:00')?.bucket).toBe('month');
    expect(customRange('2026-01-01T00:00', '2026-12-26T00:00', 'day')?.bucket).toBe('day');
    expect(customRange('2026-12-26T12:00', '2026-12-26T00:00')).toBeNull();
  });

  it('formats monthly labels, compact token numbers, and latencies cleanly', () => {
    const labels = bucketLabels([Date.UTC(2026, 0, 15), Date.UTC(2026, 11, 15)], 'month', 'UTC');
    expect(labels).toHaveLength(2);
    expect(labels[0]).toContain('2026');
    expect(compactNumber(950)).toBe('950');
    expect(compactNumber(48_200)).toBe('48.2K');
    expect(compactNumber(12_450_000)).toBe('12.45M');
    expect(latency(640)).toBe('640 ms');
    expect(latency(2840)).toBe('2.84 s');
    expect(latency(null)).toBe('—');
  });
});
