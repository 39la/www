/**
 * iframe に埋め込める URL の表。
 *
 * サービスを増やすときは `EMBED_PROVIDERS` に 1 つ足すだけでよい。
 * 判定・プレーヤー URL・高さ／縦横比・iframe の属性を、その 1 箇所に閉じ込める。
 * URL から直接プレーヤー URL を作れるものは `resolve`、oEmbed やページ解析が要るものは
 * `resolveAsync` を使う。Cosense の `asEmbedSrc` には依存しない。
 */

import { isSameOrigin, normalizeUrl, parseWebUrl } from "./url";
import { el, renderMarkupHtml, type MarkupElement } from "./markup";
import { fetchTextWithCurl, fetchUrl } from "./network";

export interface EmbedTarget {
  /** iframe の src。 */
  src: string;
  /** iframe の title。読み上げ用。 */
  title: string;
  /** 縦横比。`16 / 9` のように CSS にそのまま渡せる形。 */
  ratio?: string;
  /** 固定高さ（px）。Spotify や SoundCloud のように高さが決まっているもの。 */
  height?: string;
  /** iframe の allow。 */
  allow?: string;
  /** `allowfullscreen` を付けるか。 */
  allowFullscreen?: boolean;
}

export interface EmbedContext {
  /** サイトの URL。Twitch の `parent` などに使う。 */
  siteUrl: string;
  /** サイトのホスト名（ポートなし）。 */
  host: string;
}

export interface EmbedDefinition {
  /** 安定した識別子。CSS やデータ属性に出す。 */
  name: string;
  /** URL から直接プレーヤー情報を作れるなら実装する。 */
  resolve?(url: URL, context: EmbedContext): EmbedTarget | null;
  /** oEmbed やページ解析が必要なら実装する。 */
  resolveAsync?(url: URL, context: EmbedContext): Promise<EmbedTarget | null>;
}

export interface EmbedInfo extends EmbedTarget {
  provider: string;
  /** 元の URL（正規化済み）。 */
  href: string;
}

const YOUTUBE_ALLOW =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";

const FETCH_TIMEOUT = 8_000;
const FETCH_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "accept-language": "ja,en;q=0.8",
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
};

/** `LINK_CARDS=off` では oEmbed / ページ解析に出ない。直接 URL を作れる埋め込みは動く。 */
const OFFLINE = typeof process !== "undefined" && process.env.LINK_CARDS === "off";

const youtube: EmbedDefinition = {
  name: "youtube",
  resolve(url) {
    const host = url.hostname.replace(/^www\./, "");
    const segments = pathSegments(url);

    if (host === "youtu.be") {
      const id = segments[0];
      return id ? youtubeVideo(id, url) : null;
    }

    if (
      host !== "youtube.com" &&
      host !== "m.youtube.com" &&
      host !== "music.youtube.com" &&
      host !== "youtube-nocookie.com"
    ) {
      return null;
    }

    if (segments[0] === "watch") {
      const id = url.searchParams.get("v");
      return id ? youtubeVideo(id, url) : null;
    }

    if (segments[0] === "shorts" || segments[0] === "live" || segments[0] === "embed") {
      return segments[1] ? youtubeVideo(segments[1], url) : null;
    }

    if (segments[0] === "playlist") {
      const list = url.searchParams.get("list");
      if (!list) return null;

      return {
        src: `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`,
        title: "YouTube の再生リスト",
        ratio: "16 / 9",
        allow: YOUTUBE_ALLOW,
        allowFullscreen: true,
      };
    }

    return null;
  },
};

