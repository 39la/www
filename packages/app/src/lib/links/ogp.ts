/**
 * 外部リンクカードの OGP 取得。
 *
 * キャッシュは持たない。取得・保存は service.ts が一元管理する。
 * 取得できなくてもビルドは止めず、URL から作ったカードにフォールバックする。
 */

import { fetchTextWithCurl, fetchUrl } from "./network";
import { fallbackTitle } from "./url";

export interface ParsedMetadata {
  title: string;
  description: string;
  image: string | null;
  site: string;
}

const MAX_BODY_BYTES = 512 * 1024;
const FETCH_TIMEOUT = 8_000;
const FETCH_HEADERS = {
  accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
  "accept-language": "ja,en;q=0.8",
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
};

/** OGP を取得する。challenge / 非 HTML / 失敗は null。 */
export async function fetchCardMetadata(key: string): Promise<ParsedMetadata | null> {
  try {
    const response = await fetchUrl(key, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
      headers: FETCH_HEADERS,
    });

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/html/i.test(contentType)) return null;

    let html = await readBody(response);
    if (!html) return null;

    let finalUrl = response.url || key;
    if (isChallengeHtml(html)) {
      const retried = await fetchTextWithCurl(key, {
        headers: FETCH_HEADERS,
        timeoutMs: FETCH_TIMEOUT,
      });
      if (!retried || isChallengeHtml(retried)) return null;
      html = retried;
      finalUrl = key;
    }

    return parseCardMetadata(html, finalUrl);
  } catch {
    return null;
  }
}

/** HTML から OGP を抜く。テストできるように取得とは分けている。 */
export function parseCardMetadata(html: string, finalUrl: string): ParsedMetadata {
  const meta = new Map<string, string>();

  for (const match of html.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attributes = parseAttributes(match[0]);
    const key = (attributes.property ?? attributes.name ?? "").toLowerCase();
    const content = attributes.content;
    if (key && content && !meta.has(key)) meta.set(key, content);
  }

  const url = safeUrl(finalUrl);
  const host = url?.host ?? finalUrl;

  const rawTitle = clean(pick(meta, "og:title", "twitter:title") ?? titleTag(html));
  const candidateTitle = rawTitle && !isChallengeTitle(rawTitle) ? rawTitle : "";
  const title = /^https?:\/\//iu.test(candidateTitle)
    ? url
      ? fallbackTitle(url)
      : host
    : candidateTitle || (url ? fallbackTitle(url) : host);
  const description = limit(
    clean(pick(meta, "og:description", "twitter:description", "description")),
    400,
  );
  const resolvedImage = resolveImage(
    pick(
      meta,
      "og:image:secure_url",
      "og:image",
      "og:image:url",
      "twitter:image",
      "twitter:image:src",
    ),
    finalUrl,
  );
  const image = resolvedImage && resolvedImage !== finalUrl ? resolvedImage : null;
  const rawSite = clean(pick(meta, "og:site_name")) || host;
  const site = /^https?:\/\//iu.test(rawSite) ? host : rawSite;

  return { title: limit(title, 200), description, image, site };
}

function clean(value: string | undefined): string {
  if (!value) return "";
  return decodeHtmlEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });

function limit(value: string, length: number): string {
  const segments = [...graphemes.segment(value)].map((segment) => segment.segment);
  return segments.length > length ? `${segments.slice(0, length - 1).join("")}…` : value;
}

function pick(meta: Map<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = meta.get(key);
    if (value) return value;
  }
  return undefined;
}

function isChallengeHtml(html: string): boolean {
  const title = titleTag(html);
  if (title && isChallengeTitle(clean(title))) return true;
  return /(?:cf-chl-|challenge-platform|__cf_chl|cf_chl_opt)/i.test(html);
}

/** Cloudflare などのチャレンジページをタイトルにしない。 */
function isChallengeTitle(title: string): boolean {
  return /^(client challenge|just a moment|attention required|access denied|checking your browser)/i.test(
    title,
  );
}

function titleTag(html: string): string | undefined {
  return /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
}

function resolveImage(value: string | undefined, finalUrl: string): string | null {
  if (!value) return null;

  try {
    const url = new URL(decodeHtmlEntities(value), finalUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function safeUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function parseAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const body = tag
    .replace(/^<\s*\/?\s*[^\s/>]+/, "")
    .replace(/\/?>\s*$/, "")
    .trim();

  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body))) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    // 実体参照は clean / resolveImage で一度だけ解く。
    attributes[name] = match[2] ?? match[3] ?? match[4] ?? "";
  }

  return attributes;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  raquo: "»",
  laquo: "«",
  times: "×",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  yen: "¥",
};

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return safeCodePoint(code) ?? match;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return safeCodePoint(code) ?? match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function safeCodePoint(code: number): string | null {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return null;
  if (code >= 0xd800 && code <= 0xdfff) return null;
  return String.fromCodePoint(code);
}

async function readBody(response: Response): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    chunks.push(value);
    total += value.byteLength;
    if (total >= MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return decodeHtmlBytes(buffer, response.headers.get("content-type"));
}

function decodeHtmlBytes(buffer: Uint8Array, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(buffer.subarray(0, 4096));
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(contentType ?? "")?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];

  try {
    return new TextDecoder(charset ?? "utf-8").decode(buffer);
  } catch {
    return new TextDecoder().decode(buffer);
  }
}
