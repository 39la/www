import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import {
  createVisibilityResolver,
  filterFragmentBody,
  markdownSyntax,
  parseVisibilityInput,
  planFragments,
  redactFragmentBody,
  type Visibility,
  type VisibilityConfig,
  type VisibilityInput,
} from "@saqula/visibility";
import { pageDates, primePageDates, type DateSource } from "./dates";
import { describePage } from "./describe-page";
import { createContentImageIndex } from "./images";
import { createMedia, type Media } from "@saqula/media";
import { parseLinkTarget } from "@saqula/content";
import { splitFrontmatter } from "@saqula/content";
import { resolvePageSummary } from "./metadata";
import { discoverSourceFiles, readSourceFiles, type FileSource } from "./files";

export interface SourceConfig extends FileSource {
  visibility?: VisibilityInput;
}

export interface SiteConfig {
  site?: {
    url?: string;
    name?: string;
    description?: string;
    author?: string;
    locale?: string;
  };
  content: {
    sources: SourceConfig[];
    cosenseProject?: string;
    ignore?: string[];
    visibility?: VisibilityConfig;
  };
  client?: {
    enabled?: boolean;
    pageList?: boolean;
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
  target?: string;
  section: string;
  visibility: Visibility;
  redactedLines: number;
  summary: string;
  thumbnail?: string;
  created?: string;
  updated?: string;
}

export interface LoadResult {
  pages: Page[];
  duplicates: string[];
  errors: { filePath: string; message: string }[];
  warnings: string[];
  siteUrl: string;
  siteName: string;
  siteDescription: string;
  siteAuthor: string;
  siteLocale: string;
  cosenseProject: string | undefined;
  client: { enabled: boolean; pageList: boolean };
}

export interface LoadOptions {
  config?: SiteConfig;
  media?: Media;
}

function resolveDir(root: string, dir: string): string {
  if (dir === "~") return homedir();
  if (dir.startsWith("~/")) return path.join(homedir(), dir.slice(2));
  return path.resolve(root, dir);
}

export async function loadPages(root: string, options: LoadOptions = {}): Promise<LoadResult> {
  const config =
    options.config ??
    (JSON.parse(await fs.readFile(path.join(root, "site.config.json"), "utf8")) as SiteConfig);

  const siteUrl = (config.site?.url ?? "https://example.com").replace(/\/+$/, "");
  const media = options.media ?? createMedia();
  const profile = {
    image: 0,
    scan: 0,
    read: 0,
    frontmatter: 0,
    describe: 0,
    dates: 0,
    summary: 0,
    total: 0,
  };
  const totalStart = performance.now();
  const pages: Page[] = [];
  const duplicates: string[] = [];
  const errors: { filePath: string; message: string }[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  const visibilityResolver = createVisibilityResolver(config.content.visibility ?? {});
  const markers = config.content.visibility?.markers;

  const scanStart = performance.now();
  const sources = await Promise.all(
    config.content.sources.map(async (source) => {
      const dir = resolveDir(root, source.dir);
      const discovered = await discoverSourceFiles(source, dir, config.content.ignore);
      warnings.push(...discovered.warnings);
      return { source, dir, rules: discovered.rules, files: discovered.files };
    }),
  );
  profile.scan += performance.now() - scanStart;
  const rulesBySource = new Map(sources.map(({ source, rules }) => [source.name, rules]));

  const imageStart = performance.now();
  const images = await createContentImageIndex(
    config.content.sources,
    (dir) => resolveDir(root, dir),
    (source, relativePath) => rulesBySource.get(source.name)?.ignores(relativePath) ?? false,
    media,
  );
  profile.image = performance.now() - imageStart;

  const pendingDates: { page: Page; source: DateSource }[] = [];

  for (const { source, dir, files: candidates } of sources) {
    const readStart = performance.now();
    const fileSources = await readSourceFiles(candidates);
    profile.read += performance.now() - readStart;

    for (const filePath of candidates) {
      const relativePath = path.relative(dir, filePath).split(path.sep).join("/");

      try {
        const fileSource = fileSources.get(filePath);
        if (fileSource instanceof Error) throw fileSource;
        if (fileSource === undefined) throw new Error(`cannot read ${filePath}`);
        const frontmatterStart = performance.now();
        const parsed = splitFrontmatter(fileSource, filePath);
        profile.frontmatter += performance.now() - frontmatterStart;
        const pageVisibility = parseVisibilityInput(parsed.data.visibility);
        if (parsed.data.visibility !== undefined && !pageVisibility) {
          warnings.push(`${relativePath}: visibility の形式が正しくありません`);
        }
        const resolvedVisibility = visibilityResolver.resolve({
          source: source.name,
          path: relativePath,
          sourceDefault: source.visibility,
          page: pageVisibility,
        });
        for (const key of resolvedVisibility.ignored) {
          warnings.push(`${relativePath}: visibility.${key} は親ルールでロックされています`);
        }
        if (!resolvedVisibility.visibility.build) continue;

        const fragments = planFragments({
          body: parsed.body,
          syntax: markdownSyntax,
          markers,
        });
        warnings.push(...fragments.warnings.map((warning) => `${relativePath}: ${warning}`));
        const visibleBody = filterFragmentBody(parsed.body, fragments);
        const redactedBody = redactFragmentBody(parsed.body, fragments);

        const describeStart = performance.now();
        const description = describePage({
          filePath,
          relativePath,
          body: visibleBody,
          data: parsed.data,
        });
        profile.describe += performance.now() - describeStart;
        const target =
          description.format === "link" ? parseLinkTarget(visibleBody, filePath) : undefined;
        const data = target ? { ...parsed.data, target } : parsed.data;
        const body = target ? "" : visibleBody;

        if (seen.has(description.path)) {
          duplicates.push(`${description.path} ${relativePath}`);
          continue;
        }

        seen.add(description.path);
        const dateSource: DateSource = {
          filePath,
          created: typeof data.created === "string" ? data.created : undefined,
          updated: typeof data.updated === "string" ? data.updated : undefined,
        };
        const summaryStart = performance.now();
        const summary = resolvePageSummary({
          body,
          format: description.format,
          title: description.title,
          filePath,
          relativePath,
          data,
          images,
        });
        profile.summary += performance.now() - summaryStart;

        const page: Page = {
          source: `${parsed.header}${redactedBody.body}`,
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
          target,
          section: summary.section,
          visibility: resolvedVisibility.visibility,
          redactedLines: redactedBody.removed,
          summary: summary.summary,
          thumbnail: summary.thumbnail,
        };
        pages.push(page);
        pendingDates.push({ page, source: dateSource });
      } catch (error) {
        errors.push({
          filePath,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  const datesStart = performance.now();
  await primePageDates(pendingDates.map((item) => item.source));
  await Promise.all(
    pendingDates.map(async ({ page, source }) => {
      const dates = await pageDates(source);
      page.created = dates.created;
      page.updated = dates.updated;
    }),
  );
  profile.dates += performance.now() - datesStart;

  profile.total = performance.now() - totalStart;
  if (process.env.OX_PROFILE === "1") {
    console.log(
      `[profile:loader] total=${profile.total.toFixed(0)}ms image=${profile.image.toFixed(0)}ms scan=${profile.scan.toFixed(0)}ms read=${profile.read.toFixed(0)}ms frontmatter=${profile.frontmatter.toFixed(0)}ms describe=${profile.describe.toFixed(0)}ms dates=${profile.dates.toFixed(0)}ms summary=${profile.summary.toFixed(0)}ms`,
    );
  }

  return {
    pages,
    duplicates,
    errors,
    warnings,
    siteUrl,
    siteName: config.site?.name ?? "site",
    siteDescription: config.site?.description ?? "",
    siteAuthor: config.site?.author ?? config.site?.name ?? "site",
    siteLocale: config.site?.locale ?? "ja",
    cosenseProject: config.content.cosenseProject,
    client: {
      enabled: config.client?.enabled ?? true,
      pageList: config.client?.pageList ?? true,
    },
  };
}
