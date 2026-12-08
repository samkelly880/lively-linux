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
