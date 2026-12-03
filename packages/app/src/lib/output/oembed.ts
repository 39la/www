import { absoluteUrl, SITE_AUTHOR, SITE_NAME } from "../site";
import { trimSlashes } from "../routing/slug";
import { OG_FALLBACK_PATH, OG_IMAGE } from "../og/image";

/**
 * oEmbed 1.0 の link レスポンス。
 *
 * Discord は OG の後にこれを読み、title / thumbnail / type は空欄のときだけ使う。
 * 実際に効くのは author_name / author_url（作者行）と
 * provider_name / provider_url（サイト名のリンク）なので、`link` で十分。
 * `html` は返さない（プレイヤー埋め込みではない）。
 */
export interface OembedResponse {
  version: "1.0";
  type: "link";
  title: string;
  author_name: string;
  author_url: string;
  provider_name: string;
  provider_url: string;
  thumbnail_url: string;
  thumbnail_width: number;
  thumbnail_height: number;
  cache_age: number;
}

/** `/foo/` → `/oembed/foo.json`、`/` → `/oembed.json`。 */
export function oembedPath(pagePath: string): string {
  const trimmed = trimSlashes(pagePath);
  return trimmed ? `/oembed/${trimmed}.json` : "/oembed.json";
}

export function oembedBase(): Omit<OembedResponse, "title" | "thumbnail_url"> {
  return {
    version: "1.0",
    type: "link",
    author_name: SITE_AUTHOR,
    author_url: absoluteUrl("/about/"),
    provider_name: SITE_NAME,
    provider_url: absoluteUrl("/"),
    thumbnail_width: OG_IMAGE.width,
    thumbnail_height: OG_IMAGE.height,
    cache_age: 86400,
  };
}

/** トップの oEmbed。 */
export function siteOembed(): OembedResponse {
  return {
    ...oembedBase(),
    title: SITE_NAME,
    thumbnail_url: absoluteUrl(OG_FALLBACK_PATH),
  };
}

/** 静的エンドポイント用の JSON レスポンス。 */
export function oembedResponse(body: OembedResponse): Response {
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
