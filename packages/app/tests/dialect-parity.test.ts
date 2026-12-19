import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { markdownToHtml } from "satteri";
import type { Page, PageCatalog } from "@saqula/app-core";
import { createLinkCards } from "@saqula/link-cards";
import { satteriDialects, satteriDialectsHast } from "@saqula/dialects";
import { renderOx } from "../src/render/ox";

const root = fileURLToPath(new URL("../", import.meta.url));
const links = createLinkCards({ enabled: false });
const catalog = {
  resolve(target: string) {
    if (target === "Existing") {
      return { kind: "page", target, page: { path: "/existing/" } };
    }
    return { kind: "missing", target };
  },
} as unknown as PageCatalog<Page>;

const resolveWiki = (target: string) => {
  if (target === "Existing") return { href: "/existing/", kind: "note" as const };
  if (target === "img.png") return { href: "/img.png", kind: "attachment" as const };
  return undefined;
};

function compact(html: string): string {
  return html
    .replace(/>\s+</g, "><")
    .replace(/<p class="[^"]*">\s+/g, (match) => match.replace(/\s+$/, ""))
    .replace(/>([^<]*?)\s+</g, (match, text: string) => `>${text.trim()}<`)
    .trim();
}

async function renderBoth(source: string) {
  const satteri = await markdownToHtml(source, {
    features: { directive: true, wikilinks: true },
    mdastPlugins: [satteriDialects({ wikiLinks: { resolve: resolveWiki } })],
    hastPlugins: [satteriDialectsHast()],
  });
  const ox = await renderOx(
    root,
    source,
    `${root}content/parity.md`,
    catalog,
    "https://example.com",
    links,
  );
  return { satteri: compact(satteri.html), ox: compact(ox.html) };
}

describe("Sätteri と ox-content の方言出力", () => {
  test("コンテナ・callout・wikilink・画像キャプションが同じ契約になる", async () => {
    const source = `:::message alert
警告 **強調**
:::

:::details タイトル
中身
:::

:::note warn
注意
:::

:::foo
未知
:::

> [!NOTE]
> コールアウト

> [!note] 題
> 本文

[[Existing|別名]] と [[Missing]]

![alt](https://example.com/a.png)
_キャプション_
`;
    const { satteri, ox } = await renderBoth(source);

    expect(ox).toBe(satteri);
  });

  test("インライン脚注は強調を保ち、参照と定義になる", async () => {
    const source = "本文^[インラインの*脚注*]です。\n";
    const { satteri, ox } = await renderBoth(source);

    for (const html of [satteri, ox]) {
      expect(html).not.toContain("^[");
      expect(html).toContain("インラインの<em>脚注</em>");
      expect(html).toContain("footnote");
    }
  });

  test("未対応のコンテナは両エンジンで本文を落とさない", async () => {
    const source = ":::foo\n**中身**\n:::\n";
    const { satteri, ox } = await renderBoth(source);

    expect(ox).toBe(satteri);
    expect(ox).toContain('<div class="directive directive-unknown directive-foo">');
  });
});
