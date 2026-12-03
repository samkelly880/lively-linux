import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { badgeFromInfo, entryUrl, thumbnailUrl } from './catalog.ts';
import type { LivelyInfo, WallpaperPack } from './types.ts';

export interface GenerateCatalogOptions {
  wallpapersDir?: string;
  outputFile?: string;
}

export interface GenerateCatalogResult {
  packs: WallpaperPack[];
  infoFiles: string[];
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

function parseInfo(infoPath: string): LivelyInfo {
  let raw: string;
  try {
    raw = readFileSync(infoPath, 'utf8');
  } catch (error) {
    throw new Error(`${infoPath}: could not read LivelyInfo.json (${String(error)})`);
  }
  try {
    return JSON.parse(raw) as LivelyInfo;
  } catch {
    throw new Error(`${infoPath}: invalid JSON`);
  }
}

function serializeCatalog(packs: WallpaperPack[]): string {
  return `import type { WallpaperPack } from './types.ts';\n\nexport const generatedCatalog: WallpaperPack[] = ${JSON.stringify(packs, null, 2)};\n`;
}

export function generateCatalog(
  rootDir: string,
  options: GenerateCatalogOptions = {},
): GenerateCatalogResult {
  const wallpapersDir = options.wallpapersDir ?? path.join(rootDir, 'public', 'wallpapers');
  const outputFile = options.outputFile ?? path.join(rootDir, 'src', 'catalog.generated.ts');
  const packs: WallpaperPack[] = [];
  const infoFiles: string[] = [];

  if (existsSync(wallpapersDir) && isDirectory(wallpapersDir)) {
    const ids = readdirSync(wallpapersDir).filter((id) => isDirectory(path.join(wallpapersDir, id))).sort();
    for (const id of ids) {
      const infoPath = path.join(wallpapersDir, id, 'LivelyInfo.json');
      if (!existsSync(infoPath)) continue;
      infoFiles.push(infoPath);
      const info = parseInfo(infoPath);
      const title = requiredString(info.Title, 'Title', infoPath);
      const fileName = requiredString(info.FileName, 'FileName', infoPath);
      const thumbnail = optionalString(info.Thumbnail);
      const fileOnDisk = path.join(wallpapersDir, id, fileName);
      if (!existsSync(fileOnDisk)) {
        console.warn(`${infoPath}: FileName "${fileName}" is missing on disk`);
      }
      if (thumbnail) {
        const thumbOnDisk = path.join(wallpapersDir, id, thumbnail);
        if (!existsSync(thumbOnDisk)) {
          console.warn(`${infoPath}: Thumbnail "${thumbnail}" is missing on disk`);
        }
      }
      packs.push({
        id,
        title,
        badge: badgeFromInfo(info),
        entryUrl: entryUrl(id, fileName),
        thumbnailUrl: existsSync(path.join(wallpapersDir, id, thumbnail ?? ''))
          ? thumbnailUrl(id, thumbnail)
          : null,
      });
    }
  }

  const next = serializeCatalog(packs);
  mkdirSync(path.dirname(outputFile), { recursive: true });
  let previous = '';
  try {
    previous = readFileSync(outputFile, 'utf8');
  } catch {
    previous = '';
  }
  if (previous !== next) {
    writeFileSync(outputFile, next, 'utf8');
  }

  return { packs, infoFiles };
}

export function wallpaperCatalogPlugin(rootDir = process.cwd()): Plugin {
  return {
    name: 'lively-wallpaper-catalog',
    buildStart() {
      const { infoFiles } = generateCatalog(rootDir);
      for (const file of infoFiles) {
        this.addWatchFile(file);
      }
    },
    configureServer(server) {
      const sync = () => {
        const { infoFiles } = generateCatalog(rootDir);
        for (const file of infoFiles) {
          server.watcher.add(file);
        }
      };
      sync();
      server.watcher.on('all', (_event, file) => {
        if (file.endsWith(`${path.sep}LivelyInfo.json`)) {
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
