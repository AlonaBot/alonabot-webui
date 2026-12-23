import type { Profile } from '../../api/profiles';

/** 返回配置文件的显示名称。Core 预置的默认配置文件固定叫「默认」，改名前按界面语言显示。 */
export function profileLabel({ id, name }: Pick<Profile, 'id' | 'name'>, defaultName: string): string {
  return id === 'default' && name === '默认' ? defaultName : name;
}
