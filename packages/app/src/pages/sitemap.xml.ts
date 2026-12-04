import type { APIRoute } from "astro";
import { pageDates } from "@saqula/content/dates";
import {
  getIndexablePages,
  pageDateSource,
  pageInfo,
  sortPagesByTitle,
} from "../lib/content/pages";
import { xml } from "../lib/http/response";
import { escapeXml } from "../lib/output/xml";
import { absoluteUrl } from "../lib/site";

export const GET: APIRoute = async () => {
  const pages = sortPagesByTitle(await getIndexablePages());

  const urlEntries = await Promise.all(
    pages.map(async (entry) => {
      // 日付が取れないときは lastmod を出さない。ビルド時刻で埋めない。
      const dates = await pageDates(pageDateSource(entry));
      const lastmod = dates.updated ? `<lastmod>${escapeXml(dates.updated)}</lastmod>` : "";

      return `  <url><loc>${escapeXml(absoluteUrl(pageInfo(entry).path))}</loc>${lastmod}</url>`;
    }),
  );

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${escapeXml(absoluteUrl("/"))}</loc></url>`,
    ...urlEntries,
    "</urlset>",
    "",
  ].join("\n");

  return xml(body);
};
