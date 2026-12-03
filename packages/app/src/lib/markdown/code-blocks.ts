interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
}

interface HastContext {
  setProperty(node: HastNode, key: string, value: unknown): void;
}

export function codeBlockA11yPlugin() {
  return {
    name: "@saqula/markdown/code-block-a11y",
    element: {
      filter: ["pre"],
      visit(rawNode: unknown, rawContext: unknown) {
        const node = rawNode as HastNode;
        const context = rawContext as HastContext;
        const className = node.properties?.class ?? node.properties?.className;
        const classes = Array.isArray(className)
          ? className
          : typeof className === "string"
            ? className.split(/\s+/)
            : [];
        if (!classes.includes("astro-code")) return;

        const language = node.properties?.dataLanguage;
        const label = typeof language === "string" && language ? `${language} のコード` : "コード";

        context.setProperty(node, "role", "region");
        context.setProperty(node, "ariaLabel", label);
      },
    },
  };
}
