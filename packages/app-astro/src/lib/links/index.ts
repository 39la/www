import { resolveLink } from "@saqula/link-cards";

export {
  EXTERNAL_REL,
  EXTERNAL_TARGET,
  embedMarkup,
  fallbackTitle,
  isExternalUrl,
  isSameOrigin,
  linkAttributes,
  matchEmbed,
  normalizeUrl,
  normalizedUrlOf,
  parseWebUrl,
  renderUrlBlockSync,
  resolveEmbedAsync,
  resolveLink,
  resolveLinkSync,
  resolveWebUrl,
  sameUrl,
  urlBlockHast,
  type EmbedInfo,
  type LinkContent,
  type LinkResolution,
} from "@saqula/link-cards";

/**
 * 同期レンダラ（Cosense）の前に、カードのメタデータをメモリへ載せる。
 * 取得に失敗してもページは描けるので、エラーは握りつぶす。
 */
export async function prefetchLinks(urls: readonly string[], siteUrl: string): Promise<void> {
  await Promise.all(
    urls.map((url) =>
      resolveLink(url, siteUrl).catch(() => undefined),
    ),
  );
}
