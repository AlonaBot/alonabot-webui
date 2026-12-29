import { useQueryClient } from '@tanstack/react-query';
import { AdminAPIError } from '@/api/client';
import { patchProfilePlugin } from '@/api/profiles';
import { useUI } from '@i18n/UI';
import { toast } from '@/ui/toast';

/** useBindPreset 在绑定提交后立即清除旧绑定和在途读取，页面重新读到绑定后才能编辑。 */
export function useBindPreset(profileID: string): (pluginID: string, presetID: string, successMessage?: string) => Promise<void> {
  const client = useQueryClient();
  const ui = useUI();
  return async (pluginID, presetID, successMessage) => {
    try {
      await patchProfilePlugin(profileID, pluginID, { preset_id: presetID });
      if (successMessage) toast.success(successMessage);
    } catch (error) {
      if (!(error instanceof AdminAPIError && error.committed)) throw error;
      toast.error(error, ui.presetNotificationFailed);
    }
    await client.resetQueries({ queryKey: ['profile-plugins', profileID], exact: true });
  };
}
