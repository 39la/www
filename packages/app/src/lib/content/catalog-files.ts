import { readFileSync } from "node:fs";
import path from "node:path";
import type { VisibilityInput } from "@saqula/content";
import { getContent } from "../site/config";
import { toPosix } from "../posix";
import { PageCatalog, type CatalogPage } from "@saqula/content/catalog";
import { writeCatalogManifest } from "./catalog-manifest";
import { catalogPageOf, describePage } from "@saqula/content/describe-page";
import { pageFormat } from "@saqula/content/formats";
import { resolvePageVisibility } from "../site/visibility";
import { listContentFiles } from "./files";
import { splitFrontmatter } from "@saqula/content/frontmatter";

export async function ensureFilesystemCatalog(root = process.cwd()): Promise<void> {
  await writeCatalogManifest(await createFilesystemCatalog(root), root);
}

async function createFilesystemCatalog(root = process.cwd()): Promise<PageCatalog<never>> {
  const sources = new Map(getContent().sources.map((source) => [source.name, source]));
  const files = await listContentFiles(["markdown", "cosense", "link"]);
  const pages: CatalogPage<never>[] = [];

  for (const file of files) {
    const source = sources.get(file.sourceName);
    const format = pageFormat(file.relativePath);
    if (!source || !format) continue;
    if (source.formats && !source.formats.includes(format === "mdx" ? "markdown" : format)) {
      continue;
    }

    const contents = readFileSync(file.absolutePath, "utf8");
    const { data, body } = splitFrontmatter(contents, file.relativePath);
    const description = describePage({
      filePath: file.relativePath,
      relativePath: file.relativePath,
      body,
      data,
    });
    const visibility = resolvePageVisibility({
      source: file.sourceName,
      path: file.relativePath,
      sourceDefault: source.visibility,
      page: data.visibility as VisibilityInput | undefined,
    }).visibility;

    pages.push(
      catalogPageOf(description, {
        id: file.absolutePath,
        entry: null as never,
        filePath: toPosix(path.relative(root, file.absolutePath)),
        visibility,
      }),
    );
  }

  return new PageCatalog(pages);
}
