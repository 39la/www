export type ContentFormat = "markdown" | "cosense" | "link";
export type PageFormat = "markdown" | "mdx" | "cosense" | "link";
export type PageExtension = "md" | "mdx" | "csn" | "ln";

const PAGE_TYPES = [
  { extension: "md", format: "markdown" },
  { extension: "mdx", format: "mdx" },
  { extension: "csn", format: "cosense" },
  { extension: "ln", format: "link" },
] as const;

const EXTENSION_FORMAT = new Map<string, PageFormat>(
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

export function pageExtension(filePath: string): PageExtension | undefined {
  const extension = EXTENSION_RE.exec(filePath)?.[1]?.toLowerCase();
  return extension && EXTENSION_FORMAT.has(extension) ? (extension as PageExtension) : undefined;
}

export function pageFormat(filePath: string): PageFormat | undefined {
  const extension = pageExtension(filePath);
  return extension ? EXTENSION_FORMAT.get(extension) : undefined;
}

export function contentFormatOf(filePath: string): ContentFormat | undefined {
  const format = pageFormat(filePath);
  return format === "mdx" ? "markdown" : format;
}

export function includeForFormats(formats: readonly ContentFormat[]): string[] {
  return formats.flatMap((format) => DEFAULT_INCLUDE[format]);
}
