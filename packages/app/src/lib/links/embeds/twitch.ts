import type { EmbedContext, EmbedDefinition, EmbedTarget } from "./types";
import { hostOf, pathSegments } from "./shared";

export const twitch: EmbedDefinition = {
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
        src: `https://player.twitch.tv/?${twitchQuery("video", segments[1], context)}`,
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
