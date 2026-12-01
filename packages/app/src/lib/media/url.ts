/**
 * リモート画像の URL 判定。
 *
 * `src` は HTML 属性の値なので、実体参照を解いたあとに渡す。
 * プロトコル相対（`//host/...`）は、このサイトが HTTPS で配信される前提で
 * HTTPS として扱う。
 */

const REMOTE_PROTOCOLS = new Set(["http:", "https:"]);

export function remoteImageUrl(value: string): URL | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return undefined;

  const normalized = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;

  try {
    const url = new URL(normalized);
    return REMOTE_PROTOCOLS.has(url.protocol) ? url : undefined;
  } catch {
    return undefined;
  }
}

/** 画像をローカル化したあとのパス。 */
export function isLocalizedMediaPath(value: string): boolean {
  return value.startsWith("/media/");
}

/**
 * サーバ側で取得してよい URL か。
 *
 * コンテンツは自分が書いたものだが、ビルド時に任意の URL を fetch する以上、
 * クラウドのメタデータサービスやローカルネットワークへは到達させない。
 * 名前解決後の IP までは見ていないので、DNS rebinding まで防ぐものではない。
 */
export function isPublicImageUrl(url: URL): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.port && url.port !== "80" && url.port !== "443") return false;

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (!host.includes(".") && !host.startsWith("[")) return false;

  if (host.startsWith("[")) {
    // IPv6 リテラル。ループバック・ULA・リンクローカル・IPv4 埋め込みを避ける。
    if (host === "[::1]" || host === "[::]") return false;
    if (host.startsWith("[fc") || host.startsWith("[fd")) return false;
    if (
      host.startsWith("[fe8") ||
      host.startsWith("[fe9") ||
      host.startsWith("[fea") ||
      host.startsWith("[feb")
    )
      return false;
    if (host.startsWith("[::ffff:")) return false;
    return true;
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const [a, b, c] = host.split(".").map(Number) as [number, number, number];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 198 && b === 51 && c === 100) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    if (a >= 224) return false;
  }

  return true;
}
