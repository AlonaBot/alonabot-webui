import type { ComponentType } from 'react';
import { AppWindow } from 'lucide-react';
import type { PackagePage } from '../api/packages';

/** 导航图标：Lucide 图标或组件页面自带的图标。 */
export type NavIcon = ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

// 同一地址始终对应同一个组件，刷新包列表时图标不重新挂载。
const icons = new Map<string, NavIcon>();

/** pageIcon 返回组件页面的图标。图标只作遮罩，颜色跟随文字。 */
export function pageIcon({ icon: url }: PackagePage): NavIcon {
  if (!url) return AppWindow;
  let icon = icons.get(url);
  if (!icon) {
    const mask = `url("${url}") center / contain no-repeat`;
    icon = ({ size = 24, className, 'aria-hidden': hidden }) => (
      <span aria-hidden={hidden} className={className} style={{ display: 'inline-block', flexShrink: 0, width: size, height: size, background: 'currentColor', mask }} />
    );
    icons.set(url, icon);
  }
  return icon;
}
