import { el, type MarkupElement } from "../render";
import { isSameOrigin, normalizeUrl, parseWebUrl, resolveWebUrl } from "../url";
import { bandcamp } from "./bandcamp";
import { instagram } from "./instagram";
import { internetArchive } from "./internet-archive";
import { nicovideo } from "./nicovideo";
import { soundcloud } from "./soundcloud";
import { speakerDeck } from "./speaker-deck";
import { spotify } from "./spotify";
import { twitch } from "./twitch";
import { vimeo } from "./vimeo";
import { xTwitter } from "./x";
import { youtube } from "./youtube";
import { hostOf, providerInfo } from "./shared";
import type { EmbedContext, EmbedDefinition, EmbedInfo, EmbedProvider } from "./types";

const EMBED_DEFINITIONS: readonly EmbedDefinition[] = [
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

export function registeredEmbedProviders(): readonly EmbedProvider[] {
  return EMBED_DEFINITIONS.map((definition) => definition.name);
}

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
    const target = await provider.resolveAsync?.(found.url, found.context);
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
      allowfullscreen: info.allowFullscreen,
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
  const providers = EMBED_DEFINITIONS.filter((provider) => {
    if ("hostSuffix" in provider && provider.hostSuffix) {
      return host.endsWith(provider.hostSuffix);
    }
    const hosts = "hosts" in provider ? provider.hosts : undefined;
    return hosts?.includes(host) ?? false;
  });

  return {
    url,
    context: { host: resolveWebUrl(siteUrl, "http://localhost")?.hostname ?? "" },
    providers,
  };
}

export type { EmbedInfo } from "./types";
