import type { EmbedDefinition, EmbedTarget } from "./types";
import { hostOf, pathSegments } from "./shared";

export const nicovideo: EmbedDefinition = {
  name: "nicovideo",
  hosts: ["nicovideo.jp", "nico.ms"],
  allow: "autoplay; fullscreen",
  resolve(url) {
    const host = hostOf(url);
    const segments = pathSegments(url);
    const id = host === "nico.ms" ? segments[0] : segments[0] === "watch" ? segments[1] : undefined;
    if (!id || !/^[a-z]{2}\d+$/.test(id)) return null;

    return { src: `https://embed.nicovideo.jp/watch/${id}`, title: "niconico の動画" };
  },
};
