import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import {
  createVisibilityResolver,
  filterFragmentBody,
  markdownSyntax,
  parseVisibilityInput,
  planFragments,
  type Visibility,
  type VisibilityConfig,
  type VisibilityInput,
} from "@saqula/visibility";
import { cosensePlainText } from "@saqula/cosense";
import { pageDates } from "./dates";
import { describePage } from "./describe-page";
import { includeForFormats, pageType } from "@saqula/content";
import { createContentImageIndex } from "./images";
import { parseLinkTarget } from "@saqula/content";
import { splitFrontmatter } from "@saqula/content";
import { createIgnoreRules } from "./ignore";
import {
  firstContentImage,
  markdownPlainText,
  safeImageUrl,
  stripBareUrls,
  truncateExcerpt,
} from "./summary";
import { glob } from "tinyglobby";
import { pathToFileURL } from "node:url";

interface SourceConfig {
  name: string;
  dir: string;
  include?: string[];
  formats?: string[];
  ignoreFiles?: string[];
  ignore?: string[];
  visibility?: VisibilityInput;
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
  cosenseProject: string | undefined;
  client: { enabled: boolean; pageList: boolean };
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

  const sources = await Promise.all(
    config.content.sources.map(async (source) => {
      const dir = resolveDir(root, source.dir);
      const rules = await createIgnoreRules(
        dir,
        source.ignoreFiles,
        source.ignore ?? config.content.ignore,
        (file) => warnings.push(`${source.name}: ignore ファイルがありません: ${file}`),
      );
      const include =
        source.include ??
        (source.formats?.length ? includeForFormats(source.formats as never) : DEFAULT_INCLUDE);
      return { source, dir, rules, include };
    }),
  );
  const rulesBySource = new Map(sources.map(({ source, rules }) => [source.name, rules]));

  const imageStart = performance.now();
  const images = await createContentImageIndex(
    config.content.sources,
    (dir) => resolveDir(root, dir),
    (source, relativePath) => rulesBySource.get(source.name)?.ignores(relativePath) ?? false,
  );
  profile.image = performance.now() - imageStart;

  for (const { source, dir, rules, include } of sources) {
    const scanStart = performance.now();
    const matches = await glob(include, {
      cwd: dir,
      absolute: true,
      onlyFiles: true,
      dot: true,
      followSymbolicLinks: false,
      caseSensitiveMatch: false,
      ignore: rules.globIgnore,
    });
    profile.scan += performance.now() - scanStart;

    const priority = (file: string): number => {
      const format = pageType(file)?.format;
      if (format === "markdown" || format === "mdx") return 0;
      if (format === "cosense") return 1;
      return 2;
    };

    const candidates = matches
      .sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))
      .filter((filePath) => !rules.ignores(path.relative(dir, filePath).split(path.sep).join("/")));

    const fileSources = new Map<string, string | Error>();
    const readStart = performance.now();
    for (let index = 0; index < candidates.length; index += 64) {
      await Promise.all(
        candidates.slice(index, index + 64).map(async (filePath) => {
          try {
            fileSources.set(filePath, await fs.readFile(filePath, "utf8"));
          } catch (error) {
            fileSources.set(filePath, error instanceof Error ? error : new Error(String(error)));
          }
        }),
      );
    }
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
        const datesStart = performance.now();
        const dates = await pageDates({
          filePath,
          created: typeof data.created === "string" ? data.created : undefined,
          updated: typeof data.updated === "string" ? data.updated : undefined,
        });
        profile.dates += performance.now() - datesStart;
        const summaryStart = performance.now();
        const explicitSummary = typeof data.summary === "string" ? data.summary.trim() : "";
        const plain = stripBareUrls(
          description.format === "cosense" ? cosensePlainText(body) : markdownPlainText(body),
        );
        const summary =
          explicitSummary || (plain && plain !== description.title ? truncateExcerpt(plain) : "");
        const fileURL = pathToFileURL(filePath) as unknown as URL;
        const explicitThumbnail =
          typeof data.thumbnail === "string" ? data.thumbnail.trim() : undefined;
        const thumbnail = explicitThumbnail
          ? (images.resolveLocal(explicitThumbnail, fileURL) ?? safeImageUrl(explicitThumbnail))
          : firstContentImage(body, description.format === "cosense", (url) =>
              images.resolveLocal(url, fileURL),
            );
        profile.summary += performance.now() - summaryStart;

        pages.push({
          source: fileSource,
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
          section:
            typeof data.section === "string"
              ? data.section.trim()
              : relativePath.includes("/")
                ? (relativePath.split("/")[0] ?? "")
                : "",
          visibility: resolvedVisibility.visibility,
          summary,
          thumbnail,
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
    cosenseProject: config.content.cosenseProject,
    client: {
      enabled: config.client?.enabled ?? true,
      pageList: config.client?.pageList ?? true,
    },
  };
}
