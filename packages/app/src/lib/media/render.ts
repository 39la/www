import { execFile } from "node:child_process";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { fileExists } from "../cache";
import { attributeValue, hasAttribute, insertAttributes, setAttribute } from "../html-attribute";
import { contentMediaSource, ingestContentMedia } from "./store";

/**
 * 自前ホスティング画像の変種（解像度 × 形式）。
 *
 * 元ファイルは `.cache/media/<sha>.<ext>` に内容ハッシュで置かれている。
 * 変種は `<sha>-<width>q<quality>.<ext>` で、幅と品質まで名前に入れる。
 * 設定を変えたときに古い変種が残らない。
 *
 * 形式は JXL > AVIF > WebP の順に `picture` へ並べる。JXL は sharp の
 * libvips がエンコーダを持たないので `cjxl` を呼ぶ。無い環境では JXL だけ
 * 落として続ける。
 */

type Metadata = Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;

const ROOT = path.join(process.cwd(), ".cache", "media");
const MIN_WIDTH = 120;
const MAX_HEIGHT = 6000;
const WIDTHS = [400, 800, 1600] as const;

/** 幅ごとの設定。`fallback` は `img` が使う。 */
export const VARIANT_SETTINGS = {
  jxl: { quality: 70, effort: 6 },
  avif: { quality: 45, effort: 4 },
  webp: { quality: 82, effort: 4 },
} as const;

export type VariantFormat = keyof typeof VARIANT_SETTINGS;
const FORMAT_ORDER: readonly VariantFormat[] = ["jxl", "avif", "webp"];

export interface Variant {
  format: VariantFormat;
  width: number;
  /** `/media/<sha>-<width>q<quality>.<ext>` */
  path: string;
}

export interface VariantSet {
  /** 元画像（向きを直したあと）の寸法。 */
  width: number;
  height: number;
  /** 幅の小さい順。 */
  variants: Variant[];
  /** `img` の src に使う最大幅の WebP（または生成できた最大幅）。 */
  fallback: Variant;
}

const pending = new Map<string, Promise<VariantSet | null>>();
const execFileAsync = promisify(execFile);

let jxlChecked: boolean | undefined;
let jxlAvailable = false;

/** `cjxl` があるか。1 回だけ調べる。 */
async function hasJxl(): Promise<boolean> {
  if (jxlChecked !== undefined) return jxlAvailable;

  jxlChecked = true;
  try {
    await execFileAsync("cjxl", ["--version"], { timeout: 10_000 });
    jxlAvailable = true;
  } catch {
    jxlAvailable = false;
    console.warn("[media] cjxl が無いため JXL 変種は生成しません");
  }
  return jxlAvailable;
}

/** 元画像のローカルパス（`/media/...`）を、全変種の集合にする。 */
export function ensureVariants(pathname: string): Promise<VariantSet | null> {
  const running = pending.get(pathname);
  if (running) return running;

  const task = ensureVariantsNow(pathname).finally(() => pending.delete(pathname));
  pending.set(pathname, task);
  return task;
}

async function ensureVariantsNow(pathname: string): Promise<VariantSet | null> {
  const name = path.basename(pathname);
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;

  const source = path.join(ROOT, name);
  let bytes: Buffer;
  let meta: Metadata;
  try {
    bytes = await readFile(source);
    meta = await sharp(bytes).metadata();
  } catch {
    return null;
  }

  // SVG・アニメ GIF は変換しない。小さい画像（アイコン等）もそのまま。
  if (!meta.width || !meta.height) return null;
  if (meta.format === "svg" || meta.format === "gif") return null;
  if ((meta.pages ?? 1) > 1) return null;
  if (meta.width < MIN_WIDTH) return null;

  const swap = (meta.orientation ?? 1) >= 5;
  const width = swap ? meta.height : meta.width;
  const height = swap ? meta.width : meta.height;

  const targets = variantWidths(width);
  if (targets.length === 0) return null;

  const formats: VariantFormat[] = (await hasJxl())
    ? [...FORMAT_ORDER]
    : FORMAT_ORDER.filter((format) => format !== "jxl");

  const variants: Variant[] = [];
  const seen = new Set<number>();

  for (const targetWidth of targets) {
    const actualWidth = cappedWidth(targetWidth, width, height);
    if (seen.has(actualWidth)) continue;
    seen.add(actualWidth);

    const resized = await sharp(bytes)
      .rotate()
      .resize({ width: actualWidth, withoutEnlargement: true })
      .png()
      .toBuffer();

    for (const format of formats) {
      const variant = await encodeVariant(resized, pathname, actualWidth, format);
      if (variant) variants.push(variant);
    }
  }

  if (variants.length === 0) return null;

  // 最大幅の WebP。WebP が無い構成なら最大幅のものを使う。
  const largest = Math.max(...variants.map((variant) => variant.width));
  const fallback =
    variants.find((variant) => variant.format === "webp" && variant.width === largest) ??
    variants.find((variant) => variant.width === largest)!;

  return { width, height, variants, fallback };
}

