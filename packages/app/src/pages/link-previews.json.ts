import type { APIRoute } from "astro";
import { getPublishedPages, pageViewModel } from "../lib/content/pages";
import { trimSlashes } from "../lib/routing/slug";
import { SITE_URL } from "../lib/site";

interface PreviewEntry {
  path: string;
  title: string;
  summary: string;
}

const normalizePath = (path: string): string => trimSlashes(path) || "/";

export const GET: APIRoute = async () => {
  const pages = await getPublishedPages();
  const entries = new Map<string, PreviewEntry>();

  for (const page of pages) {
    const view = pageViewModel(page);
    if (view.visibility.links !== "resolve") continue;

    const path = normalizePath(new URL(view.path, SITE_URL).pathname);
    entries.set(path, {
      path,
      title: view.title,
      summary: view.summary,
    });
  }

  return new Response(JSON.stringify([...entries.values()]), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
