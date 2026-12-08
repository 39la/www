import type { SiteMeta } from "../render/layout";

export interface JsonLdInput {
  title: string;
  description: string;
  url: string;
  kind: "website" | "article";
  section?: string;
  image?: string;
  sources?: readonly string[];
  created?: string;
  updated?: string;
}

export function buildJsonLd(input: JsonLdInput, site: SiteMeta): Record<string, unknown> {
  const websiteId = `${site.url}/#website`;
  const personId = `${site.url}/#person`;
  const person = {
    "@type": "Person",
    "@id": personId,
    name: site.author,
    url: `${site.url}/`,
  };
  const website = {
    "@type": "WebSite",
    "@id": websiteId,
    url: `${site.url}/`,
    name: site.name,
    description: site.description,
    inLanguage: "ja",
    publisher: { "@id": personId },
  };
  const webPage = {
    "@type": "WebPage",
    "@id": input.url,
    url: input.url,
    name: input.title,
    description: input.description,
    inLanguage: "ja",
    isPartOf: { "@id": websiteId },
    ...(input.created ? { datePublished: input.created } : {}),
    ...(input.updated ? { dateModified: input.updated } : {}),
  };
  const article =
    input.kind === "article"
      ? {
          "@type": "Article",
          "@id": `${input.url}#article`,
          url: input.url,
          headline: input.title,
          description: input.description,
          inLanguage: "ja",
          isPartOf: { "@id": websiteId },
          mainEntityOfPage: { "@type": "WebPage", "@id": input.url },
          author: { "@id": personId },
          publisher: { "@id": personId },
          ...(input.image ? { image: input.image } : {}),
          ...(input.section ? { articleSection: input.section } : {}),
          ...(input.sources?.length ? { citation: input.sources } : {}),
          ...(input.created ? { datePublished: input.created } : {}),
          ...(input.updated ? { dateModified: input.updated } : {}),
        }
      : undefined;

  return {
    "@context": "https://schema.org",
    "@graph": [website, person, webPage, ...(article ? [article] : [])],
  };
}

export function serializeJsonLd(value: Record<string, unknown>): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
