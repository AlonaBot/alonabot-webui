import type { ExecutionReport } from '../../api/logs';
import type { useUI } from '../../i18n/UI';

export function executionStatus(status: string, ui: ReturnType<typeof useUI>): string {
  switch (status) {
    case 'succeeded': return ui.logsStatusSucceeded;
    case 'silent': return ui.executionSilent;
    case 'canceled': return ui.logsStatusCanceled;
    case 'skipped': return ui.executionSkipped;
    case 'unknown': return ui.executionUncertain;
    case 'partial': return ui.executionPartial;
    case 'failed': return ui.logsStatusFailed;
    default: return status;
  }
}

export function executionRuns(reports: ExecutionReport[]): Map<string, ExecutionReport[]> {
  const runs = new Map<string, ExecutionReport[]>();
  for (const report of [...reports].sort((a, b) => a.started_at_ms - b.started_at_ms)) {
    const run = runs.get(report.run_id);
    if (run) run.push(report);
    else runs.set(report.run_id, [report]);
  }
  return runs;
}

export function executionPreviewUrl(preview: string): string | null {
  const payload = preview.replace(/^data:image\/(?:png|jpeg|webp|gif);base64,/i, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null;
  let header: string;
  try {
    header = atob(payload.slice(0, 16));
  } catch {
    return null;
  }
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return `data:image/png;base64,${payload}`;
  if (header.startsWith('\xff\xd8\xff')) return `data:image/jpeg;base64,${payload}`;
  if (/^GIF8[79]a/.test(header)) return `data:image/gif;base64,${payload}`;
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return `data:image/webp;base64,${payload}`;
  return null;
}
