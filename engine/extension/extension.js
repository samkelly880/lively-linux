// SPDX-License-Identifier: MIT

import cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Workspace from 'resource:///org/gnome/shell/ui/workspace.js';
import * as AltTab from 'resource:///org/gnome/shell/ui/altTab.js';
import {cloneParentActor, liveCloneCount, pruneStaleClones, refreshBackgrounds} from './backgroundClone.js';
import {killRendererChild, markOwnedWindow, startWaylandClient} from './waylandClient.js';

const EXTENSION_UUID = 'lively-linux@lively-linux';
const ENGINE_BUS_NAME = 'org.livelylinux.Engine';
const ENGINE_OBJECT_PATH = '/org/livelylinux/Engine';
const ENGINE_SCHEMA_ID = 'org.livelylinux.Engine';
const SHELL_BUS_NAME = 'org.livelylinux.Shell';
const SHELL_OBJECT_PATH = '/org/livelylinux/Shell';
const WINDOW_TITLE_PREFIX = 'lively-linux-renderer:';
const LOGIN_PING_RETRY_MS = 30000;
const PROXY_FLAGS =
    Gio.DBusProxyFlags.DO_NOT_AUTO_START |
    Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES |
    Gio.DBusProxyFlags.DO_NOT_CONNECT_SIGNALS;

const SHELL_IFACE_XML = `
<node>
  <interface name="org.livelylinux.Shell">
    <method name="Ping">
      <arg type="s" name="major" direction="out"/>
    </method>
    <method name="EnsureRenderer"/>
    <signal name="CloneAck">
      <arg type="u" name="generation"/>
      <arg type="i" name="cloneCount"/>
    </signal>
  </interface>
</node>
`;

function dataDir() {
    return GLib.build_filenamev([GLib.get_user_data_dir(), 'lively-linux']);
}

function rendererPath() {
    return GLib.build_filenamev([dataDir(), 'renderer', 'renderer.js']);
}

function emptyCairoRegion() {
    return new cairo.Region();
}

function monitorLocalPointer(stageX, stageY, monitor, allocation) {
    const localX = stageX - monitor.x;
    const localY = stageY - monitor.y;
    if (localX < 0 || localY < 0 || localX > monitor.width || localY > monitor.height)
        return null;
    if (
        allocation &&
        allocation.width > 0 &&
        allocation.height > 0 &&
        (allocation.width !== monitor.width || allocation.height !== monitor.height)
    ) {
        return {
            x: localX * (allocation.width / monitor.width),
            y: localY * (allocation.height / monitor.height),
        };
    }
    return {x: localX, y: localY};
}

function titleSlotIndex(window) {
    const title = window.get_title?.() || '';
    if (!title.startsWith(WINDOW_TITLE_PREFIX))
        return null;
    const n = Number.parseInt(title.slice(WINDOW_TITLE_PREFIX.length), 10);
    return Number.isInteger(n) && n >= 0 ? n : null;
}

function nameHasOwner(name) {
    try {
        const dbus = Gio.DBusProxy.new_sync(
            Gio.DBus.session,
            PROXY_FLAGS,
            null,
            'org.freedesktop.DBus',
            '/org/freedesktop/DBus',
            'org.freedesktop.DBus',
            null
        );
        const reply = dbus.call_sync(
            'NameHasOwner',
            new GLib.Variant('(s)', [name]),
            Gio.DBusCallFlags.NONE,
            1000,
            null
        );
        return Boolean(reply.deep_unpack()[0]);
    } catch {
        return false;
    }
}

