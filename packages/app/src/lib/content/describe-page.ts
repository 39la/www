import type { Visibility, VisibilityInput } from "@saqula/astro-visibility";
import type { ContentFormat } from "../site/config";
import { resolvePageVisibility } from "../site/visibility";
import type { CatalogFormat, CatalogPage } from "./catalog";
import { fileStem, pageTitle, resolveSlug } from "./naming";
import { routeSlug } from "../routing/slug";

type PageExtension = "md" | "mdx" | "csn" | "ln";

const PAGE_TYPES = [
  { extension: "md", format: "markdown" },
  { extension: "mdx", format: "mdx" },
  { extension: "csn", format: "cosense" },
  { extension: "ln", format: "link" },
] as const;

const EXTENSION_FORMAT = new Map<string, CatalogFormat>(
  PAGE_TYPES.map(({ extension, format }) => [extension, format]),
);

const EXTENSION_RE = /\.([^./\\]+)$/;

export const PAGE_EXTENSION = new RegExp(
  `\\.(?:${PAGE_TYPES.map(({ extension }) => extension).join("|")})$`,
  "iu",
);

const DEFAULT_INCLUDE: Record<ContentFormat, string[]> = {
  markdown: ["**/*.{md,mdx}"],
  cosense: ["**/*.csn"],
  link: ["**/*.ln"],
};

export function includeForFormats(formats: readonly ContentFormat[]): string[] {
  return formats.flatMap((format) => DEFAULT_INCLUDE[format]);
}

function pageExtension(filePath: string): PageExtension | undefined {
  const extension = EXTENSION_RE.exec(filePath)?.[1]?.toLowerCase();
  return extension && EXTENSION_FORMAT.has(extension) ? (extension as PageExtension) : undefined;
}

export function pageFormat(filePath: string): CatalogFormat | undefined {
  const extension = pageExtension(filePath);
  return extension ? EXTENSION_FORMAT.get(extension) : undefined;
}

/** ローダーの形式。MDX は Markdown と同じコレクションに入る。 */
export function contentFormatOf(filePath: string): ContentFormat | undefined {
  const format = pageFormat(filePath);
  return format === "mdx" ? "markdown" : format;
}

interface DescribePageInput {
  filePath: string;
  relativePath?: string;
  body: string;
  data: { title?: unknown; slug?: unknown };
}

export interface PageDescription {
  format: CatalogFormat;
  extension: PageExtension;
  stem: string;
  stems: readonly string[];
  slug: string;
  routeSlug: string;
  path: string;
  title: string;
  titleFromBody: boolean;
}

export function describePage(input: DescribePageInput): PageDescription {
  const extension = pageExtension(input.filePath);
  if (!extension) throw new Error(`ページの形式を判定できません: ${input.filePath}`);

  const format = EXTENSION_FORMAT.get(extension)!;
  const stem = fileStem(input.filePath);
  const title = pageTitle(
    input.body,
    format,
    typeof input.data.title === "string" ? input.data.title : undefined,
    stem,
  );
  const slug = resolveSlug(
    typeof input.data.slug === "string" ? input.data.slug : undefined,
    stem,
  ).normalize("NFC");
  const route = routeSlug(slug);
  const withoutExtension = input.relativePath?.replace(PAGE_EXTENSION, "");
  const stems = [
    ...new Set([stem, withoutExtension].filter((value): value is string => Boolean(value))),
  ];

  return {
    format,
    extension,
    stem,
    stems,
    slug,
    routeSlug: route,
    path: `/${route}/`,
    title: title.title,
    titleFromBody: title.fromBody,
  };
}

export function catalogPageOf<E>(
  description: PageDescription,
  page: { id: string; entry: E; filePath: string; visibility: Visibility },
): CatalogPage<E> {
  return {
    id: page.id,
    entry: page.entry,
    filePath: page.filePath,
    slug: description.slug,
    path: description.path,
    title: description.title,
    format: description.format,
    stems: description.stems,
    visibility: page.visibility,
  };
}

export function resolveVisibility(input: {
  source: string;
  path: string;
  sourceDefault?: VisibilityInput;
  page?: VisibilityInput;
}): ReturnType<typeof resolvePageVisibility> {
  return resolvePageVisibility(input);
}
