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

import { execFile } from "node:child_process";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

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

  if (await exists(filePath)) return { format, width, path: variantPath };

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

async function exists(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}
