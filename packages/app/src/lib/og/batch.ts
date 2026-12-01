import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureOgImage, pruneOgCache } from "./cache";
import { pageOgName } from "./index";
import { type PageEntry } from "../content/pages";

/** 書き込みも含めたワーカー数。renderOgImage 側の同時実行上限と揃える。 */
const BATCH_CONCURRENCY = 8;

/**
 * OG画像をまとめて出力する。
 *
 * 1ページ1ルートで生成すると、画像生成そのものより
 * Astro の静的ルート生成オーバーヘッドの方が大きくなるため、
 * ビルド時はここで一括生成する。
 */
export async function writeOgImages(entries: readonly PageEntry[], outDir: string): Promise<void> {
  if (entries.length === 0) return;

  // 見た目が同じページは同じ名前になる。同じファイルを二重に書かないよう畳む。
  const images = new Map<string, PageEntry>();
  for (const entry of entries) {
    const name = `${pageOgName(entry)}.png`;
    if (!images.has(name)) images.set(name, entry);
  }

  const dir = path.join(outDir, "og");
  await mkdir(dir, { recursive: true });

  const jobs = [...images];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, jobs.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      const job = jobs[index];
      if (!job) return;

      const [name, entry] = job;
      try {
        const { png } = await ensureOgImage(entry);
        await writeFile(path.join(dir, name), png);
      } catch (error) {
        throw new Error(`OG画像を生成できません: ${entry.filePath ?? entry.id}`, {
          cause: error,
        });
      }
    }
  });

  await Promise.all(workers);

  // ページから消えた・URLが変わった画像をキャッシュに残さない。
  await pruneOgCache(new Set(images.keys()));
}
