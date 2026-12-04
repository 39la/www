import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../cache";
import {
  PageCatalog,
  type CatalogResolution,
  type LinkKind,
  type SerializedCatalogPage,
} from "@saqula/content/catalog";

const MANIFEST_VERSION = 1;

interface CatalogManifest {
  version: number;
  pages: SerializedCatalogPage[];
}

function catalogManifestPath(root = process.cwd()): string {
  return path.join(root, ".cache", "content", "catalog.json");
}

/** catalog をディスクへ書く。読み手が半端な JSON を見ないよう原子的に置く。 */
export async function writeCatalogManifest(
  catalog: PageCatalog<unknown>,
  root = process.cwd(),
): Promise<void> {
  const manifest: CatalogManifest = {
    version: MANIFEST_VERSION,
    pages: catalog.toJSON(),
  };

  await writeFileAtomic(catalogManifestPath(root), JSON.stringify(manifest));
}

/**
 * `astro.config.mjs` の Sätteri resolver 用。
 *
 * 設定評価時には glob も YAML も読まない。`getStaticPaths()` が
 * `getPages()` を通した後に、catalog.json を mtime で読み直すだけ。
 */
interface CatalogResolver {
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
