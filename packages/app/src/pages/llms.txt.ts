import type { APIRoute } from "astro";
import { groupPagesBySection, llmsEntry, llmsHeader } from "../lib/output/llms";
import { getPublishedPages, sortPagesByTitle } from "../lib/content/pages";
import { absoluteUrl, SITE_URL } from "../lib/site";

export const GET: APIRoute = async () => {
  // llms: true のページだけを出す。
  const pages = sortPagesByTitle(await getPublishedPages());
  const lines = [llmsHeader(), "このファイルは LLM 向けのページ索引です。", ""];

  for (const [section, entries] of groupPagesBySection(pages)) {
    lines.push(`## ${section} (${entries.length})`, "");
    lines.push(...entries.map(llmsEntry), "");
  }

  lines.push(
    "## Full text",
    "",
    `- [llms-full.txt](<${absoluteUrl("/llms-full.txt")}>)`,
    "",
    "## Raw content",
    "",
    `- 各ページのソースは \`${SITE_URL}/raw/<slug>.<ext>\` で取得できます（raw: true のページのみ）。`,
    "",
    "## Sitemap",
    "",
    `- [sitemap.xml](<${absoluteUrl("/sitemap.xml")}>)`,
    "",
  );

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
