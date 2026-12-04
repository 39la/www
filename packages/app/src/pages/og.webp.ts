import type { APIRoute } from "astro";
import { image } from "../lib/http/response";
import { ensureSiteOgImage, OG_IMAGE } from "../lib/og";

export const prerender = true;

/**
 * サイト共通の OG 画像。canonical を持たないページ（トップ・404）と
 * oEmbed の thumbnail が使う。ページごとの画像は `/<page>/og.webp`。
 */
export const GET: APIRoute = async () => {
  const { bytes } = await ensureSiteOgImage();

  return image(bytes, OG_IMAGE.mime, { "Cache-Control": "public, max-age=3600" });
};
