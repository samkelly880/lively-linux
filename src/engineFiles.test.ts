import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EXTENSION_UUID,
  GNOME_SNAPSHOT_KEYS,
  LOGIN_PING_RETRY_MS,
  engineInstallLayout,
  resolveEntrypointLibConstants,
  wallpaperSearchRoots,
} from './enginePolicy';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return readFileSync(path.join(repoRoot, rel), 'utf8');
}

describe('GNOME engine files', () => {
  it('declares UUID, Shell 46–49, and user session-modes', () => {
    const metadata = JSON.parse(read('engine/extension/metadata.json')) as {
      uuid: string;
      'shell-version': string[];
      'session-modes': string[];
    };
    expect(metadata.uuid).toBe(EXTENSION_UUID);
    expect(metadata['shell-version']).toEqual(['46', '47', '48', '49']);
    expect(metadata['session-modes']).toEqual(['user']);
  });

  it('snapshots the three GNOME background keys and not a dummy PNG', () => {
    const schema = read('engine/data/org.livelylinux.Engine.gschema.xml');
    expect(schema).toContain('last-pack-id');
    expect(schema).toContain('snapshot-present');
    for (const key of GNOME_SNAPSHOT_KEYS)
      expect(schema).toContain(`snapshot-${key}`);
    expect(schema).not.toMatch(/transparent\.png/);
  });

  it('has a CLI that Pings the extension and fails closed without spawning a floating window', () => {
    const cli = read('engine/renderer/lively-linux');
    const policy = read('engine/lib/policy.js');
    expect(cli).toContain('Ping');
    expect(cli).toContain('EnsureRenderer');
    expect(cli).toContain('applyFailClosedMessage');
    expect(cli).toContain('--debug-window');
    expect(cli).toContain('apply --last');
    expect(cli).not.toMatch(/LIVELY_LINUX_DEBUG_WINDOW/);
    expect(policy).toContain('apply failed');
    expect(policy).toContain('gnome-extensions enable lively-linux@lively-linux');
  });

  it('starts the renderer with hold, loopback Soup, UserScript injection, and no audio posts', () => {
    const renderer = read('engine/renderer/renderer.js');
    expect(renderer).toContain('application.hold()');
    expect(renderer).toContain('listen_local(0, Soup.ServerListenOptions.IPV4_ONLY)');
    expect(renderer).toContain('UserScript.new');
    expect(renderer).toContain('UserScriptInjectionTime.START');
    expect(renderer).toContain("type: 'property'");
    expect(renderer).toContain("type: 'mouse'");
    expect(renderer).not.toMatch(/type:\s*'audio'/);
    expect(renderer).toContain('evaluate_javascript');
    expect(renderer).not.toContain('run_javascript');
    expect(renderer).toContain('ENGINE_BUS_NAME');
    expect(renderer).toContain('GTK_APPLICATION_ID');
    expect(read('engine/lib/constants.js')).toContain("GTK_APPLICATION_ID = 'org.livelylinux.Renderer'");
    expect(read('engine/lib/constants.js')).toContain("ENGINE_BUS_NAME = 'org.livelylinux.Engine'");
  });

  it('spawns the renderer from the extension via WaylandClient and hides it without minimize', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('WaylandClient');
    expect(extension).toContain('startWaylandClient');
    expect(extension).toContain('markOwnedWindow');
    expect(extension).toContain('Clutter.Clone');
    expect(extension).toContain('_createBackgroundActor');
    expect(extension).toContain('_updateBackgrounds');
    expect(extension).toContain('CloneAck');
    expect(extension).toContain('_terminateRenderer');
    expect(extension).not.toContain('minimize(');
    expect(extension).not.toContain('screen-shield-background');
    expect(read('engine/extension/waylandClient.js')).toContain('hide_from_window_list');
  });

  it('keeps the optional systemd unit as a CLI oneshot that never Execs renderer.js', () => {
    const unit = read('engine/data/lively-linux-engine.service');
    expect(unit).toContain('Type=oneshot');
    expect(unit).toContain('apply --last');
    expect(unit).toContain('UnsetEnvironment=LIVELY_LINUX_DEBUG_WINDOW');
    expect(unit).toContain('WantedBy=graphical-session.target');
    expect(unit).not.toContain('renderer.js');
    expect(unit).not.toContain('BusName=');
  });

  it('does not add gallery Apply/Stop buttons', () => {
    const app = read('src/App.tsx');
    expect(app).not.toMatch(/lively-linux apply/);
    expect(app).not.toMatch(/>Apply</);
    expect(app).not.toMatch(/>Stop</);
  });

  it('installs user-local files without silently enabling the extension', () => {
    const installer = read('scripts/engine-install.ts');
    expect(installer).toContain('EXTENSION_UUID');
    expect(installer).toContain('glib-compile-schemas');
    expect(installer).toContain('lively-runtime.js');
    expect(installer).toContain('gnome-extensions enable ${EXTENSION_UUID}');
    expect(installer).toContain('waylandClient.js');
    expect(installer).not.toMatch(/spawnSync\(\s*'gnome-extensions'/);
  });

  it('resolves installed ../lib imports onto engineData/lib', () => {
    const engineData = '/xdg/share/lively-linux';
    const layout = engineInstallLayout(engineData);
    expect(resolveEntrypointLibConstants(layout.rendererJs)).toBe(layout.libConstants);
    expect(resolveEntrypointLibConstants(layout.cli)).toBe(layout.libConstants);
    expect(existsSync(path.join(repoRoot, 'engine/lib/constants.js'))).toBe(true);

    const installer = read('scripts/engine-install.ts');
    expect(installer).toContain('engineInstallLayout');
    expect(installer).toContain('layout.rendererJs');
    expect(installer).toContain('layout.cli');
    expect(installer).toContain('layout.libDir');
    expect(installer).toContain('${layout.cli}');

    const extension = read('engine/extension/extension.js');
    expect(extension).toMatch(/dataDir\(\),\s*'renderer',\s*'renderer\.js'/);
  });

  it('attaches clones using Shell 46–49 BackgroundManager fields', () => {
    const extension = read('engine/extension/extension.js');
    const helper = read('engine/extension/backgroundClone.js');
    expect(extension).toContain('manager._container');
    expect(extension).toContain('manager._monitorIndex');
    expect(helper).toContain('manager.backgroundActor');
    expect(extension).not.toMatch(/manager\.container ===/);
    expect(extension).not.toMatch(/manager\.monitorIndex/);
    expect(extension).not.toContain('manager._backgroundActor');
    expect(helper).not.toContain('manager._backgroundActor');
  });

  it('keeps GJS wallpaper search roots aligned with enginePolicy', () => {
    const gjs = read('engine/lib/pack.js');
    expect(gjs).toContain("joinPath(livelyRoot, 'public', 'wallpapers')");
    expect(gjs).not.toMatch(/joinPath\(livelyRoot,\s*'wallpapers'\)/);
    expect(
      wallpaperSearchRoots(
        { HOME: '/home/sam', LIVELY_LINUX_ROOT: '/src/lively' },
      ),
    ).toEqual([
      '/home/sam/.local/share/lively-linux/wallpapers',
      '/usr/share/lively-linux/wallpapers',
      '/src/lively/public/wallpapers',
    ]);
  });

  it('reuses one property-less Engine proxy and skips overlapping SetPointer calls', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('DO_NOT_LOAD_PROPERTIES');
    expect(extension).toContain('DO_NOT_CONNECT_SIGNALS');
    expect(extension).toContain('bus_watch_name');
    expect(extension).toContain('_pointerInFlight');
    const pump = extension.slice(extension.indexOf('_pumpPointer()'));
    expect(pump).not.toContain('_engineProxy()');
    expect(pump).not.toContain('DBusProxy.new_sync');
  });

  it('keeps the WaylandClient subprocess and kills it on disable', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('startWaylandClient');
    expect(extension).toContain('killRendererChild');
    expect(extension).toContain('GetConnectionUnixProcessID');
    expect(extension).not.toMatch(/Gio\.Subprocess\.new\(argv/);
    const helper = read('engine/extension/waylandClient.js');
    expect(helper).toContain('get_subprocess');
    expect(helper).toContain('spawnv(display, argv)');
    expect(helper).toContain('killRendererChild');
  });

  it('lowers owned windows and clears their input region', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toMatch(/window\.lower\(/);
    expect(extension).toContain('set_input_region');
    expect(extension).toContain("'raised'");
    const renderer = read('engine/renderer/renderer.js');
    expect(renderer).toContain('set_input_region');
    expect(renderer).toContain('set_can_target(false)');
  });

  it('retries login Apply until the engine accepts it or LOGIN_PING_RETRY_MS elapses', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain(String(LOGIN_PING_RETRY_MS));
    expect(extension).toContain('_loginApplyId');
    expect(extension).toContain('_loginApplyPending');
  });

  it('joins SetPointer to the Meta monitor of the placed window', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('get_monitor()');
    expect(extension).toContain('monitorLocalPointer');
    const renderer = read('engine/renderer/renderer.js');
    expect(renderer).toContain('monitorLocalPointer');
    expect(renderer).toContain('metaMonitor');
  });

  it('constructs Shell 46-48 WaylandClient as new(context, launcher) then spawnv(display)', () => {
    const helper = read('engine/extension/waylandClient.js');
    expect(helper).toContain('WaylandClient.new(context, launcher)');
    expect(helper).toContain('spawnv(display, argv)');
    expect(helper).not.toMatch(/WaylandClient\.new\(launcher\)/);
    expect(helper).not.toMatch(/WaylandClient\.new\(context\)/);
    expect(helper).not.toContain('spawnv(context, argv)');

    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('startWaylandClient(Meta.WaylandClient');
    expect(extension).toContain('context: global.context');
    expect(extension).toContain('display: global.display');
    expect(extension).not.toMatch(/WaylandClient\.new\(launcher\)/);
    expect(extension).not.toMatch(/WaylandClient\.new\(global\.context\)/);
  });

  it('marks owned windows desktop and sticky so they survive workspace switches', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('markOwnedWindow(this._waylandClient, window)');
    const helper = read('engine/extension/waylandClient.js');
    expect(helper).toContain('make_desktop');
    expect(helper).toMatch(/window\.stick\(/);
  });

  it('parents clones on the created actor and resyncs after backgrounds settle', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain("from './backgroundClone.js'");
    expect(extension).toMatch(/_attachClone\(this,\s*actor\)/);
    expect(extension).toContain('cloneParentActor');
    expect(extension).toContain("connect('changed'");
    expect(extension).toContain('refreshBackgrounds');
    expect(extension).not.toMatch(/extension\._attachClone\(this\);/);
    const installer = read('scripts/engine-install.ts');
    expect(installer).toContain('backgroundClone.js');
  });

  it('does not sleep or re-enter the Shell main loop on disable', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('killRendererChild');
    expect(extension).not.toContain('_waitNameGone');
    expect(extension).not.toContain('usleep');
    expect(extension).not.toMatch(/iteration\(false\)/);
  });

  it('acks only live clones parented on current desktop managers', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).toContain('liveCloneCount');
    expect(extension).toContain('pruneStaleClones');
    expect(read('engine/extension/backgroundClone.js')).toContain('isLiveClone');
    expect(extension).not.toMatch(/_cloneCount\(\)/);
  });

  it('syncs renderer slots when a monitor is added after Apply', () => {
    const renderer = read('engine/renderer/renderer.js');
    const extension = read('engine/extension/extension.js');
    const dbus = read('engine/lib/dbus.js');
    expect(dbus).toContain('SyncLayout');
    expect(renderer).toContain('SyncLayout');
    expect(renderer).toContain("connect('items-changed'");
    expect(renderer).toContain('_syncMonitorSlots');
    expect(renderer).toContain('shouldSyncLiveWallpaperSlots');
    expect(renderer).toContain('monitorSlotPlan');
    expect(extension).toMatch(/call\(\s*'SyncLayout'/);
    expect(extension).toContain('_requestRendererLayout');
  });

  it('does not keep an unused synchronous _engineProxy helper', () => {
    const extension = read('engine/extension/extension.js');
    expect(extension).not.toContain('_engineProxy');
    expect(extension).toContain('_cachedEngineProxy');
    expect(extension).toContain('_onEngineAppeared');
  });

  it('documents Wayland-only spawn and X11 fail-closed in the README', () => {
    const readme = read('README.md');
    expect(readme).toMatch(/Wayland-only/i);
    expect(readme).toContain('EnsureRenderer');
    expect(readme).toMatch(/X11 session fails closed/);
    expect(readme).not.toMatch(/X11 best-effort/);
  });
});

describe('optional gjs policy import', () => {
  it('runs engine/lib/selftest.js when gjs is installed', () => {
    const gjs = spawnSync('gjs', ['--version'], { encoding: 'utf8' });
    if (gjs.error || gjs.status !== 0) {
      expect(existsSync(path.join(repoRoot, 'engine/lib/selftest.js'))).toBe(true);
      return;
    }
    const result = spawnSync('gjs', ['-m', path.join(repoRoot, 'engine/lib/selftest.js')], {
      encoding: 'utf8',
    });
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(result.stdout).toMatch(/selftest ok/);
  });
});
