import type { PageMetadata } from "../site";
import {
  absoluteUrl,
  SITE_AUTHOR,
  SITE_DESCRIPTION,
  SITE_LANGUAGE,
  SITE_ME,
  SITE_NAME,
  SITE_URL,
} from "../site";

interface JsonLdPage {
  title: string;
  description: string;
  url: string;
  kind: "website" | "article";
  section?: string;
  image?: string;
  sources?: string[];
  created?: string;
  updated?: string;
}

const WEBSITE_ID = `${SITE_URL}/#website`;
const PERSON_ID = `${SITE_URL}/#person`;

export function buildJsonLd(metadata: PageMetadata): Record<string, unknown> | undefined {
  const openGraph = metadata.openGraph;
  if (!openGraph || !metadata.canonical || metadata.noindex) return undefined;

  return graph({
    title: openGraph.title,
    description: openGraph.description,
    url: metadata.canonical,
    kind: openGraph.type,
    image: openGraph.image,
    section: openGraph.section,
    sources: metadata.sources,
    created: openGraph.publishedTime,
    updated: openGraph.modifiedTime,
  });
}

/** `<script>` に埋め込めるよう、生の `<` を退避して返す。 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function graph(page: JsonLdPage): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      websiteNode(),
      personNode(),
      ...(page.kind === "article" ? [webPageNode(page)] : []),
      pageNode(page),
    ],
  };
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

function pageNode(page: JsonLdPage): Record<string, unknown> {
  return page.kind === "article" ? articleNode(page) : webPageNode(page);
}

function articleNode(page: JsonLdPage): Record<string, unknown> {
  const node: Record<string, unknown> = {
    "@type": "Article",
    "@id": `${page.url}#article`,
    url: page.url,
    headline: page.title,
    description: page.description,
    inLanguage: SITE_LANGUAGE,
    isPartOf: { "@id": WEBSITE_ID },
    mainEntityOfPage: { "@type": "WebPage", "@id": page.url },
    author: { "@id": PERSON_ID },
    publisher: { "@id": PERSON_ID },
  };

  if (page.image) node.image = absoluteUrl(page.image);
  if (page.section) node.articleSection = page.section;
  if (page.sources?.length) node.citation = page.sources;
  if (page.created) node.datePublished = page.created;
  if (page.updated) node.dateModified = page.updated;

  return node;
}

function webPageNode(page: JsonLdPage): Record<string, unknown> {
  const node: Record<string, unknown> = {
    "@type": "WebPage",
    "@id": page.url,
    url: page.url,
    name: page.title,
    description: page.description,
    inLanguage: SITE_LANGUAGE,
    isPartOf: { "@id": WEBSITE_ID },
  };

  if (page.created) node.datePublished = page.created;
  if (page.updated) node.dateModified = page.updated;

  return node;
}