export default class LivelyLinuxExtension extends Extension {
    enable() {
        this._sourceActors = new Map();
        this._clones = new Map();
        this._lowerSignals = new Map();
        this._generation = 0;
        this._waylandClient = null;
        this._subprocess = null;
        this._exported = null;
        this._ownerId = 0;
        this._engineWatchId = 0;
        this._cachedEngineProxy = null;
        this._pointerInFlight = false;
        this._applyStartedSub = 0;
        this._laterId = 0;
        this._loginApplyId = 0;
        this._loginApplyPending = false;
        this._bgSyncGeneration = 0;
        this._restoreGetWindows = null;
        this._injectionManager = new InjectionManager();

        this._installBackgroundOverride();
        this._installOverviewFilters();
        this._exportShell();
        this._subscribeApplyStarted();
        this._watchEngineName();

        this._windowCreatedId = global.display.connect(
            'window-created',
            (_display, window) => this._onWindowCreated(window)
        );
        this._monitorsId = Main.layoutManager.connect(
            'monitors-changed',
            () => this._onMonitorsChanged()
        );

        for (const actor of global.get_window_actors()) {
            if (actor.meta_window)
                this._maybeTrackWindow(actor.meta_window);
        }

        this._startPointerPump();
        this._restoreLastPack();
    }

    disable() {
        this._bgSyncGeneration = (this._bgSyncGeneration || 0) + 1;
        this._cancelLoginApply();
        this._stopPointerPump();
        this._unwatchEngineName();
        if (this._windowCreatedId) {
            global.display.disconnect(this._windowCreatedId);
            this._windowCreatedId = 0;
        }
        if (this._monitorsId) {
            Main.layoutManager.disconnect(this._monitorsId);
            this._monitorsId = 0;
        }
        if (this._applyStartedSub) {
            Gio.DBus.session.signal_unsubscribe(this._applyStartedSub);
            this._applyStartedSub = 0;
        }
        this._destroyClones();
        this._terminateRenderer();
        this._unexportShell();
        if (this._restoreGetWindows)
            this._restoreGetWindows();
        this._restoreGetWindows = null;
        this._injectionManager.clear();
        this._injectionManager = null;
        try {
            Main.layoutManager._updateBackgrounds();
        } catch {
            // Shell version without this helper
        }
        this._sourceActors.clear();
        this._lowerSignals.clear();
    }

    Ping() {
        const version = Config.PACKAGE_VERSION || '46';
        return String(version).split('.')[0];
    }

    EnsureRenderer() {
        this._spawnRenderer();
    }

    _exportShell() {
        this._ownerId = Gio.DBus.own_name(
            Gio.BusType.SESSION,
            SHELL_BUS_NAME,
            Gio.BusNameOwnerFlags.NONE,
            connection => {
                this._exported = Gio.DBusExportedObject.wrapJSObject(SHELL_IFACE_XML, this);
                this._exported.export(connection, SHELL_OBJECT_PATH);
            },
            null,
            null
        );
    }

    _unexportShell() {
        try {
            this._exported?.unexport();
        } catch {
            // already gone
        }
        this._exported = null;
        if (this._ownerId) {
            Gio.DBus.unown_name(this._ownerId);
            this._ownerId = 0;
        }
    }

    _watchEngineName() {
        this._engineWatchId = Gio.bus_watch_name(
            Gio.BusType.SESSION,
            ENGINE_BUS_NAME,
            Gio.BusNameWatcherFlags.NONE,
            () => this._onEngineAppeared(),
            () => {
                this._cachedEngineProxy = null;
                this._pointerInFlight = false;
            }
        );
    }

    _unwatchEngineName() {
        if (this._engineWatchId) {
            Gio.bus_unwatch_name(this._engineWatchId);
            this._engineWatchId = 0;
        }
        this._cachedEngineProxy = null;
        this._pointerInFlight = false;
    }

    _onEngineAppeared() {
        try {
            this._cachedEngineProxy = Gio.DBusProxy.new_sync(
                Gio.DBus.session,
                PROXY_FLAGS,
                null,
                ENGINE_BUS_NAME,
                ENGINE_OBJECT_PATH,
                ENGINE_BUS_NAME,
                null
            );
        } catch {
            this._cachedEngineProxy = null;
        }
    }

