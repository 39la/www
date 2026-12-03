import type { APIRoute } from "astro";
import { ingestContentMedia } from "./local";
import { readMedia } from "./store";

/** dev の injectRoute 専用。ビルドでは読み込まれない。 */
export const prerender = false;

/**
 * dev 専用。ビルドでは使われた画像が `dist/media` に静的ファイルとして
 * 置かれるので、この route は本番には存在しない。
 *
 * ここが返すものは「サイトが所有する公開画像」なので、CORP は cross-origin。
 * 他サイトやフィードからの参照を妨げない。
 */
export const GET: APIRoute = async ({ params }) => {
  const path = params.path;
  if (!path) return notFound();

  ingestContentMedia(path);
  const media = await readMedia(`/media/${path}`);
  if (!media) return notFound();

  const headers: Record<string, string> = {
    "Content-Type": media.mime,
    "Cache-Control": "public, max-age=31536000, immutable",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
  };

  // SVG は直接開かれたときにスクリプトを持ち込める。画像としての表示に
  // 必要な範囲だけ許可する。
  if (media.mime === "image/svg+xml") {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  }

  return new Response(media.bytes as unknown as BodyInit, { headers });
};

function notFound(): Response {
  return new Response("Not Found", {
    status: 404,
    headers: { "Cross-Origin-Resource-Policy": "cross-origin" },
  });
}
