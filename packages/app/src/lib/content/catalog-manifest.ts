import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Visibility } from "@saqula/content";
import { VISIBILITY_LINKS, VISIBILITY_MEDIA } from "@saqula/content";
import {
  PageCatalog,
  type CatalogResolution,
  type LinkKind,
  type SerializedCatalogPage,
} from "@saqula/content/catalog";
import { PAGE_FORMATS } from "@saqula/content/formats";
import { writeFileAtomic } from "../cache";

const MANIFEST_VERSION = 1;
type ManifestVersion = typeof MANIFEST_VERSION;

interface CatalogManifest {
  version: ManifestVersion;
  pages: SerializedCatalogPage[];
}

const PAGE_FORMATS_SET: ReadonlySet<string> = new Set(PAGE_FORMATS);
const LINKS_SET: ReadonlySet<string> = new Set(VISIBILITY_LINKS);
const MEDIA_SET: ReadonlySet<string> = new Set(VISIBILITY_MEDIA);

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
  resolve(target: string, kind: LinkKind): CatalogResolution<undefined> | undefined;
}

export function createCatalogResolver(file = catalogManifestPath()): CatalogResolver {
  let cached: { mtimeMs: number; size: number; catalog: PageCatalog<undefined> } | undefined;

  const load = (): PageCatalog<undefined> | undefined => {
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
      const manifest = parseManifest(JSON.parse(readFileSync(file, "utf8")));
      if (!manifest) return undefined;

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

function parseManifest(value: unknown): CatalogManifest | undefined {
  if (!isRecord(value)) return undefined;
  if (value.version !== MANIFEST_VERSION) return undefined;
  if (!Array.isArray(value.pages) || !value.pages.every(isSerializedCatalogPage)) return undefined;

  return { version: MANIFEST_VERSION, pages: value.pages };
}

function isSerializedCatalogPage(value: unknown): value is SerializedCatalogPage {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === "string" &&
    typeof value.filePath === "string" &&
    typeof value.slug === "string" &&
    typeof value.path === "string" &&
    typeof value.title === "string" &&
    typeof value.format === "string" &&
    PAGE_FORMATS_SET.has(value.format) &&
    Array.isArray(value.stems) &&
    value.stems.every((stem) => typeof stem === "string") &&
    isVisibility(value.visibility)
  );
}

function isVisibility(value: unknown): value is Visibility {
  if (!isRecord(value)) return false;

  return (
    typeof value.build === "boolean" &&
    typeof value.index === "boolean" &&
    typeof value.noindex === "boolean" &&
    typeof value.links === "string" &&
    LINKS_SET.has(value.links) &&
    typeof value.media === "string" &&
    MEDIA_SET.has(value.media)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
