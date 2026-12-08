import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { normalizeVisibility, type Visibility } from "@saqula/content";
import { cosensePlainText } from "@saqula/content/cosense";
import { pageDates } from "@saqula/content/dates";
import { describePage } from "@saqula/content/describe-page";
import { includeForFormats } from "@saqula/content/formats";
import { splitFrontmatter } from "@saqula/content/frontmatter";
import { createIgnoreRules } from "@saqula/content/ignore";
import { markdownPlainText, stripBareUrls, truncateExcerpt } from "@saqula/content/summary";
import { glob } from "tinyglobby";

interface SourceConfig {
  name: string;
  dir: string;
  include?: string[];
  formats?: string[];
  ignoreFiles?: string[];
}

interface SiteConfig {
  site?: {
    url?: string;
    name?: string;
    description?: string;
    author?: string;
  };
  content: {
    sources: SourceConfig[];
    cosenseProject?: string;
  };
}

export interface Page {
  source: string;
  body: string;
  data: Record<string, unknown>;
  filePath: string;
  relativePath: string;
  path: string;
  url: string;
  sourceUrl: string;
  title: string;
  titleFromBody: boolean;
  slug: string;
  rawName: string;
  extension: string;
  format: "markdown" | "mdx" | "cosense" | "link";
  section: string;
  visibility: Visibility;
  summary: string;
  created?: string;
  updated?: string;
}

export interface LoadResult {
  pages: Page[];
  duplicates: string[];
  errors: { filePath: string; message: string }[];
  siteUrl: string;
  siteName: string;
  siteDescription: string;
  siteAuthor: string;
  cosenseProject: string | undefined;
}

const DEFAULT_INCLUDE = ["**/*.{md,mdx}"];

function resolveDir(root: string, dir: string): string {
  if (dir === "~") return homedir();
  if (dir.startsWith("~/")) return path.join(homedir(), dir.slice(2));
  return path.resolve(root, dir);
}

export async function loadPages(root: string): Promise<LoadResult> {
  const config = JSON.parse(
    await fs.readFile(path.join(root, "site.config.json"), "utf8"),
  ) as SiteConfig;

  const siteUrl = (config.site?.url ?? "https://example.com").replace(/\/+$/, "");
  const pages: Page[] = [];
  const duplicates: string[] = [];
  const errors: { filePath: string; message: string }[] = [];
  const seen = new Set<string>();

  for (const source of config.content.sources) {
    const dir = resolveDir(root, source.dir);
    const rules = await createIgnoreRules(dir, source.ignoreFiles);
    const include =
      source.include ??
      (source.formats?.length ? includeForFormats(source.formats as never) : DEFAULT_INCLUDE);
    const matches = await glob(include, {
      cwd: dir,
      absolute: true,
      onlyFiles: true,
      dot: true,
      followSymbolicLinks: false,
      caseSensitiveMatch: false,
    });

    for (const filePath of matches.sort()) {
      const relativePath = path.relative(dir, filePath).split(path.sep).join("/");
      if (rules.ignores(relativePath)) continue;

      try {
        const source = await fs.readFile(filePath, "utf8");
        const { data, body } = splitFrontmatter(source, filePath);
        const visibility = normalizeVisibility(
          typeof data.visibility === "object" && data.visibility !== null
            ? (data.visibility as never)
            : undefined,
        );

        if (!visibility.build) continue;

        const description = describePage({ filePath, relativePath, body, data });

        if (seen.has(description.path)) {
          duplicates.push(`${description.path} ${relativePath}`);
          continue;
        }

        seen.add(description.path);
        const dates = await pageDates({
          filePath,
          created: typeof data.created === "string" ? data.created : undefined,
          updated: typeof data.updated === "string" ? data.updated : undefined,
        });
        const explicitSummary = typeof data.summary === "string" ? data.summary.trim() : "";
        const plain = stripBareUrls(
          description.format === "cosense" ? cosensePlainText(body) : markdownPlainText(body),
        );
        const summary =
          explicitSummary || (plain && plain !== description.title ? truncateExcerpt(plain) : "");

        pages.push({
          source,
          body,
          data,
          filePath,
          relativePath,
          path: description.path,
          url: new URL(description.path, `${siteUrl}/`).href,
          sourceUrl: new URL(`${description.path}index.${description.extension}`, `${siteUrl}/`)
            .href,
          title: description.title,
          titleFromBody: description.titleFromBody,
          slug: description.routeSlug,
          rawName: `${description.routeSlug}.${description.extension}`,
          extension: description.extension,
          format: description.format,
          section:
            typeof data.section === "string"
              ? data.section.trim()
              : relativePath.includes("/")
                ? (relativePath.split("/")[0] ?? "")
                : "",
          visibility,
          summary,
          created: dates.created,
          updated: dates.updated,
        });
      } catch (error) {
        errors.push({
          filePath,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return {
    pages,
    duplicates,
    errors,
    siteUrl,
    siteName: config.site?.name ?? "site",
    siteDescription: config.site?.description ?? "",
    siteAuthor: config.site?.author ?? config.site?.name ?? "site",
    cosenseProject: config.content.cosenseProject,
  };
}
