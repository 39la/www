import type { APIRoute } from "astro";
import { DEFAULT_LANGUAGE } from "../lib/language";
import {
  getIndexablePages,
  pageDates,
  pageLanguage,
  pagePath,
  pageSlug,
  sortPages,
} from "../lib/pages";
import { escapeXml } from "../lib/output/xml";
import { absoluteUrl } from "../lib/site";
import { getAlternateEntries, getTranslationSets } from "../lib/translations";

export const GET: APIRoute = async () => {
  const pages = sortPages(await getIndexablePages());
  const translationSets = await getTranslationSets();

  const urlEntries = await Promise.all(
    pages.map(async (entry) => {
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

      // 日付が取れないときは lastmod を出さない。ビルド時刻で埋めない。
      const dates = await pageDates(entry);
      const lastmod = dates.updated ? `<lastmod>${escapeXml(dates.updated)}</lastmod>` : "";

      return `  <url><loc>${escapeXml(absoluteUrl(pagePath(entry)))}</loc>${lastmod}${alternateLinks}${xDefaultLink}</url>`;
    }),
  );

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
