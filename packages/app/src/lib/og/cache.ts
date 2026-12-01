import { mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { renderOgImage } from "./render";
import { pageOgName } from "./index";
import { type PageEntry } from "../content/pages";

/**
 * ディスクキャッシュ。
 *
 * ファイル名は pageOgName が返す内容由来の hash なので、
 * 出力が変われば自然に別ファイルになる。版の名前空間は持たない。
 */
const CACHE_ROOT = path.join(process.cwd(), ".cache", "og");
const pending = new Map<string, Promise<Uint8Array>>();

export interface CachedOgImage {
  name: string;
  png: Uint8Array;
}

/**
 * OG画像をキャッシュから返す。無ければ生成してキャッシュに書く。
 *
 * 同時に同じページが要求されても、生成は1回にまとめる。
 */
export async function ensureOgImage(entry: PageEntry): Promise<CachedOgImage> {
  const name = `${pageOgName(entry)}.png`;
  const file = path.join(CACHE_ROOT, name);

  const cached = await readCached(file);
  if (cached) return { name, png: cached };

  let task = pending.get(file);
  if (!task) {
    task = (async () => {
      const png = await renderOgImage(entry);
      await writeCached(file, png);
      return png;
    })().finally(() => pending.delete(file));
    pending.set(file, task);
  }

  return { name, png: await task };
}

/** 現在のページ集合に無いキャッシュを消す。 */
export async function pruneOgCache(names: ReadonlySet<string>): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(CACHE_ROOT);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }

  await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(CACHE_ROOT, entry);
      if (entry.endsWith(".png")) {
        return names.has(entry) ? undefined : unlink(target).catch(() => undefined);
      }

      // 書き込み途中の一時ファイルと、旧レイアウトのバージョンディレクトリを消す。
      return rm(target, { recursive: true, force: true }).catch(() => undefined);
    }),
  );
}

async function readCached(file: string): Promise<Uint8Array | undefined> {
  try {
    const info = await stat(file);
    if (info.size < 8) return undefined;

    const data = await readFile(file);
    return isPng(data) ? data : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function isPng(data: Uint8Array): boolean {
  return data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
}

async function writeCached(file: string, png: Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });

  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(temporary, png);

  try {
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}