    _subscribeApplyStarted() {
        this._applyStartedSub = Gio.DBus.session.signal_subscribe(
            ENGINE_BUS_NAME,
            ENGINE_BUS_NAME,
            'ApplyStarted',
            ENGINE_OBJECT_PATH,
            null,
            Gio.DBusSignalFlags.NONE,
            (_c, _s, _p, _i, _n, params) => {
                const [generation] = params.deep_unpack();
                this._generation = generation;
                this._placeWindows();
                this._syncClones();
                this._maybeAck();
            }
        );
    }

    _hasLiveChild() {
        if (!this._waylandClient)
            return false;
        if (!this._subprocess)
            return true;
        try {
            if (typeof this._subprocess.get_if_exited === 'function')
                return !this._subprocess.get_if_exited();
        } catch {
            return true;
        }
        return true;
    }

    _spawnRenderer() {
        if (this._hasLiveChild())
            return;
        if (nameHasOwner(ENGINE_BUS_NAME))
            this._terminateRenderer();
        const path = rendererPath();
        if (!Gio.File.new_for_path(path).query_exists(null)) {
            log(`lively-linux: renderer missing at ${path}`);
            return;
        }
        const gjs = GLib.find_program_in_path('gjs') || 'gjs';
        const argv = [gjs, '-m', path];
        const launcher = new Gio.SubprocessLauncher({
            flags: Gio.SubprocessFlags.NONE,
        });
        launcher.set_cwd(dataDir());
        launcher.setenv('LIVELY_LINUX_ROOT', dataDir(), true);
        launcher.setenv('LIVELY_LINUX_UUID', EXTENSION_UUID, false);
        launcher.unsetenv('LIVELY_LINUX_DEBUG_WINDOW');

        try {
            const started = startWaylandClient(Meta.WaylandClient, {
                context: global.context,
                display: global.display,
                launcher,
                argv,
            });
            this._waylandClient = started.client;
            this._subprocess = started.subprocess;
        } catch (error) {
            logError(error, 'lively-linux: WaylandClient spawn failed');
            this._waylandClient = null;
            this._subprocess = null;
        }
    }

    _pidOfBusName(name) {
        try {
            const dbus = Gio.DBusProxy.new_sync(
                Gio.DBus.session,
                PROXY_FLAGS,
                null,
                'org.freedesktop.DBus',
                '/org/freedesktop/DBus',
                'org.freedesktop.DBus',
                null
            );
            const reply = dbus.call_sync(
                'GetConnectionUnixProcessID',
                new GLib.Variant('(s)', [name]),
                Gio.DBusCallFlags.NONE,
                1000,
                null
            );
            return reply.deep_unpack()[0];
        } catch {
            return 0;
        }
    }

    _killPid(pid, sig) {
        if (!pid)
            return;
        try {
            Gio.Subprocess.new(
                ['kill', `-${sig}`, String(pid)],
                Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE
            );
        } catch {
            // process already gone
        }
    }

    _terminateRenderer() {
        try {
            this._cachedEngineProxy?.call(
                'Stop',
                null,
                Gio.DBusCallFlags.NO_AUTO_START,
                1500,
                null,
                null
            );
        } catch {
            // engine already gone
        }
        killRendererChild(this._subprocess);
        this._killPid(this._pidOfBusName(ENGINE_BUS_NAME), 15);
        this._killPid(this._pidOfBusName(ENGINE_BUS_NAME), 9);
        this._subprocess = null;
        this._waylandClient = null;
        this._cachedEngineProxy = null;
        this._sourceActors.clear();
    }

    _isLivelyWindow(window) {
        if (!window)
            return false;
        const title = window.get_title?.() || '';
        if (title.startsWith(WINDOW_TITLE_PREFIX))
            return true;
        try {
            return Boolean(this._waylandClient?.owns_window?.(window));
        } catch {
            return false;
        }
    }

