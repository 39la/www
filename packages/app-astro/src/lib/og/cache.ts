import { readdir, readFile, rm, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../cache";
import { ogHtml, ogNameForHtml, renderOgMarkup, siteOgHtml } from "./render";
import { OG_IMAGE } from "./image";
import { type PageEntry } from "../content/pages";

/**
 * ディスクキャッシュ。
 *
 * ファイル名は pageOgName が返す内容由来の hash なので、
 * 出力が変われば自然に別ファイルになる。版の名前空間は持たない。
 */
const CACHE_ROOT = path.join(process.cwd(), ".cache", "og");
const pending = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

export interface CachedOgImage {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/**
 * OG画像をキャッシュから返す。無ければ生成してキャッシュに書く。
 *
 * 同時に同じページが要求されても、生成は1回にまとめる。
 */
export function ensureOgImage(entry: PageEntry): Promise<CachedOgImage> {
  const html = ogHtml(entry);
  return ensureCached(ogNameForHtml(html), html);
}

/** サイト共通の `/og.webp`。canonical を持たないページが使う。 */
export function ensureSiteOgImage(): Promise<CachedOgImage> {
  const html = siteOgHtml();
  return ensureCached(ogNameForHtml(html), html);
}

async function ensureCached(hash: string, html: string): Promise<CachedOgImage> {
  const name = `${hash}.${OG_IMAGE.extension}`;
  const file = path.join(CACHE_ROOT, name);

  const cached = await readCached(file);
  if (cached) return { name, bytes: cached };

  let task = pending.get(file);
  if (!task) {
    task = (async () => {
      const bytes = new Uint8Array(await renderOgMarkup(html));
      await writeFileAtomic(file, bytes);
      return bytes;
    })().finally(() => pending.delete(file));
    pending.set(file, task);
  }

  return { name, bytes: await task };
}

/** 現在のページ集合に無いキャッシュを消す。 */
export async function pruneOgCache(names: ReadonlySet<string>): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(CACHE_ROOT);
  } catch (error) {
    if (isErrnoException(error, "ENOENT")) return;
    throw error;
  }

  const keep = new Set(names);
  keep.add(`${ogNameForHtml(siteOgHtml())}.${OG_IMAGE.extension}`);

  await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(CACHE_ROOT, entry);
      if (entry.endsWith(`.${OG_IMAGE.extension}`)) {
        return keep.has(entry) ? undefined : unlink(target).catch(() => undefined);
      }

      // 書き込み途中の一時ファイルと、旧レイアウトのバージョンディレクトリを消す。
      return rm(target, { recursive: true, force: true }).catch(() => undefined);
    }),
  );
}

async function readCached(file: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  try {
    const info = await stat(file);
    if (info.size < 8) return undefined;

    const data = new Uint8Array(await readFile(file));
    return isWebp(data) ? data : undefined;
  } catch (error) {
    if (isErrnoException(error, "ENOENT")) return undefined;
    throw error;
  }
}

function isErrnoException(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/** RIFF....WEBP。形式が変わったらここも変える。 */
function isWebp(data: Uint8Array): boolean {
  return (
    data.length >= 12 &&
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  );
}
