// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {isHtmlWallpaperFileName, isSafePackId} from './policy.js';

function joinPath(...parts) {
    return GLib.build_filenamev(parts);
}

function fileExists(path) {
    return Gio.File.new_for_path(path).query_exists(null);
}

function lstat(path) {
    const file = Gio.File.new_for_path(path);
    const info = file.query_info(
        'standard::type,standard::symlink-target,unix::nlink',
        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
        null
    );
    let nlink = 1;
    try {
        nlink = info.get_attribute_uint32('unix::nlink') || 1;
    } catch {
        nlink = 1;
    }
    return {
        type: info.get_file_type(),
        isFile: info.get_file_type() === Gio.FileType.REGULAR,
        isDirectory: info.get_file_type() === Gio.FileType.DIRECTORY,
        isSymbolicLink: info.get_file_type() === Gio.FileType.SYMBOLIC_LINK,
        nlink,
        symlinkTarget: info.get_symlink_target(),
    };
}

function canonicalize(path) {
    return GLib.canonicalize_filename(path, null);
}

function isOutside(root, candidate) {
    const rootCanon = canonicalize(root).replace(/\/+$/, '');
    const candCanon = canonicalize(candidate);
    return candCanon !== rootCanon && !candCanon.startsWith(`${rootCanon}/`);
}

function resolveSymlink(path) {
    const st = lstat(path);
    if (!st.isSymbolicLink || !st.symlinkTarget)
        return path;
    const parent = GLib.path_get_dirname(path);
    const target = st.symlinkTarget.startsWith('/')
        ? st.symlinkTarget
        : canonicalize(joinPath(parent, st.symlinkTarget));
    return realpath(target);
}

function realpath(path, depth = 0) {
    if (depth > 32)
        throw new Error('symlink loop');
    const abs = canonicalize(path);
    const parts = abs.split('/').filter(Boolean);
    let cursor = abs.startsWith('/') ? '/' : '';
    for (const part of parts) {
        cursor = cursor === '/' ? `/${part}` : `${cursor}/${part}`;
        let st;
        try {
            st = lstat(cursor);
        } catch {
            return cursor;
        }
        if (st.isSymbolicLink)
            cursor = resolveSymlink(cursor);
    }
    return cursor;
}

export function confinedFileUnderPack(packRoot, relative) {
    if (typeof relative !== 'string' || relative.length === 0 || relative.includes('\0'))
        return {ok: false, error: 'path is empty or contains NUL'};
    const posixRelative = relative.replaceAll('\\', '/');
    if (posixRelative.split('/').some(segment => segment === '.' || segment === '..'))
        return {ok: false, error: 'path escapes the pack folder'};
    const root = canonicalize(packRoot);
    const diskPath = canonicalize(joinPath(root, posixRelative));
    if (isOutside(root, diskPath))
        return {ok: false, error: 'path escapes the pack folder'};
    try {
        const realPack = realpath(root);
        const rel = diskPath.slice(root.length).replace(/^\/+/, '');
        const segments = rel.split('/').filter(Boolean);
        let cursor = root;
        for (const segment of segments) {
            cursor = joinPath(cursor, segment);
            let st;
            try {
                st = lstat(cursor);
            } catch {
                return {ok: false, error: 'file is missing'};
            }
            if (st.isFile && st.nlink > 1)
                return {ok: false, error: 'path escapes the pack folder'};
            if (st.isSymbolicLink) {
                let realTarget;
                try {
                    realTarget = realpath(cursor);
                } catch {
                    return {ok: false, error: 'file is missing'};
                }
                if (isOutside(realPack, realTarget))
                    return {ok: false, error: 'path escapes the pack folder'};
                let realSt;
                try {
                    realSt = lstat(realTarget);
                } catch {
                    return {ok: false, error: 'file is missing'};
                }
                if (realSt.isFile && realSt.nlink > 1)
                    return {ok: false, error: 'path escapes the pack folder'};
            }
        }
        return {ok: true, diskPath};
    } catch {
        return {ok: false, error: 'path escapes the pack folder'};
    }
}

