#!/usr/bin/env -S gjs -m
// SPDX-License-Identifier: MIT

import cairo from 'gi://cairo';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import Soup from 'gi://Soup?version=3.0';
import WebKit from 'gi://WebKit?version=6.0';
import {
    exit as systemExit,
    programArgs,
    programInvocationName,
} from 'system';
import {
    APPLY_CLONE_TIMEOUT_MS,
    ENGINE_BUS_NAME,
    ENGINE_OBJECT_PATH,
    GTK_APPLICATION_ID,
    PROPERTY_REPOST_MS,
    READY_BOOT_TIMEOUT_MS,
    SHELL_BUS_NAME,
    SHELL_OBJECT_PATH,
    WINDOW_TITLE_PREFIX,
} from '../lib/constants.js';
import {ENGINE_IFACE_XML} from '../lib/dbus.js';
import {
    confinedFileUnderPack,
    detectCheckoutRoot,
    resolveHtmlPackFromDisk,
    wallpaperSearchRoots,
} from '../lib/pack.js';
import {
    cloneAckSatisfied,
    mimeForFileName,
    monitorLocalPointer,
    monitorSlotPlan,
    parseWallpaperUrlPath,
    shouldSyncLiveWallpaperSlots,
    valuesFromSchema,
} from '../lib/policy.js';
import {loadEngineSettings} from '../lib/settings.js';

const decoder = new TextDecoder('utf-8');

function moduleDir() {
    return GLib.path_get_dirname(Gio.File.new_for_uri(import.meta.url).get_path());
}

function dataRoot() {
    const envRoot = GLib.getenv('LIVELY_LINUX_ROOT');
    if (envRoot)
        return envRoot;
    const checkout = detectCheckoutRoot(moduleDir());
    if (checkout)
        return checkout;
    return GLib.build_filenamev([GLib.get_user_data_dir(), 'lively-linux']);
}

function runtimeScriptPath(root) {
    const candidates = [
        GLib.build_filenamev([root, 'lively-runtime.js']),
        GLib.build_filenamev([root, 'public', 'lively-runtime.js']),
    ];
    for (const candidate of candidates) {
        if (Gio.File.new_for_path(candidate).query_exists(null))
            return candidate;
    }
    return null;
}

