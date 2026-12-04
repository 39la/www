import type { EmbedDefinition, EmbedTarget } from "./types";
import { hostOf, pathSegments } from "./shared";

const YOUTUBE_ALLOW =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";

export const youtube: EmbedDefinition = {
  name: "youtube",
  hosts: ["youtu.be", "youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"],
  allow: YOUTUBE_ALLOW,
  resolve(url) {
    const host = hostOf(url);
    const segments = pathSegments(url);

    if (host === "youtu.be") return segments[0] ? youtubeVideo(segments[0], url) : null;
    if (segments[0] === "watch") {
      const id = url.searchParams.get("v");
      return id ? youtubeVideo(id, url) : null;
    }
    if (segments[0] === "shorts" || segments[0] === "live" || segments[0] === "embed") {
      return segments[1] ? youtubeVideo(segments[1], url) : null;
    }
    if (segments[0] !== "playlist") return null;

    const list = url.searchParams.get("list");
    return list
      ? {
          src: `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`,
          title: "YouTube の再生リスト",
        }
      : null;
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
