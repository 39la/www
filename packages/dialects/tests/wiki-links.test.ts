import { describe, expect, test } from "bun:test";
import { render, renderMdx } from "./render";
import type { SatteriDialectsOptions } from "../src";

type WikiOptions = NonNullable<Exclude<SatteriDialectsOptions["wikiLinks"], false>>;

const resolveLink: WikiOptions["resolve"] = (target) => {
  if (target === "Note") return { href: "/Note/", kind: "note" };
  if (target === "Other") return { href: "/Other%20Note/", kind: "note" };
  if (target === "img.png") return { href: "/img.png", kind: "attachment" };
  return undefined;
};

const options: SatteriDialectsOptions = { wikiLinks: { resolve: resolveLink } };

describe("[[wikilinks]]", () => {
  test("解決できたリンクはサイトのルートになる", async () => {
    const html = await render("[[Note]]", options);

    expect(html).toContain('<a href="/Note/">Note</a>');
  });

  test("alias は表示テキストとして残る", async () => {
    const html = await render("[[Note|別名]]", options);

    expect(html).toContain('<a href="/Note/">別名</a>');
  });

  test("見出し付きリンクもページに解決する", async () => {
    const html = await render("[[Note#見出し]]", options);

    expect(html).toContain('href="/Note/#%E8%A6%8B%E5%87%BA%E3%81%97"');
    expect(html).toContain(">Note</a>");
  });

  test("未解決リンクは検索への赤リンクになる", async () => {
    const html = await render("[[Missing]]", options);

    expect(html).toContain('href="/?q=Missing"');
    expect(html).toContain("is-missing");
    expect(html).toContain("Missing");
  });

  test("missing: text ならリンクにしない", async () => {
    const html = await render("[[Missing|別名]]", {
      wikiLinks: { resolve: resolveLink, missing: "text" },
    });

    expect(html).not.toContain("<a ");
    expect(html).toContain("別名");
  });

  test("typed ref は alias のテキストにする", async () => {
    const html = await render("[[chatgpt:abc|対話ログ]]", options);

    expect(html).not.toContain("<a ");
    expect(html).toContain("対話ログ");
  });

  test("alias の無い typed ref は scheme 名にする", async () => {
    const html = await render("[[chatgpt:abc]]", options);

    expect(html).not.toContain("<a ");
    expect(html).toContain("chatgpt");
    expect(html).not.toContain("abc");
  });

  test("通常の Markdown リンクは触らない", async () => {
    const html = await render("[Note](/Note/)", options);

    expect(html).toContain('<a href="/Note/">Note</a>');
  });

  test("コード内の [[...]] はリンクにしない", async () => {
    const html = await render("`[[Note]]`", options);

    expect(html).toContain("<code>[[Note]]</code>");
  });

  test("未解決の画像埋め込みは壊れた img にせずテキストにする", async () => {
    const html = await render("![[Pasted image.png]]", options);

    expect(html).not.toContain("<img");
    expect(html).toContain("Pasted image.png");
  });

  test("ノートの埋め込みはリンクに落とす", async () => {
    const html = await render("![[Note]]", options);

    expect(html).toContain('<a href="/Note/">Note</a>');
  });

  test("添付画像は img になり、サイズが付く", async () => {
    const html = await render("![[img.png|300]]", options);

    expect(html).toContain('<img src="/img.png"');
    expect(html).toContain('width="300"');
    expect(html).not.toContain('alt="300"');
  });

  test("添付画像は MDX でも解決する", async () => {
    const code = await renderMdx("![[img.png|300]]", options);

    expect(code).toContain('src: "/img.png"');
    expect(code).toContain('width: "300"');
  });
});
