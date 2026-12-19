import { existsSync } from "node:fs";
import { copyFile, link, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";

const MANAGED_FILE = /^[a-f0-9]{24}(?:-\d+q\d+)?\.[a-z0-9]+$/u;

export interface SyncMediaOptions {
  sourceRoot: string;
  prune?: boolean;
}

export interface MediaSyncResult {
  copied: number;
  removed: number;
}

export function isManagedMediaFile(name: string): boolean {
  return MANAGED_FILE.test(name);
}

export async function syncMediaFiles(
  targetDir: string,
  pathnames: Iterable<string>,
  options: SyncMediaOptions,
): Promise<MediaSyncResult> {
  const wanted = new Set([...pathnames].map((name) => path.basename(name)));
  const sourceRoot = path.resolve(options.sourceRoot);
  let copied = 0;
  let removed = 0;

  if (wanted.size > 0) {
    await mkdir(targetDir, { recursive: true });
    const names = [...wanted];

    for (let index = 0; index < names.length; index += 64) {
      await Promise.all(
        names.slice(index, index + 64).map(async (name) => {
          const target = path.join(targetDir, name);
          if (existsSync(target)) return;

          try {
            await link(path.join(sourceRoot, name), target);
          } catch {
            await copyFile(path.join(sourceRoot, name), target);
          }
          copied += 1;
        }),
      );
    }
  }

  if (options.prune) {
    let existing: string[];
    try {
      existing = await readdir(targetDir);
    } catch {
      existing = [];
    }

    await Promise.all(
      existing
        .filter((name) => !wanted.has(name) && isManagedMediaFile(name))
        .map(async (name) => {
          await rm(path.join(targetDir, name), { force: true });
          removed += 1;
        }),
    );
  }

  return { copied, removed };
}
