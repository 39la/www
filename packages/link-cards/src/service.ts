import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "./cache";
import { matchEmbed, resolveEmbedAsync, type EmbedInfo } from "./embeds";
import { fetchCardMetadata, type ParsedMetadata } from "./fetch";
import { createUrlBlocks } from "./render";
import type { ElementContent } from "hast";
import { isRecord } from "./json";
import { fallbackTitle, isSameOrigin, normalizedUrlOf } from "./url";

export type LinkContent = (EmbedInfo & { type: "embed" }) | (ParsedMetadata & { type: "card" });

export interface LinkResolution {
  href: string;
  key: string;
  content: LinkContent;
}

interface CacheRecord {
  key: string;
  content: LinkContent | null;
  fetchedAt: number;
}

interface FastPath {
  href: string;
  key: string;
  content?: LinkContent;
}

export interface LinkCardsOptions {
  cacheDir?: string;
  enabled?: boolean;
}

export interface LinkCards {
  resolve(href: string, siteUrl: string): Promise<LinkResolution>;
  resolveSync(href: string, siteUrl: string): LinkResolution;
  renderUrlBlockSync(hrefs: readonly string[], siteUrl: string): string | undefined;
  urlBlockHast(hrefs: readonly string[], siteUrl: string): Promise<ElementContent[] | undefined>;
}

export function createLinkCards(options: LinkCardsOptions = {}): LinkCards {
  const cacheRoot = options.cacheDir ?? path.join(process.cwd(), ".cache", "links");
  const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
  const NEGATIVE_TTL = 7 * 24 * 60 * 60 * 1000;
  const MISS_TTL = 10 * 60 * 1000;
  const CONCURRENCY = 24;
  const disabled =
    options.enabled === undefined ? process.env.LINK_CARDS === "off" : !options.enabled;

  const memory = new Map<string, LinkContent>();
  const misses = new Map<string, number>();
  const pending = new Map<string, Promise<LinkResolution>>();

  let active = 0;
  const queue: (() => void)[] = [];

  async function resolveLink(href: string, siteUrl: string): Promise<LinkResolution> {
    const fast = fastPath(href, siteUrl, false);
    if (fast.content) return { href: fast.href, key: fast.key, content: fast.content };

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

  function resolveLinkSync(href: string, siteUrl: string): LinkResolution {
    const fast = fastPath(href, siteUrl, true);
    return fast.content
      ? { href: fast.href, key: fast.key, content: fast.content }
      : fallbackResolution(href, fast.key);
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

  type EmbedContent = Extract<LinkContent, { type: "embed" }>;

  function directEmbed(href: string, siteUrl: string, key: string): EmbedContent | undefined {
    const info = matchEmbed(href, siteUrl);
    if (!info) return undefined;

    const content: EmbedContent = { type: "embed", ...info };
    memory.set(key, content);
    return content;
  }

  async function load(href: string, key: string, siteUrl: string): Promise<LinkResolution> {
    const disk = await readCache(key);

    if (disk && !isStale(disk.fetchedAt, disk.content !== null)) {
      if (disk.content) {
        memory.set(key, disk.content);
        return { href, key, content: disk.content };
      }

      misses.set(key, Date.now());
      return fallbackResolution(href, key);
    }

    if (!disabled) {
      const embed = await withLimit(() => resolveEmbedAsync(href, siteUrl));
      if (embed) {
        const content: LinkContent = { type: "embed", ...embed };
        memory.set(key, content);
        await writeCache(key, content);
        return { href, key, content };
      }
    }

    const direct = directEmbed(href, siteUrl, key);
    if (direct) return { href, key, content: direct };

    if (!disabled) {
      const card = await withLimit(() => fetchCardMetadata(key));
      if (card) {
        const content: LinkContent = { type: "card", ...card };
        memory.set(key, content);
        await writeCache(key, content);
        return { href, key, content };
      }
    }

    if (disk?.content) {
      memory.set(key, disk.content);
      return { href, key, content: disk.content };
    }

    misses.set(key, Date.now());
    if (!disabled) await writeCache(key, null);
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
    return path.join(cacheRoot, `${hash}.json`);
  }

  async function readCache(
    key: string,
  ): Promise<{ content: LinkContent | null; fetchedAt: number } | undefined> {
    try {
      const value: unknown = JSON.parse(await readFile(cacheFile(key), "utf8"));
      if (!isRecord(value)) return undefined;
      if (value.key !== key) return undefined;
      if (typeof value.fetchedAt !== "number" || !(value.fetchedAt > 0)) return undefined;
      if (value.content !== null && !isLinkContent(value.content)) return undefined;
      return { content: value.content ?? null, fetchedAt: value.fetchedAt };
    } catch {
      return undefined;
    }
  }

  function isLinkContent(value: unknown): value is LinkContent {
    if (!isRecord(value)) return false;

    if (value.type === "embed") {
      return (
        typeof value.src === "string" &&
        typeof value.title === "string" &&
        typeof value.provider === "string" &&
        isOptionalString(value.ratio) &&
        isOptionalString(value.height) &&
        isOptionalString(value.allow) &&
        (value.allowFullscreen === undefined || typeof value.allowFullscreen === "boolean")
      );
    }

    if (value.type === "card") {
      return (
        typeof value.title === "string" &&
        typeof value.description === "string" &&
        (value.image === null || typeof value.image === "string") &&
        typeof value.site === "string"
      );
    }

    return false;
  }

  function isOptionalString(value: unknown): boolean {
    return value === undefined || typeof value === "string";
  }

  async function writeCache(key: string, content: LinkContent | null): Promise<void> {
    const record: CacheRecord = { key, content, fetchedAt: Date.now() };

    try {
      await writeFileAtomic(cacheFile(key), JSON.stringify(record));
    } catch {
      // キャッシュに書けなくてもビルドは続ける。
    }
  }

  function isStale(fetchedAt: number, positive: boolean): boolean {
    return Date.now() - fetchedAt > (positive ? CACHE_TTL : NEGATIVE_TTL);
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

  const blocks = createUrlBlocks(resolveLink, resolveLinkSync);

  return {
    resolve: (href, siteUrl) => resolveLink(href, siteUrl),
    resolveSync: (href, siteUrl) => resolveLinkSync(href, siteUrl),
    renderUrlBlockSync: (hrefs, siteUrl) => blocks.renderUrlBlockSync(hrefs, siteUrl),
    urlBlockHast: (hrefs, siteUrl) => blocks.urlBlockHast(hrefs, siteUrl),
  };
}
