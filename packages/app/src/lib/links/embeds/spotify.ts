import type { EmbedDefinition } from "./types";
import { pathSegments } from "./shared";

const SPOTIFY_KINDS: Record<string, { label: string; height: string }> = {
  track: { label: "トラック", height: "152" },
  episode: { label: "エピソード", height: "232" },
  album: { label: "アルバム", height: "380" },
  artist: { label: "アーティスト", height: "380" },
  playlist: { label: "プレイリスト", height: "380" },
  show: { label: "番組", height: "380" },
};

export const spotify: EmbedDefinition = {
  name: "spotify",
  hosts: ["open.spotify.com"],
  allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
  resolve(url) {
    let segments = pathSegments(url);
    if (segments[0]?.startsWith("intl-")) segments = segments.slice(1);
    if (segments[0] === "embed") segments = segments.slice(1);

    const [kind, id] = segments;
    const detail = kind ? SPOTIFY_KINDS[kind] : undefined;
    if (!kind || !id || !detail) return null;

    return {
      src: `https://open.spotify.com/embed/${kind}/${encodeURIComponent(id)}`,
      title: `Spotify の${detail.label}`,
      height: detail.height,
    };
  },
};
