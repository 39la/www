import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureOgImage, pruneOgCache } from "./cache";
import { ogHtml, ogNameForHtml } from "./render";
import { OG_IMAGE } from "./image";
import { isLinkPage, pageViewModel, type PageEntry } from "../content/pages";
import { trimSlashes } from "@saqula/content/slug";

/** 書き込みも含めたワーカー数。renderOgImage 側の同時実行上限と揃える。 */
const BATCH_CONCURRENCY = 8;

/**
 * OG画像をまとめて出力する。
 *
 * 出力先はページと同じディレクトリの `og.<ext>`。`/og/<hash>` ではなく
 * `/<page>/og.webp` に置くので、ページを消せば画像も一緒に消える。
 *
 * 1ページ1ルートで生成すると、画像生成そのものより
 * Astro の静的ルート生成オーバーヘッドの方が大きくなるため、
 * ビルド時はここで一括生成する。
 */
export async function writeOgImages(entries: readonly PageEntry[], outDir: string): Promise<void> {
  // リンクページは OG を持たない（canonical も出さない）。
  const targets = entries.filter((entry) => !isLinkPage(entry));
  if (targets.length === 0) return;

  const cacheNames = new Set<string>();
  const jobs = targets.map((entry) => {
    const name = `${ogNameForHtml(ogHtml(entry))}.${OG_IMAGE.extension}`;
    cacheNames.add(name);

    return {
      entry,
      name,
      file: path.join(outDir, trimSlashes(pageViewModel(entry).path), `og.${OG_IMAGE.extension}`),
    };
  });

  const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, jobs.length) }, async () => {
    while (true) {
      const job = jobs.shift();
      if (!job) return;

      try {
        const { bytes } = await ensureOgImage(job.entry);
        await mkdir(path.dirname(job.file), { recursive: true });
        await writeFile(job.file, bytes);
      } catch (error) {
        throw new Error(`OG画像を生成できません: ${job.entry.filePath ?? job.entry.id}`, {
          cause: error,
        });
      }
    }
  });

  await Promise.all(workers);

  // ページから消えた・内容が変わった画像をキャッシュに残さない。
  await pruneOgCache(cacheNames);
}
