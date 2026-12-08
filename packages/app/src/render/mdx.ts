import { compile, run } from "@mdx-js/mdx";
import { splitFrontmatter } from "@saqula/content/frontmatter";
import rehypeSlug from "rehype-slug";
import * as runtime from "hono/jsx";
import type { TocEntry } from "./layout";
import type { Page } from "@saqula/app-core/content/loader";

function jsx(type: unknown, props: Record<string, unknown> | null, key?: unknown) {
  const { children, ...rest } = props ?? {};
  if (key !== undefined) rest.key = key;

  if ((type === "style" || type === "script") && typeof children === "string") {
    return runtime.jsx(
      type as never,
      {
        ...rest,
        dangerouslySetInnerHTML: { __html: children },
      } as never,
    );
  }

  const nodes = Array.isArray(children) ? children : children === undefined ? [] : [children];
  return runtime.jsx(type as never, rest as never, ...(nodes as never[]));
}

const runtimeCompat = { ...runtime, jsx, jsxs: jsx };

interface DiaryEntry {
  slug: string;
  path: string;
}

function diaryData(pages: readonly Page[]) {
  const entries: DiaryEntry[] = pages
    .filter(
      (page) =>
        page.relativePath.startsWith("01_diary/") && /^\d{4}-\d{2}(-\d{2})?$/u.test(page.slug),
    )
    .map((page) => ({ slug: page.slug, path: page.path }))
    .sort((a, b) => (a.slug < b.slug ? 1 : -1));

  return {
    diaryInfos: entries,
    months: entries.filter((entry) => entry.slug.length === 7),
    latest: entries.filter((entry) => entry.slug.length === 10).slice(0, 3),
  };
}

function precomputeDiary(body: string, pages: readonly Page[]): string {
  const start = body.indexOf("import { getPublishedPages");
  const latest = body.indexOf("export const latest");
  if (start < 0 || latest < 0) return body;

  const end = body.indexOf(";", latest);
  if (end < 0) return body;

  const data = diaryData(pages);
  const replacement = [
    `export const diaryInfos = ${JSON.stringify(data.diaryInfos)};`,
    `export const months = ${JSON.stringify(data.months)};`,
    `export const latest = ${JSON.stringify(data.latest)};`,
  ].join("\n");

  return body.slice(0, start) + replacement + body.slice(end + 1);
}

function decode(value: string): string {
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function tocFromHtml(html: string): TocEntry[] {
  const headings = [...html.matchAll(/<h([23])\b[^>]*\bid="([^"]*)"[^>]*>(.*?)<\/h\1>/gs)].map(
    (match) => ({
      depth: Number(match[1]),
      slug: match[2] ?? "",
      text: decode(match[3] ?? "").trim(),
    }),
  );
  const roots: TocEntry[] = [];
  const stack: TocEntry[] = [];

  for (const heading of headings) {
    const entry: TocEntry = { ...heading, children: [] };
    while (stack.length > 0 && (stack.at(-1)?.depth ?? 0) >= entry.depth) stack.pop();
    if (stack.length > 0) stack.at(-1)?.children.push(entry);
    else roots.push(entry);
    stack.push(entry);
  }

  return roots;
}

export async function renderMdx(
  source: string,
  filePath: string,
  pages: readonly Page[],
): Promise<{ html: string; toc: TocEntry[] }> {
  const { body } = splitFrontmatter(source, filePath);
  const code = String(
    await compile(precomputeDiary(body, pages), {
      outputFormat: "function-body",
      jsxImportSource: "hono/jsx",
      rehypePlugins: [rehypeSlug],
    }),
  );

  const module = await run(code, runtimeCompat as never);
  const Content = module.default as (props: Record<string, unknown>) => unknown;
  const rendered = await Content({});
  const html = String(await (rendered as { toString(): string | Promise<string> }).toString());

  return { html, toc: tocFromHtml(html) };
}