function readJsonObject(path) {
    try {
        const file = Gio.File.new_for_path(path);
        const [, bytes] = file.load_contents(null);
        const decoder = new TextDecoder('utf-8');
        const raw = decoder.decode(bytes);
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
            return null;
        return parsed;
    } catch {
        return null;
    }
}

function processEnv() {
    const env = {};
    for (const key of ['HOME', 'XDG_DATA_HOME', 'LIVELY_LINUX_ROOT']) {
        const value = GLib.getenv(key);
        if (value !== null)
            env[key] = value;
    }
    return env;
}

export function wallpaperSearchRoots(env = processEnv(), checkoutRoot) {
    const roots = [];
    const home = env.HOME || GLib.get_home_dir();
    const xdg = env.XDG_DATA_HOME || (home ? joinPath(home, '.local', 'share') : '');
    if (xdg)
        roots.push(joinPath(xdg, 'lively-linux', 'wallpapers'));
    roots.push('/usr/share/lively-linux/wallpapers');
    const livelyRoot = env.LIVELY_LINUX_ROOT || checkoutRoot;
    if (livelyRoot) {
        roots.push(joinPath(livelyRoot, 'wallpapers'));
        roots.push(joinPath(livelyRoot, 'public', 'wallpapers'));
    }
    return roots;
}

export function resolveHtmlPackFromDisk(id, roots) {
    if (!isSafePackId(id))
        return {ok: false, error: `invalid pack id "${id}"`};
    for (const sourceRoot of roots) {
        const packDir = joinPath(sourceRoot, id);
        if (!fileExists(packDir))
            continue;
        let realPack;
        let realRoot;
        try {
            realRoot = realpath(sourceRoot);
            realPack = realpath(packDir);
        } catch {
            continue;
        }
        if (isOutside(realRoot, realPack))
            continue;
        const infoPath = joinPath(packDir, 'LivelyInfo.json');
        const confinedInfo = confinedFileUnderPack(packDir, 'LivelyInfo.json');
        if (!confinedInfo.ok)
            continue;
        const info = readJsonObject(infoPath);
        if (!info)
            return {ok: false, error: `${id}: LivelyInfo.json is missing or invalid`};
        const title = info.Title;
        const fileName = info.FileName;
        if (typeof title !== 'string' || title.length === 0)
            return {ok: false, error: `${id}: LivelyInfo.json is missing Title`};
        if (typeof fileName !== 'string' || fileName.length === 0)
            return {ok: false, error: `${id}: LivelyInfo.json is missing FileName`};
        if (!isHtmlWallpaperFileName(fileName))
            return {ok: false, error: `${id}: FileName is not an HTML wallpaper`};
        const entry = confinedFileUnderPack(packDir, fileName);
        if (!entry.ok)
            return {ok: false, error: `${id}: FileName ${entry.error}`};
        if (!fileExists(entry.diskPath))
            return {ok: false, error: `${id}: FileName is missing on disk`};
        let properties = {};
        const propertiesPath = joinPath(packDir, 'LivelyProperties.json');
        if (fileExists(propertiesPath)) {
            const confinedProps = confinedFileUnderPack(packDir, 'LivelyProperties.json');
            if (!confinedProps.ok)
                return {ok: false, error: `${id}: LivelyProperties.json ${confinedProps.error}`};
            const parsed = readJsonObject(propertiesPath);
            if (!parsed)
                return {ok: false, error: `${id}: LivelyProperties.json is invalid`};
            properties = parsed;
        }
        return {
            ok: true,
            pack: {
                id,
                title,
                fileName: fileName.replaceAll('\\', '/'),
                packRoot: realPack,
                entryPath: entry.diskPath,
                properties,
                sourceRoot,
            },
        };
    }
    return {ok: false, error: `unknown pack id "${id}"`};
}

export function detectCheckoutRoot(startPath) {
    let cursor = Gio.File.new_for_path(startPath || GLib.get_current_dir());
    for (let i = 0; i < 8; i++) {
        const publicWallpapers = cursor.get_child('public').get_child('wallpapers');
        const pkg = cursor.get_child('package.json');
        if (publicWallpapers.query_exists(null) && pkg.query_exists(null))
            return cursor.get_path();
        const parent = cursor.get_parent();
        if (!parent)
            break;
        cursor = parent;
    }
    return null;
}
