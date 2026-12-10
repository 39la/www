export const CACHE = {
  immutable: "public, max-age=31536000, immutable",
  short: "public, max-age=3600",
  oembed: "public, max-age=86400",
} as const;

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
  "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  "X-Frame-Options": "DENY",
} as const;

export interface HeaderRule {
  pattern: string;
  headers: Readonly<Record<string, string>>;
}

export const STATIC_HEADER_RULES: readonly HeaderRule[] = [
  { pattern: "/*", headers: SECURITY_HEADERS },
  {
    pattern: "/media/*",
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": CACHE.immutable,
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  },
  {
    pattern: "/media/*.svg",
    headers: {
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  },
  {
    pattern: "/:slug/og.webp",
    headers: {
      "Cache-Control": CACHE.short,
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  },
  {
    pattern: "/og.webp",
    headers: {
      "Cache-Control": CACHE.short,
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  },
  {
    pattern: "/fonts/*",
    headers: {
      "Cache-Control": CACHE.immutable,
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  {
    pattern: "/_astro/*",
    headers: {
      "Cache-Control": CACHE.immutable,
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
  {
    pattern: "/link-previews.json",
    headers: { "Cache-Control": CACHE.short },
  },
  {
    pattern: "/oembed.json",
    headers: { "Cache-Control": CACHE.oembed },
  },
  {
    pattern: "/oembed/*",
    headers: { "Cache-Control": CACHE.oembed },
  },
  {
    pattern: "/feed.xml",
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/atom.xml",
    headers: {
      "Content-Type": "application/atom+xml; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/feed.json",
    headers: {
      "Content-Type": "application/feed+json; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/sitemap.xml",
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/llms.txt",
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/llms-full.txt",
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/robots.txt",
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/.well-known/security.txt",
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": CACHE.short,
    },
  },
  {
    pattern: "/raw/*",
    headers: { "Cache-Control": CACHE.short },
  },
  {
    pattern: "/*.md",
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  },
  {
    pattern: "/*.mdx",
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  },
  {
    pattern: "/*.csn",
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  },
];

export function renderHeadersFile(): string {
  const blocks = STATIC_HEADER_RULES.map(({ pattern, headers }) =>
    [pattern, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`)].join("\n"),
  );

  return `${blocks.join("\n\n")}\n`;
}
