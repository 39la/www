/**
 * 配信する OG 画像の形式。
 *
 * 形式も含めて `OG_RENDER_OPTIONS` が URL の hash に入るので、ここを変えれば
 * 全ページの `og:image` が自然に別 URL になる。版を手で上げる必要はない。
 *
 * 形式の選定理由は docs/proposals/asset-pipeline.md。WebP lossless は
 * 文字が劣化せず、PNG より小さく、takumi が追加依存なしで出せる。
 */
export const OG_IMAGE = {
  format: "webp",
  mime: "image/webp",
  extension: "webp",
  width: 1200,
  height: 630,
} as const;

/** canonical を持たないページ（404 など）が使う静的な画像。 */
export const OG_FALLBACK_PATH = `/og.${OG_IMAGE.extension}`;
