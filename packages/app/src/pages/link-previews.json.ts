import type { APIRoute } from "astro";
import { getContentPages, pageInfo } from "../lib/content/pages";
import { SITE_URL } from "../lib/site";

interface PreviewEntry {
  path: string;
  title: string;
  summary: string;
}

const normalizePath = (path: string): string => path.replace(/\/+$/, "") || "/";

export const GET: APIRoute = async () => {
  const pages = await getContentPages();
  const entries = new Map<string, PreviewEntry>();

  for (const page of pages) {
    const info = pageInfo(page);

    // 赤リンク（links: "missing"）やテキスト化するページは、リンクとして
    // 扱わないと決めている。プレビューだけ情報を出すのは筋が通らない。
    if (info.visibility.links !== "resolve") continue;

    const path = normalizePath(new URL(info.path, SITE_URL).pathname);
    entries.set(path, {
      path,
      title: info.title,
      summary: info.summary ?? "",
    });
  }

  return new Response(JSON.stringify([...entries.values()]), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