function youtubeVideo(id: string, url: URL): EmbedTarget {
  const query = new URLSearchParams();
  const start = secondsOf(url.searchParams.get("t") ?? url.searchParams.get("start"));
  if (start) query.set("start", String(start));

  const list = url.searchParams.get("list");
  if (list) query.set("list", list);

  const suffix = query.toString();
  return {
    src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}${suffix ? `?${suffix}` : ""}`,
    title: "YouTube の動画",
    ratio: "16 / 9",
    allow: YOUTUBE_ALLOW,
    allowFullscreen: true,
  };
}

/** `t=90` / `t=1m30s` を秒にする。読めなければ null。 */
function secondsOf(value: string | null): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return seconds > 0 ? seconds : null;
  }

  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!match) return null;

  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  return seconds > 0 ? seconds : null;
}

const SPOTIFY_KINDS = new Map([
  ["track", "トラック"],
  ["album", "アルバム"],
  ["artist", "アーティスト"],
  ["playlist", "プレイリスト"],
  ["episode", "エピソード"],
  ["show", "番組"],
]);

const SPOTIFY_HEIGHTS: Record<string, string> = {
  track: "152",
  episode: "232",
  album: "380",
  artist: "380",
  playlist: "380",
  show: "380",
};

const spotify: EmbedDefinition = {
  name: "spotify",
  resolve(url) {
    if (url.hostname !== "open.spotify.com") return null;

    let segments = pathSegments(url);
    if (segments[0]?.startsWith("intl-")) segments = segments.slice(1);
    if (segments[0] === "embed") segments = segments.slice(1);

    const [kind, id] = segments;
    if (!kind || !id) return null;

    const label = SPOTIFY_KINDS.get(kind);
    if (!label) return null;

    return {
      src: `https://open.spotify.com/embed/${kind}/${encodeURIComponent(id)}`,
      title: `Spotify の${label}`,
      height: SPOTIFY_HEIGHTS[kind] ?? "380",
      allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
      allowFullscreen: true,
    };
  },
};

const SOUNDCLOUD_RESERVED = new Set([
  "you",
  "discover",
  "stream",
  "search",
  "tags",
  "charts",
  "upload",
  "settings",
  "notifications",
  "messages",
  "people",
  "pages",
  "jobs",
  "terms-of-use",
  "privacy",
]);

const soundcloud: EmbedDefinition = {
  name: "soundcloud",
  resolve(url) {
    const host = url.hostname.replace(/^(www|m)\./, "");
    if (host !== "soundcloud.com") return null;

    const segments = pathSegments(url);
    if (segments.length < 2) return null;
    if (SOUNDCLOUD_RESERVED.has(segments[0] ?? "")) return null;

    const isSet = segments[1] === "sets";
    const src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.href)}&color=%23000000&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false`;

    return {
      src,
      title: isSet ? "SoundCloud のセット" : "SoundCloud のトラック",
      height: "166",
      allow: "autoplay",
    };
  },
};

const vimeo: EmbedDefinition = {
  name: "vimeo",
  resolve(url) {
    const host = url.hostname.replace(/^www\./, "");
    if (host !== "vimeo.com" && host !== "player.vimeo.com") return null;

    const id = pathSegments(url).find((segment) => /^\d+$/.test(segment));
    if (!id) return null;

    return {
      src: `https://player.vimeo.com/video/${id}`,
      title: "Vimeo の動画",
      ratio: "16 / 9",
      allow: "autoplay; fullscreen; picture-in-picture",
      allowFullscreen: true,
    };
  },
};

const nicovideo: EmbedDefinition = {
  name: "nicovideo",
  resolve(url) {
    const host = url.hostname.replace(/^www\./, "");
    if (host !== "nicovideo.jp" && host !== "nico.ms") return null;

    const segments = pathSegments(url);
    const id = host === "nico.ms" ? segments[0] : segments[0] === "watch" ? segments[1] : undefined;
    if (!id || !/^[a-z]{2}\d+$/.test(id)) return null;

    return {
      src: `https://embed.nicovideo.jp/watch/${id}`,
      title: "niconico の動画",
      ratio: "16 / 9",
      allow: "autoplay; fullscreen",
      allowFullscreen: true,
    };
  },
};

const xTwitter: EmbedDefinition = {
  name: "x",
  resolve(url) {
    const host = url.hostname.replace(/^www\./, "");
    if (host !== "x.com" && host !== "twitter.com" && host !== "mobile.twitter.com") {
      return null;
    }

    const segments = pathSegments(url);
    const statusIndex = segments.indexOf("status");
    const id = statusIndex >= 0 ? segments[statusIndex + 1] : undefined;
    if (!id || !/^\d+$/.test(id)) return null;

    return {
      src: `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true`,
      title: "X の投稿",
      height: "400",
      allow: "encrypted-media; fullscreen; picture-in-picture",
      allowFullscreen: true,
    };
  },
};

