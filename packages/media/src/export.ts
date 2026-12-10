import { existsSync } from "node:fs";
import { copyFile, link, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { MEDIA_ROOT } from "./store";

export async function syncMediaFiles(
  targetDir: string,
  pathnames: Iterable<string>,
): Promise<number> {
  const wanted = new Set([...pathnames].map((name) => path.basename(name)));
  if (wanted.size === 0) return 0;

  await mkdir(targetDir, { recursive: true });

  const names = [...wanted];
  let linked = 0;

  for (let index = 0; index < names.length; index += 64) {
    await Promise.all(
      names.slice(index, index + 64).map(async (name) => {
        const target = path.join(targetDir, name);
        if (existsSync(target)) return;

        try {
          await link(path.join(MEDIA_ROOT, name), target);
        } catch {
          await copyFile(path.join(MEDIA_ROOT, name), target);
        }
        linked += 1;
      }),
    );
  }

  const existing = await readdir(targetDir);
  await Promise.all(
    existing
      .filter((name) => !wanted.has(name))
      .map((name) => rm(path.join(targetDir, name), { force: true })),
  );

  return linked;
}
