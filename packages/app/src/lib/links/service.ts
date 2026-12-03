import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { matchEmbed, resolveEmbedAsync, type EmbedInfo } from "./embed";
import { fetchCardMetadata } from "./ogp";
import { fallbackTitle, isSameOrigin, normalizedUrlOf } from "./url";

export interface EmbedContent {
  type: "embed";
  provider: string;
  src: string;
  title: string;
  ratio?: string;
  height?: string;
  allow?: string;
  allowFullscreen?: boolean;
}

export interface CardContent {
  type: "card";
  title: string;
  description: string;
  image: string | null;
  site: string;
}

export type LinkContent = EmbedContent | CardContent;

export interface LinkResolution {
  /** 元の URL。カード/埋め込みの遷移先に使う。 */
  href: string;
  /** 正規化済み URL。キャッシュの同一性だけに使う。 */
  key: string;
  content: LinkContent;
}

interface CacheRecord {
  version: number;
  key: string;
  content: LinkContent;
  fetchedAt: number;
}

const CACHE_VERSION = 3;
const CACHE_ROOT = path.join(process.cwd(), ".cache", "links", `v${CACHE_VERSION}`);
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const MISS_TTL = 10 * 60 * 1000;
const CONCURRENCY = 8;
const DISABLED = process.env.LINK_CARDS === "off";

const memory = new Map<string, LinkContent>();
const misses = new Map<string, number>();
const pending = new Map<string, Promise<LinkResolution>>();

let active = 0;
const queue: (() => void)[] = [];

/** URL ブロックを1つ解決する。取得できなければ URL から作ったカード。 */
export async function resolveLink(href: string, siteUrl: string): Promise<LinkResolution> {
  const key = cacheKey(href, siteUrl);
  if (!key) return fallbackResolution(href, href);

  const cached = memory.get(key);
  if (cached) return { href, key, content: cached };

  const missedAt = misses.get(key);
  if (missedAt && Date.now() - missedAt < MISS_TTL) {
    return fallbackResolution(href, key);
  }

  const running = pending.get(key);
  if (running) {
    const resolved = await running;
    return { href, key, content: resolved.content };
  }

  const task = load(href, key, siteUrl)
    .catch(() => fallbackResolution(href, key))
    .finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

/** 同期版。Cosense は prefetchLinks の後にここを読む。 */
export function resolveLinkSync(href: string, siteUrl: string): LinkResolution {
  const key = cacheKey(href, siteUrl);
  if (!key) return fallbackResolution(href, href);

  const cached = memory.get(key);
  if (cached) return { href, key, content: cached };

  const direct = matchEmbed(href, siteUrl);
  if (direct) {
    const content = embedContent(direct);
    memory.set(key, content);
    return { href, key, content };
  }

  return fallbackResolution(href, key);
}

/** ページ内の URL をまとめて取得する。 */
export async function prefetchLinks(hrefs: readonly string[], siteUrl: string): Promise<void> {
  const targets = new Map<string, string>();
  for (const href of hrefs) {
    const key = cacheKey(href, siteUrl);
    if (key) targets.set(key, href);
  }

  await Promise.all([...targets.values()].map((href) => resolveLink(href, siteUrl)));
}

/** テスト用。ビルド中に呼ばない。 */
export function clearLinkCache(): void {
  memory.clear();
  misses.clear();
  pending.clear();
}

async function load(href: string, key: string, siteUrl: string): Promise<LinkResolution> {
  const disk = await readCache(key);

  if (disk && !isStale(disk.fetchedAt)) {
    memory.set(key, disk.content);
    return { href, key, content: disk.content };
  }

  if (!DISABLED) {
    const embed = await withLimit(() => resolveEmbedAsync(href, siteUrl));
    if (embed) {
      const content = embedContent(embed);
      memory.set(key, content);
      await writeCache(key, content);
      return { href, key, content };
    }
  }

  const direct = matchEmbed(href, siteUrl);
  if (direct) {
    const content = embedContent(direct);
    memory.set(key, content);
    return { href, key, content };
  }

  if (!DISABLED) {
    const card = await withLimit(() => fetchCardMetadata(key));
    if (card) {
      const content: CardContent = {
        type: "card",
        title: card.title,
        description: card.description,
        image: card.image,
        site: card.site,
      };
      memory.set(key, content);
      await writeCache(key, content);
      return { href, key, content };
    }
  }

  if (disk) {
    memory.set(key, disk.content);
    return { href, key, content: disk.content };
  }

  misses.set(key, Date.now());
  return fallbackResolution(href, key);
}

function cacheKey(href: string, siteUrl: string): string | undefined {
  const url = normalizedUrlOf(href, siteUrl);
  if (!url || isSameOrigin(url, siteUrl)) return undefined;
  return url.href;
}

function embedContent(info: EmbedInfo): EmbedContent {
  return {
    type: "embed",
    provider: info.provider,
    src: info.src,
    title: info.title,
    ...(info.ratio ? { ratio: info.ratio } : {}),
    ...(info.height ? { height: info.height } : {}),
    ...(info.allow ? { allow: info.allow } : {}),
    ...(info.allowFullscreen ? { allowFullscreen: true } : {}),
  };
}

function fallbackResolution(href: string, key: string): LinkResolution {
  let url: URL | undefined;
  try {
    url = new URL(key);
  } catch {
    url = undefined;
  }

  return {
    href,
    key,
    content: {
      type: "card",
      title: url ? fallbackTitle(url) : key,
      description: "",
      image: null,
      site: url?.host ?? key,
    },
  };
}

function cacheFile(key: string): string {
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 32);
  return path.join(CACHE_ROOT, `${hash}.json`);
}

async function readCache(
  key: string,
): Promise<{ content: LinkContent; fetchedAt: number } | undefined> {
  return readCurrentCache(key);
}

async function readCurrentCache(
  key: string,
): Promise<{ content: LinkContent; fetchedAt: number } | undefined> {
  try {
    const value = JSON.parse(await readFile(cacheFile(key), "utf8")) as CacheRecord;
    if (value.version !== CACHE_VERSION || value.key !== key) return undefined;
    if (!(value.fetchedAt > 0) || !isLinkContent(value.content)) return undefined;
    return { content: value.content, fetchedAt: value.fetchedAt };
  } catch {
    return undefined;
  }
}

function isLinkContent(value: unknown): value is LinkContent {
  if (!value || typeof value !== "object") return false;
  const content = value as Partial<LinkContent>;
  if (content.type === "embed") {
    return typeof content.src === "string" && typeof content.title === "string";
  }
  if (content.type === "card") {
    return typeof content.title === "string" && typeof content.site === "string";
  }
  return false;
}

async function writeCache(
  key: string,
  content: LinkContent,
  fetchedAt = Date.now(),
): Promise<void> {
  const file = cacheFile(key);
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const record: CacheRecord = { version: CACHE_VERSION, key, content, fetchedAt };

  try {
    await mkdir(CACHE_ROOT, { recursive: true });
    await writeFile(temporary, JSON.stringify(record), "utf8");
    await rename(temporary, file);
  } catch {
    // キャッシュに書けなくてもビルドは続ける。
  }
}

function isStale(fetchedAt: number): boolean {
  return Date.now() - fetchedAt > CACHE_TTL;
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
