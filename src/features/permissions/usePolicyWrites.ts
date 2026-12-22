import { useRef, useState, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getPluginPolicies, type PluginPolicies } from '../../api/policies';
import { toolPoliciesKey } from '../../queries/toolPolicies';
import { errorMessage, toast } from '../../ui/toast';

export interface PolicyWrites {
  readonly busy: boolean;
  /** 读取与写入共用的占用标记，防止并发请求互相覆盖。 */
  readonly inFlight: RefObject<boolean>;
  /** 回读失败的组件；重新读取成功前不能继续编辑其命令策略。 */
  readonly stale: ReadonlySet<string>;
  readonly setStale: (stale: ReadonlySet<string>) => void;
  readonly dialogError: string | null;
  readonly setDialogError: (error: string | null) => void;
  /** 执行一次写入并返回是否成功；给出 pluginID 时回读该组件的命令策略，否则刷新工具目录。 */
  readonly mutate: (action: () => Promise<void>, pluginID?: string) => Promise<boolean>;
}

/** usePolicyWrites 串行执行命令与工具策略的写入，权限页和组件详情页共用。 */
export function usePolicyWrites({
  onCommandPolicies,
  onToolsWritten,
}: {
  onCommandPolicies: (pluginID: string, policies: PluginPolicies) => void;
  onToolsWritten?: () => void;
}): PolicyWrites {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [stale, setStale] = useState<ReadonlySet<string>>(new Set());
  const [dialogError, setDialogError] = useState<string | null>(null);

  const mutate = async (action: () => Promise<void>, pluginID?: string): Promise<boolean> => {
    if (inFlight.current || (pluginID && stale.has(pluginID))) return false;
    inFlight.current = true;
    setBusy(true);
    setDialogError(null);
    try {
      await action();
      if (pluginID) {
        try {
          onCommandPolicies(pluginID, await getPluginPolicies(pluginID));
        } catch (err) {
          setStale(previous => new Set(previous).add(pluginID));
          toast.error(err);
        }
      } else {
        await client.invalidateQueries({ queryKey: toolPoliciesKey });
        onToolsWritten?.();
      }
      return true;
    } catch (err) {
      toast.error(err);
      setDialogError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  };

  return { busy, inFlight, stale, setStale, dialogError, setDialogError, mutate };
}
