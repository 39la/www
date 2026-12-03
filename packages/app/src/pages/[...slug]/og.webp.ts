import path from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import { getOutDir } from "../../lib/site/config";
import { ensureOgImage, OG_IMAGE, pageOgName, writeOgImages } from "../../lib/og";
import { getContentPages, isLinkPage, pageInfo, type PageEntry } from "../../lib/content/pages";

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
  const pages = (await getContentPages()).filter((entry) => !isLinkPage(entry));

  // 本番ビルドでは1ページ1ルートを作らず、ここで一括生成して
  // 各ページのディレクトリに直接書き出す。dev はオンデマンドに描画する。
  if (import.meta.env.PROD) {
    await ensureOgImages(pages);
    return [];
  }

  return pages.map((entry) => ({
    params: { slug: pageInfo(entry).routeSlug },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ entry: PageEntry }> = async ({ props }) => {
  const { bytes } = await ensureOgImage(props.entry);

  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": OG_IMAGE.mime,
      "Cache-Control": "public, max-age=3600",
    },
  });
};
