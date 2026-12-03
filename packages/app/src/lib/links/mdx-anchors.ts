import type { MdastPluginEntry } from "satteri";

interface JsxNode {
  name?: string;
  attributes?: { name?: string; value?: unknown }[];
  children?: unknown[];
}

interface JsxContext {
  replaceNode(node: JsxNode, newNode: unknown): void;
}

/**
 * MDX の静的 `<a href="...">` を通常の link ノードに戻す。
 *
 * JSX のままでは hast の `<a>` にならず、外部リンク属性も URL ブロックも
 * 適用されない。静的に href が決まるものだけを対象にし、`href={...}` は
 * そのまま残して監査に回す。
 */
export function staticJsxAnchorsPlugin(): MdastPluginEntry {
  const transform = (node: JsxNode, context: JsxContext): void => {
    if (node.name !== "a") return;

    const href = node.attributes?.find((attribute) => attribute.name === "href")?.value;
    if (typeof href !== "string") return;

    context.replaceNode(node, {
      type: "link",
      url: href,
      children: node.children ?? [],
    });
  };

  return {
    name: "@saqula/links/mdx-anchors",
    mdxJsxFlowElement: transform,
    mdxJsxTextElement: transform,
    yaml: () => undefined,
  } as unknown as MdastPluginEntry;
}
