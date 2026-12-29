import { useId, useState, type FormEvent, type JSX } from 'react';
import { AdminAPIError } from '@/api/client';
import { createPluginPreset } from '@/api/presets';
import { patchProfilePlugin } from '@/api/profiles';
import { useUI } from '@i18n/UI';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Input } from '@/ui/Input';
import { errorMessage, toast } from '@/ui/toast';

interface CreateBoundPresetProps {
  pluginID: string;
  profileID: string;
  initialName: string;
  copyFrom?: string;
  onChanged: () => Promise<void> | void;
  onClose: () => void;
}

/** CreateBoundPresetDialog 在创建后保留方案 ID，绑定失败时只重试绑定。 */
export function CreateBoundPresetDialog({
  pluginID, profileID, initialName, copyFrom, onChanged, onClose,
}: CreateBoundPresetProps): JSX.Element {
  const ui = useUI();
  const formID = useId();
  const [name, setName] = useState(initialName);
  const [createdID, setCreatedID] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    let presetID = createdID;
    setSubmitting(true);
    setError('');
    try {
      if (!presetID) {
        const created = await createPluginPreset(pluginID, { name: name.trim(), copy_from: copyFrom || undefined });
        presetID = created.id;
        setCreatedID(created.id);
        setName(created.name);
      }
      await patchProfilePlugin(profileID, pluginID, { preset_id: presetID });
      toast.success(ui.presetBound.replace('{name}', name.trim()));
      onClose();
    } catch (err) {
      if (err instanceof AdminAPIError && err.committed) {
        if (presetID) {
          toast.error(err);
          onClose();
          return;
        }
        const result = err.result;
        if (result && typeof result === 'object' && 'id' in result && typeof result.id === 'string') {
          presetID = result.id;
          setCreatedID(presetID);
        }
      }
      setError(errorMessage(err));
    } finally {
      if (presetID) await onChanged();
      setSubmitting(false);
    }
  };

  return (
    <Dialog open dismissible={!submitting} onOpenChange={open => { if (!open) onClose(); }} size="sm"
      title={copyFrom ? ui.saveAsIndependentPreset : ui.createPresetTitle}
      footer={<>
        <Button variant="secondary" disabled={submitting} onClick={onClose}>{ui.cancel}</Button>
        <Button type="submit" form={formID} loading={submitting} disabled={!name.trim()}>
          {createdID ? ui.retryPresetBinding : ui.confirm}
        </Button>
      </>}
    >
      <form id={formID} className="space-y-4 py-1" onSubmit={event => void submit(event)}>
        {error && <p role="alert" className="alona-plugins-error-banner">
          {createdID && ui.presetBindingPending.replace('{name}', name)} {error}
        </p>}
        <div className="space-y-1.5">
          <label htmlFor={`${formID}-name`} className="block text-xs font-medium text-[var(--color-ink-muted)]">
            {ui.presetName}
          </label>
          <Input id={`${formID}-name`} autoFocus required disabled={submitting || !!createdID}
            placeholder={ui.presetNamePlaceholder} value={name} onChange={event => setName(event.currentTarget.value)} />
        </div>
      </form>
    </Dialog>
  );
}
