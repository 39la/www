import { markdownToHtml, mdxToJs } from "satteri";
import { satteriDialects, type SatteriDialectsOptions } from "../src";

export async function render(
  markdown: string,
  options: SatteriDialectsOptions = {},
): Promise<string> {
  const result = await markdownToHtml(markdown, {
    features: { directive: true, wikilinks: true },
    mdastPlugins: [satteriDialects(options)],
  });

  return result.html;
}

/** MDX の出力。要素を作らずに済む変換だけが動く。 */
export async function renderMdx(
  markdown: string,
  options: SatteriDialectsOptions = {},
): Promise<string> {
  const result = await mdxToJs(markdown, {
    features: { directive: true, wikilinks: true },
    mdastPlugins: [satteriDialects(options)],
  });

  return result.code;
}
