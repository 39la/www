/**
 * リモート画像のローカルキャッシュ。
 *
 * キャッシュは `.cache/media` に置き、ファイル名は画像の内容の SHA-256。
 * URL ではなく内容で名付けるので、同じ画像は 1 つに畳まれ、内容が変われば
 * 別の URL になる。ビルドでは参照されたファイルだけを `dist/media` に写す。
 *
 * 画像は「サイトが所有する公開アセット」として扱う。配信時の CORP は
 * `public/_headers` と dev の endpoint で `cross-origin` にしている。
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fetchUrl } from "../links/network";
import { detectImageType, typeFromExtension } from "./type";
import { isPublicImageUrl } from "./url";

interface FileEntry {
  /** 元の URL。デバッグ用。 */
  src: string;
  mime: string;
  bytes: number;
  at: number;
}

interface SourceEntry {
  path: string;
  at: number;
}

interface IndexData {
  files: Record<string, FileEntry>;
  sources: Record<string, SourceEntry>;
}

export interface MediaFile {
  bytes: Uint8Array;
  mime: string;
}

const ROOT = path.join(process.cwd(), ".cache", "media");
const INDEX_PATH = path.join(ROOT, "index.json");
const MAX_BYTES = 25 * 1024 * 1024;
const SOURCE_TTL = 7 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT = 20_000;
const MISS_TTL = 10 * 60 * 1000;

const pending = new Map<string, Promise<string | null>>();
const misses = new Map<string, number>();
let data: IndexData | undefined;
let loading: Promise<IndexData> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** リモート画像を取得してローカルパスを返す。取得できなければ null。 */
export function ensureMedia(src: string): Promise<string | null> {
  const running = pending.get(src);
  if (running) return running;

  const task = ensureMediaNow(src).finally(() => pending.delete(src));
  pending.set(src, task);
  return task;
}

async function ensureMediaNow(src: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  if (!isPublicImageUrl(url)) return null;

  const index = await loadIndex();
  const cached = index.sources[src];

  if (cached && !isStale(cached.at) && (await exists(mediaFilePath(cached.path)))) {
    return cached.path;
  }

  const missedAt = misses.get(src);
  if (missedAt && Date.now() - missedAt < MISS_TTL) return cached?.path ?? null;

  const response = await fetchImage(src);
  if (!response) {
    misses.set(src, Date.now());
    return cached?.path ?? null;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    misses.set(src, Date.now());
    return cached?.path ?? null;
  }

  const type = detectImageType(bytes, response.headers.get("content-type"));
  if (!type) {
    misses.set(src, Date.now());
    return cached?.path ?? null;
  }

  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const localPath = `/media/${hash}.${type.extension}`;
  const filePath = mediaFilePath(localPath);

  if (!(await exists(filePath))) {
    await mkdir(ROOT, { recursive: true });
    const temporary = `${filePath}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, filePath);
  }

  const now = Date.now();
  index.files[localPath] = {
    src,
    mime: type.mime,
    bytes: bytes.byteLength,
    at: now,
  };
  index.sources[src] = { path: localPath, at: now };
  queueSave();

  return localPath;
}

/** dev の `/media/[...path]` が返す実体。 */
export async function readMedia(pathname: string): Promise<MediaFile | null> {
  const fileName = fileNameOf(pathname);
  if (!fileName) return null;

  const index = await loadIndex();
  const entry = index.files[pathname];
  const mime = entry?.mime ?? mimeOfExtension(fileName);

  try {
    const bytes = new Uint8Array(await readFile(path.join(ROOT, fileName)));
    return { bytes, mime };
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
      const bytes = await readFile(path.join(ROOT, fileName));
      await writeFile(path.join(target, fileName), bytes);
      copied += 1;
    } catch {
      // 取得に失敗した画像は HTML 側で既に消えている。
    }
  }

  return copied;
}

/** デバウンス中のインデックスを、プロセス終了前に書き出す。 */
export async function flushMediaIndex(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }

  if (data) await writeIndex(data);
}

function mediaFilePath(pathname: string): string {
  return path.join(ROOT, fileNameOf(pathname) ?? "");
}

function fileNameOf(pathname: string): string | null {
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

async function fetchImage(src: string): Promise<Response | undefined> {
  try {
    const response = await fetchUrl(src, {
      headers: { Accept: "image/*,*/*;q=0.8" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
    });

    return response.ok ? response : undefined;
  } catch {
    return undefined;
  }
}

async function loadIndex(): Promise<IndexData> {
  loading ??= (async () => {
    try {
      const raw = await readFile(INDEX_PATH, "utf8");
      const parsed = JSON.parse(raw) as Partial<IndexData>;
      data = {
        files: parsed.files ?? {},
        sources: parsed.sources ?? {},
      };
    } catch {
      data = { files: {}, sources: {} };
    }

    return data;
  })();

  return loading;
}

function queueSave(): void {
  if (saveTimer) return;

  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    if (data) void writeIndex(data);
  }, 200);
}

async function writeIndex(index: IndexData): Promise<void> {
  try {
    await mkdir(ROOT, { recursive: true });
    const temporary = `${INDEX_PATH}.tmp`;
    await writeFile(temporary, `${JSON.stringify(index, null, 2)}\n`);
    await rename(temporary, INDEX_PATH);
  } catch {
    // インデックスは最適化でしかない。無ければ画像を取り直す。
  }
}

async function exists(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function isStale(at: number): boolean {
  return Date.now() - at > SOURCE_TTL;
}
