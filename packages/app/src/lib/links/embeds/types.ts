export const EMBED_PROVIDERS = [
  "youtube",
  "spotify",
  "soundcloud",
  "vimeo",
  "nicovideo",
  "x",
  "internet-archive",
  "instagram",
  "twitch",
  "speakerdeck",
  "bandcamp",
] as const;

export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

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

interface EmbedMatcher {
  hosts: readonly string[];
  hostSuffix?: never;
}

interface EmbedSuffixMatcher {
  hostSuffix: string;
  hosts?: never;
}

type Matcher = EmbedMatcher | EmbedSuffixMatcher;

interface SyncResolver {
  resolve(url: URL, context: EmbedContext): EmbedTarget | null;
  resolveAsync?: (url: URL, context: EmbedContext) => Promise<EmbedTarget | null>;
}

interface AsyncResolver {
  resolveAsync(url: URL, context: EmbedContext): Promise<EmbedTarget | null>;
  resolve?: (url: URL, context: EmbedContext) => EmbedTarget | null;
}

type Resolver = SyncResolver | AsyncResolver;

export type EmbedDefinition = {
  name: EmbedProvider;
  allow?: string;
  allowFullscreen?: boolean;
} & Matcher &
  Resolver;

export interface EmbedInfo extends EmbedTarget {
  provider: EmbedProvider;
  allowFullscreen: boolean;
}
