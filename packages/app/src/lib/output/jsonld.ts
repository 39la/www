import type { PageDates } from "../content/dates";
import {
  absoluteUrl,
  SITE_AUTHOR,
  SITE_DESCRIPTION,
  SITE_LANGUAGE,
  SITE_ME,
  SITE_NAME,
  SITE_URL,
} from "../site";

/** JSON-LD に出すページの種類。トップなどは `website`、記事は `article`。 */
export type JsonLdKind = "website" | "article";

export interface JsonLdInput {
  title: string;
  description: string;
  /** canonical の絶対 URL。無ければ JSON-LD を出さない（呼び出し側で判断）。 */
  url: string;
  kind: JsonLdKind;
  dates?: PageDates;
  /** 記事のセクション（`articleSection`）。 */
  section?: string;
  /** OGP 画像のパス。 */
  image?: string;
  /** 元記事の URL。 */
  sources?: string[];
}

const WEBSITE_ID = `${SITE_URL}/#website`;
const PERSON_ID = `${SITE_URL}/#person`;

/**
 * Schema.org の JSON-LD を組み立てる。
 *
 * `WebSite` と `Person` を 1 つの `@graph` で共有し、ページ側からは `@id` で
 * 参照する。日付はあるときだけ入れる（ビルド時刻で埋めない）。
 */
export function buildJsonLd(input: JsonLdInput): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      websiteNode(),
      personNode(),
      // Article の mainEntityOfPage が参照する WebPage を同じ graph に置く。
      ...(input.kind === "article" ? [webPageNode(input)] : []),
      pageNode(input),
    ],
  };
}

/** `<script>` に埋め込めるよう、生の `<` を退避して返す。 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function websiteNode(): Record<string, unknown> {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    url: `${SITE_URL}/`,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    inLanguage: SITE_LANGUAGE,
    publisher: { "@id": PERSON_ID },
  };
}

function personNode(): Record<string, unknown> {
  const node: Record<string, unknown> = {
    "@type": "Person",
    "@id": PERSON_ID,
    name: SITE_AUTHOR,
    url: `${SITE_URL}/`,
  };

  if (SITE_ME.length > 0) node.sameAs = SITE_ME;

  return node;
}

function pageNode(input: JsonLdInput): Record<string, unknown> {
  return input.kind === "article" ? articleNode(input) : webPageNode(input);
}

function articleNode(input: JsonLdInput): Record<string, unknown> {
  const node: Record<string, unknown> = {
    "@type": "Article",
    "@id": `${input.url}#article`,
    url: input.url,
    headline: input.title,
    description: input.description,
    inLanguage: SITE_LANGUAGE,
    isPartOf: { "@id": WEBSITE_ID },
    mainEntityOfPage: { "@type": "WebPage", "@id": input.url },
    author: { "@id": PERSON_ID },
    publisher: { "@id": PERSON_ID },
  };

  if (input.image) node.image = absoluteUrl(input.image);
  if (input.section) node.articleSection = input.section;
  if (input.sources?.length) node.citation = input.sources;
  if (input.dates?.created) node.datePublished = input.dates.created;
  if (input.dates?.updated) node.dateModified = input.dates.updated;

  return node;
}

function webPageNode(input: JsonLdInput): Record<string, unknown> {
  const node: Record<string, unknown> = {
    "@type": "WebPage",
    "@id": input.url,
    url: input.url,
    name: input.title,
    description: input.description,
    inLanguage: SITE_LANGUAGE,
    isPartOf: { "@id": WEBSITE_ID },
  };

  if (input.dates?.created) node.datePublished = input.dates.created;
  if (input.dates?.updated) node.dateModified = input.dates.updated;

  return node;
}
