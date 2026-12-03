import { mkdir, rename, writeFile } from "node:fs/promises";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  PageCatalog,
  type CatalogResolution,
  type LinkKind,
  type SerializedCatalogPage,
} from "./catalog";

const MANIFEST_VERSION = 1;

export interface CatalogManifest {
  version: number;
  /** 生成時の preview mode。ビルドでは production。 */
  mode: string;
  pages: SerializedCatalogPage[];
}

export function catalogManifestPath(root = process.cwd()): string {
  return path.join(root, ".cache", "content", "catalog.json");
}

/** catalog をディスクへ書く。読み手が半端な JSON を見ないよう原子的に置く。 */
export async function writeCatalogManifest(
  catalog: PageCatalog<unknown>,
  mode: string,
  root = process.cwd(),
): Promise<void> {
  const file = catalogManifestPath(root);
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const manifest: CatalogManifest = {
    version: MANIFEST_VERSION,
    mode,
    pages: catalog.toJSON(),
  };

  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(temporary, JSON.stringify(manifest), "utf8");
  await rename(temporary, file);
}

/**
 * `astro.config.mjs` の Sätteri resolver 用。
 *
 * 設定評価時には glob も YAML も読まない。`getStaticPaths()` が
 * `getPages()` を通した後に、catalog.json を mtime で読み直すだけ。
 */
export interface CatalogResolver {
  resolve(target: string, kind: LinkKind): CatalogResolution<never> | undefined;
}

export function createCatalogResolver(file = catalogManifestPath()): CatalogResolver {
  let cached: { mtimeMs: number; size: number; catalog: PageCatalog<never> } | undefined;

  const load = (): PageCatalog<never> | undefined => {
    let stat;
    try {
      stat = statSync(file);
    } catch {
      return undefined;
    }

    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.catalog;
    }

    try {
      const manifest = JSON.parse(readFileSync(file, "utf8")) as CatalogManifest;
      if (manifest.version !== MANIFEST_VERSION || !Array.isArray(manifest.pages)) {
        return undefined;
      }
      const catalog = PageCatalog.fromJSON(manifest.pages);
      cached = { mtimeMs: stat.mtimeMs, size: stat.size, catalog };
      return catalog;
    } catch {
      return undefined;
    }
  };

  return {
    resolve(target, kind) {
      return load()?.resolve(target, kind);
    },
  };
}
