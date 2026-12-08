// SPDX-License-Identifier: MIT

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

const EXTENSION_UUID = 'lively-linux@lively-linux';
const ENGINE_BUS_NAME = 'org.livelylinux.Engine';
const ENGINE_OBJECT_PATH = '/org/livelylinux/Engine';
const ENGINE_SCHEMA_ID = 'org.livelylinux.Engine';
const SHELL_BUS_NAME = 'org.livelylinux.Shell';
const SHELL_OBJECT_PATH = '/org/livelylinux/Shell';
const WINDOW_TITLE_PREFIX = 'lively-linux-renderer:';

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
    return GLib.build_filenamev([dataDir(), 'renderer.js']);
}

function nameHasOwner(name) {
    try {
        const dbus = Gio.DBusProxy.new_sync(
            Gio.DBus.session,
            Gio.DBusProxyFlags.DO_NOT_AUTO_START,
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
        this._generation = 0;
        this._waylandClient = null;
        this._subprocess = null;
        this._exported = null;
        this._ownerId = 0;
        this._applyStartedSub = 0;
        this._laterId = 0;
        this._pointerDirty = true;
        this._restoreGetWindows = null;
        this._injectionManager = new InjectionManager();

        this._installBackgroundOverride();
        this._installOverviewFilters();
        this._exportShell();
        this._subscribeApplyStarted();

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
        this._stopPointerPump();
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

    _spawnRenderer() {
        if (nameHasOwner(ENGINE_BUS_NAME))
            return;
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
            if (typeof Meta.WaylandClient.new_subprocess === 'function') {
                this._waylandClient = Meta.WaylandClient.new_subprocess(global.context, launcher, argv);
            } else {
                try {
                    this._waylandClient = Meta.WaylandClient.new(launcher);
                } catch {
                    this._waylandClient = Meta.WaylandClient.new(global.context);
                }
                if (this._waylandClient?.spawnv) {
                    try {
                        this._waylandClient.spawnv(global.display, argv);
                    } catch {
                        this._waylandClient.spawnv(global.context, argv);
                    }
                } else {
                    this._subprocess = launcher.spawnv(argv);
                }
            }
        } catch (error) {
            logError(error, 'lively-linux: WaylandClient spawn failed');
            try {
                this._subprocess = Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
            } catch (spawnError) {
                logError(spawnError, 'lively-linux: renderer spawn failed');
            }
        }
    }

    _terminateRenderer() {
        try {
            const engine = this._engineProxy();
            engine?.call_sync('Stop', null, Gio.DBusCallFlags.NO_AUTO_START, 1500, null);
        } catch {
            // engine already gone
        }
        try {
            this._subprocess?.send_signal(15);
        } catch {
            // ignore
        }
        try {
            this._subprocess?.force_exit();
        } catch {
            // ignore
        }
        this._subprocess = null;
        this._waylandClient = null;
        this._sourceActors.clear();
    }

    _engineProxy() {
        try {
            return Gio.DBusProxy.new_sync(
                Gio.DBus.session,
                Gio.DBusProxyFlags.DO_NOT_AUTO_START,
                null,
                ENGINE_BUS_NAME,
                ENGINE_OBJECT_PATH,
                ENGINE_BUS_NAME,
                null
            );
        } catch {
            return null;
        }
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

    _maybeTrackWindow(window) {
        if (!this._isLivelyWindow(window))
            return;
        try {
            this._waylandClient?.hide_from_window_list?.(window);
        } catch {
            // X11 or older mutter
        }
        const actor = window.get_compositor_private();
        if (!actor)
            return;
        actor.reactive = false;
        this._sourceActors.set(window, actor);
        window.connect('unmanaged', () => {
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
                    extension._attachClone(this);
                    return actor;
                };
            }
        );
        try {
            Main.layoutManager._updateBackgrounds();
        } catch (error) {
            logError(error, 'lively-linux: could not recreate backgrounds');
        }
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
            return manager.container === group;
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

    _attachClone(manager) {
        const group = Main.layoutManager._backgroundGroup;
        if (group && manager.container && manager.container !== group)
            return;
        this._clearManagerClone(manager);
        const source = this._actorForMonitor(manager.monitorIndex);
        const parent = manager._backgroundActor;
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
        const clone = this._clones.get(manager) || manager._livelyLinuxClone;
        if (clone) {
            try {
                clone.destroy();
            } catch {
                // already destroyed
            }
        }
        this._clones.delete(manager);
        manager._livelyLinuxClone = null;
    }

    _syncClones() {
        for (const manager of this._desktopManagers())
            this._attachClone(manager);
        this._maybeAck();
    }

    _destroyClones() {
        for (const manager of this._desktopManagers())
            this._clearManagerClone(manager);
        this._clones.clear();
    }

    _cloneCount() {
        let count = 0;
        for (const clone of this._clones.values()) {
            if (clone)
                count += 1;
        }
        return count;
    }

    _maybeAck() {
        if (!this._generation || !this._exported)
            return;
        const managers = this._desktopManagers();
        const cloneCount = this._cloneCount();
        if (managers.length === 0 || cloneCount < managers.length)
            return;
        this._exported.emit_signal(
            'CloneAck',
            new GLib.Variant('(ui)', [this._generation, cloneCount])
        );
    }

    _onMonitorsChanged() {
        this._placeWindows();
        try {
            Main.layoutManager._updateBackgrounds();
        } catch {
            this._syncClones();
        }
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
        const engine = this._engineProxy();
        if (!engine)
            return;
        let x, y;
        try {
            [x, y] = global.get_pointer();
        } catch {
            return;
        }
        for (const monitor of Main.layoutManager.monitors) {
            const localX = x - monitor.x;
            const localY = y - monitor.y;
            if (localX < 0 || localY < 0 || localX > monitor.width || localY > monitor.height)
                continue;
            try {
                engine.call(
                    'SetPointer',
                    new GLib.Variant('(idd)', [monitor.index, localX, localY]),
                    Gio.DBusCallFlags.NO_AUTO_START,
                    200,
                    null,
                    null
                );
            } catch {
                // engine not ready
            }
        }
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
        this._spawnRenderer();
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            try {
                const engine = this._engineProxy();
                engine?.call(
                    'Apply',
                    new GLib.Variant('(s)', [last]),
                    Gio.DBusCallFlags.NO_AUTO_START,
                    15000,
                    null,
                    null
                );
            } catch (error) {
                logError(error, 'lively-linux: login Apply failed');
            }
            return GLib.SOURCE_REMOVE;
        });
    }
}