const internetArchive: EmbedDefinition = {
  name: "internet-archive",
  async resolveAsync(url) {
    const host = url.hostname.replace(/^www\./, "");
    if (host !== "archive.org") return null;

    const segments = pathSegments(url);
    const id = segments[0] === "details" || segments[0] === "embed" ? segments[1] : undefined;
    if (!id) return null;

    const metadata = await fetchJson<{ metadata?: { mediatype?: string } }>(
      new URL(`https://archive.org/metadata/${encodeURIComponent(id)}`),
    );
    // 映像だけプレーヤーが動く。audio / texts / collection は埋め込まずカードにする。
    if (metadata?.metadata?.mediatype !== "movies") return null;

    const query = new URLSearchParams();
    const start = url.searchParams.get("start");
    if (start) query.set("start", start);
    const suffix = query.toString();

    return {
      src: `https://archive.org/embed/${encodeURIComponent(id)}${suffix ? `?${suffix}` : ""}`,
      title: "Internet Archive の映像",
      height: "480",
      allow: "fullscreen",
      allowFullscreen: true,
    };
  },
};

const instagram: EmbedDefinition = {
  name: "instagram",
  resolve(url) {
    const src = instagramSrc(url);
    if (!src) return null;

    return {
      src,
      title: "Instagram の投稿",
      height: "600",
      allow: "encrypted-media; fullscreen; picture-in-picture",
      allowFullscreen: true,
    };
  },
  async resolveAsync(url) {
    const src = instagramSrc(url);
    if (!src) return null;

    const endpoint = new URL("https://www.instagram.com/api/v1/oembed/");
    endpoint.searchParams.set("url", url.href);
    const data = await fetchJson<{ thumbnail_width?: number; thumbnail_height?: number }>(endpoint);

    const thumbWidth = Number(data?.thumbnail_width);
    const thumbHeight = Number(data?.thumbnail_height);
    if (!(thumbWidth > 0 && thumbHeight > 0)) return null;

    // 埋め込みのヘッダー・キャプションぶんを足して、メディアの縦横比から高さを出す。
    const width = 658;
    const total = Math.round(width * (thumbHeight / thumbWidth) + 260);

    return {
      src,
      title: "Instagram の投稿",
      ratio: `${width} / ${total}`,
      allow: "encrypted-media; fullscreen; picture-in-picture",
      allowFullscreen: true,
    };
  },
};

function instagramSrc(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, "");
  if (host !== "instagram.com") return null;

  const [kind, code] = pathSegments(url);
  if (!kind || !code) return null;
  if (kind !== "p" && kind !== "reel" && kind !== "tv") return null;

  return `https://www.instagram.com/${kind}/${encodeURIComponent(code)}/embed/captioned/`;
}

const twitch: EmbedDefinition = {
  name: "twitch",
  resolve(url, context) {
    const host = url.hostname.replace(/^www\./, "");
    if (host !== "twitch.tv" && host !== "m.twitch.tv" && host !== "clips.twitch.tv") {
      return null;
    }

    const segments = pathSegments(url);

    if (host === "clips.twitch.tv") {
      const clip = segments[0];
      return clip ? twitchClip(clip, context) : null;
    }

    if (segments[0] === "videos" && segments[1]) {
      return {
        src: twitchPlayerUrl("video", segments[1], context),
        title: "Twitch の動画",
        ratio: "16 / 9",
        allow: "autoplay; fullscreen",
        allowFullscreen: true,
      };
    }

    const clipIndex = segments.indexOf("clip");
    const clip = clipIndex >= 0 ? segments[clipIndex + 1] : undefined;
    return clip ? twitchClip(clip, context) : null;
  },
};

function twitchClip(clip: string, context: EmbedContext): EmbedTarget {
  return {
    src: `https://clips.twitch.tv/embed?${twitchQuery("clip", clip, context)}`,
    title: "Twitch のクリップ",
    ratio: "16 / 9",
    allow: "autoplay; fullscreen",
    allowFullscreen: true,
  };
}

function twitchPlayerUrl(kind: "video", id: string, context: EmbedContext): string {
  return `https://player.twitch.tv/?${twitchQuery(kind, id, context)}`;
}

function twitchQuery(kind: string, id: string, context: EmbedContext): string {
  const query = new URLSearchParams();
  query.set(kind, id);
  for (const parent of twitchParents(context)) query.append("parent", parent);
  return query.toString();
}

function twitchParents(context: EmbedContext): string[] {
  const bare = context.host.replace(/^www\./, "");
  const parents = new Set<string>();
  if (bare) {
    parents.add(bare);
    parents.add(`www.${bare}`);
  }
  parents.add("localhost");
  parents.add("127.0.0.1");
  return [...parents];
}

