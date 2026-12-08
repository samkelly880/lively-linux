// SPDX-License-Identifier: MIT

/**
 * Shell 49: Meta.WaylandClient.new_subprocess(context, launcher, argv)
 * Shell 46–48: Meta.WaylandClient.new(context, launcher) then spawnv(display, argv)
 *
 * One-argument new(launcher) / new(context) throw on 46–48, so they are not
 * used as fallbacks.
 */
export function startWaylandClient(WaylandClient, {context, display, launcher, argv}) {
    if (typeof WaylandClient.new_subprocess === 'function') {
        const client = WaylandClient.new_subprocess(context, launcher, argv);
        return {client, subprocess: client.get_subprocess()};
    }
    const client = WaylandClient.new(context, launcher);
    return {client, subprocess: client.spawnv(display, argv)};
}

/**
 * Mutter 46–48 make_desktop sets DESKTOP (sticky, below, skip lists).
 * Mutter 49 removed make_desktop and hide_from_window_list; stick() remains.
 */
export function markOwnedWindow(client, window) {
    try {
        client?.make_desktop?.(window);
    } catch {
        // Shell 49 removed make_desktop
    }
    try {
        window.stick();
    } catch {
        // keep workspace assignment
    }
    try {
        client?.hide_from_window_list?.(window);
    } catch {
        // X11 or Shell 49
    }
}

/**
 * Tear down the stored Wayland client without blocking the Shell thread.
 * disable() runs on lock (session-modes: user). Do not wait(), usleep, or
 * iterate the main context.
 */
export function killRendererChild(subprocess) {
    try {
        subprocess?.send_signal?.(15);
    } catch {
        // already gone
    }
    try {
        subprocess?.force_exit?.();
    } catch {
        // already gone
    }
}
