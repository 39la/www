import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileTypeFromBuffer, fileTypeFromFile } from "file-type";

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

export let MEDIA_ROOT = path.join(process.cwd(), ".cache", "media");

export function setMediaRoot(root: string): void {
  MEDIA_ROOT = root;
}
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

function storeMediaBytes(bytes: Uint8Array, type: ImageType): string {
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

interface CacheEntry {
  mtimeMs: number;
  size: number;
  pathname: string | null;
}

const cache = new Map<string, CacheEntry>();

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