const speakerDeck: EmbedDefinition = {
  name: "speakerdeck",
  async resolveAsync(url) {
    const host = url.hostname.replace(/^www\./, "");
    if (host !== "speakerdeck.com") return null;

    const segments = pathSegments(url);
    if (segments.length < 2) return null;
    if (segments[0] === "player" || segments[0] === "oembed.json") return null;

    const endpoint = new URL("https://speakerdeck.com/oembed.json");
    endpoint.searchParams.set("url", url.href);
    const data = await fetchJson<{ html?: string; title?: string }>(endpoint);
    const iframe = data?.html ? /<iframe\b[^>]*>/i.exec(data.html)?.[0] : undefined;
    if (!iframe) return null;

    const src = tagAttribute(iframe, "src");
    if (!src) return null;

    let source: URL;
    try {
      source = new URL(src, "https://speakerdeck.com");
    } catch {
      return null;
    }
    if (source.protocol !== "https:" || source.hostname !== "speakerdeck.com") return null;
    if (!source.pathname.startsWith("/player/")) return null;

    const width = Number(tagAttribute(iframe, "width"));
    const height = Number(tagAttribute(iframe, "height"));
    const ratio =
      Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
        ? `${width} / ${height}`
        : "4 / 3";

    return {
      src: source.href,
      title: data?.title?.trim() || "Speaker Deck のスライド",
      ratio,
      allow: "fullscreen; picture-in-picture",
      allowFullscreen: true,
    };
  },
};

const bandcamp: EmbedDefinition = {
  name: "bandcamp",
  async resolveAsync(url) {
    if (!url.hostname.endsWith(".bandcamp.com")) return null;

    const segments = pathSegments(url);
    const kind = segments[0];
    if (kind !== "album" && kind !== "track") return null;
    if (!segments[1]) return null;

    const html = await fetchBandcampHtml(url);
    const video = html ? bandcampVideoMeta(html) : null;
    if (!video) return null;

    let source: URL;
    try {
      source = new URL(decodeAmp(video.src), url);
    } catch {
      return null;
    }
    source.protocol = "https:";
    if (source.hostname !== "bandcamp.com") return null;
    if (!source.pathname.startsWith("/EmbeddedPlayer/")) return null;

    return {
      src: source.href,
      title: kind === "album" ? "Bandcamp のアルバム" : "Bandcamp のトラック",
      height: video.height || "120",
      allow: "autoplay",
      allowFullscreen: true,
    };
  },
};

/** 対応サービス。上から順に試す。 */
export const EMBED_PROVIDERS: readonly EmbedDefinition[] = [
  youtube,
  spotify,
  soundcloud,
  vimeo,
  nicovideo,
  xTwitter,
  internetArchive,
  instagram,
  twitch,
  speakerDeck,
  bandcamp,
];

const asyncCache = new Map<string, EmbedInfo>();
const asyncMisses = new Map<string, number>();
const asyncPending = new Map<string, Promise<EmbedInfo | null>>();

/** oEmbed の失敗を、この時間だけ再試行しない。dev で毎リクエスト叩かないため。 */
const ASYNC_MISS_TTL = 10 * 60 * 1000;

/** サイト外の URL が直接埋め込めるなら、iframe に必要な情報を返す。 */
export function matchEmbed(href: string, siteUrl: string): EmbedInfo | null {
  const parsed = parseWebUrl(href, siteUrl);
  if (!parsed || isSameOrigin(parsed, siteUrl)) return null;

  const url = normalizeUrl(parsed);
  const context = embedContext(siteUrl);
  for (const provider of EMBED_PROVIDERS) {
    const target = provider.resolve?.(url, context);
    if (target) {
      return { ...target, provider: provider.name, href: url.href };
    }
  }

  return null;
}

/**
 * oEmbed / ページ解析を含めて埋め込みを解決する。
 * Markdown はここを await し、Cosense は `prefetchEmbeds` の後に同期版を読む。
 */
