import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { matchEmbed, resolveEmbedAsync, type EmbedInfo } from "./embed";
import { fetchCardMetadata, type ParsedMetadata } from "./ogp";
import { fallbackTitle, isSameOrigin, normalizedUrlOf } from "./url";

export type EmbedContent = EmbedInfo & { type: "embed" };
export type CardContent = ParsedMetadata & { type: "card" };
export type LinkContent = EmbedContent | CardContent;

export interface LinkResolution {
  href: string;
  key: string;
  content: LinkContent;
}

interface CacheRecord {
  version: number;
  key: string;
  content: LinkContent;
  fetchedAt: number;
}

interface FastPath {
  href: string;
  key: string;
  content?: LinkContent;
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

export async function resolveLink(href: string, siteUrl: string): Promise<LinkResolution> {
  const fast = fastPath(href, siteUrl, false);
  if (fast.content) return asResolution(fast);

  const { key } = fast;
  const missedAt = misses.get(key);
  if (missedAt && Date.now() - missedAt < MISS_TTL) return fallbackResolution(href, key);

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

export function resolveLinkSync(href: string, siteUrl: string): LinkResolution {
  const fast = fastPath(href, siteUrl, true);
  return fast.content ? asResolution(fast) : fallbackResolution(href, fast.key);
}

export async function prefetchLinks(hrefs: readonly string[], siteUrl: string): Promise<void> {
  const targets = new Map<string, string>();
  for (const href of hrefs) {
    const key = cacheKey(href, siteUrl);
    if (key) targets.set(key, href);
  }

  await Promise.all([...targets.values()].map((href) => resolveLink(href, siteUrl)));
}

export function clearLinkCache(): void {
  memory.clear();
  misses.clear();
  pending.clear();
}

function fastPath(href: string, siteUrl: string, resolveDirect: boolean): FastPath {
  const key = cacheKey(href, siteUrl);
  if (!key) return { href, key: href };

  const cached = memory.get(key);
  if (cached) return { href, key, content: cached };
  if (!resolveDirect) return { href, key };

  const content = directEmbed(href, siteUrl, key);
  return content ? { href, key, content } : { href, key };
}

function directEmbed(href: string, siteUrl: string, key: string): EmbedContent | undefined {
  const info = matchEmbed(href, siteUrl);
  if (!info) return undefined;

  const content: EmbedContent = { type: "embed", ...info };
  memory.set(key, content);
  return content;
}

function asResolution(fast: FastPath): LinkResolution {
  return { href: fast.href, key: fast.key, content: fast.content! };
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
      const content: EmbedContent = { type: "embed", ...embed };
      memory.set(key, content);
      await writeCache(key, content);
      return { href, key, content };
    }
  }

  const direct = directEmbed(href, siteUrl, key);
  if (direct) return { href, key, content: direct };

  if (!DISABLED) {
    const card = await withLimit(() => fetchCardMetadata(key));
    if (card) {
      const content: CardContent = { type: "card", ...card };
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

function fallbackResolution(href: string, key: string): LinkResolution {
  const url = normalizedUrlOf(key, key);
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

async function writeCache(key: string, content: LinkContent): Promise<void> {
  const file = cacheFile(key);
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const record: CacheRecord = { version: CACHE_VERSION, key, content, fetchedAt: Date.now() };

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
