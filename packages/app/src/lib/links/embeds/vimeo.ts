import type { EmbedDefinition } from "./types";
import { pathSegments } from "./shared";

export const vimeo: EmbedDefinition = {
  name: "vimeo",
  hosts: ["vimeo.com", "player.vimeo.com"],
  allow: "autoplay; fullscreen; picture-in-picture",
  resolve(url) {
    const id = pathSegments(url).find((segment) => /^\d+$/.test(segment));
    return id ? { src: `https://player.vimeo.com/video/${id}`, title: "Vimeo の動画" } : null;
  },
};
