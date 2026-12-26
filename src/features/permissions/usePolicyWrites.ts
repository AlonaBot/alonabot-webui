import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getCommandPolicies, getPluginPolicies, type CommandPoliciesSnapshot } from '@/api/policies';
import { toolPoliciesKey } from '@/queries/toolPolicies';
import { errorMessage, toast } from '@/ui/toast';

export interface PolicyWrites {
  readonly busy: boolean;
  /** 回读失败的组件；重新读取成功前不能继续编辑其命令策略。 */
  readonly stale: ReadonlySet<string>;
  readonly setStale: (stale: ReadonlySet<string>) => void;
  readonly dialogError: string | null;
  readonly setDialogError: (error: string | null) => void;
  /** 执行一次写入并返回是否成功；给出 pluginID 时回读该组件的命令策略，否则刷新工具目录。 */
  readonly mutate: (action: () => Promise<void>, pluginID?: string) => Promise<boolean>;
  /** 原子批量写入多个组件的命令策略，成功后统一回读命令策略快照。 */
  readonly mutateCommandBatch: (action: () => Promise<void>, pluginIDs: readonly string[]) => Promise<boolean>;
}

/** usePolicyWrites 串行执行命令与工具策略的写入，权限页和组件详情页共用。 */
export function usePolicyWrites({
  onToolsWritten,
  onCommandsWritten,
}: {
  onToolsWritten?: () => void;
  onCommandsWritten?: () => void;
} = {}): PolicyWrites {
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
          const queryKey = ['plugin-policies', pluginID];
          await Promise.all([client.cancelQueries({ queryKey }), client.cancelQueries({ queryKey: ['command-policies'] })]);
          const next = await getPluginPolicies(pluginID);
          client.setQueryData(queryKey, next);
          client.setQueryData<CommandPoliciesSnapshot>(['command-policies'], previous => previous && ({
            plugins: { ...previous.plugins, [pluginID]: next },
          }));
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

  const mutateCommandBatch = async (
    action: () => Promise<void>,
    pluginIDs: readonly string[],
  ): Promise<boolean> => {
    if (inFlight.current || pluginIDs.some(id => stale.has(id))) return false;
    inFlight.current = true;
    setBusy(true);
    setDialogError(null);
    try {
      await action();
      try {
        await client.cancelQueries({ queryKey: ['command-policies'] });
        const snapshot = await getCommandPolicies();
        client.setQueryData(['command-policies'], snapshot);
        for (const id of pluginIDs) {
          if (snapshot.plugins[id]) {
            client.setQueryData(['plugin-policies', id], snapshot.plugins[id]);
          }
        }
        onCommandsWritten?.();
      } catch (err) {
        setStale(previous => {
          const next = new Set(previous);
          for (const id of pluginIDs) next.add(id);
          return next;
        });
        toast.error(err);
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

  return { busy, stale, setStale, dialogError, setDialogError, mutate, mutateCommandBatch };
}
