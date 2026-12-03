/**
 * 生成済み HTML の `<img>` を、安全に読み込める URL に置き換える。
 *
 * - CORP で拒否しているホストの画像は、サイト内の `/media/...` にローカル化する
 * - HTTP の画像は mixed content になるので、同じくローカル化する
 * - 取得できなかった画像は `<img>` ごと消す。削除された Scrapbox プロジェクトの
 *   ファイルは 404 の JSON を返し、それが CORP エラーとして見えるため。
 * - ローカル化した画像は JXL / AVIF / WebP の変種を `picture` で出す
 *
 * Astro のレンダラ（Markdown / Cosense / リンクカード）に手を入れず、
 * 出力された HTML だけを対象にする。dev は middleware、build は
 * `astro:build:done` から同じ関数を通す。
 */

import { hostBlocksImages } from "./policy";
import { ensureMedia } from "./store";
import { mapLimit } from "./limit";
import { ensureVariants, type VariantFormat } from "./variants";
import { isPublicImageUrl, remoteImageUrl } from "./url";

const IMG_TAG = /<img\b[^>]*>/gi;
const SRC_ATTRIBUTE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const PROTECTED = /<!--[\s\S]*?-->|<(script|style|template|textarea)\b[\s\S]*?<\/\1>/gi;
const SIZES = "(min-width: 44rem) 44rem, 100vw";

const MIME: Record<VariantFormat, string> = {
  jxl: "image/jxl",
  avif: "image/avif",
  webp: "image/webp",
};

/** `picture` に並べる順。対応している形式を先に置く。 */
const SOURCE_ORDER: readonly VariantFormat[] = ["jxl", "avif", "webp"];

export interface ImageSourceSet {
  type: string;
  srcset: string;
}

/** 1 枚の画像を、そのまま読める URL（と任意の変種）にしたもの。 */
export interface ResolvedImage {
  src: string;
  width?: number;
  height?: number;
  /** 形式ごとの srcset。空なら `picture` にせず `img` のまま。 */
  sources?: ImageSourceSet[];
  /** `img` 自身が使う srcset（fallback 形式）。 */
  srcset?: string;
}

export interface ImageRewrite {
  html: string;
  /** 実際に HTML から参照された `/media/...`。ビルドで写す対象。 */
  used: Set<string>;
}

/** `<img>` を解決する。文字列を返すと src の差し替えだけになる。 */
export type ImageResolver = (src: string) => Promise<string | ResolvedImage | null>;

/** `<img>` を解決する。既定はリモート画像のローカル化と変種の生成。 */
export async function rewriteHtmlImages(
  html: string,
  resolve: ImageResolver = localizeImage,
): Promise<ImageRewrite> {
  if (!html.includes("<img")) return { html, used: new Set() };

  const masked = maskProtected(html);
  const tags = [...masked.value.matchAll(IMG_TAG)].map((match) => match[0]);
  if (tags.length === 0) return { html, used: new Set() };

  const sources = tags
    .map((tag) => imageSource(tag))
    .filter((src): src is string => typeof src === "string" && src.length > 0);

  const unique = [...new Set(sources)];
  const resolved = new Map<string, string | ResolvedImage | null>();

  await mapLimit(unique, 8, async (src) => {
    try {
      resolved.set(src, await resolve(src));
    } catch {
      resolved.set(src, null);
    }
  });

  let index = 0;
  const used = new Set<string>();
  const rewritten = masked.value.replace(IMG_TAG, () => {
    const tag = tags[index]!;
    index += 1;

    const src = imageSource(tag);
    if (!src) return tag;

    const result = resolved.get(src);
    if (result === undefined) return tag;
    if (result === null) return "";
    if (typeof result === "string") {
      if (result === src) return tag;
      if (result.startsWith("/media/")) used.add(result);
      return tag.replace(SRC_ATTRIBUTE, `src="${escapeAttribute(result)}"`);
    }

    if (result.src.startsWith("/media/")) used.add(result.src);
    collectSrcset(result.srcset, used);
    for (const source of result.sources ?? []) collectSrcset(source.srcset, used);

    return pictureMarkup(tag, result);
  });

  return { html: masked.restore(rewritten), used };
}

