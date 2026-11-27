import { DEFAULT_LANGUAGE } from "../language";
import {
  pageLanguage,
  pageSection,
  pageSummary,
  pageTitle,
  pageVisibility,
  type PageEntry,
} from "../pages";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, pageSourceUrl, pageUrl } from "../site";
import { isRaw } from "../visibility";

export function groupPagesBySection(pages: PageEntry[]): [string, PageEntry[]][] {
  const groups = new Map<string, PageEntry[]>();

  for (const page of pages) {
    const section = pageSection(page);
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
  const title = escapeMarkdownText(pageTitle(entry));
  const summary = plainText(pageSummary(entry));
  const suffix = summary ? `: ${summary}` : "";
  const language = pageLanguage(entry);
  const marker = language === DEFAULT_LANGUAGE ? "" : `[${language}] `;

  return `- ${marker}[${title}](<${pageUrl(entry)}>)${suffix}`;
}

export function llmsFullEntry(entry: PageEntry): string {
  const raw = isRaw(pageVisibility(entry)) ? pageSourceUrl(entry) : undefined;

  return [
    `Title: ${pageTitle(entry)}`,
    `Language: ${pageLanguage(entry)}`,
    `URL: ${pageUrl(entry)}`,
    ...(raw ? [`Raw: ${raw}`] : []),
    `Section: ${pageSection(entry)}`,
    "",
    entry.body?.trim() ?? "",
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
