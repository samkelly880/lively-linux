import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EXTENSION_UUID, engineInstallLayout } from '../src/enginePolicy.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = os.homedir();
const dataHome = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
const configHome = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
const engineData = path.join(dataHome, 'lively-linux');
const extensionDest = path.join(dataHome, 'gnome-shell', 'extensions', EXTENSION_UUID);
const schemaDest = path.join(dataHome, 'glib-2.0', 'schemas');
const binDest = path.join(home, '.local', 'bin', 'lively-linux');
const unitDest = path.join(configHome, 'systemd', 'user', 'lively-linux-engine.service');

function copyFile(src: string, dest: string): void {
  mkdirSync(path.dirname(dest), { recursive: true });
  copyFileSync(src, dest);
}

function main(): void {
  const layout = engineInstallLayout(engineData);
  mkdirSync(engineData, { recursive: true });
  mkdirSync(layout.libDir, { recursive: true });
  mkdirSync(path.dirname(layout.rendererJs), { recursive: true });
  mkdirSync(extensionDest, { recursive: true });
  mkdirSync(schemaDest, { recursive: true });
  mkdirSync(path.dirname(binDest), { recursive: true });
  mkdirSync(path.dirname(unitDest), { recursive: true });

  copyFile(
    path.join(repoRoot, 'engine/extension/metadata.json'),
    path.join(extensionDest, 'metadata.json'),
  );
  copyFile(
    path.join(repoRoot, 'engine/extension/extension.js'),
    path.join(extensionDest, 'extension.js'),
  );
  copyFile(
    path.join(repoRoot, 'engine/extension/waylandClient.js'),
    path.join(extensionDest, 'waylandClient.js'),
  );
  copyFile(
    path.join(repoRoot, 'engine/extension/backgroundClone.js'),
    path.join(extensionDest, 'backgroundClone.js'),
  );

  copyFile(path.join(repoRoot, 'engine/renderer/renderer.js'), layout.rendererJs);
  copyFile(path.join(repoRoot, 'engine/renderer/lively-linux'), layout.cli);
  chmodSync(layout.cli, 0o755);
  for (const name of ['constants.js', 'dbus.js', 'pack.js', 'policy.js', 'settings.js']) {
    copyFile(path.join(repoRoot, 'engine/lib', name), path.join(layout.libDir, name));
  }

  copyFile(
    path.join(repoRoot, 'engine/data/org.livelylinux.Engine.gschema.xml'),
    path.join(schemaDest, 'org.livelylinux.Engine.gschema.xml'),
  );

  const wrapper = `#!/bin/sh
exec gjs -m "${layout.cli}" "$@"
`;
  writeFileSync(binDest, wrapper, { mode: 0o755 });
  chmodSync(binDest, 0o755);

  const unit = `[Unit]
Description=Lively Linux wallpaper restore
After=graphical-session.target
PartOf=graphical-session.target

[Service]
Type=oneshot
ExecStart=${binDest} apply --last
UnsetEnvironment=LIVELY_LINUX_DEBUG_WINDOW

[Install]
WantedBy=graphical-session.target
`;
  writeFileSync(unitDest, unit);

  const wallpapersSrc = path.join(repoRoot, 'public/wallpapers');
  const wallpapersDest = path.join(engineData, 'wallpapers');
  if (existsSync(wallpapersSrc)) {
    mkdirSync(wallpapersDest, { recursive: true });
    cpSync(wallpapersSrc, wallpapersDest, { recursive: true });
  }
  copyFile(path.join(repoRoot, 'public/lively-runtime.js'), path.join(engineData, 'lively-runtime.js'));

  const compile = spawnSync('glib-compile-schemas', [schemaDest], { encoding: 'utf8' });
  if (compile.status !== 0) {
    console.warn('glib-compile-schemas failed:', compile.stderr || compile.stdout || 'not installed');
  }

  const reload = spawnSync('systemctl', ['--user', 'daemon-reload'], { encoding: 'utf8' });
  if (reload.status !== 0) {
    console.warn('systemctl --user daemon-reload skipped:', reload.stderr || 'not available');
  }

  console.log(`Installed Lively Linux engine files for this user.
  extension: ${extensionDest}
  renderer:  ${layout.rendererJs}
  CLI:       ${binDest}

Enable the Shell extension, then log out of the Wayland session and back in:

  gnome-extensions enable ${EXTENSION_UUID}

Do not skip the logout. Apply fails closed until Ping() answers.

  lively-linux apply fluid
  lively-linux apply shader-demo
  lively-linux stop
`);
}

main();
