import type { EmbedDefinition } from "./types";
import { pathSegments } from "./shared";

export const xTwitter: EmbedDefinition = {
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
