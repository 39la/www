import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Loader } from "astro/loaders";
import {
  createContentImageIndex as createIndex,
  createIgnoreRules,
  loadPages,
  type Page,
} from "@saqula/app-core";
import { getContent, resolveContentPath } from "./config";
import { mediaStore } from "./media-store";

type LoaderFormat = "markdown" | "cosense" | "link";

const FORMAT_OF: Record<LoaderFormat, Page["format"][]> = {
  markdown: ["markdown", "mdx"],
  cosense: ["cosense"],
  link: ["link"],
};

interface Snapshot {
  root: string;
  promise: Promise<Page[]>;
  pages?: Page[];
}

const SNAPSHOT = Symbol.for("@saqula/app-astro:content");
type SnapshotStore = Map<string, Snapshot>;

function snapshotStore(): SnapshotStore {
  const global = globalThis as typeof globalThis & { [SNAPSHOT]?: SnapshotStore };
  return (global[SNAPSHOT] ??= new Map());
}

export function loadAllPages(root: string): Promise<Page[]> {
  const store = snapshotStore();
  const known = store.get(root);
  if (known) return known.promise;

  const snapshot: Snapshot = { root, promise: Promise.resolve([]) };
  snapshot.promise = loadPages(root).then((result) => {
    for (const error of result.errors) {
      console.error(`[content] ${error.filePath}: ${error.message}`);
    }
    snapshot.pages = result.pages;
    return result.pages;
  });

  store.set(root, snapshot);
  return snapshot.promise;
}

export function loadedPages(): Page[] | undefined {
  for (const snapshot of snapshotStore().values()) {
    if (snapshot.pages) return snapshot.pages;
  }
  return undefined;
}

export function createContentLoader(format: LoaderFormat): Loader {
  const wanted = new Set<Page["format"]>(FORMAT_OF[format]);

  return {
    name: `${format}-content-loader`,
    load: async ({ config, store, watcher }) => {
      const root = fileURLToPath(config.root);
      const entries = (await loadAllPages(root)).filter((page) => wanted.has(page.format));
      const ids = new Set<string>();

      for (const page of entries) {
        const id = page.path;
        ids.add(id);
        store.set({
          id,
          data: { page },
          filePath: path.relative(root, page.filePath).split(path.sep).join("/"),
          digest: createHash("sha1").update(`${page.path}\n${page.body}`).digest("hex"),
          ...(format === "markdown" ? { body: page.body, deferredRender: true } : {}),
        });
      }

      for (const id of store.keys()) {
        if (!ids.has(id)) store.delete(id);
      }

      for (const source of new Set(entries.map((page) => page.filePath))) {
        watcher?.add(source);
      }
    },
  };
}

let pendingImages: ReturnType<typeof createIndex> | undefined;

async function buildImageIndex() {
  const content = getContent();
  const rules = new Map<string, Awaited<ReturnType<typeof createIgnoreRules>>>();

  for (const source of content.sources) {
    rules.set(
      source.name,
      await createIgnoreRules(resolveContentPath(source.dir), source.ignoreFiles, source.ignore),
    );
  }

  return createIndex(
    content.sources,
    resolveContentPath,
    (source, relativePath) => rules.get(source.name)?.ignores(relativePath) ?? false,
    mediaStore,
  );
}

export function createContentImageIndex() {
  pendingImages ??= buildImageIndex();
  return pendingImages;
}
