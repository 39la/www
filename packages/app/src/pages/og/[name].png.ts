import path from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import { getOutDir } from "../../lib/site/config";
import { ensureOgImage, writeOgImages } from "../../lib/og";
import { getContentPages, type PageEntry } from "../../lib/content/pages";
import { pageOgName } from "../../lib/og";

let batch: Promise<void> | undefined;

async function ensureOgImages(pages: readonly PageEntry[]): Promise<void> {
  batch ??= (async () => {
    const started = performance.now();
    await writeOgImages(pages, path.resolve(process.cwd(), getOutDir()));
    console.log(
      `[og] ${pages.length} 枚を ${Math.round(performance.now() - started)}ms で生成しました`,
    );
  })();

  await batch;
}

export const getStaticPaths = (async () => {
  const pages = await getContentPages();

  // 本番ビルドでは1ページ1ルートを作らず、ここで一括生成して
  // dist/og に直接書き出す。dev は従来どおりオンデマンドに描画する。
  if (import.meta.env.PROD) {
    await ensureOgImages(pages);
    return [];
  }

  return pages.map((entry) => ({
    params: { name: pageOgName(entry) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ entry: PageEntry }> = async ({ props }) => {
  const { png } = await ensureOgImage(props.entry);

  return new Response(png as unknown as BodyInit, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
