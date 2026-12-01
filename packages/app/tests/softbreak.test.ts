import { expect, test } from "bun:test";
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { softBreakMdastPlugin } from "../src/lib/markdown/softbreak";

const renderer = await createSatteriMarkdownProcessor({
  mdastPlugins: [softBreakMdastPlugin()],
});

async function render(source: string): Promise<string> {
  const result = await renderer.render(source, {});
  return result.code;
}

test("soft break を <br> にする", async () => {
  expect(await render("一行目\n二行目")).toBe("<p>一行目<br>\n二行目</p>\n");
});

test("hard break を二重にしない", async () => {
  expect(await render("一行目  \n二行目")).toBe("<p>一行目<br>\n二行目</p>\n");
  expect(await render("一行目\\\n二行目")).toBe("<p>一行目<br>\n二行目</p>\n");
});

test("強調の中の soft break も <br> にする", async () => {
  expect(await render("**一行目\n二行目**")).toBe("<p><strong>一行目<br>\n二行目</strong></p>\n");
});

test("inline code / code block は変えない", async () => {
  expect(await render("`一行目\n二行目`")).toContain("<code>一行目 二行目</code>");
  expect(await render("```\n一行目\n二行目\n```")).not.toContain("<br>");
});
