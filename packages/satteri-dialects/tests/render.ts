import { markdownToHtml, mdxToJs } from "satteri";
import { satteriDialects, satteriDialectsHast, type SatteriDialectsOptions } from "../src";

export async function render(
  markdown: string,
  options: SatteriDialectsOptions = {},
): Promise<string> {
  const result = await markdownToHtml(markdown, {
    features: { directive: true, wikilinks: true },
    mdastPlugins: [satteriDialects(options)],
    hastPlugins: [satteriDialectsHast(options)],
  });

  return result.html;
}

/** MDX の出力。 */
export async function renderMdx(
  markdown: string,
  options: SatteriDialectsOptions = {},
): Promise<string> {
  const result = await mdxToJs(markdown, {
    features: { directive: true, wikilinks: true },
    mdastPlugins: [satteriDialects(options)],
    hastPlugins: [satteriDialectsHast(options)],
  });

  return result.code;
}
