import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXTENSION_UUID, GNOME_SNAPSHOT_KEYS } from './enginePolicy';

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
    expect(extension).toContain('hide_from_window_list');
    expect(extension).toContain('Clutter.Clone');
    expect(extension).toContain('_createBackgroundActor');
    expect(extension).toContain('_updateBackgrounds');
    expect(extension).toContain('CloneAck');
    expect(extension).toContain('_terminateRenderer');
    expect(extension).not.toContain('minimize(');
    expect(extension).not.toContain('screen-shield-background');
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
    expect(installer).not.toMatch(/spawnSync\(\s*'gnome-extensions'/);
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
