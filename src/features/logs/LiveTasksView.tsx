import { RefreshCw } from 'lucide-react';
import type { JSX } from 'react';
import type { LiveTask, PendingConfirmation } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { EmptyState, LoadingRows } from '../../ui/EmptyState';
import { Switch } from '../../ui/Switch';
import { liveDuration, liveResult, liveStage, type LiveCall, type LiveOperation } from './liveTasksFormat';
import { normalizeTraceId } from './traceFormat';
import { bucketTime } from './usageFormat';
import { detailStyle, type LiveTasks } from './useLiveTasks';

const panel = 'rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-surface)]';
const muted = 'text-xs text-[var(--color-ink-muted)]';
const badge = 'rounded-full px-2 py-1 text-xs font-medium';

interface LiveTasksViewProps {
  readonly live: LiveTasks;
  readonly onTrace?: (id: string) => void;
  readonly operations: readonly LiveOperation[];
}

function Source({ source, onTrace }: Pick<LiveTasksViewProps, 'onTrace'> & { source: LiveTask | PendingConfirmation }): JSX.Element {
  const ui = useUI();
  const trace = normalizeTraceId(source.trace_id);
  const fields = [[ui.usagePlugin, source.plugin_id], [ui.profile, source.profile_id], [ui.usageInstance, source.instance_id],
    [ui.usageChat, source.chat_id], [ui.usageUser, source.user_id]];
  return <div className={cn(muted, 'flex flex-wrap items-center gap-x-5 gap-y-2')}>
    <dl className="flex flex-wrap gap-x-4 gap-y-1">
      {fields.map(([label, value]) => <div key={label}>
        <dt className="inline">{label} </dt><dd className="inline font-mono text-[var(--color-ink)]">{value || '—'}</dd>
      </div>)}
    </dl>
    {trace && onTrace ? <button type="button" className="text-left text-[var(--color-accent-strong)] hover:underline cursor-pointer"
      onClick={() => onTrace(trace)}>{ui.liveTrace} · <code>{trace}</code></button> : <code>{source.trace_id}</code>}
  </div>;
}