/** 元の幅から、生成する幅を決める。拡大はしない。 */
export function variantWidths(sourceWidth: number): number[] {
  if (sourceWidth < MIN_WIDTH) return [];

  const widths: number[] = WIDTHS.filter((width) => width < sourceWidth);
  // 元が 1600 以下なら、原寸も 1 段として使う。
  widths.push(Math.min(sourceWidth, 1600));

  return [...new Set(widths)].sort((a, b) => a - b);
}

function cappedWidth(targetWidth: number, sourceWidth: number, sourceHeight: number): number {
  const targetHeight = (sourceHeight * targetWidth) / sourceWidth;
  if (targetHeight <= MAX_HEIGHT) return targetWidth;

  return Math.max(1, Math.floor((sourceWidth * MAX_HEIGHT) / sourceHeight));
}

async function encodeVariant(
  resized: Buffer,
  pathname: string,
  width: number,
  format: VariantFormat,
): Promise<Variant | null> {
  const sha = path.basename(pathname).split(".")[0]!;
  const settings = VARIANT_SETTINGS[format];
  const fileName = `${sha}-${width}q${settings.quality}.${format}`;
  const filePath = path.join(ROOT, fileName);
  const variantPath = `/media/${fileName}`;

  if (await fileExists(filePath)) return { format, width, path: variantPath };

  if (format === "jxl") {
    const temporary = path.join(ROOT, `${sha}-${width}q${settings.quality}.tmp.png`);
    try {
      await writeFile(temporary, resized);
      await execFileAsync(
        "cjxl",
        [
          temporary,
          filePath,
          "-q",
          String(settings.quality),
          "-e",
          String(settings.effort),
          "--num_threads",
          "1",
          "--lossless_jpeg=0",
        ],
        { timeout: 120_000 },
      );
    } catch (error) {
      console.warn(`[media] JXL の生成に失敗しました: ${variantPath}`, error);
      await rm(filePath, { force: true }).catch(() => undefined);
      return null;
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  } else {
    const output =
      format === "avif"
        ? await sharp(resized)
            .avif({ quality: settings.quality, effort: settings.effort })
            .toBuffer()
        : await sharp(resized)
            .webp({ quality: settings.quality, effort: settings.effort })
            .toBuffer();

    await mkdir(ROOT, { recursive: true });
    await writeFile(filePath, output);
  }

  return { format, width, path: variantPath };
}

/** 配列を、指定した同時実行数で処理する。結果の順序は入力と同じ。 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await task(items[index]!, index);
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * 生成済み HTML の `<img>` を書き換える。
 *
 * - `/media/...` の画像は JXL / AVIF / WebP の変種を `picture` で出し、
 *   寸法・loading・ビューワー用の属性を足す
 * - それ以外（ホットリンクのままのリモート画像）は loading / decoding だけを足す
 *
 * Astro のレンダラ（Markdown / Cosense / リンクカード）に手を入れず、
 * 出力された HTML だけを対象にする。dev は middleware、build は
 * `astro:build:done` から同じ関数を通す。
 */

const IMG_TAG = /<img\b[^>]*>/gi;
const SRC_ATTRIBUTE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const PROTECTED = /<!--[\s\S]*?-->|<(script|style|template|textarea)\b[\s\S]*?<\/\1>/gi;
const ARTICLE_SIZES = "(min-width: 44rem) 44rem, 100vw";
const CARD_SIZES = "(min-width: 44rem) 7rem, 5rem";
const MEDIA_ROOT = path.join(process.cwd(), ".cache", "media");
const ORIGINAL_MAX_BYTES = 2 * 1024 * 1024;

const MIME: Record<VariantFormat, string> = {
  jxl: "image/jxl",
  avif: "image/avif",
  webp: "image/webp",
};

/** `picture` に並べる順。対応している形式を先に置く。 */
const SOURCE_ORDER: readonly VariantFormat[] = ["jxl", "avif", "webp"];

export interface ImageSourceSet {
  type: string;
  srcset: string;
}

/** 1 枚の画像を、そのまま読める URL（と任意の変種）にしたもの。 */
export interface ResolvedImage {
  src: string;
  width?: number;
  height?: number;
  /** 形式ごとの srcset。空なら `picture` にせず `img` のまま。 */
  sources?: ImageSourceSet[];
  /** `img` 自身が使う srcset（fallback 形式）。 */
  srcset?: string;
  original?: string;
  source?: string;
}

export interface ImageRewrite {
  html: string;
  /** 実際に HTML から参照された `/media/...`。ビルドで写す対象。 */
  used: Set<string>;
}

/** `<img>` を解決する。文字列を返すと src の差し替えだけになる。 */
export type ImageResolver = (src: string) => Promise<string | ResolvedImage | null>;

/** `<img>` を解決する。既定はリモート画像のローカル化と変種の生成。 */
export async function rewriteHtmlImages(
  html: string,
  resolve: ImageResolver = localizeImage,
): Promise<ImageRewrite> {
  if (!html.includes("<img")) return { html, used: new Set() };

  const masked = maskProtected(html);
  const matches = [...masked.value.matchAll(IMG_TAG)];
  const tags = matches.map((match) => match[0]);
  if (tags.length === 0) return { html, used: new Set() };

  const sources = tags
    .map((tag) => imageSource(tag))
    .filter((src): src is string => typeof src === "string" && src.length > 0);

  const unique = [...new Set(sources)];
  const resolved = new Map<string, string | ResolvedImage | null>();

  await mapLimit(unique, 8, async (src) => {
    try {
      resolved.set(src, await resolve(src));
    } catch {
      resolved.set(src, null);
    }
  });

  const firstContent = firstContentImage(matches, masked.value);
  let index = 0;
  const used = new Set<string>();
  const rewritten = masked.value.replace(IMG_TAG, () => {
    const match = matches[index];
    const tag = tags[index]!;
    const isFirst = index === firstContent;
    const linked = insideLink(masked.value, match?.index ?? -1);
    index += 1;

    const src = imageSource(tag);
    if (!src) return applyLoading(tag, isFirst);

    const result = resolved.get(src);
    if (result === undefined) return applyLoading(tag, isFirst);
    if (result === null) return "";
    if (typeof result === "string") {
      const next =
        result === src ? tag : tag.replace(SRC_ATTRIBUTE, `src="${escapeAttribute(result)}"`);
      if (result.startsWith("/media/")) used.add(result);
      return applyLoading(next, isFirst);
    }

    if (result.src.startsWith("/media/")) used.add(result.src);
    if (result.original?.startsWith("/media/")) used.add(result.original);
    collectSrcset(result.srcset, used);
    for (const source of result.sources ?? []) collectSrcset(source.srcset, used);

    return pictureMarkup(tag, result, isFirst, linked);
  });

  return { html: masked.restore(rewritten), used };
}

/** 1 枚の画像を、そのまま読める URL にする。 */
export async function localizeImage(src: string): Promise<ResolvedImage | null> {
  if (!src.startsWith("/media/")) return { src };

  const name = path.basename(src);
  ingestContentMedia(name);
  return withVariants(src, contentMediaSource(name));
}

async function withVariants(
  pathname: string | null,
  remoteSource?: string,
): Promise<ResolvedImage | null> {
  if (!pathname) return null;

  const set = await ensureVariants(pathname);
  if (!set) return { src: pathname, original: pathname };

  const srcset = (format: VariantFormat): string =>
    set.variants
      .filter((variant) => variant.format === format)
      .map((variant) => `${variant.path} ${variant.width}w`)
      .join(", ");

  const formats = SOURCE_ORDER.filter((format) =>
    set.variants.some((variant) => variant.format === format),
  );

  const scale = set.fallback.width / set.width;

  return {
    src: set.fallback.path,
    width: set.fallback.width,
    height: Math.round(set.height * scale),
    srcset: srcset(set.fallback.format),
    sources: formats.map((format) => ({ type: MIME[format], srcset: srcset(format) })),
    original: await originalPath(pathname, set.fallback.path),
    source: remoteSource,
  };
}

async function originalPath(pathname: string, fallback: string): Promise<string> {
  try {
    const info = await stat(path.join(MEDIA_ROOT, path.basename(pathname)));
    if (info.size <= ORIGINAL_MAX_BYTES) return pathname;
  } catch {
    return fallback;
  }

  return fallback;
}

function collectSrcset(srcset: string | undefined, used: Set<string>): void {
  if (!srcset) return;
  for (const candidate of srcset.split(", ")) {
    const path = candidate.split(" ")[0];
    if (path?.startsWith("/media/")) used.add(path);
  }
}

/** src を差し替え、寸法と srcset を足す。変種があれば `picture` で包む。 */
function pictureMarkup(
  tag: string,
  image: ResolvedImage,
  isFirst: boolean,
  linked: boolean,
): string {
  const sizes = sizesForTag(tag);
  let next = tag.replace(SRC_ATTRIBUTE, `src="${escapeAttribute(image.src)}"`);

  const attributes = dimensionAttributes(tag, image);
  if (!image.src.startsWith("/media/") && (!image.width || !image.height)) {
    attributes.push("data-ratio-unknown");
  }
  if (image.srcset) {
    attributes.push(`srcset="${escapeAttribute(image.srcset)}"`, `sizes="${sizes}"`);
  }
  if (image.original) {
    attributes.push(`data-original="${escapeAttribute(image.original)}"`);
  }
  if (image.source && image.source !== image.original) {
    attributes.push(`data-source="${escapeAttribute(image.source)}"`);
  }
  next = applyLoading(insertAttributes(next, attributes), isFirst);

  let markup = next;
  if (image.sources?.length) {
    const sources = image.sources
      .map(
        (source) =>
          `<source type="${source.type}" srcset="${escapeAttribute(source.srcset)}" sizes="${sizes}">`,
      )
      .join("");

    markup = `<picture>${sources}${next}</picture>`;
  }

  if (linked || !image.original) return markup;

  const label = attributeValue(tag, "alt")?.trim() ? "" : ' aria-label="画像を拡大"';

  return `<a data-viewer href="${escapeAttribute(image.original)}"${label}>${markup}</a>`;
}

function sizesForTag(tag: string): string {
  const sizes = attributeValue(tag, "sizes");
  if (sizes) return sizes;

  const width = numericAttribute(tag, "width");
  if (width) return `${width}px`;

  const classes = attributeValue(tag, "class")?.split(/\s+/) ?? [];
  return classes.includes("link-card-image") ? CARD_SIZES : ARTICLE_SIZES;
}

function dimensionAttributes(tag: string, image: ResolvedImage): string[] {
  if (!image.width || !image.height) return [];

  const currentWidth = numericAttribute(tag, "width");
  const currentHeight = numericAttribute(tag, "height");
  const attributes: string[] = [];

  if (!currentWidth && !currentHeight) {
    attributes.push(`width="${image.width}"`, `height="${image.height}"`);
    return attributes;
  }

  if (currentWidth && !currentHeight) {
    attributes.push(`height="${Math.round((currentWidth * image.height) / image.width)}"`);
  } else if (currentHeight && !currentWidth) {
    attributes.push(`width="${Math.round((currentHeight * image.width) / image.height)}"`);
  }

  return attributes;
}

function applyLoading(tag: string, isFirst: boolean): string {
  let next = tag;

  if (isFirst) {
    next = setAttribute(next, "loading", "eager");
    next = setAttribute(next, "fetchpriority", "high");
  } else if (!hasAttribute(next, "loading")) {
    next = insertAttributes(next, ['loading="lazy"']);
  }

  if (!hasAttribute(next, "decoding")) {
    next = insertAttributes(next, ['decoding="async"']);
  }

  return next;
}

function firstContentImage(matches: readonly RegExpMatchArray[], html: string): number {
  const article = /<article\b[^>]*>/i.exec(html);
  const index = /<main\b[^>]*class="[^"]*\bindex\b[^"]*"[^>]*>/i.exec(html);
  const scope = article ?? index;
  if (!scope) return -1;

  const start = scope.index ?? 0;
  const end = html.indexOf(article ? "</article>" : "</main>", start);

  return matches.findIndex((match) => {
    const position = match.index ?? -1;
    return position > start && (end < 0 || position < end);
  });
}

function insideLink(html: string, index: number): boolean {
  if (index < 0) return false;

  const links = /<a\b[^>]*>|<\/a>/gi;
  let depth = 0;
  let match: RegExpExecArray | null;

  while ((match = links.exec(html)) !== null && match.index < index) {
    depth = Math.max(0, depth + (match[0].startsWith("</") ? -1 : 1));
  }

  return depth > 0;
}

function numericAttribute(tag: string, name: string): number | undefined {
  const value = attributeValue(tag, name)?.trim();
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

interface MaskedHtml {
  value: string;
  restore(value: string): string;
}

/**
 * `<script>` / `<style>` / `<template>` / `<textarea>` の中は `<img>` ではない。
 * 中身を退避してから置換し、最後に戻す。
 */
function maskProtected(html: string): MaskedHtml {
  const chunks: string[] = [];
  const prefix = `__MEDIA_PROTECTED_${Date.now().toString(36)}_`;
  const token = (index: number): string => `${prefix}${index}__`;

  const value = html.replace(PROTECTED, (match) => {
    const index = chunks.length;
    chunks.push(match);
    return token(index);
  });

  return {
    value,
    restore(rewritten: string): string {
      let restored = rewritten;
      for (let index = 0; index < chunks.length; index += 1) {
        restored = restored.replace(token(index), chunks[index]!);
      }
      return restored;
    },
  };
}

function imageSource(tag: string): string | undefined {
  const match = SRC_ATTRIBUTE.exec(tag);
  const value = match?.[1] ?? match?.[2];
  return value ? decodeEntities(value) : undefined;
}

/** URL に効く実体参照だけ戻す。`&amp;` はクエリで普通に現れる。 */
function decodeEntities(value: string): string {
  return value.replaceAll("&amp;", "&").replaceAll("&#38;", "&").replaceAll("&#x26;", "&");
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
