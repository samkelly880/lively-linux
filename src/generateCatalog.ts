import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { badgeFromInfo, entryUrl, parseAudioEnabled, thumbnailUrl } from './catalog.ts';
import {
  serializeEngineCatalogJson,
  type EngineCatalogPack,
} from './enginePolicy.ts';
import type { LivelyInfo, LivelyPropertiesSchema, WallpaperPack } from './types.ts';

export interface GenerateCatalogOptions {
  wallpapersDir?: string;
  outputFile?: string;
  jsonOutputFile?: string;
}

export interface GenerateCatalogResult {
  packs: WallpaperPack[];
  infoFiles: string[];
  propertiesFiles: string[];
  jsonOutputFile: string;
}

function isDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function requiredString(value: unknown, field: string, infoPath: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${infoPath}: LivelyInfo.json is missing required field ${field}`);
  }
  return value;
}

function parseProperties(propertiesPath: string): LivelyPropertiesSchema {
  let raw: string;
  try {
    raw = readFileSync(propertiesPath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return {};
    throw new Error(`${propertiesPath}: could not read LivelyProperties.json (${String(error)})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${propertiesPath}: invalid JSON`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${propertiesPath}: LivelyProperties.json must be a JSON object`);
  }
  return parsed as LivelyPropertiesSchema;
}

