import { expect, test } from "bun:test";
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { codeBlockA11yPlugin } from "../src/lib/markdown/code-blocks";

const renderer = await createSatteriMarkdownProcessor({
  hastPlugins: [codeBlockA11yPlugin()],
});

async function render(source: string): Promise<string> {
  const result = await renderer.render(source, {});
  return result.code;
}

test("Shiki のコードブロックを region にする", async () => {
  const html = await render("```rust\nfn main() {}\n```");

  expect(html).toContain('role="region"');
  expect(html).toContain('aria-label="rust のコード"');
  expect(html).toContain('tabindex="0"');
});

test("言語の指定が無いコードブロックは plaintext として名付ける", async () => {
  const html = await render("```\nplain\n```");

  expect(html).toContain('aria-label="plaintext のコード"');
});

test("Shiki 以外の pre は触らない", async () => {
  const html = await render("<pre><code>raw</code></pre>");

  expect(html).not.toContain('role="region"');
});