function ConfirmationControls({ request, live }: { request: PendingConfirmation; live: LiveTasks }): JSX.Element {
  const ui = useUI();
  return <div className="flex flex-wrap items-center gap-3">
    <h3 className="font-mono font-semibold">{request.tool_name}</h3>
    <span className={cn(badge, 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]')}>{ui.liveWait} {liveDuration(request.started_at_ms, live.query.dataUpdatedAt)}</span>
    <div className="ml-auto flex gap-2">
      {(['deny', 'allow'] as const).map(choice => <Button key={choice} size="sm" variant={choice === 'allow' ? 'primary' : 'danger'}
        disabled={live.isActing({ choice, id: request.id })} onClick={() => live.request({ choice, id: request.id, target: request.tool_name, detail: request.detail })}>
        {live.labels[choice]}
      </Button>)}
    </div>
  </div>;
}

function TaskControls({ task, live }: { task: LiveTask; live: LiveTasks }): JSX.Element {
  const ui = useUI();
  const queued = task.status === 'queued';
  return <div className="flex flex-wrap items-center gap-3">
    <h3 className="font-semibold">{queued ? ui.liveQueued : ui.liveRunning}</h3>
    {queued && <span className={cn(badge, 'bg-[var(--color-surface-2)]')}>{ui.livePosition} {task.queue_position}</span>}
    {task.stage !== task.status && <span className={cn(badge, 'bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]')}>{liveStage(task.stage, ui)}</span>}
    <span className={muted}>{queued ? ui.liveWait : ui.liveElapsed} {liveDuration(task.started_at_ms, live.query.dataUpdatedAt)}</span>
    <Button className="ml-auto" size="sm" variant="danger" disabled={live.isActing({ choice: 'cancel', id: task.run_id })}
      onClick={() => live.request({ choice: 'cancel', id: task.run_id, target: task.run_id, detail: task.summary })}>{ui.liveCancel}</Button>
  </div>;
}

/** LiveCallBar 在调用详情顶部显示这条调用的阶段与已用时长，并提供取消和确认操作。 */
export function LiveCallBar({ call, live }: { call: LiveCall; live: LiveTasks }): JSX.Element {
  const ui = useUI();
  return <section aria-label={ui.liveTitle}
    className="max-h-2/5 flex-none space-y-2 overflow-y-auto border-b border-[var(--color-line)] bg-[var(--color-surface-2)] px-4 py-2.5 text-sm tabular-nums text-[var(--color-ink)] [overflow-wrap:anywhere]">
    {call.confirmations.map(request => <ConfirmationControls key={request.id} request={request} live={live} />)}
    {call.tasks.map(task => <TaskControls key={task.run_id} task={task} live={live} />)}
  </section>;
}

export function LiveTasksView({ live, onTrace, operations }: LiveTasksViewProps): JSX.Element {
  const ui = useUI();
  const { query, data, auto, setAuto, labels } = live;
  const running = data?.tasks.filter(task => task.status === 'running').length ?? 0;
  return <div className="space-y-3 text-sm text-[var(--color-ink)] [overflow-wrap:anywhere]">
    <div className={cn(panel, 'flex flex-wrap items-center gap-x-5 gap-y-3 p-4 tabular-nums')}>
      {data && <>
        <span className={cn(badge, data.agent_online ? 'bg-[var(--color-success-soft)]' : 'bg-[var(--color-warning-soft)] text-[var(--color-warning-ink)]')}>
          {data.agent_online ? ui.liveOnline : ui.liveOffline}
        </span>
        <span>{ui.liveRunning} <strong>{running}</strong></span>
        <span>{ui.liveQueued} <strong>{data.tasks.length - running}</strong></span>
        <span>{ui.livePending} <strong>{data.confirmations.length}</strong></span>
      </>}
      <div className="ml-auto flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs"><Switch size="sm" checked={auto} onCheckedChange={setAuto} aria-label={ui.liveAuto} />{ui.liveAuto}</label>
        <Button size="sm" disabled={query.isFetching} icon={<RefreshCw size={14} />} onClick={() => void query.refetch()}>{ui.refresh}</Button>
      </div>
    </div>
    {query.isPending && <LoadingRows height={100} />}
    {query.isError && <EmptyState tone="error" title={ui.liveLoadError} description={query.error.message} />}
    {data && <>
      <section className={panel}>
        <h2 className="p-4 font-semibold">{ui.liveConfirmations} · {data.confirmations.length}</h2>
        {!data.confirmations.length && <p className={cn(muted, 'px-4 pb-4')}>{ui.liveEmpty}</p>}
        {data.confirmations.map(request => <article className="space-y-3 border-t border-[var(--color-line)] p-4" key={request.id}>
          <ConfirmationControls request={request} live={live} />
          <pre className={detailStyle}>{request.detail}</pre>
          <Source source={request} onTrace={onTrace} />
        </article>)}
      </section>
      <section className={panel}>
        <h2 className="p-4 font-semibold">{ui.liveTasks} · {data.tasks.length}</h2>
        {!data.tasks.length && data.agent_online && <p className={cn(muted, 'px-4 pb-4')}>{ui.liveTasksEmpty}</p>}
        {data.tasks.map(task => {
          const target = [task.target_provider, task.target_model].filter(Boolean).join('/');
          return <article className="space-y-3 border-t border-[var(--color-line)] p-4" key={task.run_id}>
            <TaskControls task={task} live={live} />
            <p><code>{task.run_id}</code> · {ui.sectionModel} <code>{target || '—'} → {task.model || '—'}</code></p>
            {task.summary && <p className="whitespace-pre-wrap">{task.summary}</p>}
            <Source source={task} onTrace={onTrace} />
          </article>;
        })}
      </section>
    </>}
    {operations.length > 0 && <section className={cn(panel, 'space-y-2 p-4')}>
      <h2 className="font-semibold">{ui.liveHistory}</h2>
      <ol className="space-y-2 text-xs">
        {operations.map(({ target, result }) => {
          const id = 'id' in result ? result.id : result.run_id;
          return <li key={`${id}:${result.handled_at_ms}`}>
            <span className={muted}>{bucketTime(result.handled_at_ms)}</span> · <strong>{result.operator}</strong> · {'decision' in result ? labels[result.decision] : ui.liveCancel} · <code>{target}{'id' in result && ` (${id})`}</code> · {liveResult(result.status, ui)}
          </li>;
        })}
      </ol>
    </section>}
  </div>;
}