    _onWindowCreated(window) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._maybeTrackWindow(window);
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearWindowInputRegion(window) {
        try {
            if (typeof window.set_input_region === 'function')
                window.set_input_region(emptyCairoRegion());
        } catch {
            try {
                window.set_input_region([]);
            } catch {
                // compositor has no setter; Gdk empty region is set by the renderer
            }
        }
    }

    _lowerAndHollow(window) {
        try {
            window.lower();
        } catch {
            // keep stack position
        }
        this._clearWindowInputRegion(window);
        if (this._lowerSignals.has(window))
            return;
        const ids = [];
        for (const sig of ['raised', 'shown']) {
            try {
                ids.push(window.connect(sig, () => {
                    try {
                        window.lower();
                    } catch {
                        // ignore
                    }
                    this._clearWindowInputRegion(window);
                }));
            } catch {
                // signal missing on this mutter
            }
        }
        this._lowerSignals.set(window, ids);
    }

    _maybeTrackWindow(window) {
        if (!this._isLivelyWindow(window))
            return;
        markOwnedWindow(this._waylandClient, window);
        this._lowerAndHollow(window);
        const actor = window.get_compositor_private();
        if (!actor)
            return;
        actor.reactive = false;
        this._sourceActors.set(window, actor);
        window.connect('unmanaged', () => {
            const ids = this._lowerSignals.get(window);
            if (ids) {
                for (const id of ids) {
                    try {
                        window.disconnect(id);
                    } catch {
                        // already gone
                    }
                }
                this._lowerSignals.delete(window);
            }
            this._sourceActors.delete(window);
            this._syncClones();
        });
        this._placeWindows();
        this._syncClones();
        this._maybeAck();
    }

    _placeWindows() {
        const monitors = Main.layoutManager.monitors;
        const windows = [...this._sourceActors.keys()];
        windows.sort((a, b) => {
            const ta = a.get_title() || '';
            const tb = b.get_title() || '';
            return ta.localeCompare(tb);
        });
        for (let i = 0; i < windows.length; i++) {
            const monitor = monitors[i] || monitors[0];
            if (!monitor)
                continue;
            const window = windows[i];
            try {
                window.move_to_monitor(monitor.index);
            } catch {
                // keep current
            }
            try {
                window.move_resize_frame(false, monitor.x, monitor.y, monitor.width, monitor.height);
            } catch {
                // keep current
            }
            this._lowerAndHollow(window);
        }
    }

    _installBackgroundOverride() {
        const extension = this;
        this._injectionManager.overrideMethod(
            Background.BackgroundManager.prototype,
            '_createBackgroundActor',
            original => {
                return function (...args) {
                    const actor = original.call(this, ...args);
                    extension._watchManagerChanged(this);
                    extension._attachClone(this, actor);
                    return actor;
                };
            }
        );
        this._refreshBackgrounds();
    }

    _refreshBackgrounds() {
        const token = ++this._bgSyncGeneration;
        refreshBackgrounds(
            () => Main.layoutManager._updateBackgrounds(),
            () => {
                if (this._bgSyncGeneration !== token || !this._injectionManager)
                    return;
                this._syncClones();
            }
        );
    }

    _watchManagerChanged(manager) {
        if (manager._livelyLinuxChangedId)
            return;
        try {
            manager._livelyLinuxChangedId = manager.connect('changed', () => {
                if (!this._injectionManager)
                    return;
                this._attachClone(manager);
            });
        } catch {
            // EventEmitter missing
        }
    }

    _unwatchManager(manager) {
        if (!manager?._livelyLinuxChangedId)
            return;
        try {
            manager.disconnect(manager._livelyLinuxChangedId);
        } catch {
            // already disconnected
        }
        manager._livelyLinuxChangedId = 0;
    }

