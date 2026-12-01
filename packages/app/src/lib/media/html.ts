/**
 * 生成済み HTML の `<img>` を、安全に読み込める URL に置き換える。
 *
 * - CORP で拒否しているホストの画像は、サイト内の `/media/...` にローカル化する
 * - HTTP の画像は mixed content になるので、同じくローカル化する
 * - 取得できなかった画像は `<img>` ごと消す。削除された Scrapbox プロジェクトの
 *   ファイルは 404 の JSON を返し、それが CORP エラーとして見えるため。
 *
 * Astro のレンダラ（Markdown / Cosense / リンクカード）に手を入れず、
 * 出力された HTML だけを対象にする。dev は middleware、build は
 * `astro:build:done` から同じ関数を通す。
 */

import { hostBlocksImages } from "./policy";
import { ensureMedia } from "./store";
import { mapLimit } from "./limit";
import { isPublicImageUrl, remoteImageUrl } from "./url";

const IMG_TAG = /<img\b[^>]*>/gi;
const SRC_ATTRIBUTE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const PROTECTED = /<!--[\s\S]*?-->|<(script|style|template|textarea)\b[\s\S]*?<\/\1>/gi;

export interface ImageRewrite {
  html: string;
  /** 実際に HTML から参照された `/media/...`。ビルドで写す対象。 */
  used: Set<string>;
}

export type ImageResolver = (src: string) => Promise<string | null>;

/** `<img>` を解決する。既定はリモート画像のローカル化。 */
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
  const resolved = new Map<string, string | null>();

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
    if (result === undefined || result === src) return tag;
    if (result === null) return "";
    if (result.startsWith("/media/")) used.add(result);

    return tag.replace(SRC_ATTRIBUTE, `src="${escapeAttribute(result)}"`);
  });

  return { html: masked.restore(rewritten), used };
}

/** 1 枚の画像を、そのまま読める URL にする。読めない場合は null。 */
export async function localizeImage(src: string): Promise<string | null> {
  const url = remoteImageUrl(src);
  if (!url) return src;
  if (!isPublicImageUrl(url)) return null;

  // HTTP は HTTPS のページから読めない。ホストの判定を待たずにローカル化する。
  if (url.protocol === "http:") return ensureMedia(url.href);

  const blocked = await hostBlocksImages(url.host, url.href).catch(() => false);
  if (!blocked) return src;

  return ensureMedia(url.href);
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
