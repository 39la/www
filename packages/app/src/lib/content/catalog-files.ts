import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { globSync } from "tinyglobby";
import { cosenseTitle } from "@saqula/astro-cosense";
import { getContent, resolveContentPath } from "../site/config";
import { resolvePageVisibility } from "../site/visibility";
import { createIgnoreMatcher } from "../links/content-ignore";
import { splitFrontmatter } from "./loader";
import { markdownTitle, resolveSlug, resolveTitle } from "./naming";
import { routeSlug } from "../routing/slug";
import { PageCatalog, type CatalogFormat, type CatalogPage } from "./catalog";
import { writeCatalogManifest } from "./catalog-manifest";

const PAGE_EXTENSION = /\.(md|mdx|csn|ln)$/i;
const INCLUDE = ["**/*.{md,mdx,csn,ln}"];

/**
 * Astro の content loader が走る前に、catalog.json を作る。
 *
 * Sätteri の [[...]] resolver は設定評価後の Markdown コンパイル時に動くため、
 * getPages() が書く catalog では間に合わないことがある。ここではファイルと
 * site.config.json だけを読み、描画と同じ slug / title / visibility を作る。
 * getPages() が後で完全な catalog（重複解決済み）を上書きする。
 */
export async function ensureFilesystemCatalog(root = process.cwd()): Promise<void> {
  const pages = createFilesystemCatalog();
  await writeCatalogManifest(pages, "filesystem", root);
}

export function createFilesystemCatalog(root = process.cwd()): PageCatalog<never> {
  return new PageCatalog(scanCatalogPages(root));
}

function scanCatalogPages(root: string): CatalogPage<never>[] {
  const pages: CatalogPage<never>[] = [];
  const seen = new Set<string>();

  for (const source of getContent().sources) {
    const directory = resolveContentPath(source.dir);
    if (!existsSync(directory)) continue;

    let files: string[];
    try {
      files = globSync(source.include?.length ? source.include : INCLUDE, {
        cwd: directory,
        absolute: true,
        onlyFiles: true,
        dot: false,
        followSymbolicLinks: false,
        caseSensitiveMatch: false,
      });
    } catch {
      continue;
    }

    const ignores = createIgnoreMatcher(directory, source);

    for (const file of files) {
      const absolutePath = path.resolve(file);
      if (seen.has(absolutePath)) continue;

      const relative = path.relative(directory, absolutePath).split(path.sep).join("/");
      if (ignores.ignores(relative)) continue;
      if (!PAGE_EXTENSION.test(relative)) continue;

      const extension = PAGE_EXTENSION.exec(relative)?.[1]?.toLowerCase();
      if (!extension) continue;

      const format: CatalogFormat =
        extension === "csn"
          ? "cosense"
          : extension === "ln"
            ? "link"
            : extension === "mdx"
              ? "mdx"
              : "markdown";
      if (
        source.formats &&
        !source.formats.some((item) => item === (format === "mdx" ? "markdown" : format))
      ) {
        continue;
      }

      const contents = readFileSync(absolutePath, "utf8");
      const { data: frontmatter, body } = splitFrontmatter(contents, relative);
      const stem = path.posix.basename(relative).replace(PAGE_EXTENSION, "");
      const heading =
        format === "cosense"
          ? cosenseTitle(body)
          : format === "link"
            ? undefined
            : markdownTitle(body);
      const title = resolveTitle(
        {
          heading,
          frontmatterTitle: typeof frontmatter.title === "string" ? frontmatter.title : undefined,
        },
        stem,
      );
      const slug = resolveSlug(
        typeof frontmatter.slug === "string" ? frontmatter.slug : undefined,
        stem,
      );
      const visibility = resolvePageVisibility({
        source: source.name,
        path: relative,
        sourceDefault: source.visibility,
        page: frontmatter.visibility as never,
      }).visibility;

      const withoutExtension = relative.replace(PAGE_EXTENSION, "");
      const stems = [...new Set([stem, withoutExtension])];

      seen.add(absolutePath);
      pages.push({
        id: absolutePath,
        entry: null as never,
        filePath: path.relative(root, absolutePath).split(path.sep).join("/"),
        slug: slug.normalize("NFC"),
        path: `/${routeSlug(slug)}/`,
        title: title.title,
        format,
        stems,
        visibility,
      });
    }
  }

  return pages;
}
