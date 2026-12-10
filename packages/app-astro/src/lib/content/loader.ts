import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Loader } from "astro/loaders";
import { loadPages, type Page } from "@saqula/app-core";

type LoaderFormat = "markdown" | "cosense" | "link";

const FORMAT_OF: Record<LoaderFormat, Page["format"][]> = {
  markdown: ["markdown", "mdx"],
  cosense: ["cosense"],
  link: ["link"],
};

let snapshot: { root: string; pages: Promise<Page[]> } | undefined;

function loadSnapshot(root: string): Promise<Page[]> {
  if (snapshot?.root === root) return snapshot.pages;

  const pages = loadPages(root).then((result) => {
    for (const error of result.errors) {
      console.error(`[content] ${error.filePath}: ${error.message}`);
    }
    return result.pages;
  });

  snapshot = { root, pages };
  return pages;
}

export function createContentLoader(format: LoaderFormat): Loader {
  const wanted = new Set<Page["format"]>(FORMAT_OF[format]);

  return {
    name: `${format}-content-loader`,
    load: async ({ config, store, watcher }) => {
      const root = fileURLToPath(config.root);
      const entries = (await loadSnapshot(root)).filter((page) => wanted.has(page.format));
      const ids = new Set<string>();

      for (const page of entries) {
        const id = page.path;
        ids.add(id);
        store.set({
          id,
          data: { page },
          body: page.body,
          filePath: path.relative(root, page.filePath).split(path.sep).join("/"),
          digest: createHash("sha1").update(`${page.path}\n${page.body}`).digest("hex"),
          ...(format === "markdown" ? { deferredRender: true } : {}),
        });
      }

      for (const id of store.keys()) {
        if (!ids.has(id)) store.delete(id);
      }

      for (const source of new Set(entries.map((page) => page.source))) {
        watcher?.add(source);
      }
    },
  };
}
