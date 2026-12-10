import type {
  HastNode,
  HastPluginDefinition,
  HastVisitorContext,
  MdastNode,
  MdastPluginDefinition,
  MdastTarget,
  MdastVisitorContext,
} from "satteri";

type HastElement = Extract<HastNode, { type: "element" }>;
type TextNode = Extract<MdastNode, { type: "text" }>;

export function codeBlockA11yPlugin(): HastPluginDefinition {
  return {
    name: "@saqula/markdown/code-block-a11y",
    element: {
      filter: ["pre"],
      visit(node: Readonly<HastElement>, context: HastVisitorContext) {
        const className = node.properties?.class ?? node.properties?.className;
        const classes = Array.isArray(className)
          ? className
          : typeof className === "string"
            ? className.split(/\s+/)
            : [];
        if (!classes.some((name) => name === "astro-code")) return;

        const language = node.properties?.dataLanguage;
        const label = typeof language === "string" && language ? `${language} のコード` : "コード";

        context.setProperty(node, "role", "region");
        context.setProperty(node, "ariaLabel", label);
      },
    },
  };
}

const SKIP = new Set([
  "code",
  "inlineCode",
  "heading",
  "html",
  "mdxjsEsm",
  "mdxFlowExpression",
  "mdxTextExpression",
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
]);

export function softBreakMdastPlugin(): MdastPluginDefinition {
  return {
    name: "soft-break",
    text(node: Readonly<TextNode>, context: MdastVisitorContext) {
      if (!node.value.includes("\n")) return;

      let parent: Readonly<MdastTarget> | undefined = context.parent(node);
      while (parent) {
        if (SKIP.has(parent.type)) return;
        parent = context.parent(parent);
      }

      const nodes: MdastNode[] = [];
      node.value.split("\n").forEach((part, index) => {
        if (index > 0) nodes.push({ type: "break" });
        if (part) nodes.push({ type: "text", value: part });
      });
      context.replaceNode(node, nodes);
    },
  };
}
