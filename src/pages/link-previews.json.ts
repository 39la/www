import type { APIRoute } from "astro";
import {
  getRoutablePages,
  pageLanguage,
  pagePath,
  pageSection,
  pageSummary,
  pageTitle,
} from "../lib/pages";
import { SITE_URL } from "../lib/site";

interface PreviewEntry {
  path: string;
  title: string;
  summary: string;
  source: string;
  lang: string;
}

const normalizePath = (path: string): string => path.replace(/\/+$/, "") || "/";

export const GET: APIRoute = async () => {
  const pages = await getRoutablePages();
  const entries = new Map<string, PreviewEntry>();

  for (const page of pages) {
    const path = normalizePath(new URL(pagePath(page), SITE_URL).pathname);
    entries.set(path, {
      path,
      title: pageTitle(page),
      summary: pageSummary(page) ?? "",
      source: pageSection(page),
      lang: pageLanguage(page),
    });
  }

  return new Response(JSON.stringify([...entries.values()]), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
};
