// SPDX-License-Identifier: MIT

/**
 * Shell 46–49 assigns `manager.backgroundActor` only after
 * `_createBackgroundActor` returns (`this.backgroundActor = this._createBackgroundActor()`).
 * During `_updateBackgroundActor`, that property is still the outgoing actor that
 * `_swapBackgroundActor` fades and destroys. Parent on the actor the override
 * just received. After swap emits `changed`, parent on the current
 * `manager.backgroundActor`. Prefer `_newBackgroundActor` when a swap is queued.
 */
export function cloneParentActor(createdActor, manager) {
    return createdActor || manager?._newBackgroundActor || manager?.backgroundActor || null;
}

/**
 * `LayoutManager._updateBackgrounds()` returns `Promise.all(...)` and does not
 * throw. Sync clones when that promise settles. If the helper is missing or
 * throws, sync immediately.
 */
export function refreshBackgrounds(updateBackgrounds, sync) {
    let result;
    try {
        result = updateBackgrounds();
    } catch {
        sync();
        return Promise.resolve();
    }
    if (result && typeof result.then === 'function') {
        return Promise.resolve(result).then(
            () => {
                sync();
            },
            () => {
                sync();
            },
        );
    }
    sync();
    return Promise.resolve();
}

/**
 * Destroyed Clutter clones stay truthy in a Map. `_updateBackgrounds()`
 * destroys the old managers and their child clones without going through
 * `_clearManagerClone`, so CloneAck must require a parented actor.
 */
export function isLiveClone(clone) {
    if (!clone)
        return false;
    if (clone.destroyed)
        return false;
    try {
        if (typeof clone.get_parent === 'function' && !clone.get_parent())
            return false;
    } catch {
        return false;
    }
    return true;
}

/**
 * Count clones that still have a parent and belong to a current desktop
 * manager. Leftover map entries from destroyed managers do not count.
 */
export function liveCloneCount(clones, managers) {
    let count = 0;
    for (const manager of managers || []) {
        const clone = clones?.get?.(manager) || manager?._livelyLinuxClone;
        if (isLiveClone(clone))
            count += 1;
    }
    return count;
}

export function pruneStaleClones(clones, managers, clearManagerClone) {
    const live = new Set(managers || []);
    for (const manager of [...(clones?.keys?.() || [])]) {
        const clone = clones.get(manager);
        if (live.has(manager) && isLiveClone(clone))
            continue;
        clearManagerClone(manager);
    }
}