    _installOverviewFilters() {
        const extension = this;
        try {
            this._injectionManager.overrideMethod(
                Workspace.Workspace.prototype,
                '_isOverviewWindow',
                original => {
                    return function (win) {
                        if (extension._isLivelyWindow(win))
                            return false;
                        return original.call(this, win);
                    };
                }
            );
        } catch {
            // method renamed
        }
        if (typeof AltTab.getWindows === 'function') {
            const original = AltTab.getWindows;
            AltTab.getWindows = function (...args) {
                return original(...args).filter(win => !extension._isLivelyWindow(win));
            };
            this._restoreGetWindows = () => {
                AltTab.getWindows = original;
            };
        }
    }

    _desktopManagers() {
        const managers = Main.layoutManager._bgManagers || [];
        const group = Main.layoutManager._backgroundGroup;
        return managers.filter(manager => {
            if (!group)
                return true;
            return manager._container === group;
        });
    }

    _actorForMonitor(monitorIndex) {
        for (const [window, actor] of this._sourceActors) {
            try {
                if (window.get_monitor() === monitorIndex)
                    return actor;
            } catch {
                // ignore
            }
        }
        return null;
    }

    _windowForMonitor(monitorIndex) {
        for (const window of this._sourceActors.keys()) {
            try {
                if (window.get_monitor() === monitorIndex)
                    return window;
            } catch {
                // ignore
            }
        }
        return null;
    }

    _attachClone(manager, createdActor) {
        const group = Main.layoutManager._backgroundGroup;
        if (group && manager._container && manager._container !== group)
            return;
        this._watchManagerChanged(manager);
        this._clearManagerClone(manager);
        const source = this._actorForMonitor(manager._monitorIndex);
        const parent = cloneParentActor(createdActor, manager);
        if (!source || !parent)
            return;
        const clone = new Clutter.Clone({
            source,
            reactive: false,
        });
        parent.add_child(clone);
        try {
            clone.set_child_above_sibling(null);
        } catch {
            parent.set_child_above_sibling(clone, null);
        }
        this._clones.set(manager, clone);
        manager._livelyLinuxClone = clone;
    }

    _clearManagerClone(manager) {
        const clone = this._clones.get(manager) || manager?._livelyLinuxClone;
        if (clone) {
            try {
                clone.destroy();
            } catch {
                // already destroyed
            }
        }
        this._clones.delete(manager);
        try {
            if (manager)
                manager._livelyLinuxClone = null;
        } catch {
            // manager already disposed
        }
    }

    _syncClones() {
        this._pruneClones();
        for (const manager of this._desktopManagers())
            this._attachClone(manager);
        this._maybeAck();
    }

    _destroyClones() {
        for (const manager of this._desktopManagers()) {
            this._unwatchManager(manager);
            this._clearManagerClone(manager);
        }
        this._clones.clear();
    }

    _pruneClones() {
        pruneStaleClones(this._clones, this._desktopManagers(), manager => {
            this._clearManagerClone(manager);
        });
    }

    _maybeAck() {
        if (!this._generation || !this._exported)
            return;
        this._pruneClones();
        const managers = this._desktopManagers();
        const cloneCount = liveCloneCount(this._clones, managers);
        if (managers.length === 0 || cloneCount < managers.length)
            return;
        this._exported.emit_signal(
            'CloneAck',
            new GLib.Variant('(ui)', [this._generation, cloneCount])
        );
    }

    _requestRendererLayout() {
        const engine = this._cachedEngineProxy;
        if (!engine)
            return;
        try {
            engine.call(
                'SyncLayout',
                null,
                Gio.DBusCallFlags.NO_AUTO_START,
                2000,
                null,
                null
            );
        } catch {
            // renderer not up
        }
    }

    _onMonitorsChanged() {
        this._placeWindows();
        this._refreshBackgrounds();
        this._requestRendererLayout();
    }

