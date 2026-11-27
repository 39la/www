import type { APIRoute } from "astro";
import { DEFAULT_LANGUAGE } from "../lib/language";
import { getIndexablePages, pageLanguage, pagePath, pageSlug, sortPages } from "../lib/pages";
import { absoluteUrl } from "../lib/site";
import { getAlternateEntries, getTranslationSets } from "../lib/translations";

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

export const GET: APIRoute = async () => {
  const pages = sortPages(await getIndexablePages());
  const translationSets = await getTranslationSets();

  const urlEntries = pages.map((entry) => {
    const set = translationSets.get(pageSlug(entry));
    const alternates = getAlternateEntries(set);

    const alternateLinks =
      alternates.length > 1
        ? alternates
            .map(
              (translation) =>
                `<xhtml:link rel="alternate" hreflang="${pageLanguage(translation)}" href="${escapeXml(
                  absoluteUrl(pagePath(translation)),
                )}"/>`,
            )
            .join("")
        : "";
    const xDefault =
      alternates.find((translation) => pageLanguage(translation) === DEFAULT_LANGUAGE) ?? entry;
    const xDefaultLink =
      alternates.length > 1
        ? `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(
            absoluteUrl(pagePath(xDefault)),
          )}"/>`
        : "";

    return `  <url><loc>${escapeXml(absoluteUrl(pagePath(entry)))}</loc>${alternateLinks}${xDefaultLink}</url>`;
  });

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    `  <url><loc>${escapeXml(absoluteUrl("/"))}</loc></url>`,
    ...urlEntries,
    "</urlset>",
    "",
  ].join("\n");

  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);
}
