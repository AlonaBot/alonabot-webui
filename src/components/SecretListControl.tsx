import { useRef, useState, type JSX } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useUI } from '@i18n/UI';
import type { Field } from '@/schema/model';
import { equalConfigValue, isSecretSet } from '@/schema/patch';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SecretInput } from './SecretInput';
import { SecretReadError, type SavedSecrets } from './SecretReveal';
import { usePendingEdit } from './UnsavedChanges';

interface SecretRow {
  id: number;
  entry: Record<string, unknown>;
}

interface SecretListControlProps {
  id: string;
  description: string;
  field: Field;
  value: Record<string, unknown>[];
  secrets: SavedSecrets;
  onChange: (value: unknown) => void;
}

/** SecretListControl 按稳定行标识编辑密钥，查看和取消均保留原掩码。 */
export function SecretListControl(props: SecretListControlProps): JSX.Element {
  const ui = useUI();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<SecretRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const serial = useRef(0);
  const key = props.field.key;
  const entries = rows.map(row => row.entry);
  const changed = !equalConfigValue(entries, props.value);

  const close = (): void => {
    setOpen(false);
    setRows([]);
    setError(null);
  };
  const begin = (): void => {
    setRows(props.value.map(entry => ({ id: serial.current++, entry })));
    setOpen(true);
  };
  const apply = (): boolean => {
    if (entries.some(entry => !isSecretSet(entry[key]) && !(typeof entry[key] === 'string' && entry[key].trim()))) {
      setError(ui.apiKeyRequired);
      return false;
    }
    if (changed) props.onChange(entries);
    close();
    return true;
  };
  usePendingEdit(open && changed, apply);

  return <div id={props.id}>
    <div className="flex flex-wrap items-center gap-2">
      {props.value.length ? <>
        <span className="rounded-lg bg-[var(--color-accent-soft)] px-3 py-1.5 text-sm text-[var(--color-accent-strong)]" aria-label={ui.secretSet}>••••••••</span>
        {props.value.length > 1 && <span className="rounded-lg bg-[var(--color-surface-2)] px-2.5 py-1.5 text-sm">+{props.value.length - 1}</span>}
      </> : <span className="text-sm text-[var(--color-ink-muted)]">{ui.noAPIKeys}</span>}
      <Button size="sm" variant="soft" onClick={begin}>{props.value.length ? ui.editAPIKeys : ui.addAPIKey}</Button>
    </div>
    <Dialog open={open} onOpenChange={value => { if (!value) close(); }} title={props.description} size="sm"
      footer={<><Button onClick={close}>{ui.cancel}</Button><Button variant="primary" onClick={apply}>{ui.applyChanges}</Button></>}>
      <div className="space-y-3">
        <SecretReadError secrets={props.secrets} />
        {rows.map((row, index) => <div key={row.id} className="flex items-center gap-2">
          <SecretInput label={ui.apiKeyNumber.replace('{number}', String(index + 1))} value={row.entry[key]} secrets={props.secrets}
            onChange={value => setRows(previous => previous.map(current => current.id === row.id
              ? { ...current, entry: { ...current.entry, [key]: value } } : current))} />
          <Button variant="ghost" iconOnly aria-label={ui.removeAPIKeyNumber.replace('{number}', String(index + 1))}
            icon={<Trash2 size={16} />} onClick={() => setRows(previous => previous.filter(entry => entry.id !== row.id))} />
        </div>)}
        <Button size="sm" icon={<Plus size={14} />} onClick={() => {
          const id = serial.current++;
          setRows(previous => [...previous, { id, entry: { [key]: '' } }]);
        }}>{ui.addAPIKey}</Button>
        {error && <p role="alert" className="alona-form-error-inline">{error}</p>}
      </div>
    </Dialog>
  </div>;
}
