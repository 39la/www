import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

export type OgRenderer<Request> = (request: Request) => Promise<Uint8Array>;

export interface OgOptions<Request> {
  renderer: OgRenderer<Request>;
  digest: (request: Request) => string;
  cacheDir?: string;
  extension?: string;
  validate?: (bytes: Uint8Array) => boolean;
  concurrency?: number;
}

export interface OgImage {
  fileName: string;
  bytes: Uint8Array;
}

export interface OgPruneResult {
  removed: number;
}

export interface OgService<Request> {
  fileName(request: Request): string;
  render(request: Request): Promise<OgImage>;
  prune(keep: Iterable<string>): Promise<OgPruneResult>;
}

export function createOg<Request>(options: OgOptions<Request>): OgService<Request> {
  const cacheDir = options.cacheDir ?? path.join(process.cwd(), ".cache", "og");
  const extension = options.extension ?? "webp";
  const validate = options.validate ?? ((bytes: Uint8Array) => bytes.length > 0);
  const concurrency = Math.max(1, options.concurrency ?? 8);
  const pending = new Map<string, Promise<OgImage>>();
  const managed = new RegExp(`^[a-f0-9]{16}\\.${escapeRegExp(extension)}$`, "u");
  const temporary = new RegExp(
    `^[a-f0-9]{16}\\.${escapeRegExp(extension)}\\.\\d+\\.[a-z0-9]+\\.tmp$`,
    "u",
  );

  let active = 0;
  const queue: (() => void)[] = [];

  const fileNameOf = (request: Request): string => {
    const hash = createHash("sha256")
      .update(`${extension}\n${options.digest(request)}`)
      .digest("hex")
      .slice(0, 16);
    return `${hash}.${extension}`;
  };

  const withSlot = async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= concurrency) await new Promise<void>((resolve) => queue.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      queue.shift()?.();
    }
  };

  const readCached = async (file: string): Promise<Uint8Array | undefined> => {
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size === 0) return undefined;
      const bytes = new Uint8Array(await readFile(file));
      return validate(bytes) ? bytes : undefined;
    } catch {
      return undefined;
    }
  };

  const render = async (request: Request): Promise<OgImage> => {
    const fileName = fileNameOf(request);
    const file = path.join(cacheDir, fileName);
    const running = pending.get(file);
    if (running) return running;

    const task = (async (): Promise<OgImage> => {
      const cached = await readCached(file);
      if (cached) return { fileName, bytes: cached };

      const bytes = await withSlot(() => options.renderer(request));
      if (!validate(bytes)) throw new Error(`OG 画像の形式が正しくありません: ${fileName}`);
      await writeFileAtomic(file, bytes);
      return { fileName, bytes };
    })().finally(() => pending.delete(file));

    pending.set(file, task);
    return task;
  };

  const prune = async (keep: Iterable<string>): Promise<OgPruneResult> => {
    const wanted = new Set(keep);
    let entries: string[];
    try {
      entries = await readdir(cacheDir);
    } catch (error) {
      if (isErrno(error, "ENOENT")) return { removed: 0 };
      throw error;
    }

    let removed = 0;
    await Promise.all(
      entries.map(async (entry) => {
        if (wanted.has(entry)) return;
        if (!managed.test(entry) && !temporary.test(entry)) return;
        try {
          await unlink(path.join(cacheDir, entry));
          removed += 1;
        } catch (error) {
          if (!isErrno(error, "ENOENT")) throw error;
        }
      }),
    );
    return { removed };
  };

  return { fileName: fileNameOf, render, prune };
}

async function writeFileAtomic(file: string, bytes: Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await writeFile(temporary, bytes);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}
