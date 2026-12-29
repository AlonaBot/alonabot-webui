import { describe, expect, it, vi } from 'vitest';
import {
  beginPackageActivity,
  cancelPackageActivity,
  clearFinishedPackageActivities,
  dismissPackageActivity,
  finishPackageActivity,
  getPackageActivitiesSnapshot,
  updatePackageActivity,
} from './installActivity';

describe('installActivity', () => {
  it('cancels a running activity and preserves cancelled status on subsequent finish', () => {
    const onCancel = vi.fn();

    const id = beginPackageActivity({
      kind: 'install',
      name: 'Demo Plugin',
      source: 'AlonaBot/demo',
      stage: 'downloading',
      onCancel,
    });

    expect(getPackageActivitiesSnapshot().find(item => item.id === id)?.cancellable).toBe(true);

    cancelPackageActivity(id);

    expect(onCancel).toHaveBeenCalledTimes(1);
    const cancelled = getPackageActivitiesSnapshot().find(item => item.id === id);
    expect(cancelled?.stage).toBe('cancelled');
    expect(cancelled?.cancellable).toBe(false);

    // 竞态场景：请求中止后捕获的错误回调不应把 cancelled 覆盖成 failed，也不会继续更新阶段。
    updatePackageActivity(id, { stage: 'installing' });
    finishPackageActivity(id, { error: 'aborted' });

    const afterRace = getPackageActivitiesSnapshot().find(item => item.id === id);
    expect(afterRace?.stage).toBe('cancelled');
    expect(afterRace?.error).toBeUndefined();

    clearFinishedPackageActivities();
    expect(getPackageActivitiesSnapshot().find(item => item.id === id)).toBeUndefined();
  });

  it('keeps active tasks when clearing finished items', () => {
    const activeID = beginPackageActivity({
      kind: 'install',
      name: 'Running Plugin',
      source: 'AlonaBot/running',
      stage: 'building',
    });
    const doneID = beginPackageActivity({
      kind: 'update',
      name: 'Done Plugin',
      source: 'AlonaBot/done',
      stage: 'downloading',
    });

    finishPackageActivity(doneID, { version: '1.2.0' });
    clearFinishedPackageActivities();

    expect(getPackageActivitiesSnapshot().find(item => item.id === doneID)).toBeUndefined();
    expect(getPackageActivitiesSnapshot().find(item => item.id === activeID)?.stage).toBe('building');

    dismissPackageActivity(activeID);
  });
});
