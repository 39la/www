import path from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import { image } from "../../lib/http/response";
import { getOutDir } from "../../lib/site/config";
import { ensureOgImage, OG_IMAGE, writeOgImages } from "../../lib/og";
import { getPublishedPages, pageInfo, type PageEntry } from "../../lib/content/pages";

const ENABLE_OG = process.env.OX_OG !== "off";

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
  const pages = await getPublishedPages();

  // 本番ビルドでは1ページ1ルートを作らず、ここで一括生成して
  // 各ページのディレクトリに直接書き出す。dev はオンデマンドに描画する。
  if (import.meta.env.PROD) {
    if (ENABLE_OG) await ensureOgImages(pages);
    return [];
  }

  return pages.map((entry) => ({
    params: { slug: pageInfo(entry).routeSlug },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ entry: PageEntry }> = async ({ props }) => {
  const { bytes } = await ensureOgImage(props.entry);

  return image(bytes, OG_IMAGE.mime, { "Cache-Control": "public, max-age=3600" });
};
