import { readFile } from "node:fs/promises";
import type { APIRoute, GetStaticPaths } from "astro";
import { getRawPages, pageExtension, pageLanguage, type PageEntry } from "../../lib/pages";
import { pageRawName, pageUrl } from "../../lib/site";

export const getStaticPaths = (async () => {
  // raw: true のページだけを生成する。
  const pages = await getRawPages();

  return pages.map((entry) => ({
    params: { slug: pageRawName(entry) },
    props: { entry },
  }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ entry: PageEntry }> = async ({ props }) => {
  const { entry } = props;
  const extension = pageExtension(entry);
  const contentType =
    extension === "csn" ? "text/plain; charset=utf-8" : "text/markdown; charset=utf-8";
  const body = entry.filePath ? await readFile(entry.filePath, "utf8") : (entry.body ?? "");

  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Language": pageLanguage(entry),
      Link: `<${pageUrl(entry)}>; rel="canonical"`,
    },
  });
};
