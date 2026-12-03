import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "tinyglobby";
import { createIgnoreMatcher } from "../content/ignore";
import { normalizeKey } from "../key";
import {
  contentSourceDirs,
  getContent,
  resolveContentPath,
  type ContentSource,
} from "../site/config";

/**
 * 画像の実体から MIME と拡張子を決める。
 *
 * Content-Type は `application/octet-stream` のことも、`image/jpg` のような
 * 非標準のこともある。拡張子はキャッシュファイル名と配信ヘッダに使うので、
 * 先頭バイトを見て決める。SVG だけはテキストなので別扱い。
 */

export interface ImageType {
  mime: string;
  extension: string;
}

const PNG: ImageType = { mime: "image/png", extension: "png" };
const JPEG: ImageType = { mime: "image/jpeg", extension: "jpg" };
const GIF: ImageType = { mime: "image/gif", extension: "gif" };
const WEBP: ImageType = { mime: "image/webp", extension: "webp" };
const AVIF: ImageType = { mime: "image/avif", extension: "avif" };
const JXL: ImageType = { mime: "image/jxl", extension: "jxl" };
const SVG: ImageType = { mime: "image/svg+xml", extension: "svg" };
const BMP: ImageType = { mime: "image/bmp", extension: "bmp" };
const ICO: ImageType = { mime: "image/x-icon", extension: "ico" };

const BY_MIME: Record<string, ImageType> = {
  "image/png": PNG,
  "image/apng": PNG,
  "image/jpeg": JPEG,
  "image/jpg": JPEG,
  "image/pjpeg": JPEG,
  "image/gif": GIF,
  "image/webp": WEBP,
  "image/avif": AVIF,
  "image/jxl": JXL,
  "image/svg+xml": SVG,
  "image/bmp": BMP,
  "image/x-ms-bmp": BMP,
  "image/x-icon": ICO,
  "image/vnd.microsoft.icon": ICO,
};

const BY_EXTENSION: Record<string, ImageType> = {
  png: PNG,
  apng: PNG,
  jpg: JPEG,
  jpeg: JPEG,
  jpe: JPEG,
  gif: GIF,
  webp: WEBP,
  avif: AVIF,
  jxl: JXL,
  svg: SVG,
  bmp: BMP,
  ico: ICO,
};

export function detectImageType(
  bytes: Uint8Array,
  contentType: string | null,
): ImageType | undefined {
  const magic = sniff(bytes);
  if (magic) return magic;

  const mime = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  if (mime && BY_MIME[mime]) return BY_MIME[mime];

  return undefined;
}

export function typeFromExtension(extension: string): ImageType | undefined {
  return BY_EXTENSION[extension.toLowerCase()];
}

function sniff(bytes: Uint8Array): ImageType | undefined {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return PNG;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return JPEG;
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return GIF;
  if (startsWith(bytes, [0x42, 0x4d])) return BMP;
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return ICO;

  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return WEBP;

  // ISO BMFF: size(4) + "ftyp" + major_brand(4)
  if (ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    if (brand === "avif" || brand === "avis") return AVIF;
  }

  // JPEG XL: コンテナ（12 バイトの署名ボックス）か裸の codestream。
  if (startsWith(bytes, [0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20])) return JXL;
  if (startsWith(bytes, [0xff, 0x0a])) return JXL;

  const text = new TextDecoder().decode(bytes.subarray(0, 1024)).trimStart();
  if (text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg"))) return SVG;

  return undefined;
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) return "";
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += String.fromCharCode(bytes[offset + index]!);
  }
  return value;
}

export const MEDIA_ROOT = path.join(process.cwd(), ".cache", "media");
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

export function storeMediaBytes(bytes: Uint8Array, type: ImageType): string {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const pathname = `/media/${hash}.${type.extension}`;
  const filePath = path.join(MEDIA_ROOT, `${hash}.${type.extension}`);

  if (!existsSync(filePath)) {
    mkdirSync(MEDIA_ROOT, { recursive: true });
    const temporary = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, filePath);
  }

  return pathname;
}

/**
 * `/media/...` の実体と、ビルド時のコピー。
 *
 * 実体は `.cache/media`（内容の SHA-256 名）。dev は endpoint が返し、
 * ビルドでは参照されたファイルだけを `dist/media` に写す。
 * 画像の取り込みと圧縮は `scripts/localize-image.ts` と dev/build 時の変種生成で行う。
 */

