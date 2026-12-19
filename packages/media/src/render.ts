import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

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

export type ImageMime = "image/jxl" | "image/avif" | "image/webp";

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

export interface MediaProfile {
  calls: number;
  withImages: number;
  images: number;
  parse: number;
  resolve: number;
  serialize: number;
  variants: number;
  meta: number;
  check: number;
  encode: number;
  cache: number;
}

export interface MediaRenderer {
  flushMetadata(): Promise<void>;
  profile(): MediaProfile;
  resolveMedia(pathname: string | null, remoteSource?: string): Promise<ResolvedImage | null>;
  rewriteHtmlImages(html: string, resolve: ImageResolver): Promise<ImageRewrite>;
}

export interface MediaRendererOptions {
  cacheDir?: string;
}

export function createMediaRenderer(options: MediaRendererOptions = {}): MediaRenderer {
  const ROOT = path.resolve(options.cacheDir ?? path.join(process.cwd(), ".cache", "media"));
  type Metadata = Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;

  const MIN_WIDTH = 120;
  const MAX_HEIGHT = 6000;
  const WIDTHS = [400, 800, 1600] as const;

  /** 幅ごとの設定。`fallback` は `img` が使う。 */
  const VARIANT_SETTINGS = {
    jxl: { quality: 70, effort: 6 },
    avif: { quality: 45, effort: 4 },
    webp: { quality: 82, effort: 4 },
  } as const;

  type VariantFormat = keyof typeof VARIANT_SETTINGS;
  const FORMAT_ORDER: readonly VariantFormat[] = ["jxl", "avif", "webp"];

  interface Variant {
    format: VariantFormat;
    width: number;
    /** `/media/<sha>-<width>q<quality>.<ext>` */
    path: string;
  }

  interface VariantSet {
    /** 元画像（向きを直したあと）の寸法。 */
    width: number;
    height: number;
    /** 幅の小さい順。 */
    variants: Variant[];
    /** `img` の src に使う最大幅の WebP（または生成できた最大幅）。 */
    fallback: Variant;
  }

  const pending = new Map<string, Promise<VariantSet | null>>();
  const resolved = new Map<string, VariantSet | null>();
  let METADATA_FILE = path.join(path.dirname(ROOT), "media-metadata.json");
  const metadataCache = new Map<string, CachedMetadata>();
  let metadataLoad: Promise<void> | undefined;
  let metadataDirty = false;
  let mediaFiles: Promise<Set<string>> | undefined;

  type CachedMetadata = Pick<Metadata, "width" | "height" | "orientation" | "pages" | "format">;

  function loadMetadata(): Promise<void> {
    metadataLoad ??= (async () => {
      try {
        const parsed = JSON.parse(await readFile(METADATA_FILE, "utf8")) as Record<
          string,
          CachedMetadata
        >;
        for (const [name, value] of Object.entries(parsed)) {
          if (value && typeof value === "object") metadataCache.set(name, value);
        }
      } catch {}
    })();
    return metadataLoad;
  }

  function loadMediaFiles(): Promise<Set<string>> {
    mediaFiles ??= readdir(ROOT).then(
      (names) => new Set(names),
      () => new Set<string>(),
    );
    return mediaFiles;
  }

  async function flushMediaMetadata(): Promise<void> {
    if (!metadataDirty) return;
    metadataDirty = false;
    await mkdir(path.dirname(METADATA_FILE), { recursive: true });
    await writeFile(METADATA_FILE, JSON.stringify(Object.fromEntries(metadataCache)));
  }
  const profile = {
    calls: 0,
    withImages: 0,
    images: 0,
    parse: 0,
    resolve: 0,
    serialize: 0,
    variants: 0,
    meta: 0,
    check: 0,
    encode: 0,
  };

  function mediaProfile() {
    return { ...profile, cache: metadataCache.size };
  }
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
  function ensureVariants(pathname: string): Promise<VariantSet | null> {
    if (resolved.has(pathname)) return Promise.resolve(resolved.get(pathname) ?? null);

    const running = pending.get(pathname);
    if (running) return running;

    const task = ensureVariantsNow(pathname)
      .then((set) => {
        resolved.set(pathname, set);
        return set;
      })
      .finally(() => pending.delete(pathname));
    pending.set(pathname, task);
    return task;
  }

  async function ensureVariantsNow(pathname: string): Promise<VariantSet | null> {
    profile.variants += 1;
    const name = path.basename(pathname);
    const dot = name.lastIndexOf(".");
    if (dot < 0) return null;

    await loadMetadata();
    const files = await loadMediaFiles();
    const source = path.join(ROOT, name);
    let meta = metadataCache.get(name);
    if (!meta) {
      const metaStart = performance.now();
      try {
        meta = await sharp(source).metadata();
      } catch {
        profile.meta += performance.now() - metaStart;
        return null;
      }
      profile.meta += performance.now() - metaStart;
      metadataCache.set(name, {
        width: meta.width,
        height: meta.height,
        orientation: meta.orientation,
        pages: meta.pages,
        format: meta.format,
      });
      metadataDirty = true;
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

      const checkStart = performance.now();
      for (const format of formats) {
        const file = variantFile(pathname, actualWidth, format);
        if (files.has(path.basename(file.filePath))) existing.push(file.variant);
        else missing.push(file);
      }
      profile.check += performance.now() - checkStart;

      if (missing.length > 0) {
        if (!(await fileExists(source))) return null;
        const encodeStart = performance.now();
        const resized = await sharp(source)
          .rotate()
          .resize({ width: actualWidth, withoutEnlargement: true })
          .png()
          .toBuffer();

        for (const file of missing) {
          const variant = await encodeVariant(resized, pathname, actualWidth, file.variant.format);
          if (variant) {
            existing.push(variant);
            files.add(path.basename(variant.path));
          }
        }
        profile.encode += performance.now() - encodeStart;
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
  function variantWidths(sourceWidth: number): number[] {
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
  async function mapLimit<T, R>(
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
  const ORIGINAL_MAX_BYTES = 2 * 1024 * 1024;

  const MIME = {
    jxl: "image/jxl",
    avif: "image/avif",
    webp: "image/webp",
  } as const satisfies Record<VariantFormat, ImageMime>;

  /** `picture` に並べる順。対応している形式を先に置く。 */
  const SOURCE_ORDER: readonly VariantFormat[] = ["jxl", "avif", "webp"];

  type Attribute = {
    name: string;
    value?: string;
    quote?: '"' | "'";
    raw?: boolean;
  };

  type ImageTag = {
    start: number;
    end: number;
    name: string;
    attrs: Attribute[];
    selfClosing: boolean;
    firstContent: boolean;
    linked: boolean;
    pageThumb: boolean;
    insideArticle: boolean;
    insideIndex: boolean;
  };

  type OpenTag = {
    name: string;
    articleFirst: boolean;
    articleNested: boolean;
    indexFirst: boolean;
    indexNested: boolean;
    link: boolean;
    pageThumb: boolean;
  };

  type ScanState = {
    articleFound: boolean;
    articleDepth: number;
    indexFound: boolean;
    indexDepth: number;
    linkDepth: number;
    pageThumbDepth: number;
  };

  const VOID_ELEMENTS = new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
  ]);

  const RAW_TEXT_ELEMENTS = new Set([
    "script",
    "style",
    "textarea",
    "title",
    "xmp",
    "iframe",
    "noembed",
    "noframes",
  ]);

  function isWhitespace(char: string | undefined): boolean {
    return char === " " || char === "\n" || char === "\t" || char === "\r" || char === "\f";
  }

  function readStartTag(
    html: string,
    start: number,
  ): { name: string; attrs: Attribute[]; selfClosing: boolean; end: number } | undefined {
    let index = start + 1;
    const nameStart = index;
    while (
      index < html.length &&
      !isWhitespace(html[index]) &&
      html[index] !== ">" &&
      html[index] !== "/"
    ) {
      index += 1;
    }
    if (nameStart === index) return undefined;

    const name = html.slice(nameStart, index);
    const attrs: Attribute[] = [];
    let selfClosing = false;

    while (index < html.length) {
      while (index < html.length && isWhitespace(html[index])) index += 1;
      if (index >= html.length) break;

      if (html[index] === ">") {
        return { name, attrs, selfClosing, end: index + 1 };
      }
      if (html[index] === "/" && html[index + 1] === ">") {
        selfClosing = true;
        return { name, attrs, selfClosing, end: index + 2 };
      }

      const attrStart = index;
      while (
        index < html.length &&
        !isWhitespace(html[index]) &&
        html[index] !== "=" &&
        html[index] !== ">" &&
        html[index] !== "/"
      ) {
        index += 1;
      }
      if (attrStart === index) {
        index += 1;
        continue;
      }

      const attrName = html.slice(attrStart, index);
      while (index < html.length && isWhitespace(html[index])) index += 1;

      let value: string | undefined;
      let quote: '"' | "'" | undefined;
      if (html[index] === "=") {
        index += 1;
        while (index < html.length && isWhitespace(html[index])) index += 1;

        if (html[index] === '"' || html[index] === "'") {
          quote = html[index] as '"' | "'";
          index += 1;
          const valueStart = index;
          while (index < html.length && html[index] !== quote) index += 1;
          value = html.slice(valueStart, index);
          if (index < html.length) index += 1;
        } else {
          const valueStart = index;
          while (index < html.length && !isWhitespace(html[index]) && html[index] !== ">") {
            index += 1;
          }
          value = html.slice(valueStart, index);
        }
      }

      attrs.push({ name: attrName, value, quote, raw: true });
    }

    return { name, attrs, selfClosing, end: index };
  }

  function readEndTag(html: string, start: number): { name: string; end: number } | undefined {
    let index = start + 2;
    while (index < html.length && isWhitespace(html[index])) index += 1;

    const nameStart = index;
    while (index < html.length && !isWhitespace(html[index]) && html[index] !== ">") {
      index += 1;
    }
    if (nameStart === index) return undefined;

    const end = html.indexOf(">", index);
    return { name: html.slice(nameStart, index), end: end < 0 ? html.length : end + 1 };
  }

  function skipRawText(html: string, from: number, name: string): number {
    if (name === "plaintext") return html.length;

    let index = from;
    while (index < html.length) {
      const closer = html.indexOf("</", index);
      if (closer < 0) return html.length;

      const after = closer + 2;
      if (html.slice(after, after + name.length).toLowerCase() === name) {
        const next = html[after + name.length];
        if (next === undefined || isWhitespace(next) || next === ">" || next === "/") {
          const end = html.indexOf(">", after + name.length);
          return end < 0 ? html.length : end + 1;
        }
      }
      index = closer + 2;
    }

    return html.length;
  }

  function attributeIndex(attrs: readonly Attribute[], name: string): number {
    const lower = name.toLowerCase();
    return attrs.findIndex((attribute) => attribute.name.toLowerCase() === lower);
  }

  function getAttribute(attrs: readonly Attribute[], name: string): string | undefined {
    const index = attributeIndex(attrs, name);
    return index < 0 ? undefined : attrs[index]?.value;
  }

  function hasAttribute(attrs: readonly Attribute[], name: string): boolean {
    return attributeIndex(attrs, name) >= 0;
  }

  function setAttribute(attrs: Attribute[], name: string, value: string): void {
    const index = attributeIndex(attrs, name);
    if (index >= 0) {
      const attribute = attrs[index];
      if (attribute) {
        attribute.value = value;
        attribute.quote = '"';
        attribute.raw = false;
      }
    } else {
      attrs.push({ name, value, quote: '"', raw: false });
    }
  }

  function ensureAttribute(attrs: Attribute[], name: string, value: string): void {
    if (!hasAttribute(attrs, name)) setAttribute(attrs, name, value);
  }

  function numericAttribute(attrs: readonly Attribute[], name: string): number | undefined {
    const value = getAttribute(attrs, name)?.trim();
    return value && /^\d+$/.test(value) ? Number(value) : undefined;
  }

  function classList(attrs: readonly Attribute[]): string[] {
    return getAttribute(attrs, "class")?.split(/\s+/).filter(Boolean) ?? [];
  }

  function escapeAttribute(value: string): string {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function serializeAttribute(attribute: Attribute): string {
    if (attribute.value === undefined) return attribute.name;
    if (attribute.raw && attribute.quote) {
      return `${attribute.name}=${attribute.quote}${attribute.value}${attribute.quote}`;
    }
    return `${attribute.name}="${escapeAttribute(attribute.value)}"`;
  }

  function serializeImage(image: ImageTag): string {
    let html = `<${image.name}`;
    for (const attribute of image.attrs) html += ` ${serializeAttribute(attribute)}`;
    return `${html}${image.selfClosing ? " />" : ">"}`;
  }

  function closeOpenTag(stack: OpenTag[], state: ScanState, name: string): void {
    let index = stack.length - 1;
    while (index >= 0 && stack[index]?.name !== name) index -= 1;
    if (index < 0) return;

    while (stack.length > index) {
      const entry = stack.pop();
      if (!entry) continue;
      if (entry.articleFirst || entry.articleNested) {
        state.articleDepth = Math.max(0, state.articleDepth - 1);
      }
      if (entry.indexFirst || entry.indexNested) {
        state.indexDepth = Math.max(0, state.indexDepth - 1);
      }
      if (entry.link) state.linkDepth = Math.max(0, state.linkDepth - 1);
      if (entry.pageThumb) state.pageThumbDepth = Math.max(0, state.pageThumbDepth - 1);
    }
  }

  function openTagState(tag: { name: string; attrs: Attribute[] }, state: ScanState): OpenTag {
    const name = tag.name.toLowerCase();
    const classes = classList(tag.attrs);
    const entry: OpenTag = {
      name,
      articleFirst: false,
      articleNested: false,
      indexFirst: false,
      indexNested: false,
      link: false,
      pageThumb: false,
    };

    if (name === "article") {
      if (!state.articleFound) {
        state.articleFound = true;
        state.articleDepth = 1;
        entry.articleFirst = true;
      } else if (state.articleDepth > 0) {
        state.articleDepth += 1;
        entry.articleNested = true;
      }
    }

    if (name === "main" && classes.includes("index")) {
      if (!state.indexFound) {
        state.indexFound = true;
        state.indexDepth = 1;
        entry.indexFirst = true;
      } else if (state.indexDepth > 0) {
        state.indexDepth += 1;
        entry.indexNested = true;
      }
    }

    if (name === "a") {
      state.linkDepth += 1;
      entry.link = true;
    }

    if (classes.includes("page-thumb")) {
      state.pageThumbDepth += 1;
      entry.pageThumb = true;
    }

    return entry;
  }

  function scanImages(html: string): ImageTag[] {
    const images: ImageTag[] = [];
    const stack: OpenTag[] = [];
    const state: ScanState = {
      articleFound: false,
      articleDepth: 0,
      indexFound: false,
      indexDepth: 0,
      linkDepth: 0,
      pageThumbDepth: 0,
    };

    let index = 0;
    while (index < html.length) {
      const start = html.indexOf("<", index);
      if (start < 0) break;
      index = start;

      if (html.startsWith("<!--", index)) {
        const end = html.indexOf("-->", index + 4);
        index = end < 0 ? html.length : end + 3;
        continue;
      }

      if (html.startsWith("<![CDATA[", index)) {
        const end = html.indexOf("]]>", index + 9);
        index = end < 0 ? html.length : end + 3;
        continue;
      }

      if (html.startsWith("<!", index) || html.startsWith("<?", index)) {
        const end = html.indexOf(">", index + 2);
        index = end < 0 ? html.length : end + 1;
        continue;
      }

      if (html[index + 1] === "/") {
        const tag = readEndTag(html, index);
        if (tag) {
          closeOpenTag(stack, state, tag.name.toLowerCase());
          index = tag.end;
        } else {
          index += 1;
        }
        continue;
      }

      const tag = readStartTag(html, index);
      if (!tag) {
        index += 1;
        continue;
      }

      const name = tag.name.toLowerCase();
      if (name === "img") {
        images.push({
          start: index,
          end: tag.end,
          name: tag.name,
          attrs: tag.attrs,
          selfClosing: tag.selfClosing,
          firstContent: false,
          linked: state.linkDepth > 0,
          pageThumb: state.pageThumbDepth > 0,
          insideArticle: state.articleDepth > 0,
          insideIndex: state.indexDepth > 0,
        });
        index = tag.end;
        continue;
      }

      if (RAW_TEXT_ELEMENTS.has(name)) {
        index = skipRawText(html, tag.end, name);
        continue;
      }

      if (VOID_ELEMENTS.has(name) || tag.selfClosing) {
        index = tag.end;
        continue;
      }

      stack.push(openTagState(tag, state));
      index = tag.end;
    }

    const first =
      images.find((image) => image.insideArticle) ?? images.find((image) => image.insideIndex);
    if (first) first.firstContent = true;

    return images;
  }

  /** `<img>` を解決する。既定はリモート画像のローカル化と変種の生成。 */
  async function rewriteHtmlImages(html: string, resolve: ImageResolver): Promise<ImageRewrite> {
    profile.calls += 1;
    if (!/<img\b/i.test(html)) return { html, used: new Set() };

    const parseStart = performance.now();
    const images = scanImages(html);
    profile.parse += performance.now() - parseStart;
    if (images.length === 0) return { html, used: new Set() };
    profile.withImages += 1;
    profile.images += images.length;

    const sources = images
      .map((image) => getAttribute(image.attrs, "src"))
      .filter((src): src is string => typeof src === "string" && src.length > 0);

    const unique = [...new Set(sources)];
    const resolved = new Map<string, string | ResolvedImage | null>();

    const resolveStart = performance.now();
    const resolveOne = async (src: string) => {
      try {
        resolved.set(src, await resolve(src));
      } catch {
        resolved.set(src, null);
      }
    };
    if (unique.length === 1) {
      await resolveOne(unique[0] as string);
    } else if (unique.length <= 8) {
      await Promise.all(unique.map(resolveOne));
    } else {
      await mapLimit(unique, 8, resolveOne);
    }
    profile.resolve += performance.now() - resolveStart;

    const used = new Set<string>();
    const edits: { start: number; end: number; text: string }[] = [];

    for (const image of images) {
      const src = getAttribute(image.attrs, "src");
      if (!src) {
        applyLoading(image.attrs, image.firstContent);
        edits.push({ start: image.start, end: image.end, text: serializeImage(image) });
        continue;
      }

      const result = resolved.get(src);
      if (result === undefined) {
        applyLoading(image.attrs, image.firstContent);
        edits.push({ start: image.start, end: image.end, text: serializeImage(image) });
        continue;
      }

      if (result === null) {
        edits.push({ start: image.start, end: image.end, text: "" });
        continue;
      }

      if (typeof result === "string") {
        if (result !== src) setAttribute(image.attrs, "src", result);
        if (result.startsWith("/media/")) used.add(result);
        applyLoading(image.attrs, image.firstContent);
        edits.push({ start: image.start, end: image.end, text: serializeImage(image) });
        continue;
      }

      if (result.src.startsWith("/media/")) used.add(result.src);
      if (result.original?.startsWith("/media/")) used.add(result.original);
      collectSrcset(result.srcset, used);
      for (const source of result.sources ?? []) collectSrcset(source.srcset, used);

      const text = rewriteImage(image, result);
      edits.push({ start: image.start, end: image.end, text });
    }

    const serializeStart = performance.now();
    let next = html;
    for (let index = edits.length - 1; index >= 0; index -= 1) {
      const edit = edits[index];
      if (!edit) continue;
      next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
    }
    profile.serialize += performance.now() - serializeStart;

    return { html: next, used };
  }

  /** `/media/...` を変種込みの画像情報にする。 */
  async function resolveMedia(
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
      const info = await stat(path.join(ROOT, path.basename(pathname)));
      if (info.size <= ORIGINAL_MAX_BYTES) return pathname;
    } catch {
      return fallback;
    }

    return fallback;
  }

  async function fileExists(file: string): Promise<boolean> {
    try {
      return (await stat(file)).isFile();
    } catch {
      return false;
    }
  }

  function collectSrcset(srcset: string | undefined, used: Set<string>): void {
    if (!srcset) return;
    for (const candidate of srcset.split(", ")) {
      const path = candidate.split(" ")[0];
      if (path?.startsWith("/media/")) used.add(path);
    }
  }

  function rewriteImage(image: ImageTag, resolved: ResolvedImage): string {
    const sizes = sizesForImage(image);
    if (getAttribute(image.attrs, "src") !== resolved.src) {
      setAttribute(image.attrs, "src", resolved.src);
    }
    applyDimensions(image.attrs, resolved);

    if (!resolved.src.startsWith("/media/") && (!resolved.width || !resolved.height)) {
      setAttribute(image.attrs, "data-ratio-unknown", "");
    }
    if (resolved.srcset) {
      setAttribute(image.attrs, "srcset", resolved.srcset);
      if (getAttribute(image.attrs, "sizes") !== sizes) {
        setAttribute(image.attrs, "sizes", sizes);
      }
    }
    if (resolved.original) {
      setAttribute(image.attrs, "data-original", resolved.original);
    }
    if (resolved.source && resolved.source !== resolved.original) {
      setAttribute(image.attrs, "data-source", resolved.source);
    }
    applyLoading(image.attrs, image.firstContent);

    const img = serializeImage(image);
    let wrapper = img;
    if (resolved.sources?.length) {
      const sources = resolved.sources
        .map(
          (source) =>
            `<source type="${escapeAttribute(source.type)}" srcset="${escapeAttribute(source.srcset)}" sizes="${escapeAttribute(sizes)}">`,
        )
        .join("");
      wrapper = `<picture>${sources}${img}</picture>`;
    }

    if (image.linked || !resolved.original) return wrapper;

    const label = getAttribute(image.attrs, "alt")?.trim() ? "" : ' aria-label="画像を拡大"';
    return `<a data-viewer="" href="${escapeAttribute(resolved.original)}"${label}>${wrapper}</a>`;
  }

  function sizesForImage(image: ImageTag): string {
    const sizes = getAttribute(image.attrs, "sizes");
    if (sizes) return sizes;

    const width = numericAttribute(image.attrs, "width");
    if (width) return `${width}px`;

    if (classList(image.attrs).includes("link-card-image") || image.pageThumb) return CARD_SIZES;
    return ARTICLE_SIZES;
  }

  function applyDimensions(attrs: Attribute[], resolved: ResolvedImage): void {
    if (!resolved.width || !resolved.height) return;

    const currentWidth = numericAttribute(attrs, "width");
    const currentHeight = numericAttribute(attrs, "height");

    if (!currentWidth && !currentHeight) {
      ensureAttribute(attrs, "width", String(resolved.width));
      ensureAttribute(attrs, "height", String(resolved.height));
      return;
    }

    if (currentWidth && !currentHeight) {
      ensureAttribute(
        attrs,
        "height",
        String(Math.round((currentWidth * resolved.height) / resolved.width)),
      );
    } else if (currentHeight && !currentWidth) {
      ensureAttribute(
        attrs,
        "width",
        String(Math.round((currentHeight * resolved.width) / resolved.height)),
      );
    }
  }

  function applyLoading(attrs: Attribute[], isFirst: boolean): void {
    if (isFirst) {
      setAttribute(attrs, "loading", "eager");
      setAttribute(attrs, "fetchpriority", "high");
    } else {
      ensureAttribute(attrs, "loading", "lazy");
    }

    ensureAttribute(attrs, "decoding", "async");
  }

  return {
    flushMetadata: flushMediaMetadata,
    profile: mediaProfile,
    resolveMedia,
    rewriteHtmlImages,
  };
}
