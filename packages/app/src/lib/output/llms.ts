import { pageInfo, pageViewModel, type PageEntry } from "../content/pages";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "../site";
import { isPublished } from "../site/visibility";

export function groupPagesBySection(pages: PageEntry[]): [string, PageEntry[]][] {
  const groups = new Map<string, PageEntry[]>();

  for (const page of pages) {
    const section = pageViewModel(page).section;
    const group = groups.get(section) ?? [];
    group.push(page);
    groups.set(section, group);
  }

  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "ja"));
}

export function llmsHeader(): string {
  return [`# ${SITE_NAME}`, "", `> ${SITE_DESCRIPTION}`, ""].join("\n");
}

export function llmsEntry(entry: PageEntry): string {
  const view = pageViewModel(entry);
  const title = escapeMarkdownText(view.title);
  const summary = plainText(view.summary);
  const suffix = summary ? `: ${summary}` : "";

  return `- [${title}](<${view.url}>)${suffix}`;
}

export function llmsFullEntry(entry: PageEntry): string {
  const view = pageViewModel(entry);
  const raw = isPublished(view.visibility) ? view.sourceUrl : undefined;

  return [
    `Title: ${view.title}`,
    `URL: ${view.url}`,
    ...(raw ? [`Raw: ${raw}`] : []),
    `Section: ${view.section}`,
    "",
    pageInfo(entry).visibleBody.trim(),
  ].join("\n");
}

export function llmsFullHeader(): string {
  return [
    llmsHeader(),
    `Site: ${SITE_URL}`,
    `Index: ${SITE_URL}/llms.txt`,
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n");
}

function plainText(value: string | undefined): string {
  return (value ?? "").replace(/\r?\n/g, " ").trim();
}

function escapeMarkdownText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/\*/g, "\\*")
    .replace(/_/g, "\\_")
    .replace(/\r?\n/g, " ");
}
