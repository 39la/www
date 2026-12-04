import { execFile } from "node:child_process";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  defaultTreeAdapter,
  html as htmlSyntax,
  parse,
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes,
} from "parse5";
import sharp from "sharp";
import { fileExists } from "../cache";
import { contentMediaSource, ingestContentMedia } from "./store";

type Element = DefaultTreeAdapterTypes.Element;
type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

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
const resolved = new Map<string, VariantSet>();
const execFileAsync = promisify(execFile);

function variantFile(
  pathname: string,
  width: number,
  format: VariantFormat,
): { variant: Variant; filePath: string } {
  const sha = path.basename(pathname).split(".")[0];
  if (!sha) throw new Error(`メディア名から hash を取れません: ${pathname}`);

  const settings = VARIANT_SETTINGS[format];
  const fileName = `${sha}-${width}q${settings.quality}.${format}`;
  return {
    variant: { format, width, path: `/media/${fileName}` },
    filePath: path.join(ROOT, fileName),
  };
}

let jxlProbe: Promise<boolean> | undefined;

/** `cjxl` があるか。1 回だけ調べる。 */
function hasJxl(): Promise<boolean> {
  jxlProbe ??= execFileAsync("cjxl", ["--version"], { timeout: 10_000 }).then(
    () => true,
    () => {
      console.warn("[media] cjxl が無いため JXL 変種は生成しません");
      return false;
    },
  );
  return jxlProbe;
}

/** 元画像のローカルパス（`/media/...`）を、全変種の集合にする。 */
export function ensureVariants(pathname: string): Promise<VariantSet | null> {
  const done = resolved.get(pathname);
  if (done) return Promise.resolve(done);

  const running = pending.get(pathname);
  if (running) return running;

  const task = ensureVariantsNow(pathname)
    .then((set) => {
      if (set) resolved.set(pathname, set);
      return set;
    })
    .finally(() => pending.delete(pathname));
  pending.set(pathname, task);
  return task;
}

