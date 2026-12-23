import type { Package } from '../../api/packages';
import type { StoreEntry } from '../../api/webui';
import { updateVersion } from './packageState';
import { repository } from './versions';

/** 商店卡片当前状态：命中的已安装组件，以及是否可以对它更新。 */
export interface StoreCardState { installed?: Package; version?: string }

/**
 * storeCardState 按组件 ID 判定已安装状态。
 * 仅在来源一致时将商店版本作为远端候选。
 * 仓库换了包 ID 时视为另一个组件，保留安装入口并交给 Core 判定同类冲突。
 */
export function storeCardState(entry: StoreEntry, packages: Package[]): StoreCardState {
  const installed = packages.find(pkg => !pkg.Uninstalled && pkg.ID === entry.id);
  if (!installed) return {};
  const sameSource = repository(installed.Source)?.toLowerCase() === entry.repo.toLowerCase();
  return { installed, version: updateVersion(installed, sameSource ? entry.version : undefined) };
}
