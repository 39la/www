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
import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileTypeFromBuffer, fileTypeFromFile } from "file-type";
import { contentSourceDirs } from "../site/config";

/**
 * 画像の実体から MIME と拡張子を決める。
 *
 * Content-Type は `application/octet-stream` のことも、`image/jpg` のような
 * 非標準のこともある。拡張子はキャッシュファイル名と配信ヘッダに使うので、
 * 先頭バイトを見て決める。SVG だけはテキストなので別扱い。
 */

export type ImageMime =
  | "image/png"
  | "image/jpeg"
  | "image/gif"
  | "image/webp"
  | "image/avif"
  | "image/jxl"
  | "image/svg+xml"
  | "image/bmp"
  | "image/x-icon";

export type ImageExtension =
  | "png"
  | "jpg"
  | "gif"
  | "webp"
  | "avif"
  | "jxl"
  | "svg"
  | "bmp"
  | "ico";

export interface ImageType {
  mime: ImageMime;
  extension: ImageExtension;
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

const TYPES: Readonly<Record<string, ImageType | undefined>> = {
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

const BY_MIME: Readonly<Record<string, ImageType | undefined>> = {
  ...Object.fromEntries(
    Object.values(TYPES)
      .filter((type): type is ImageType => type !== undefined)
      .map((type) => [type.mime, type]),
  ),
  "image/jpg": JPEG,
  "image/pjpeg": JPEG,
  "image/x-ms-bmp": BMP,
  "image/vnd.microsoft.icon": ICO,
};

export async function detectImageType(
  bytes: Uint8Array,
  contentType: string | null,
): Promise<ImageType | undefined> {
  const detected = await fileTypeFromBuffer(bytes).catch(() => undefined);
  const type = detected ? TYPES[detected.ext] : undefined;
  if (type) return type;
  if (isSvg(bytes)) return SVG;

  const mime = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  return mime ? BY_MIME[mime] : undefined;
}

export function typeFromExtension(extension: string): ImageType | undefined {
  return TYPES[extension.toLowerCase()];
}

export async function detectImageTypeFromFile(filePath: string): Promise<ImageType | undefined> {
  const detected = await fileTypeFromFile(filePath).catch(() => undefined);
  const type = detected ? TYPES[detected.ext] : undefined;
  if (type) return type;

  try {
    return isSvg(new Uint8Array(await readFile(filePath))) ? SVG : undefined;
  } catch {
    return undefined;
  }
}

function isSvg(bytes: Uint8Array): boolean {
  const text = new TextDecoder().decode(bytes.subarray(0, 4096)).trimStart();
  return text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg"));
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
  bytes: Uint8Array<ArrayBuffer>;
  mime: ImageMime | "application/octet-stream";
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
  const chunk = 16;

  for (let index = 0; index < unique.length; index += chunk) {
    await Promise.all(
      unique.slice(index, index + chunk).map(async (pathname) => {
        const fileName = fileNameOf(pathname);
        if (!fileName) return;

        try {
          await copyFile(path.join(MEDIA_ROOT, fileName), path.join(target, fileName));
          copied += 1;
        } catch {
          return;
        }
      }),
    );
  }

  return copied;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fileNameOf(pathname: string): string | null {
  const match =
    /^\/media\/([a-f0-9]{24}(?:-\d+q\d+)?)\.(png|jpg|gif|webp|avif|jxl|svg|bmp|ico)$/.exec(
      pathname,
    );
  return match ? `${match[1]}.${match[2]}` : null;
}

function mimeOfExtension(fileName: string): ImageMime | "application/octet-stream" {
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

export function ingestLocalImage(filePath: string, type: ImageType): string | null {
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

  const pathname = storeImage(absolute, stat, type);
  cache.set(absolute, { mtimeMs: stat.mtimeMs, size: stat.size, pathname });
  return pathname;
}

function storeImage(absolute: string, stat: Stats, type: ImageType): string | null {
  if (!stat.isFile() || stat.size === 0 || stat.size > MAX_MEDIA_BYTES) return null;

  return storeMediaBytes(readFileSync(absolute), type);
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
      const parsed: unknown = JSON.parse(raw);
      const source =
        isRecord(parsed) && typeof parsed.source === "string" ? parsed.source : undefined;
      sourceCache.set(key, source ?? null);
      return source;
    } catch {
      continue;
    }
  }

  sourceCache.set(key, null);
  return undefined;
}
