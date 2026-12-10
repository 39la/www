import type { HastNode, HastPluginDefinition, HastVisitorContext } from "satteri";

type HastElement = Extract<HastNode, { type: "element" }>;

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
