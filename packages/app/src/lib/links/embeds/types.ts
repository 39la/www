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