function readFileText(path) {
    const file = Gio.File.new_for_path(path);
    const [, bytes] = file.load_contents(null);
    return decoder.decode(bytes);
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

class RendererHost {
    constructor(application) {
        this.application = application;
        this.debugWindow = false;
        this.generation = 0;
        this.packId = null;
        this.pack = null;
        this.port = 0;
        this.server = null;
        this.webContext = null;
        this.runtimeSource = '';
        this.windows = [];
        this.pendingApply = null;
        this.applyTimeout = 0;
        this.lastCloneCount = 0;
        this.exported = null;
        this._bootTimeouts = new WeakMap();
    }

    start() {
        this.application.hold();
        const root = dataRoot();
        const runtimePath = runtimeScriptPath(root);
        if (runtimePath)
            this.runtimeSource = readFileText(runtimePath);
        this.webContext = new WebKit.WebContext();
        this._startSoup();
        this._ownEngineName();
        this._subscribeCloneAck();
        this._watchMonitors();
    }

    _startSoup() {
        this.server = new Soup.Server();
        this.server.add_handler('/wallpapers', (_server, msg, path) => this._handleWallpaper(msg, path));
        this.server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
        const uris = this.server.get_uris();
        if (!uris || uris.length === 0)
            throw new Error('Soup failed to bind 127.0.0.1');
        this.port = uris[0].get_port();
    }

    _handleWallpaper(msg, path) {
        const parsed = parseWallpaperUrlPath(path);
        if (!parsed || !this.pack || parsed.id !== this.pack.id) {
            msg.set_status(404, null);
            return;
        }
        const result = confinedFileUnderPack(this.pack.packRoot, parsed.relative);
        if (!result.ok) {
            msg.set_status(403, null);
            return;
        }
        try {
            const file = Gio.File.new_for_path(result.diskPath);
            const [, bytes] = file.load_contents(null);
            const mime = mimeForFileName(parsed.relative);
            msg.set_status(200, null);
            msg.set_response(mime, Soup.MemoryUse.COPY, bytes);
        } catch {
            msg.set_status(404, null);
        }
    }

    _ownEngineName() {
        Gio.DBus.own_name(
            Gio.BusType.SESSION,
            ENGINE_BUS_NAME,
            Gio.BusNameOwnerFlags.NONE,
            connection => this._onBusAcquired(connection),
            null,
            () => printerr('lively-linux: lost org.livelylinux.Engine')
        );
    }

    _onBusAcquired(connection) {
        this.exported = Gio.DBusExportedObject.wrapJSObject(ENGINE_IFACE_XML, this);
        this.exported.export(connection, ENGINE_OBJECT_PATH);
    }

    _subscribeCloneAck() {
        Gio.DBus.session.signal_subscribe(
            SHELL_BUS_NAME,
            SHELL_BUS_NAME,
            'CloneAck',
            SHELL_OBJECT_PATH,
            null,
            Gio.DBusSignalFlags.NONE,
            (_conn, _sender, _path, _iface, _signal, params) => {
                const [generation, cloneCount] = params.deep_unpack();
                this._onCloneAck(generation, cloneCount);
            }
        );
    }

    ApplyAsync(...args) {
        const invocation = args[args.length - 1];
        const first = args[0];
        const id = typeof first === 'string' ? first : String(first);
        this._apply(id, invocation);
    }

    Stop() {
        this._failPending('stopped');
        this.packId = null;
        this.pack = null;
        this._destroyWindows();
        this.lastCloneCount = 0;
    }

    Status() {
        let snapshotPresent = false;
        try {
            const settings = loadEngineSettings();
            snapshotPresent = Boolean(settings?.get_boolean('snapshot-present'));
        } catch {
            snapshotPresent = false;
        }
        return JSON.stringify({
            packId: this.packId,
            snapshotPresent,
            pingOk: nameHasOwner(SHELL_BUS_NAME),
            cloneCount: this.lastCloneCount,
            monitorCount: this.windows.length,
        });
    }

    SyncLayout() {
        this._syncMonitorSlots();
    }

    SetPointer(monitor, x, y) {
        if (!Number.isInteger(monitor) || monitor < 0)
            return;
        const slot =
            this.windows.find(item => item.metaMonitor === monitor) ??
            this.windows.find(item => item.window.get_title() === `${WINDOW_TITLE_PREFIX}${monitor}`) ??
            this.windows[monitor];
        if (!slot)
            return;
        const allocW = slot.view.get_width?.() || slot.window.get_width?.() || 0;
        const allocH = slot.view.get_height?.() || slot.window.get_height?.() || 0;
        const geo = slot.window.get_default_size
            ? {width: slot.window.get_width() || allocW, height: slot.window.get_height() || allocH}
            : {width: allocW, height: allocH};
        const allocation = allocW > 0 && allocH > 0 ? {width: allocW, height: allocH} : undefined;
        const box = {
            x: 0,
            y: 0,
            width: geo.width || allocW,
            height: geo.height || allocH,
        };
        const local =
            box.width > 0 && box.height > 0
                ? monitorLocalPointer(x, y, box, allocation)
                : {x, y};
        if (!local)
            return;
        this._post(slot.view, {lively: 1, type: 'mouse', x: local.x, y: local.y});
    }

    _apply(id, invocation) {
        const roots = wallpaperSearchRoots(undefined, dataRoot());
        const resolved = resolveHtmlPackFromDisk(id, roots);
        if (!resolved.ok) {
            invocation.return_dbus_error('org.livelylinux.Engine.UnknownPack', resolved.error);
            return;
        }
        this._failPending('replaced');
        this.generation += 1;
        this.pack = resolved.pack;
        this.packId = id;
        this.lastCloneCount = 0;
        this._ensureWindows();
        this._loadViews();
        if (this.debugWindow) {
            invocation.return_value(null);
            return;
        }
        this.pendingApply = invocation;
        this._emitApplyStarted();
        this.applyTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, APPLY_CLONE_TIMEOUT_MS, () => {
            if (this.pendingApply === invocation) {
                invocation.return_dbus_error('org.livelylinux.Engine.CloneTimeout', 'clone-ack timed out');
                this.pendingApply = null;
                this._destroyWindows();
            }
            this.applyTimeout = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    _emitApplyStarted() {
        if (!this.exported)
            return;
        this.exported.emit_signal(
            'ApplyStarted',
            new GLib.Variant('(ui)', [this.generation, this.windows.length])
        );
    }

    _onCloneAck(generation, cloneCount) {
        this.lastCloneCount = cloneCount;
        if (!cloneAckSatisfied({
            generation: this.generation,
            ackGeneration: generation,
            cloneCount,
            monitorCount: this.windows.length,
        }))
            return;
        if (this.applyTimeout) {
            GLib.source_remove(this.applyTimeout);
            this.applyTimeout = 0;
        }
        if (this.pendingApply) {
            this.pendingApply.return_value(null);
            this.pendingApply = null;
        }
    }

    _failPending(reason) {
        if (this.applyTimeout) {
            GLib.source_remove(this.applyTimeout);
            this.applyTimeout = 0;
        }
        if (this.pendingApply) {
            this.pendingApply.return_dbus_error('org.livelylinux.Engine.ApplyAborted', reason);
            this.pendingApply = null;
        }
    }

    _monitors() {
        const display = Gdk.Display.get_default();
        const model = display.get_monitors();
        const list = [];
        for (let i = 0; i < model.get_n_items(); i++)
            list.push(model.get_item(i));
        return list;
    }

    _watchMonitors() {
        try {
            const display = Gdk.Display.get_default();
            const model = display.get_monitors();
            model.connect('items-changed', () => this._syncMonitorSlots());
        } catch {
            // Gdk model missing
        }
    }

    _syncMonitorSlots() {
        if (!shouldSyncLiveWallpaperSlots(this.pack))
            return;
        const before = this.windows.length;
        this._ensureWindows();
        const created = Math.max(0, this.windows.length - before);
        if (created > 0)
            this._loadViewsFrom(before);
        this._emitApplyStarted();
    }

    _ensureWindows() {
        const monitors = this._monitors();
        const plan = monitorSlotPlan(this.windows.length, monitors.length);
        for (let i = 0; i < plan.destroy; i++)
            this._destroySlot(this.windows.pop());
        for (let i = 0; i < plan.create; i++)
            this.windows.push(this._createSlot(this.windows.length, monitors[this.windows.length]));
        for (let i = 0; i < this.windows.length; i++) {
            const geo = monitors[i].get_geometry();
            this.windows[i].window.set_default_size(geo.width, geo.height);
            this.windows[i].window.set_title(`${WINDOW_TITLE_PREFIX}${i}`);
            this.windows[i].metaMonitor = i;
        }
    }

    _createSlot(index, monitor) {
        const geo = monitor.get_geometry();
        const window = new Gtk.Window({
            application: this.application,
            title: `${WINDOW_TITLE_PREFIX}${index}`,
            decorated: false,
            resizable: false,
            deletable: false,
        });
        window.set_default_size(geo.width, geo.height);

        const userContent = new WebKit.UserContentManager();
        if (this.runtimeSource) {
            const script = WebKit.UserScript.new(
                this.runtimeSource,
                WebKit.UserContentInjectedFrames.TOP_FRAME,
                WebKit.UserScriptInjectionTime.START,
                null,
                null
            );
            userContent.add_script(script);
        }

        const view = new WebKit.WebView({
            web_context: this.webContext,
            user_content_manager: userContent,
        });
        this._configureWebView(view);
        view.connect('load-changed', (_v, event) => {
            if (event === WebKit.LoadEvent.FINISHED)
                this._onLoadFinished(view);
        });
        window.set_child(view);
        try {
            window.set_can_focus(false);
            window.set_focusable(false);
            window.set_can_target(false);
            view.set_can_focus(false);
            view.set_focusable(false);
            view.set_can_target(false);
        } catch {
            // older GTK
        }
        const applyEmptyInput = () => {
            try {
                const surface = window.get_surface();
                if (surface)
                    surface.set_input_region(new cairo.Region());
            } catch {
                // keep default hit region
            }
        };
        window.connect('realize', applyEmptyInput);
        window.connect('map', applyEmptyInput);
        window.realize();
        window.set_visible(true);
        applyEmptyInput();
        if (this.debugWindow)
            window.present();
        return {window, view, metaMonitor: index};
    }

    _configureWebView(view) {
        const settings = view.get_settings();
        settings.enable_javascript = true;
        try {
            settings.enable_javascript_markup = true;
        } catch {
            // older WebKitGTK
        }
        try {
            settings.hardware_acceleration_policy = WebKit.HardwareAccelerationPolicy.ALWAYS;
        } catch {
            // keep default
        }
        settings.allow_file_access_from_file_urls = false;
        try {
            settings.allow_universal_access_from_file_urls = false;
        } catch {
            // keep default
        }
        try {
            settings.enable_media_stream = false;
        } catch {
            // keep default
        }
        try {
            settings.enable_webrtc = false;
        } catch {
            // keep default
        }
    }

    _loadViews() {
        this._loadViewsFrom(0);
    }

    _loadViewsFrom(startIndex) {
        if (!this.pack)
            return;
        const fileName = this.pack.fileName.split('/').map(encodeURIComponent).join('/');
        const url = `http://127.0.0.1:${this.port}/wallpapers/${encodeURIComponent(this.pack.id)}/${fileName}`;
        for (let i = startIndex; i < this.windows.length; i++) {
            const slot = this.windows[i];
            this._armBootTimeout(slot.view);
            slot.view.load_uri(url);
        }
    }

    _armBootTimeout(view) {
        const existing = this._bootTimeouts.get(view);
        if (existing)
            GLib.source_remove(existing);
        const source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, READY_BOOT_TIMEOUT_MS, () => {
            this._bootTimeouts.delete(view);
            this._bootProperties(view);
            return GLib.SOURCE_REMOVE;
        });
        this._bootTimeouts.set(view, source);
    }

    _onLoadFinished(view) {
        const pending = this._bootTimeouts.get(view);
        if (pending) {
            GLib.source_remove(pending);
            this._bootTimeouts.delete(view);
        }
        this._bootProperties(view);
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, PROPERTY_REPOST_MS, () => {
            this._bootProperties(view);
            return GLib.SOURCE_REMOVE;
        });
    }

    _bootProperties(view) {
        if (!this.pack)
            return;
        const values = valuesFromSchema(this.pack.properties);
        for (const [name, value] of Object.entries(values))
            this._post(view, {lively: 1, type: 'property', name, value});
    }

    _post(view, envelope) {
        const script = `window.postMessage(${JSON.stringify(envelope)}, '*');`;
        try {
            view.evaluate_javascript(script, -1, null, null, null);
        } catch (error) {
            printerr(`lively-linux: evaluate_javascript failed: ${error}`);
        }
    }

    _destroySlot(slot) {
        try {
            slot.window.destroy();
        } catch {
            slot.window.close();
        }
    }

    _destroyWindows() {
        for (const slot of this.windows)
            this._destroySlot(slot);
        this.windows = [];
    }
}

const app = new Gtk.Application({
    application_id: GTK_APPLICATION_ID,
    flags: Gio.ApplicationFlags.HANDLES_COMMAND_LINE,
});
app.add_main_option(
    'debug-window',
    0,
    GLib.OptionFlags.NONE,
    GLib.OptionArg.NONE,
    'Present a normal window (skip clone-ack)',
    null
);

const host = new RendererHost(app);

app.connect('startup', () => {
    host.start();
});

app.connect('command-line', (_application, commandLine) => {
    const dict = commandLine.get_options_dict();
    host.debugWindow = dict.contains('debug-window');
    app.activate();
    commandLine.set_exit_status(0);
    return 0;
});

app.connect('activate', () => {
    if (host.debugWindow && host.windows.length === 0)
        host._ensureWindows();
});

const status = app.run([programInvocationName, ...programArgs]);
systemExit(status);
