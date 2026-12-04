import type { APIRoute } from "astro";
import { text } from "../lib/http/response";
import { groupPagesBySection, llmsFullEntry, llmsFullHeader } from "../lib/output/llms";
import { getPublishedPages, sortPagesByTitle } from "../lib/content/pages";

export const GET: APIRoute = async () => {
  // llms: true のページだけを出す。
  const pages = sortPagesByTitle(await getPublishedPages());
  const lines = [llmsFullHeader(), "このファイルは全ページのソースを含みます。", ""];

  for (const [section, entries] of groupPagesBySection(pages)) {
    lines.push(`## ${section} (${entries.length})`, "");

    for (const entry of entries) {
      lines.push(llmsFullEntry(entry), "", "---", "");
    }
  }

  return text(lines.join("\n"));
};
