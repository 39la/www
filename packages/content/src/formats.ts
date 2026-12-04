export const CONTENT_FORMATS = ["markdown", "cosense", "link"] as const;
export const PAGE_FORMATS = ["markdown", "mdx", "cosense", "link"] as const;

export type ContentFormat = (typeof CONTENT_FORMATS)[number];
export type PageFormat = (typeof PAGE_FORMATS)[number];

export const PAGE_TYPES = [
  { extension: "md", format: "markdown" },
  { extension: "mdx", format: "mdx" },
  { extension: "csn", format: "cosense" },
  { extension: "ln", format: "link" },
] as const satisfies readonly { extension: string; format: PageFormat }[];

export type PageExtension = (typeof PAGE_TYPES)[number]["extension"];

const EXTENSION_FORMAT: Readonly<Record<string, PageFormat>> = Object.fromEntries(
  PAGE_TYPES.map(({ extension, format }) => [extension, format]),
);

const EXTENSION_RE = /\.([^./\\]+)$/;

export const PAGE_EXTENSION = new RegExp(
  `\\.(?:${PAGE_TYPES.map(({ extension }) => extension).join("|")})$`,
  "iu",
);

const DEFAULT_INCLUDE: Record<ContentFormat, readonly string[]> = {
  markdown: ["**/*.{md,mdx}"],
  cosense: ["**/*.csn"],
  link: ["**/*.ln"],
};

export function isPageExtension(value: string): value is PageExtension {
  return value in EXTENSION_FORMAT;
}

export function pageExtension(filePath: string): PageExtension | undefined {
  const extension = EXTENSION_RE.exec(filePath)?.[1]?.toLowerCase();
  return extension && isPageExtension(extension) ? extension : undefined;
}

export interface PageType {
  extension: PageExtension;
  format: PageFormat;
}

export function pageType(filePath: string): PageType | undefined {
  const extension = pageExtension(filePath);
  return extension ? { extension, format: EXTENSION_FORMAT[extension] } : undefined;
}

export function pageFormat(filePath: string): PageFormat | undefined {
  return pageType(filePath)?.format;
}

export function contentFormatOf(filePath: string): ContentFormat | undefined {
  const format = pageFormat(filePath);
  return format === "mdx" ? "markdown" : format;
}

export function includeForFormats(formats: readonly ContentFormat[]): string[] {
  return formats.flatMap((format) => DEFAULT_INCLUDE[format]);
}
