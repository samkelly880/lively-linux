import { describe, expect, it, vi } from 'vitest';
import {
  cloneParentActor,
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
