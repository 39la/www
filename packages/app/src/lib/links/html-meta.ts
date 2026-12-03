const META_TAG = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const TITLE_TAG = /<title\b[^>]*>([\s\S]*?)<\/title>/i;
const ATTRIBUTE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  raquo: "»",
  laquo: "«",
  times: "×",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  yen: "¥",
};

export function parseMetaTags(html: string): Map<string, string> {
  const meta = new Map<string, string>();

  for (const match of html.matchAll(META_TAG)) {
    const attributes = parseAttributes(match[0]);
    const key = (attributes.property ?? attributes.name ?? "").toLowerCase();
    const content = attributes.content;
    if (key && content && !meta.has(key)) meta.set(key, content);
  }

  return meta;
}

export function titleTag(html: string): string | undefined {
  return TITLE_TAG.exec(html)?.[1];
}

export function tagAttribute(tag: string, name: string): string | undefined {
  return parseAttributes(tag)[name.toLowerCase()];
}

export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return safeCodePoint(code) ?? match;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return safeCodePoint(code) ?? match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

export function htmlText(value: string | undefined): string {
  if (!value) return "";
  return decodeHtmlEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isChallengeHtml(html: string): boolean {
  const title = titleTag(html);
  if (title && isChallengeTitle(htmlText(title))) return true;
  return /(?:cf-chl-|challenge-platform|__cf_chl|cf_chl_opt)/i.test(html);
}

export function isChallengeTitle(title: string): boolean {
  return /^(client challenge|just a moment|attention required|access denied|checking your browser)/i.test(
    title,
  );
}

function parseAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const body = tag
    .replace(/^<\s*\/?\s*[^\s/>]+/, "")
    .replace(/\/?>\s*$/, "")
    .trim();

  let match: RegExpExecArray | null;
  while ((match = ATTRIBUTE.exec(body))) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    attributes[name] = match[2] ?? match[3] ?? match[4] ?? "";
  }

  return attributes;
}

function safeCodePoint(code: number): string | null {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return null;
  if (code >= 0xd800 && code <= 0xdfff) return null;
  return String.fromCodePoint(code);
}
