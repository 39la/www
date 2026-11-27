import type { APIRoute } from "astro";
import { groupPagesBySection, llmsFullEntry, llmsFullHeader } from "../lib/output/llms";
import { getLlmsPages, sortPages } from "../lib/pages";

export const GET: APIRoute = async () => {
  // llms: true のページだけを出す。
  const pages = sortPages(await getLlmsPages());
  const lines = [llmsFullHeader(), "このファイルは全ページのソースを含みます。", ""];

  for (const [section, entries] of groupPagesBySection(pages)) {
    lines.push(`## ${section} (${entries.length})`, "");

    for (const entry of entries) {
      lines.push(llmsFullEntry(entry), "", "---", "");
    }
  }

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