function parseInfo(infoPath: string): LivelyInfo {
  let raw: string;
  try {
    raw = readFileSync(infoPath, 'utf8');
  } catch (error) {
    throw new Error(`${infoPath}: could not read LivelyInfo.json (${String(error)})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${infoPath}: invalid JSON`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${infoPath}: LivelyInfo.json must be a JSON object`);
  }
  return parsed as LivelyInfo;
}

function isOutside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

function isSharedFile(st: { isFile(): boolean; nlink: number }): boolean {
  return st.isFile() && st.nlink > 1;
}

function assertResolvedInsidePack(
  packRoot: string,
  diskPath: string,
  errorPath: string,
  label: string,
): void {
  const realPack = realpathSync(packRoot);
  const segments = path
    .relative(packRoot, diskPath)
    .split(path.sep)
    .filter((segment) => segment.length > 0);
  let cursor = packRoot;
  for (const segment of segments) {
    cursor = path.join(cursor, segment);
    let st;
    try {
      st = lstatSync(cursor);
    } catch {
      return;
    }
    if (isSharedFile(st)) {
      throw new Error(`${errorPath}: ${label} escapes the pack folder`);
    }
    if (!st.isSymbolicLink()) continue;
    let realTarget: string;
    try {
      realTarget = realpathSync(cursor);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return;
      }
      throw new Error(`${errorPath}: ${label} escapes the pack folder`);
    }
    if (isOutside(realPack, realTarget)) {
      throw new Error(`${errorPath}: ${label} escapes the pack folder`);
    }
    let realSt;
    try {
      realSt = lstatSync(realTarget);
    } catch {
      return;
    }
    if (isSharedFile(realSt)) {
      throw new Error(`${errorPath}: ${label} escapes the pack folder`);
    }
  }
}

function assertRealPathInsidePack(
  packRoot: string,
  diskPath: string,
  field: string,
  relative: string,
  infoPath: string,
): void {
  assertResolvedInsidePack(packRoot, diskPath, infoPath, `${field} "${relative}"`);
}

function confinedPackPath(
  packDir: string,
  relative: string,
  field: string,
  infoPath: string,
): { diskPath: string; urlPath: string } {
  const posixRelative = relative.replaceAll('\\', '/');
  const packRoot = path.resolve(packDir);
  const diskPath = path.resolve(packRoot, posixRelative);
  if (isOutside(packRoot, diskPath)) {
    throw new Error(`${infoPath}: ${field} "${relative}" escapes the pack folder`);
  }
  const rel = path.relative(packRoot, diskPath);
  const urlPath = rel.split(path.sep).filter((segment) => segment.length > 0).join('/');
  if (!urlPath || urlPath.split('/').some((segment) => segment === '.' || segment === '..')) {
    throw new Error(`${infoPath}: ${field} "${relative}" is not a file inside the pack folder`);
  }
  assertRealPathInsidePack(packRoot, diskPath, field, relative, infoPath);
  return { diskPath, urlPath };
}

function serializeCatalog(packs: WallpaperPack[]): string {
  return `import type { WallpaperPack } from './types.ts';\n\nexport const generatedCatalog: WallpaperPack[] = ${JSON.stringify(packs, null, 2)};\n`;
}

function writeIfChanged(filePath: string, next: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  let previous = '';
  try {
    previous = readFileSync(filePath, 'utf8');
  } catch {
    previous = '';
  }
  if (previous !== next) {
    writeFileSync(filePath, next, 'utf8');
  }
}

export function generateCatalog(
  rootDir: string,
  options: GenerateCatalogOptions = {},
): GenerateCatalogResult {
  const wallpapersDir = options.wallpapersDir ?? path.join(rootDir, 'public', 'wallpapers');
  const outputFile = options.outputFile ?? path.join(rootDir, 'src', 'catalog.generated.ts');
  const jsonOutputFile =
    options.jsonOutputFile ?? path.join(rootDir, 'src', 'catalog.generated.json');
  const packs: WallpaperPack[] = [];
  const enginePacks: EngineCatalogPack[] = [];
  const infoFiles: string[] = [];
  const propertiesFiles: string[] = [];

  if (existsSync(wallpapersDir) && isDirectory(wallpapersDir)) {
    const realWallpapers = realpathSync(wallpapersDir);
    const ids = readdirSync(wallpapersDir).filter((id) => isDirectory(path.join(wallpapersDir, id))).sort();
    for (const id of ids) {
      const packDir = path.join(wallpapersDir, id);
      const infoPath = path.join(packDir, 'LivelyInfo.json');
      if (!existsSync(infoPath)) continue;
      let realPack: string;
      try {
        realPack = realpathSync(packDir);
      } catch {
        continue;
      }
      if (isOutside(realWallpapers, realPack)) {
        throw new Error(`${infoPath}: pack directory escapes the wallpapers folder`);
      }
      assertResolvedInsidePack(packDir, infoPath, infoPath, 'LivelyInfo.json');
      infoFiles.push(infoPath);
      const propertiesPath = path.join(packDir, 'LivelyProperties.json');
      const info = parseInfo(infoPath);
      let properties: LivelyPropertiesSchema = {};
      if (existsSync(propertiesPath)) {
        assertResolvedInsidePack(packDir, propertiesPath, propertiesPath, 'LivelyProperties.json');
        propertiesFiles.push(propertiesPath);
        properties = parseProperties(propertiesPath);
      } else {
        propertiesFiles.push(propertiesPath);
      }
      const title = requiredString(info.Title, 'Title', infoPath);
      const fileName = requiredString(info.FileName, 'FileName', infoPath);
      const thumbnail = optionalString(info.Thumbnail);
      const entry = confinedPackPath(packDir, fileName, 'FileName', infoPath);
      if (!existsSync(entry.diskPath)) {
        console.warn(`${infoPath}: FileName "${fileName}" is missing on disk`);
      }
      let thumbUrl: string | null = null;
      if (thumbnail) {
        const thumb = confinedPackPath(packDir, thumbnail, 'Thumbnail', infoPath);
        if (!existsSync(thumb.diskPath)) {
          console.warn(`${infoPath}: Thumbnail "${thumbnail}" is missing on disk`);
        } else {
          thumbUrl = thumbnailUrl(id, thumb.urlPath);
        }
      }
      const badge = badgeFromInfo(info);
      const audioEnabled = parseAudioEnabled(info);
      packs.push({
        id,
        title,
        badge,
        entryUrl: entryUrl(id, entry.urlPath),
        thumbnailUrl: thumbUrl,
        properties,
        audioEnabled,
      });
      enginePacks.push({
        id,
        title,
        fileName: entry.urlPath,
        badge,
        audioEnabled,
        properties,
      });
    }
  }

  writeIfChanged(outputFile, serializeCatalog(packs));
  writeIfChanged(jsonOutputFile, serializeEngineCatalogJson(enginePacks));

  return { packs, infoFiles, propertiesFiles, jsonOutputFile };
}

export function wallpaperCatalogPlugin(rootDir = process.cwd()): Plugin {
  return {
    name: 'lively-wallpaper-catalog',
    buildStart() {
      const { infoFiles, propertiesFiles } = generateCatalog(rootDir);
      for (const file of [...infoFiles, ...propertiesFiles]) {
        this.addWatchFile(file);
      }
    },
    configureServer(server) {
      const sync = () => {
        const { infoFiles, propertiesFiles } = generateCatalog(rootDir);
        for (const file of [...infoFiles, ...propertiesFiles]) {
          server.watcher.add(file);
        }
      };
      sync();
      server.watcher.on('all', (_event, file) => {
        if (
          file.endsWith(`${path.sep}LivelyInfo.json`) ||
          file.endsWith(`${path.sep}LivelyProperties.json`)
        ) {
          sync();
        }
      });
    },
  };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  generateCatalog(process.cwd());
}
