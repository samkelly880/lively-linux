// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';
import {
    ENGINE_SCHEMA_ID,
    GNOME_BACKGROUND_SCHEMA,
    GNOME_SNAPSHOT_KEYS,
} from './constants.js';
import {shouldTakeSnapshot} from './policy.js';

export function loadEngineSettings() {
    try {
        return new Gio.Settings({schema_id: ENGINE_SCHEMA_ID});
    } catch {
        return null;
    }
}

export function snapshotBackgroundIfNeeded(engineSettings) {
    if (!engineSettings)
        return false;
    if (!shouldTakeSnapshot(engineSettings.get_boolean('snapshot-present')))
        return false;
    const background = new Gio.Settings({schema_id: GNOME_BACKGROUND_SCHEMA});
    engineSettings.set_string('snapshot-picture-uri', background.get_string('picture-uri'));
    engineSettings.set_string('snapshot-picture-uri-dark', background.get_string('picture-uri-dark'));
    engineSettings.set_string('snapshot-picture-options', background.get_string('picture-options'));
    engineSettings.set_boolean('snapshot-present', true);
    return true;
}

export function restoreBackgroundSnapshot(engineSettings) {
    if (!engineSettings || !engineSettings.get_boolean('snapshot-present'))
        return false;
    const background = new Gio.Settings({schema_id: GNOME_BACKGROUND_SCHEMA});
    background.set_string('picture-uri', engineSettings.get_string('snapshot-picture-uri'));
    background.set_string('picture-uri-dark', engineSettings.get_string('snapshot-picture-uri-dark'));
    background.set_string('picture-options', engineSettings.get_string('snapshot-picture-options'));
    engineSettings.set_boolean('snapshot-present', false);
    for (const key of GNOME_SNAPSHOT_KEYS)
        engineSettings.set_string(`snapshot-${key}`, '');
    return true;
}

export function persistLastPack(engineSettings, packId) {
    if (!engineSettings)
        return;
    engineSettings.set_string('last-pack-id', packId ?? '');
}

export function clearLastPack(engineSettings) {
    persistLastPack(engineSettings, '');
}