    _startPointerPump() {
        const pump = () => {
            this._pumpPointer();
            return true;
        };
        try {
            if (global.compositor?.get_laters) {
                this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, pump);
                this._laterKind = 'laters';
                return;
            }
        } catch {
            // fall through
        }
        try {
            this._laterId = Meta.later_add(Meta.LaterType.BEFORE_REDRAW, pump);
            this._laterKind = 'meta';
        } catch {
            this._laterId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
                this._pumpPointer();
                return GLib.SOURCE_CONTINUE;
            });
            this._laterKind = 'timeout';
        }
    }

    _stopPointerPump() {
        if (!this._laterId)
            return;
        try {
            if (this._laterKind === 'laters')
                global.compositor.get_laters().remove(this._laterId);
            else if (this._laterKind === 'meta')
                Meta.later_remove(this._laterId);
            else
                GLib.source_remove(this._laterId);
        } catch {
            // ignore
        }
        this._laterId = 0;
    }

    _pumpPointer() {
        if (Main.overview?.visible)
            return;
        if (Main.sessionMode?.isLocked)
            return;
        if (this._pointerInFlight)
            return;
        const engine = this._cachedEngineProxy;
        if (!engine)
            return;
        let x, y;
        try {
            [x, y] = global.get_pointer();
        } catch {
            return;
        }
        for (const monitor of Main.layoutManager.monitors) {
            const local = monitorLocalPointer(x, y, monitor);
            if (!local)
                continue;
            const window = this._windowForMonitor(monitor.index);
            const slot = window ? titleSlotIndex(window) : monitor.index;
            if (slot === null)
                continue;
            this._pointerInFlight = true;
            try {
                engine.call(
                    'SetPointer',
                    new GLib.Variant('(idd)', [slot, local.x, local.y]),
                    Gio.DBusCallFlags.NO_AUTO_START,
                    200,
                    null,
                    () => {
                        this._pointerInFlight = false;
                    }
                );
            } catch {
                this._pointerInFlight = false;
            }
            return;
        }
    }

    _cancelLoginApply() {
        if (this._loginApplyId) {
            GLib.source_remove(this._loginApplyId);
            this._loginApplyId = 0;
        }
        this._loginApplyPending = false;
    }

    _restoreLastPack() {
        let last = '';
        try {
            const settings = new Gio.Settings({schema_id: ENGINE_SCHEMA_ID});
            last = settings.get_string('last-pack-id');
        } catch {
            last = '';
        }
        if (!last)
            return;
        if (this._loginApplyId || this._loginApplyPending)
            return;
        this._spawnRenderer();
        const deadline = GLib.get_monotonic_time() + LOGIN_PING_RETRY_MS * 1000;
        this._loginApplyId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
            if (GLib.get_monotonic_time() > deadline) {
                this._loginApplyId = 0;
                this._loginApplyPending = false;
                log('lively-linux: login Apply gave up waiting for org.livelylinux.Engine');
                return GLib.SOURCE_REMOVE;
            }
            if (this._loginApplyPending)
                return GLib.SOURCE_CONTINUE;
            if (!nameHasOwner(ENGINE_BUS_NAME)) {
                this._spawnRenderer();
                return GLib.SOURCE_CONTINUE;
            }
            const engine = this._cachedEngineProxy;
            if (!engine)
                return GLib.SOURCE_CONTINUE;
            this._loginApplyPending = true;
            try {
                engine.call(
                    'Apply',
                    new GLib.Variant('(s)', [last]),
                    Gio.DBusCallFlags.NO_AUTO_START,
                    15000,
                    null,
                    (proxy, result) => {
                        this._loginApplyPending = false;
                        try {
                            proxy.call_finish(result);
                            this._cancelLoginApply();
                        } catch (error) {
                            logError(error, 'lively-linux: login Apply retry');
                        }
                    }
                );
            } catch (error) {
                this._loginApplyPending = false;
                logError(error, 'lively-linux: login Apply failed');
            }
            return GLib.SOURCE_CONTINUE;
        });
    }
}
