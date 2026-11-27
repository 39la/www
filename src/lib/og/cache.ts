import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { renderOgImage } from "./render";
import { pageOgName } from "../site";
import type { PageEntry } from "../pages";

/**
 * レンダラやテンプレートの出力を変えたら上げる。
 * 画像URLの hash は pageOgName が持つが、Takumi のバージョン変更など
 * URL を変えたくない理由がある場合はここでキャッシュを切る。
 */
const OG_CACHE_VERSION = "p1";

const CACHE_ROOT = path.join(process.cwd(), ".cache", "og", OG_CACHE_VERSION);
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
  let files: string[];
  try {
    files = await readdir(CACHE_ROOT);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }

  await Promise.all(
    files
      .filter((file) => {
        if (file.endsWith(".png")) return !names.has(file);
        // 書き込み途中で落ちた一時ファイルも掃除する。
        return file.endsWith(".tmp");
      })
      .map((file) => unlink(path.join(CACHE_ROOT, file)).catch(() => undefined)),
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
