#!/usr/bin/env -S gjs -m
// SPDX-License-Identifier: MIT

import {
    cloneAckSatisfied,
    isHtmlWallpaperFileName,
    monitorSlotPlan,
    shouldSyncLiveWallpaperSlots,
    parseWallpaperUrlPath,
    shouldTakeSnapshot,
    valuesFromSchema,
} from './policy.js';

function assert(cond, message) {
    if (!cond)
        throw new Error(message);
}

assert(isHtmlWallpaperFileName('index.html'), 'index.html');
assert(isHtmlWallpaperFileName('index.HTM'), 'index.HTM');
assert(!isHtmlWallpaperFileName('clip.mp4'), 'mp4');
assert(!isHtmlWallpaperFileName(''), 'empty');
assert(shouldTakeSnapshot(false), 'snapshot empty');
assert(!shouldTakeSnapshot(true), 'snapshot present');
assert(cloneAckSatisfied({generation: 1, ackGeneration: 1, cloneCount: 1, monitorCount: 1}), 'ack');
assert(!cloneAckSatisfied({generation: 1, ackGeneration: 1, cloneCount: 0, monitorCount: 1}), 'stale 0');
assert(monitorSlotPlan(1, 2).create === 1 && monitorSlotPlan(1, 2).destroy === 0, 'hotplug create');
assert(shouldSyncLiveWallpaperSlots({id: 'fluid'}) && !shouldSyncLiveWallpaperSlots(null), 'sync slots');
assert(parseWallpaperUrlPath('/wallpapers/fluid/index.html')?.id === 'fluid', 'url');
assert(parseWallpaperUrlPath('/wallpapers/fluid/../x') === null, 'traversal');
const values = valuesFromSchema({
    speed: {type: 'slider', value: 1},
    label: {type: 'label', value: 'Hi'},
    reset: {type: 'button', value: true},
});
assert(values.speed === 1 && values.label === undefined && values.reset === undefined, 'schema skip');
print('lively-linux gjs policy selftest ok');
