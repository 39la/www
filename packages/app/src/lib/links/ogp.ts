/**
 * 外部リンクカードの OGP 取得とキャッシュ。
 *
 * ビルド時にだけネットワークへ出る。取得できなくてもビルドは止めず、
 * URL から作ったタイトルだけのカードにフォールバックする。
 * 結果は `.cache/links/<version>/<hash>.json` に置き、同じ URL は一度しか取りに行かない。
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { matchEmbedCached } from "./embed";
import { fetchUrl } from "./network";
import { isSameOrigin, normalizedUrlOf } from "./url";

export interface CardMetadata {
  /** 正規化済みの URL。 */
  href: string;
  title: string;
  description: string;
  image: string | null;
  site: string;
  /** 0 は取得できなかったフォールバック。 */
  fetchedAt: number;
}

interface ParsedMetadata {
  title: string;
  description: string;
  image: string | null;
  site: string;
}

const CACHE_VERSION = "v1";
const CACHE_ROOT = path.join(process.cwd(), ".cache", "links", CACHE_VERSION);
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 512 * 1024;
const FETCH_TIMEOUT = 8_000;
const CONCURRENCY = 8;

/** `LINK_CARDS=off` でネットワークに出ず、URL だけのカードにする。 */
const DISABLED = process.env.LINK_CARDS === "off";

const memory = new Map<string, CardMetadata>();
const misses = new Map<string, { metadata: CardMetadata; at: number }>();
const pending = new Map<string, Promise<CardMetadata>>();

/** 取得に失敗した URL を、この時間だけ再試行しない。dev で毎リクエスト叩かないため。 */
const MISS_TTL = 10 * 60 * 1000;

let active = 0;
const queue: (() => void)[] = [];

/** サイト外 URL の OGP を返す。取得できなければ URL から作った値。 */
export async function getCardMetadata(href: string, siteUrl: string): Promise<CardMetadata> {
  const url = normalizedUrlOf(href, siteUrl);
  if (!url || isSameOrigin(url, siteUrl)) return fallbackMetadata(url?.href ?? href);

  const key = url.href;
  const cached = memory.get(key);
  if (cached) return cached;

  const miss = misses.get(key);
  if (miss && Date.now() - miss.at < MISS_TTL) return miss.metadata;

  const running = pending.get(key);
  if (running) return running;

  const task = (async (): Promise<CardMetadata> => {
    const disk = await readCache(key);
    if (disk && !isStale(disk)) {
      memory.set(key, disk);
      return disk;
    }

    if (DISABLED) {
      // オフラインでも、キャッシュがあればそれを使う。古くてもネットワークには出ない。
      if (disk) {
        memory.set(key, disk);
        return disk;
      }

      const fallback = fallbackMetadata(key);
      misses.set(key, { metadata: fallback, at: Date.now() });
      return fallback;
    }

    const fetched = await fetchMetadata(key);
    if (fetched) {
      await writeCache(key, fetched);
      memory.set(key, fetched);
      return fetched;
    }

    if (disk) {
      memory.set(key, disk);
      return disk;
    }

    const fallback = fallbackMetadata(key);
    misses.set(key, { metadata: fallback, at: Date.now() });
    return fallback;
  })()
    .catch(() => fallbackMetadata(key))
    .finally(() => pending.delete(key));

  pending.set(key, task);
  return task;
}

/** すでに取得済みのメタデータ。Cosense の同期レンダリング用。 */
export function getCachedCardMetadata(href: string, siteUrl: string): CardMetadata | undefined {
  const url = normalizedUrlOf(href, siteUrl);
  if (!url) return undefined;
  return memory.get(url.href) ?? misses.get(url.href)?.metadata;
}

/** ページ内の URL をまとめて取得する。埋め込み対象は OGP が不要なので飛ばす。 */
export async function prefetchCardMetadata(
  hrefs: readonly string[],
  siteUrl: string,
): Promise<void> {
  const keys = new Set<string>();
  for (const href of hrefs) {
    const url = normalizedUrlOf(href, siteUrl);
    if (!url || isSameOrigin(url, siteUrl)) continue;
    if (matchEmbedCached(url.href, siteUrl)) continue;
    keys.add(url.href);
  }

  await Promise.all([...keys].map((key) => getCardMetadata(key, siteUrl)));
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
  const title = rawTitle && !isChallengeTitle(rawTitle) ? rawTitle : url ? titleFromUrl(url) : host;
  const description = limit(
    clean(pick(meta, "og:description", "twitter:description", "description")),
    400,
  );
  const image = resolveImage(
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
  const site = clean(pick(meta, "og:site_name")) || host;

  return { title: limit(title, 200), description, image, site };
}

function fetchMetadata(key: string): Promise<CardMetadata | null> {
  return withLimit(async () => {
    try {
      const response = await fetchUrl(key, {
        redirect: "follow",
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
        headers: {
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "accept-language": "ja,en;q=0.8",
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        },
      });

      if (!response.ok) return null;

      const contentType = response.headers.get("content-type") ?? "";
      if (contentType && !/html/i.test(contentType)) return null;

      const html = await readBody(response);
      if (!html) return null;

      const parsed = parseCardMetadata(html, response.url || key);
      return { href: key, ...parsed, fetchedAt: Date.now() };
    } catch {
      return null;
    }
  });
}

function fallbackMetadata(key: string): CardMetadata {
  const url = safeUrl(key);
  return {
    href: key,
    title: url ? titleFromUrl(url) : key,
    description: "",
    image: null,
    site: url?.host ?? key,
    fetchedAt: 0,
  };
}

function titleFromUrl(url: URL): string {
  let pathname = url.pathname;
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // 壊れたパーセントエンコーディングはそのまま使う。
  }

  return pathname.replace(/^\/+|\/+$/g, "").replaceAll("/", " / ") || url.host;
}

function clean(value: string | undefined): string {
  if (!value) return "";
  return decodeHtmlEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function limit(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function pick(meta: Map<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = meta.get(key);
    if (value) return value;
  }
  return undefined;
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

async function withLimit<T>(task: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) {
    await new Promise<void>((resolve) => queue.push(resolve));
  }

  active += 1;
  try {
    return await task();
  } finally {
    active -= 1;
    queue.shift()?.();
  }
}

function cacheFile(key: string): string {
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 32);
  return path.join(CACHE_ROOT, `${hash}.json`);
}

async function readCache(key: string): Promise<CardMetadata | undefined> {
  try {
    const raw = await readFile(cacheFile(key), "utf8");
    const value = JSON.parse(raw) as CardMetadata;
    if (value.href !== key || typeof value.title !== "string") return undefined;
    return value;
  } catch {
    return undefined;
  }
}

async function writeCache(key: string, metadata: CardMetadata): Promise<void> {
  const file = cacheFile(key);
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;

  try {
    await mkdir(CACHE_ROOT, { recursive: true });
    await writeFile(temporary, JSON.stringify(metadata), "utf8");
    await rename(temporary, file);
  } catch {
    // キャッシュに書けなくてもビルドは続ける。
  }
}

function isStale(metadata: CardMetadata): boolean {
  return metadata.fetchedAt > 0 && Date.now() - metadata.fetchedAt > CACHE_TTL;
}
