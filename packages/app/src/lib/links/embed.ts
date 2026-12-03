import { decodeHtmlEntities, parseMetaTags, tagAttribute } from "./html-meta";
import { el, type MarkupElement } from "./markup";
import { fetchHtml, fetchJson } from "./network";
import { isSameOrigin, normalizeUrl, parseWebUrl, resolveWebUrl } from "./url";

export interface EmbedTarget {
  src: string;
  title: string;
  ratio?: string;
  height?: string;
  allow?: string;
  allowFullscreen?: boolean;
}

export interface EmbedContext {
  host: string;
}

export interface EmbedDefinition {
  name: string;
  hosts?: readonly string[];
  hostSuffix?: string;
  allow?: string;
  allowFullscreen?: boolean;
  resolve?(url: URL, context: EmbedContext): EmbedTarget | null;
  resolveAsync?(url: URL, context: EmbedContext): Promise<EmbedTarget | null>;
}

export interface EmbedInfo extends EmbedTarget {
  provider: string;
}

const YOUTUBE_ALLOW =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";

const youtube: EmbedDefinition = {
  name: "youtube",
  hosts: ["youtu.be", "youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"],
  allow: YOUTUBE_ALLOW,
  resolve(url) {
    const host = hostOf(url);
    const segments = pathSegments(url);

    if (host === "youtu.be") {
      const id = segments[0];
      return id ? youtubeVideo(id, url) : null;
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
  };
}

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
  hosts: ["open.spotify.com"],
  allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
  resolve(url) {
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
  hosts: ["soundcloud.com", "m.soundcloud.com"],
  allow: "autoplay",
  allowFullscreen: false,
  resolve(url) {
    const segments = pathSegments(url);
    if (segments.length < 2) return null;
    if (SOUNDCLOUD_RESERVED.has(segments[0] ?? "")) return null;

    const isSet = segments[1] === "sets";
    const src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.href)}&color=%23000000&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false`;

    return {
      src,
      title: isSet ? "SoundCloud のセット" : "SoundCloud のトラック",
      height: "166",
    };
  },
};

const vimeo: EmbedDefinition = {
  name: "vimeo",
  hosts: ["vimeo.com", "player.vimeo.com"],
  allow: "autoplay; fullscreen; picture-in-picture",
  resolve(url) {
    const id = pathSegments(url).find((segment) => /^\d+$/.test(segment));
    if (!id) return null;

    return {
      src: `https://player.vimeo.com/video/${id}`,
      title: "Vimeo の動画",
    };
  },
};

const nicovideo: EmbedDefinition = {
  name: "nicovideo",
  hosts: ["nicovideo.jp", "nico.ms"],
  allow: "autoplay; fullscreen",
  resolve(url) {
    const host = hostOf(url);
    const segments = pathSegments(url);
    const id = host === "nico.ms" ? segments[0] : segments[0] === "watch" ? segments[1] : undefined;
    if (!id || !/^[a-z]{2}\d+$/.test(id)) return null;

    return {
      src: `https://embed.nicovideo.jp/watch/${id}`,
      title: "niconico の動画",
    };
  },
};

const xTwitter: EmbedDefinition = {
  name: "x",
  hosts: ["x.com", "twitter.com", "mobile.twitter.com"],
  allow: "encrypted-media; fullscreen; picture-in-picture",
  resolve(url) {
    const segments = pathSegments(url);
    const statusIndex = segments.indexOf("status");
    const id = statusIndex >= 0 ? segments[statusIndex + 1] : undefined;
    if (!id || !/^\d+$/.test(id)) return null;

    return {
      src: `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true`,
      title: "X の投稿",
      height: "400",
    };
  },
};

const internetArchive: EmbedDefinition = {
  name: "internet-archive",
  hosts: ["archive.org"],
  allow: "fullscreen",
  async resolveAsync(url) {
    const segments = pathSegments(url);
    const id = segments[0] === "details" || segments[0] === "embed" ? segments[1] : undefined;
    if (!id) return null;

    const metadata = await fetchJson<{ metadata?: { mediatype?: string } }>(
      new URL(`https://archive.org/metadata/${encodeURIComponent(id)}`),
    );
    if (metadata?.metadata?.mediatype !== "movies") return null;

    const query = new URLSearchParams();
    const start = url.searchParams.get("start");
    if (start) query.set("start", start);
    const suffix = query.toString();

    return {
      src: `https://archive.org/embed/${encodeURIComponent(id)}${suffix ? `?${suffix}` : ""}`,
      title: "Internet Archive の映像",
      height: "480",
    };
  },
};

const instagram: EmbedDefinition = {
  name: "instagram",
  hosts: ["instagram.com"],
  allow: "encrypted-media; fullscreen; picture-in-picture",
  resolve(url) {
    const src = instagramSrc(url);
    return src ? { src, title: "Instagram の投稿", height: "600" } : null;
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

    const width = 658;
    const total = Math.round(width * (thumbHeight / thumbWidth) + 260);

    return { src, title: "Instagram の投稿", ratio: `${width} / ${total}` };
  },
};

function instagramSrc(url: URL): string | null {
  const [kind, code] = pathSegments(url);
  if (!kind || !code) return null;
  if (kind !== "p" && kind !== "reel" && kind !== "tv") return null;

  return `https://www.instagram.com/${kind}/${encodeURIComponent(code)}/embed/captioned/`;
}