export interface MediaFile {
  bytes: Uint8Array;
  mime: string;
}

/** dev の `/media/[...path]` が返す実体。 */
export async function readMedia(pathname: string): Promise<MediaFile | null> {
  const fileName = fileNameOf(pathname);
  if (!fileName) return null;

  try {
    const bytes = new Uint8Array(await readFile(path.join(MEDIA_ROOT, fileName)));
    return { bytes, mime: mimeOfExtension(fileName) };
  } catch {
    return null;
  }
}

/** ビルドの最後に、参照されたファイルだけを出力先へ写す。 */
export async function copyMediaTo(outDir: string, paths: Iterable<string>): Promise<number> {
  const target = path.join(outDir, "media");
  const unique = [...new Set(paths)];
  if (unique.length === 0) return 0;

  await mkdir(target, { recursive: true });

  let copied = 0;
  for (const pathname of unique) {
    const fileName = fileNameOf(pathname);
    if (!fileName) continue;

    try {
      const bytes = await readFile(path.join(MEDIA_ROOT, fileName));
      await writeFile(path.join(target, fileName), bytes);
      copied += 1;
    } catch {
      continue;
    }
  }

  return copied;
}

export function fileNameOf(pathname: string): string | null {
  const match =
    /^\/media\/([a-f0-9]{24}(?:-\d+q\d+)?)\.(png|jpg|gif|webp|avif|jxl|svg|bmp|ico)$/.exec(
      pathname,
    );
  return match ? `${match[1]}.${match[2]}` : null;
}

function mimeOfExtension(fileName: string): string {
  const extension = fileName.slice(fileName.lastIndexOf(".") + 1);
  return typeFromExtension(extension)?.mime ?? "application/octet-stream";
}

interface CacheEntry {
  mtimeMs: number;
  size: number;
  pathname: string | null;
}

const cache = new Map<string, CacheEntry>();
const sourceCache = new Map<string, string | null>();

export function ingestLocalImage(filePath: string): string | null {
  const absolute = path.resolve(filePath);

  let stat;
  try {
    stat = statSync(absolute);
  } catch {
    return null;
  }

  const cached = cache.get(absolute);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.pathname;
  }

  const pathname = storeImage(absolute, stat);
  cache.set(absolute, { mtimeMs: stat.mtimeMs, size: stat.size, pathname });
  return pathname;
}

function storeImage(absolute: string, stat: Stats): string | null {
  if (!stat.isFile() || stat.size === 0 || stat.size > MAX_MEDIA_BYTES) return null;

  const bytes = readFileSync(absolute);
  const type = detectImageType(bytes, null);
  return type ? storeMediaBytes(bytes, type) : null;
}

/** content の `_media` に置いた画像を、`.cache/media` に取り込む。 */
export function ingestContentMedia(name: string): void {
  if (!/^[a-f0-9]{24}(?:-\d+q\d+)?\.[a-z0-9]+$/.test(name)) return;

  const target = path.join(MEDIA_ROOT, name);
  if (existsSync(target)) return;

  for (const dir of contentSourceDirs()) {
    const source = path.join(dir, "_media", name);
    try {
      if (!statSync(source).isFile()) continue;
      mkdirSync(MEDIA_ROOT, { recursive: true });
      copyFileSync(source, target);
      return;
    } catch {
      continue;
    }
  }
}

/** `scripts/localize-image.ts` が残した元 URL（ビューワーの「原本を開く」用）。 */
export function contentMediaSource(name: string): string | undefined {
  const key = name.slice(0, name.lastIndexOf("."));
  const cached = sourceCache.get(key);
  if (cached !== undefined) return cached ?? undefined;

  for (const dir of contentSourceDirs()) {
    try {
      const raw = readFileSync(path.join(dir, "_media", `${key}.json`), "utf8");
      const parsed = JSON.parse(raw) as { source?: unknown };
      const source = typeof parsed.source === "string" ? parsed.source : undefined;
      sourceCache.set(key, source ?? null);
      return source;
    } catch {
      continue;
    }
  }

  sourceCache.set(key, null);
  return undefined;
}

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|jxl|svg|bmp|ico)$/i;
const IMAGE_GLOB = "**/*.{png,jpg,jpeg,gif,webp,avif,jxl,svg,bmp,ico}";
const RELATIVE = /^[^/\s][^:]*$/;