export async function resolveEmbed(href: string, siteUrl: string): Promise<EmbedInfo | null> {
  if (OFFLINE) return matchEmbed(href, siteUrl);

  const parsed = parseWebUrl(href, siteUrl);
  if (!parsed || isSameOrigin(parsed, siteUrl)) return null;

  const url = normalizeUrl(parsed);
  const key = url.href;

  const cached = asyncCache.get(key);
  if (cached) return cached;

  const missAt = asyncMisses.get(key);
  if (missAt && Date.now() - missAt < ASYNC_MISS_TTL) {
    return matchEmbed(href, siteUrl);
  }

  const running = asyncPending.get(key);
  if (running) return running;

  const context = embedContext(siteUrl);
  const task = (async (): Promise<EmbedInfo | null> => {
    for (const provider of EMBED_PROVIDERS) {
      if (!provider.resolveAsync) continue;
      const target = await provider.resolveAsync(url, context);
      if (!target) continue;

      const info = { ...target, provider: provider.name, href: key };
      asyncCache.set(key, info);
      return info;
    }

    asyncMisses.set(key, Date.now());
    return matchEmbed(href, siteUrl);
  })()
    .catch(() => {
      asyncMisses.set(key, Date.now());
      return matchEmbed(href, siteUrl);
    })
    .finally(() => asyncPending.delete(key));

  asyncPending.set(key, task);
  return task;
}

/** すでに解決済みの埋め込み。Cosense の同期レンダリング用。 */
export function matchEmbedCached(href: string, siteUrl: string): EmbedInfo | null {
  const parsed = parseWebUrl(href, siteUrl);
  if (!parsed || isSameOrigin(parsed, siteUrl)) return null;

  const cached = asyncCache.get(normalizeUrl(parsed).href);
  if (cached) return cached;

  return matchEmbed(href, siteUrl);
}

/** ページ内の URL をまとめて解決する。Cosense は同期レンダリングの前にこれを await する。 */
export async function prefetchEmbeds(hrefs: readonly string[], siteUrl: string): Promise<void> {
  if (OFFLINE) return;

  const keys = new Set<string>();
  for (const href of hrefs) {
    const parsed = parseWebUrl(href, siteUrl);
    if (!parsed || isSameOrigin(parsed, siteUrl)) continue;

    keys.add(normalizeUrl(parsed).href);
  }

  await Promise.all([...keys].map((key) => resolveEmbed(key, siteUrl)));
}

/** 埋め込みのマークアップ。`figure > iframe` だけ。ラベルは付けない。 */
export function embedMarkup(info: EmbedInfo): MarkupElement {
  const style = info.ratio
    ? `--embed-ratio: ${info.ratio}`
    : `--embed-height: ${info.height ?? "166"}px`;

  return el("figure", { class: "embed", "data-provider": info.provider, style }, [
    el("iframe", {
      src: info.src,
      title: info.title,
      loading: "lazy",
      referrerpolicy: "strict-origin-when-cross-origin",
      allow: info.allow,
      allowfullscreen: info.allowFullscreen ?? false,
    }),
  ]);
}

/** 埋め込みの HTML。 */
export function renderEmbedHtml(info: EmbedInfo): string {
  return renderMarkupHtml(embedMarkup(info));
}

function embedContext(siteUrl: string): EmbedContext {
  let host = "";
  try {
    host = new URL(siteUrl).hostname;
  } catch {
    // host が取れなくても、Twitch 以外は困らない。
  }
  return { siteUrl, host };
}

function pathSegments(url: URL): string[] {
  return url.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

async function fetchText(url: URL): Promise<string | null> {
  try {
    const response = await fetchUrl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT),
      headers: FETCH_HEADERS,
    });
    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/html|json/i.test(contentType)) return null;

    return await response.text();
  } catch {
    return null;
  }
}

/** Bandcamp は通常の fetch だと Cloudflare のチャレンジ HTML が返ることがある。 */
async function fetchBandcampHtml(url: URL): Promise<string | null> {
  const html = await fetchText(url);
  if (html && html.length > 4096 && html.includes("og:video")) return html;

  return fetchTextWithCurl(url, { headers: FETCH_HEADERS, timeoutMs: FETCH_TIMEOUT });
}

async function fetchJson<T>(url: URL): Promise<T | null> {
  const text = await fetchText(url);
  if (!text) return null;

  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function tagAttribute(tag: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']+)["']`, "i").exec(tag)?.[1];
}

function bandcampVideoMeta(html: string): { src: string; height?: string } | null {
  let src: string | undefined;
  let height: string | undefined;

  for (const match of html.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const tag = match[0];
    const property = tagAttribute(tag, "property")?.toLowerCase();
    if (property === "og:video") src = tagAttribute(tag, "content") ?? src;
    if (property === "og:video:height") height = tagAttribute(tag, "content") ?? height;
  }

  return src ? { src, height } : null;
}

function decodeAmp(value: string): string {
  return value.replaceAll("&amp;", "&");
}