const twitch: EmbedDefinition = {
  name: "twitch",
  hosts: ["twitch.tv", "m.twitch.tv", "clips.twitch.tv"],
  allow: "autoplay; fullscreen",
  resolve(url, context) {
    const host = hostOf(url);
    const segments = pathSegments(url);

    if (host === "clips.twitch.tv") {
      const clip = segments[0];
      return clip ? twitchClip(clip, context) : null;
    }

    if (segments[0] === "videos" && segments[1]) {
      return {
        src: twitchPlayerUrl("video", segments[1], context),
        title: "Twitch の動画",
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
  hosts: ["speakerdeck.com"],
  allow: "fullscreen; picture-in-picture",
  async resolveAsync(url) {
    const segments = pathSegments(url);
    if (segments.length < 2) return null;
    if (segments[0] === "player" || segments[0] === "oembed.json") return null;

    const endpoint = new URL("https://speakerdeck.com/oembed.json");
    endpoint.searchParams.set("url", url.href);
    const data = await fetchJson<{ html?: string; title?: string }>(endpoint);
    const iframe = data?.html ? /<iframe\b[^>]*>/i.exec(data.html)?.[0] : undefined;
    if (!iframe) return null;

    const src = tagAttribute(iframe, "src");
    const source = src
      ? trustedEmbedSrc(src, "https://speakerdeck.com", {
          host: "speakerdeck.com",
          pathPrefix: "/player/",
          https: "require",
        })
      : null;
    if (!source) return null;

    const width = Number(tagAttribute(iframe, "width"));
    const height = Number(tagAttribute(iframe, "height"));
    const ratio =
      Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
        ? `${width} / ${height}`
        : "4 / 3";

    return { src: source, title: data?.title?.trim() || "Speaker Deck のスライド", ratio };
  },
};

const bandcamp: EmbedDefinition = {
  name: "bandcamp",
  hostSuffix: ".bandcamp.com",
  allow: "autoplay",
  async resolveAsync(url) {
    const segments = pathSegments(url);
    const kind = segments[0];
    if (kind !== "album" && kind !== "track") return null;
    if (!segments[1]) return null;

    const page = await fetchHtml(url, {
      retryWhen: (html) => !(html.length > 4096 && html.includes("og:video")),
      fallbackToCurl: true,
    });
    const video = page ? bandcampVideoMeta(page.html) : null;
    if (!video) return null;

    const source = trustedEmbedSrc(video.src, url, {
      host: "bandcamp.com",
      pathPrefix: "/EmbeddedPlayer/",
      https: "force",
    });
    if (!source) return null;

    return {
      src: source,
      title: kind === "album" ? "Bandcamp のアルバム" : "Bandcamp のトラック",
      height: video.height || "120",
    };
  },
};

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

export function matchEmbed(href: string, siteUrl: string): EmbedInfo | null {
  const found = findProviders(href, siteUrl);
  if (!found) return null;

  for (const provider of found.providers) {
    const target = provider.resolve?.(found.url, found.context);
    if (target) return providerInfo(provider, target);
  }

  return null;
}

export async function resolveEmbedAsync(href: string, siteUrl: string): Promise<EmbedInfo | null> {
  const found = findProviders(href, siteUrl);
  if (!found) return null;

  for (const provider of found.providers) {
    if (!provider.resolveAsync) continue;
    const target = await provider.resolveAsync(found.url, found.context);
    if (target) return providerInfo(provider, target);
  }

  return null;
}

export function embedMarkup(info: EmbedInfo): MarkupElement {
  const ratio = info.ratio ?? (info.height ? undefined : "16 / 9");
  const style = ratio ? `--embed-ratio: ${ratio}` : `--embed-height: ${info.height ?? "166"}px`;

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

interface ProviderCandidates {
  url: URL;
  context: EmbedContext;
  providers: readonly EmbedDefinition[];
}

function findProviders(href: string, siteUrl: string): ProviderCandidates | null {
  const parsed = parseWebUrl(href, siteUrl);
  if (!parsed || isSameOrigin(parsed, siteUrl)) return null;

  const url = normalizeUrl(parsed);
  const host = hostOf(url);

  return {
    url,
    context: embedContext(siteUrl),
    providers: EMBED_PROVIDERS.filter((provider) => matchesHost(host, provider)),
  };
}

function matchesHost(host: string, provider: EmbedDefinition): boolean {
  if (provider.hostSuffix) return host.endsWith(provider.hostSuffix);
  return provider.hosts?.includes(host) ?? false;
}

function embedContext(siteUrl: string): EmbedContext {
  return { host: resolveWebUrl(siteUrl, "http://localhost")?.hostname ?? "" };
}

function providerInfo(provider: EmbedDefinition, target: EmbedTarget): EmbedInfo {
  return {
    ...target,
    provider: provider.name,
    allow: target.allow ?? provider.allow,
    allowFullscreen: target.allowFullscreen ?? provider.allowFullscreen ?? true,
  };
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^www\./, "");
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

function trustedEmbedSrc(
  value: string,
  base: string | URL,
  rules: { host: string; pathPrefix: string; https: "require" | "force" },
): string | null {
  const url = resolveWebUrl(decodeHtmlEntities(value), base);
  if (!url) return null;
  if (rules.https === "require" && url.protocol !== "https:") return null;
  if (rules.https === "force") url.protocol = "https:";
  if (url.hostname !== rules.host) return null;
  if (!url.pathname.startsWith(rules.pathPrefix)) return null;
  return url.href;
}

function bandcampVideoMeta(html: string): { src: string; height?: string } | null {
  const meta = parseMetaTags(html);
  const src = meta.get("og:video");
  return src ? { src, height: meta.get("og:video:height") } : null;
}
