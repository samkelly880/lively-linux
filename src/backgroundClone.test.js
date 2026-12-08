import { describe, expect, it, vi } from 'vitest';
import {
  cloneParentActor,
  isLiveClone,
  liveCloneCount,
  pruneStaleClones,
  refreshBackgrounds,
} from '../engine/extension/backgroundClone.js';

describe('background clone parent', () => {
  it('parents the clone on the actor _createBackgroundActor returned, not manager.backgroundActor', async () => {
    const created = { id: 'created' };
    const duringConstruct = { backgroundActor: undefined, _monitorIndex: 0 };
    expect(cloneParentActor(created, duringConstruct)).toBe(created);

    const oldActor = { id: 'old' };
    const newActor = { id: 'new' };
    const duringUpdate = { backgroundActor: oldActor, _monitorIndex: 0 };
    expect(cloneParentActor(newActor, duringUpdate)).toBe(newActor);

    const current = { id: 'current' };
    const afterSwap = { backgroundActor: current };
    expect(cloneParentActor(undefined, afterSwap)).toBe(current);
  });

  it('syncs clones when _updateBackgrounds settles, not only when it throws', async () => {
    const afterResolve = vi.fn();
    await refreshBackgrounds(() => Promise.resolve('loaded'), afterResolve);
    expect(afterResolve).toHaveBeenCalledTimes(1);

    const afterReject = vi.fn();
    await refreshBackgrounds(() => Promise.reject(new Error('load failed')), afterReject);
    expect(afterReject).toHaveBeenCalledTimes(1);

    const afterThrow = vi.fn();
    await refreshBackgrounds(() => {
      throw new Error('missing helper');
    }, afterThrow);
    expect(afterThrow).toHaveBeenCalledTimes(1);

    const afterSync = vi.fn();
    await refreshBackgrounds(() => undefined, afterSync);
    expect(afterSync).toHaveBeenCalledTimes(1);
  });
});

describe('live clone coverage', () => {
  it('does not count destroyed clones left in the map after _updateBackgrounds', () => {
    const parent = { id: 'bg' };
    const live = { get_parent: () => parent };
    const destroyed = { get_parent: () => null, destroyed: true };
    const leftoverManager = { _monitorIndex: 0 };
    const currentManager = { _monitorIndex: 0, _livelyLinuxClone: live };
    const clones = new Map([
      [leftoverManager, destroyed],
      [currentManager, live],
    ]);

    expect(isLiveClone(destroyed)).toBe(false);
    expect(isLiveClone(live)).toBe(true);
    expect(liveCloneCount(clones, [currentManager])).toBe(1);

    const currentWithoutClone = { _monitorIndex: 1 };
    const onlyDestroyed = new Map([[leftoverManager, destroyed]]);
    expect(liveCloneCount(onlyDestroyed, [currentWithoutClone])).toBe(0);

    const reused = { _monitorIndex: 0 };
    const stale = new Map([[reused, destroyed]]);
    expect(liveCloneCount(stale, [reused])).toBe(0);
  });

  it('drops map entries for managers that _updateBackgrounds replaced', () => {
    const dead = { get_parent: () => null };
    const live = { get_parent: () => ({ id: 'bg' }) };
    const oldManager = { _livelyLinuxClone: dead };
    const current = { _livelyLinuxClone: live };
    const clones = new Map([
      [oldManager, dead],
      [current, live],
    ]);
    const cleared = [];
    pruneStaleClones(clones, [current], manager => {
      cleared.push(manager);
      clones.delete(manager);
      manager._livelyLinuxClone = null;
    });
    expect(cleared).toEqual([oldManager]);
    expect(clones.has(oldManager)).toBe(false);
    expect(clones.get(current)).toBe(live);
  });
});