interface ContentImage {
  absolutePath: string;
  directory: string;
  relativePath: string;
}

interface ImageFile {
  absolutePath: string;
  relativePath: string;
}

export interface ContentImageIndex {
  resolveAttachment(target: string, fileURL?: URL): string | undefined;
  resolveLocal(url: string, fileURL: URL | undefined): string | undefined;
}

export function createContentImageIndex(
  sources: readonly ContentSource[] = getContent().sources,
): ContentImageIndex {
  const byBase = new Map<string, ContentImage[]>();
  const byPath = new Map<string, ContentImage[]>();
  const byAbsolute = new Map<string, string[]>();

  for (const source of sources) {
    for (const file of collectImages(source)) {
      const key = absoluteKey(file.absolutePath);
      const known = byAbsolute.get(key);
      if (known?.includes(file.absolutePath)) continue;
      add(byAbsolute, key, file.absolutePath);

      const image: ContentImage = {
        absolutePath: file.absolutePath,
        directory: path.dirname(file.absolutePath),
        relativePath: file.relativePath,
      };
      const basename = normalizeKey(path.posix.basename(file.relativePath));
      add(byBase, basename, image);
      add(byBase, basename.replace(IMAGE_EXTENSION, ""), image);
      add(byPath, normalize(file.relativePath.replace(IMAGE_EXTENSION, "")), image);
    }
  }

  return {
    resolveAttachment(target, fileURL) {
      const normalized = normalize(target);
      if (!normalized) return undefined;

      const candidates = byPath.get(normalized) ?? byBase.get(path.posix.basename(normalized));
      return localize(nearest(candidates, fileURL));
    },
    resolveLocal(url, fileURL) {
      if (!fileURL) return undefined;

      const trimmed = url.replace(/[?#].*$/, "");
      if (!RELATIVE.test(trimmed)) return undefined;

      const absolutePath = path.resolve(path.dirname(fileURLToPath(fileURL)), safeDecode(trimmed));
      const matches = byAbsolute.get(absoluteKey(absolutePath));
      return matches?.length === 1 ? localize(matches[0]) : undefined;
    },
  };
}

function collectImages(source: ContentSource): ImageFile[] {
  const directory = resolveContentPath(source.dir);

  let paths: string[];
  try {
    paths = globSync(IMAGE_GLOB, {
      cwd: directory,
      absolute: true,
      onlyFiles: true,
      dot: true,
      followSymbolicLinks: false,
      caseSensitiveMatch: false,
    });
  } catch {
    return [];
  }

  const ignores = createIgnoreMatcher(directory, source);
  const files: ImageFile[] = [];

  for (const file of paths) {
    const absolutePath = path.resolve(file);
    const relativePath = path.relative(directory, absolutePath).split(path.sep).join("/");
    if (ignores.ignores(relativePath)) continue;
    files.push({ absolutePath, relativePath });
  }

  return files;
}

function nearest(candidates: readonly ContentImage[] | undefined, fileURL: URL | undefined) {
  if (!candidates || candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0]!.absolutePath;
  if (!fileURL) return undefined;

  const directory = path.dirname(fileURLToPath(fileURL));
  const ranked = candidates
    .map((candidate) => ({ candidate, distance: distanceOf(directory, candidate.directory) }))
    .sort((a, b) => a.distance - b.distance);

  const [first, second] = ranked;
  if (!first) return undefined;
  if (second && second.distance === first.distance) return undefined;
  return first.candidate.absolutePath;
}

function localize(file: string | undefined): string | undefined {
  if (!file) return undefined;
  return ingestLocalImage(file) ?? undefined;
}

function add<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function absoluteKey(file: string): string {
  return normalizeKey(file);
}

function normalize(value: string): string {
  return normalizeKey(safeDecode(value.trim().replace(/^\.\//, "")));
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function distanceOf(from: string, to: string): number {
  const relative = path.relative(from, to);
  return relative === "" ? 0 : relative.split(path.sep).length;
}
