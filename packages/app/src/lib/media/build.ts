import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { rewriteHtmlImages } from "./html";
import { mapLimit } from "./limit";
import { copyMediaTo, flushMediaIndex } from "./store";

export interface BuildMediaResult {
  pages: number;
  /** 参照された `/media/...`（元画像と変種）。 */
  files: number;
  copied: number;
}

/**
 * ビルド済みの HTML を走査し、リモート画像をローカル化する。
 *
 * `astro:build:done` から呼ぶ。Astro のレンダラには手を入れず、
 * Markdown / Cosense / リンクカード / 404 を含むすべての HTML が同じ処理を通る。
 */
export async function localizeBuiltHtml(root: string): Promise<BuildMediaResult> {
  const files = await htmlFiles(root);
  const used = new Set<string>();

  await mapLimit(files, 4, async (file) => {
    const html = await readFile(file, "utf8");
    const rewritten = await rewriteHtmlImages(html);

    for (const pathname of rewritten.used) used.add(pathname);
    if (rewritten.html !== html) await writeFile(file, rewritten.html);
  });

  const copied = await copyMediaTo(root, used);
  await flushMediaIndex();

  return { pages: files.length, files: used.size, copied };
}

async function htmlFiles(root: string): Promise<string[]> {
  const names = await readdir(root, { recursive: true });
  return names.filter((name) => name.endsWith(".html")).map((name) => path.join(root, name));
}
