import type { APIRoute } from "astro";
import { ensureSiteOgImage, OG_IMAGE } from "../lib/og";

export const prerender = true;

/**
 * サイト共通の OG 画像。canonical を持たないページ（トップ・404）と
 * oEmbed の thumbnail が使う。ページごとの画像は `/<page>/og.webp`。
 */
export const GET: APIRoute = async () => {
  const { bytes } = await ensureSiteOgImage();

  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": OG_IMAGE.mime,
      "Cache-Control": "public, max-age=3600",
    },
  });
};
