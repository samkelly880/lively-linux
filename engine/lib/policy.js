// SPDX-License-Identifier: MIT

const MIME_BY_EXT = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.wasm': 'application/wasm',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.ico': 'image/x-icon',
};

export function isHtmlWallpaperFileName(fileName) {
    if (typeof fileName !== 'string' || fileName.length === 0)
        return false;
    const normalized = fileName.replaceAll('\\', '/');
    if (normalized.includes('\0'))
        return false;
    const parts = normalized.split('/');
    const base = parts[parts.length - 1] ?? '';
    return /\.html?$/i.test(base);
}

export function isSafePackId(id) {
    if (typeof id !== 'string' || id.length === 0)
        return false;
    if (id.includes('\0'))
        return false;
    if (id === '.' || id === '..')
        return false;
    if (id.includes('/') || id.includes('\\'))
        return false;
    return true;
}

export function shouldTakeSnapshot(snapshotPresent) {
    return snapshotPresent !== true;
}

export function monitorSlotPlan(windowCount, monitorCount) {
    const windows = Math.max(0, Number(windowCount) || 0);
    const monitors = Math.max(0, Number(monitorCount) || 0);
    return {
        destroy: Math.max(0, windows - monitors),
        create: Math.max(0, monitors - windows),
    };
}

export function shouldSyncLiveWallpaperSlots(pack) {
    return Boolean(pack);
}

export function cloneAckSatisfied(input) {
    return input.generation > 0 &&
        input.ackGeneration === input.generation &&
        input.monitorCount > 0 &&
        input.cloneCount >= input.monitorCount;
}

export function mimeForFileName(fileName) {
    const name = fileName.replaceAll('\\', '/');
    const dot = name.lastIndexOf('.');
    const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
    return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function parseWallpaperUrlPath(urlPath) {
    if (typeof urlPath !== 'string' || urlPath.includes('\0'))
        return null;
    let decoded;
    try {
        decoded = decodeURIComponent(urlPath);
    } catch {
        return null;
    }
    if (decoded.includes('\0'))
        return null;
    const parts = decoded.split('/').filter(part => part.length > 0);
    if (parts[0] !== 'wallpapers' || parts.length < 3)
        return null;
    if (parts.some(part => part === '.' || part === '..'))
        return null;
    const id = parts[1];
    if (!isSafePackId(id))
        return null;
    const relative = parts.slice(2).join('/');
    if (!relative)
        return null;
    return {id, relative};
}

export function valuesFromSchema(properties) {
    const values = {};
    if (!properties || typeof properties !== 'object')
        return values;
    for (const name of Object.keys(properties)) {
        const entry = properties[name];
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry))
            continue;
        const typeValue = entry.type;
        const type = typeof typeValue === 'string' ? typeValue.toLowerCase() : '';
        if (type === 'label' || type === 'button')
            continue;
        if (!Object.prototype.hasOwnProperty.call(entry, 'value'))
            continue;
        if (entry.value === undefined)
            continue;
        values[name] = entry.value;
    }
    return values;
}

export function monitorLocalPointer(stageX, stageY, monitor, allocation) {
    const localX = stageX - monitor.x;
    const localY = stageY - monitor.y;
    if (localX < 0 || localY < 0 || localX > monitor.width || localY > monitor.height)
        return null;
    if (allocation && allocation.width > 0 && allocation.height > 0 &&
        (allocation.width !== monitor.width || allocation.height !== monitor.height)) {
        return {
            x: localX * (allocation.width / monitor.width),
            y: localY * (allocation.height / monitor.height),
        };
    }
    return {x: localX, y: localY};
}

export function applyFailClosedMessage(reason) {
    return [
        `lively-linux: apply failed (${reason}).`,
        'The renderer is not started until the Shell extension answers Ping().',
        'Install and enable it, then log out of the Wayland session and back in:',
        '',
        '  npm run engine:install',
        '  glib-compile-schemas ~/.local/share/glib-2.0/schemas',
        '  gnome-extensions enable lively-linux@lively-linux',
        '  # log out and log in (Wayland)',
        '  lively-linux apply fluid',
        '',
    ].join('\n');
}
