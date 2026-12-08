import type { EmbedDefinition } from "./types";
import { pathSegments } from "./shared";

const SOUNDCLOUD_RESERVED = new Set(
  "you discover stream search tags charts upload settings notifications messages people pages jobs terms-of-use privacy".split(
    " ",
  ),
);

export const soundcloud: EmbedDefinition = {
  name: "soundcloud",
  hosts: ["soundcloud.com", "m.soundcloud.com"],
  allow: "autoplay",
  allowFullscreen: false,
  resolve(url) {
    const segments = pathSegments(url);
    if (segments.length < 2 || SOUNDCLOUD_RESERVED.has(segments[0] ?? "")) return null;

    return {
      src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.href)}&color=%23000000&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false`,
      title: segments[1] === "sets" ? "SoundCloud のセット" : "SoundCloud のトラック",
      height: "166",
    };
  },
};