async function ensureVariantsNow(pathname: string): Promise<VariantSet | null> {
  const name = path.basename(pathname);
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;

  const source = path.join(ROOT, name);
  let meta: Metadata;
  try {
    meta = await sharp(source).metadata();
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

    const existing: Variant[] = [];
    const missing: { variant: Variant; filePath: string }[] = [];

    for (const format of formats) {
      const file = variantFile(pathname, actualWidth, format);
      if (await fileExists(file.filePath)) existing.push(file.variant);
      else missing.push(file);
    }

    if (missing.length > 0) {
      const resized = await sharp(source)
        .rotate()
        .resize({ width: actualWidth, withoutEnlargement: true })
        .png()
        .toBuffer();

      for (const file of missing) {
        const variant = await encodeVariant(resized, pathname, actualWidth, file.variant.format);
        if (variant) existing.push(variant);
      }
    }

    variants.push(...existing);
  }

  if (variants.length === 0) return null;

  // 最大幅の WebP。WebP が無い構成なら最大幅のものを使う。
  const largest = Math.max(...variants.map((variant) => variant.width));
  const fallback =
    variants.find((variant) => variant.format === "webp" && variant.width === largest) ??
    variants.find((variant) => variant.width === largest);
  if (!fallback) return null;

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
  const settings = VARIANT_SETTINGS[format];
  const { variant, filePath } = variantFile(pathname, width, format);
  const sha = path.basename(pathname).split(".")[0];
  if (!sha) return null;

  if (await fileExists(filePath)) return variant;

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
      console.warn(`[media] JXL の生成に失敗しました: ${variant.path}`, error);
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

  return variant;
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
      const item = items[index];
      if (item === undefined) continue;
      results[index] = await task(item, index);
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

const ARTICLE_SIZES = "(min-width: 44rem) 44rem, 100vw";
const CARD_SIZES = "(min-width: 44rem) 7rem, 5rem";
const MEDIA_ROOT = path.join(process.cwd(), ".cache", "media");
const ORIGINAL_MAX_BYTES = 2 * 1024 * 1024;

type ImageMime = "image/jxl" | "image/avif" | "image/webp";

const MIME = {
  jxl: "image/jxl",
  avif: "image/avif",
  webp: "image/webp",
} as const satisfies Record<VariantFormat, ImageMime>;

/** `picture` に並べる順。対応している形式を先に置く。 */
const SOURCE_ORDER: readonly VariantFormat[] = ["jxl", "avif", "webp"];

export interface ImageSourceSet {
  type: ImageMime;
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
  if (!/<img\b/i.test(html)) return { html, used: new Set() };

  const document = /^\s*(?:<!doctype\s|<html[\s>])/i.test(html) ? parse(html) : parseFragment(html);
  const images = collectImages(document);
  if (images.length === 0) return { html, used: new Set() };

  const sources = images
    .map((image) => imageSource(image))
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

  const firstContent = firstContentImage(document);
  const used = new Set<string>();

  for (const image of images) {
    const src = imageSource(image);
    if (!src) {
      applyLoading(image, image === firstContent);
      continue;
    }

    const result = resolved.get(src);
    if (result === undefined) {
      applyLoading(image, image === firstContent);
      continue;
    }

    if (result === null) {
      removeNode(image);
      continue;
    }

    if (typeof result === "string") {
      if (result !== src) setAttribute(image, "src", result);
      if (result.startsWith("/media/")) used.add(result);
      applyLoading(image, image === firstContent);
      continue;
    }

    if (result.src.startsWith("/media/")) used.add(result.src);
    if (result.original?.startsWith("/media/")) used.add(result.original);
    collectSrcset(result.srcset, used);
    for (const source of result.sources ?? []) collectSrcset(source.srcset, used);

    rewriteImage(image, result, image === firstContent, insideLink(image));
  }

  return { html: serialize(document), used };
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
function rewriteImage(
  image: Element,
  resolved: ResolvedImage,
  isFirst: boolean,
  linked: boolean,
): void {
  const sizes = sizesForImage(image);
  setAttribute(image, "src", resolved.src);
  applyDimensions(image, resolved);

  if (!resolved.src.startsWith("/media/") && (!resolved.width || !resolved.height)) {
    setAttribute(image, "data-ratio-unknown", "");
  }
  if (resolved.srcset) {
    setAttribute(image, "srcset", resolved.srcset);
    setAttribute(image, "sizes", sizes);
  }
  if (resolved.original) {
    setAttribute(image, "data-original", resolved.original);
  }
  if (resolved.source && resolved.source !== resolved.original) {
    setAttribute(image, "data-source", resolved.source);
  }
  applyLoading(image, isFirst);

  let wrapper = image;
  if (resolved.sources?.length) {
    const sources = resolved.sources.map((source) =>
      createElement("source", [
        { name: "type", value: source.type },
        { name: "srcset", value: source.srcset },
        { name: "sizes", value: sizes },
      ]),
    );
    const picture = createElement("picture", [], sources);
    wrapNode(image, picture);
    wrapper = picture;
  }

  if (linked || !resolved.original) return;

  const anchor = createElement("a", [
    { name: "data-viewer", value: "" },
    { name: "href", value: resolved.original },
    ...(getAttribute(image, "alt")?.trim() ? [] : [{ name: "aria-label", value: "画像を拡大" }]),
  ]);
  wrapNode(wrapper, anchor);
}

function sizesForImage(image: Element): string {
  const sizes = getAttribute(image, "sizes");
  if (sizes) return sizes;

  const width = numericAttribute(image, "width");
  if (width) return `${width}px`;

  const classes = getAttribute(image, "class")?.split(/\s+/) ?? [];
  return classes.includes("link-card-image") ? CARD_SIZES : ARTICLE_SIZES;
}

function applyDimensions(image: Element, resolved: ResolvedImage): void {
  if (!resolved.width || !resolved.height) return;

  const currentWidth = numericAttribute(image, "width");
  const currentHeight = numericAttribute(image, "height");

  if (!currentWidth && !currentHeight) {
    ensureAttribute(image, "width", String(resolved.width));
    ensureAttribute(image, "height", String(resolved.height));
    return;
  }

  if (currentWidth && !currentHeight) {
    ensureAttribute(
      image,
      "height",
      String(Math.round((currentWidth * resolved.height) / resolved.width)),
    );
  } else if (currentHeight && !currentWidth) {
    ensureAttribute(
      image,
      "width",
      String(Math.round((currentHeight * resolved.width) / resolved.height)),
    );
  }
}

function applyLoading(image: Element, isFirst: boolean): void {
  if (isFirst) {
    setAttribute(image, "loading", "eager");
    setAttribute(image, "fetchpriority", "high");
  } else {
    ensureAttribute(image, "loading", "lazy");
  }

  ensureAttribute(image, "decoding", "async");
}

function firstContentImage(root: ParentNode): Element | undefined {
  const article = findElement(root, (element) => element.tagName === "article");
  if (article) return findElement(article, (element) => element.tagName === "img");

  const index = findElement(
    root,
    (element) => element.tagName === "main" && hasClass(element, "index"),
  );
  if (index) return findElement(index, (element) => element.tagName === "img");

  return undefined;
}

function insideLink(image: Element): boolean {
  let node: ParentNode | null = image.parentNode;

  while (node) {
    if (isElement(node) && node.tagName === "a") return true;
    node = "parentNode" in node ? node.parentNode : null;
  }

  return false;
}

function collectImages(root: ParentNode): Element[] {
  const images: Element[] = [];

  walk(root, (node) => {
    if (isElement(node) && node.tagName === "img") images.push(node);
  });

  return images;
}

function findElement(
  root: ParentNode,
  predicate: (element: Element) => boolean,
): Element | undefined {
  let found: Element | undefined;

  walk(root, (node) => {
    if (found || !isElement(node) || !predicate(node)) return;
    found = node;
  });

  return found;
}

function walk(node: ParentNode, visit: (node: ChildNode) => void): void {
  for (const child of node.childNodes) {
    visit(child);
    if ("childNodes" in child) walk(child, visit);
  }
}

function isElement(node: ChildNode | ParentNode): node is Element {
  return "tagName" in node;
}

function hasClass(element: Element, name: string): boolean {
  return (getAttribute(element, "class")?.split(/\s+/) ?? []).includes(name);
}

function numericAttribute(element: Element, name: string): number | undefined {
  const value = getAttribute(element, name)?.trim();
  return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

function imageSource(image: Element): string | undefined {
  return getAttribute(image, "src");
}

function getAttribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

function hasAttribute(element: Element, name: string): boolean {
  return element.attrs.some((attribute) => attribute.name === name);
}

function setAttribute(element: Element, name: string, value: string): void {
  const attribute = element.attrs.find((current) => current.name === name);
  if (attribute) attribute.value = value;
  else element.attrs.push({ name, value });
}

function ensureAttribute(element: Element, name: string, value: string): void {
  if (!hasAttribute(element, name)) setAttribute(element, name, value);
}

function createElement(
  tagName: string,
  attrs: { name: string; value: string }[],
  children: ChildNode[] = [],
): Element {
  const element = defaultTreeAdapter.createElement(tagName, htmlSyntax.NS.HTML, attrs);

  for (const child of children) {
    element.childNodes.push(child);
    child.parentNode = element;
  }

  return element;
}

function wrapNode(node: ChildNode, wrapper: Element): void {
  const parent = node.parentNode;
  if (!parent) return;

  const index = parent.childNodes.indexOf(node);
  if (index < 0) return;

  parent.childNodes[index] = wrapper;
  wrapper.parentNode = parent;
  wrapper.childNodes.push(node);
  node.parentNode = wrapper;
}

function removeNode(node: ChildNode): void {
  const parent = node.parentNode;
  if (!parent) return;

  const index = parent.childNodes.indexOf(node);
  if (index < 0) return;

  parent.childNodes.splice(index, 1);
  node.parentNode = null;
}
