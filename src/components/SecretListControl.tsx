import { useEffect, useRef, useState, type JSX } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useUI } from '../i18n/UI';
import type { Field } from '../schema/model';
import { isSecretSet } from '../schema/patch';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { usePendingEdit } from './UnsavedChanges';

interface SecretRow {
  id: number;
  value: string;
  original: Record<string, unknown>;
  sourcePath?: string[];
}

interface SecretListControlProps {
  id: string;
  description: string;
  field: Field;
  value: Record<string, unknown>[];
  path: string[];
  onChange: (value: unknown) => void;
  onRevealMany: (paths: string[][]) => Promise<string[]>;
}

/** SecretListControl 在修改数组之前读取原始路径的密钥，一次认证覆盖整次列表编辑。 */
export function SecretListControl(props: SecretListControlProps): JSX.Element {
  const ui = useUI();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<SecretRow[]>([]);
  const [openedRows, setOpenedRows] = useState(rows);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const serial = useRef(0);
  const revision = useRef(0);
  useEffect(() => () => { revision.current++; }, []);

  const close = (): void => {
    revision.current++;
    setOpen(false);
    setRows([]);
    setOpenedRows([]);
    setError(null);
  };

  const begin = async (): Promise<void> => {
    const current = ++revision.current;
    setLoading(true);
    setError(null);
    const initial = props.value.map((entry, index): SecretRow => ({
      id: serial.current++,
      original: entry,
      value: typeof entry[props.field.key] === 'string' ? entry[props.field.key] as string : '',
      sourcePath: isSecretSet(entry[props.field.key]) ? [...props.path, String(index), props.field.key] : undefined,
    }));
    try {
      const paths = initial.flatMap(row => row.sourcePath ? [row.sourcePath] : []);
      const values = paths.length ? await props.onRevealMany(paths) : [];
      if (revision.current !== current) return;
      let index = 0;
      const opened = initial.map(row => ({ ...row, value: row.sourcePath ? values[index++] : row.value }));
      setRows(opened);
      setOpenedRows(opened);
      setOpen(true);
    } catch (failure) {
      if (revision.current === current && !(failure instanceof DOMException && failure.name === 'AbortError')) {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    } finally {
      if (revision.current === current) setLoading(false);
    }
  };

  const apply = (): boolean => {
    if (rows.some(row => !row.value.trim())) {
      setError(ui.apiKeyRequired);
      return false;
    }
    props.onChange(rows.map(row => ({ ...row.original, [props.field.key]: row.value })));
    close();
    return true;
  };
  usePendingEdit(open && rows !== openedRows, apply);

  return <div id={props.id}>
    <div className="flex flex-wrap items-center gap-2">
      {props.value.length ? <>
        <span className="rounded-lg bg-[var(--color-accent-soft)] px-3 py-1.5 text-sm text-[var(--color-accent-strong)]" aria-label={ui.secretSet}>••••••••</span>
        {props.value.length > 1 && <span className="rounded-lg bg-[var(--color-surface-2)] px-2.5 py-1.5 text-sm">+{props.value.length - 1}</span>}
      </> : <span className="text-sm text-[var(--color-ink-muted)]">{ui.noAPIKeys}</span>}
      <Button size="sm" variant="soft" loading={loading} onClick={() => void begin()}>{props.value.length ? ui.editAPIKeys : ui.addAPIKey}</Button>
    </div>
    {error && !open && <p role="alert" className="alona-form-error-inline">{error}</p>}
    <Dialog open={open} onOpenChange={value => { if (!value) close(); }} title={props.description} size="sm"
      footer={<><Button onClick={close}>{ui.cancel}</Button><Button variant="primary" onClick={apply}>{ui.applyChanges}</Button></>}>
      <div className="space-y-3">
        {rows.map((row, index) => <div key={row.id} className="flex items-center gap-2">
          <label className="sr-only" htmlFor={`${props.id}-${row.id}`}>{ui.apiKeyNumber.replace('{number}', String(index + 1))}</label>
          <Input id={`${props.id}-${row.id}`} type="password" autoComplete="off" value={row.value}
            className="min-w-0 flex-1" onChange={event => { const value = event.currentTarget.value; setRows(previous => previous.map(entry => entry.id === row.id ? { ...entry, value } : entry)); }} />
          <Button variant="ghost" iconOnly aria-label={ui.removeAPIKeyNumber.replace('{number}', String(index + 1))}
            icon={<Trash2 size={16} />} onClick={() => setRows(previous => previous.filter(entry => entry.id !== row.id))} />
        </div>)}
        <Button size="sm" icon={<Plus size={14} />} onClick={() => setRows(previous => [...previous, { id: serial.current++, value: '', original: {} }])}>{ui.addAPIKey}</Button>
        {error && <p role="alert" className="alona-form-error-inline">{error}</p>}
      </div>
    </Dialog>
  </div>;
}
