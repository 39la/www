import type { Visibility } from "./index";
import type { CatalogPage } from "./catalog";
import {
  pageExtension,
  pageFormat,
  PAGE_EXTENSION,
  type PageExtension,
  type PageFormat,
} from "./formats";
import { fileStem, pageTitle, resolveSlug } from "./naming";
import { routeSlug } from "./slug";

interface DescribePageInput {
  filePath: string;
  relativePath?: string;
  body: string;
  data: { title?: unknown; slug?: unknown };
}

export interface PageDescription {
  format: PageFormat;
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

  const format = pageFormat(input.filePath)!;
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