/** 1 枚の画像を、そのまま読める URL にする。読めない場合は null。 */
export async function localizeImage(src: string): Promise<ResolvedImage | null> {
  // 既にローカル化済み・public 配下の `/media/...` はそのまま変種を作る。
  if (src.startsWith("/media/")) return withVariants(src);

  const url = remoteImageUrl(src);
  if (!url) return { src };
  if (!isPublicImageUrl(url)) return null;

  // HTTP は HTTPS のページから読めない。ホストの判定を待たずにローカル化する。
  if (url.protocol === "http:") return withVariants(await ensureMedia(url.href));

  const blocked = await hostBlocksImages(url.host, url.href).catch(() => false);
  if (!blocked) return { src };

  return withVariants(await ensureMedia(url.href));
}

async function withVariants(pathname: string | null): Promise<ResolvedImage | null> {
  if (!pathname) return null;

  const set = await ensureVariants(pathname);
  if (!set) return { src: pathname };

  const srcset = (format: VariantFormat): string =>
    set.variants
      .filter((variant) => variant.format === format)
      .map((variant) => `${variant.path} ${variant.width}w`)
      .join(", ");

  const formats = SOURCE_ORDER.filter((format) =>
    set.variants.some((variant) => variant.format === format),
  );

  const scale = set.fallback.width / set.width;

  return {
    src: set.fallback.path,
    width: set.fallback.width,
    height: Math.round(set.height * scale),
    srcset: srcset(set.fallback.format),
    sources: formats.map((format) => ({ type: MIME[format], srcset: srcset(format) })),
  };
}

function collectSrcset(srcset: string | undefined, used: Set<string>): void {
  if (!srcset) return;
  for (const candidate of srcset.split(", ")) {
    const path = candidate.split(" ")[0];
    if (path?.startsWith("/media/")) used.add(path);
  }
}

/** src を差し替え、寸法と srcset を足す。変種があれば `picture` で包む。 */
function pictureMarkup(tag: string, image: ResolvedImage): string {
  let next = tag.replace(SRC_ATTRIBUTE, `src="${escapeAttribute(image.src)}"`);

  const attributes: string[] = [];
  if (image.width && image.height) {
    attributes.push(`width="${image.width}"`, `height="${image.height}"`);
  }
  if (image.srcset) {
    attributes.push(`srcset="${escapeAttribute(image.srcset)}"`, `sizes="${SIZES}"`);
  }
  next = insertAttributes(next, attributes);

  if (!image.sources?.length) return next;

  const sources = image.sources
    .map(
      (source) =>
        `<source type="${source.type}" srcset="${escapeAttribute(source.srcset)}" sizes="${SIZES}">`,
    )
    .join("");

  return `<picture>${sources}${next}</picture>`;
}

/** 既にある属性は触らず、閉じタグの直前に足す。 */
function insertAttributes(tag: string, attributes: string[]): string {
  if (attributes.length === 0) return tag;

  const closing = tag.endsWith("/>") ? "/>" : ">";
  const body = tag.slice(0, tag.length - closing.length).trimEnd();
  const missing = attributes.filter((attribute) => {
    const name = attribute.slice(0, attribute.indexOf("="));
    return !new RegExp(`\\s${name}=`, "i").test(body);
  });

  return missing.length === 0 ? tag : `${body} ${missing.join(" ")}${closing}`;
}

interface MaskedHtml {
  value: string;
  restore(value: string): string;
}

/**
 * `<script>` / `<style>` / `<template>` / `<textarea>` の中は `<img>` ではない。
 * 中身を退避してから置換し、最後に戻す。
 */
function maskProtected(html: string): MaskedHtml {
  const chunks: string[] = [];
  const prefix = `__MEDIA_PROTECTED_${Date.now().toString(36)}_`;
  const token = (index: number): string => `${prefix}${index}__`;

  const value = html.replace(PROTECTED, (match) => {
    const index = chunks.length;
    chunks.push(match);
    return token(index);
  });

  return {
    value,
    restore(rewritten: string): string {
      let restored = rewritten;
      for (let index = 0; index < chunks.length; index += 1) {
        restored = restored.replace(token(index), chunks[index]!);
      }
      return restored;
    },
  };
}

function imageSource(tag: string): string | undefined {
  const match = SRC_ATTRIBUTE.exec(tag);
  const value = match?.[1] ?? match?.[2];
  return value ? decodeEntities(value) : undefined;
}

/** URL に効く実体参照だけ戻す。`&amp;` はクエリで普通に現れる。 */
function decodeEntities(value: string): string {
  return value.replaceAll("&amp;", "&").replaceAll("&#38;", "&").replaceAll("&#x26;", "&");
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
