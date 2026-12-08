import { codeToHast } from "shiki";

type Node = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
  value?: string;
};

const THEME = {
  name: "css-variables",
  type: "dark" as const,
  colors: {
    "editor.background": "var(--astro-code-background)",
    "editor.foreground": "var(--astro-code-foreground)",
  },
  tokenColors: [
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: "var(--astro-code-token-comment)" },
    },
    {
      scope: ["string", "string.quoted", "punctuation.definition.string"],
      settings: { foreground: "var(--astro-code-token-string)" },
    },
    {
      scope: ["constant.numeric", "constant.language"],
      settings: { foreground: "var(--astro-code-token-number)" },
    },
    {
      scope: ["constant", "support.constant"],
      settings: { foreground: "var(--astro-code-token-constant)" },
    },
    {
      scope: ["keyword", "storage.type", "storage.modifier"],
      settings: { foreground: "var(--astro-code-token-keyword)" },
    },
    {
      scope: ["entity.name.function", "support.function", "meta.function-call"],
      settings: { foreground: "var(--astro-code-token-function)" },
    },
    {
      scope: ["entity.name.type", "entity.name.class", "support.type", "support.class"],
      settings: { foreground: "var(--astro-code-token-type)" },
    },
    {
      scope: ["variable", "variable.other"],
      settings: { foreground: "var(--astro-code-token-variable)" },
    },
    {
      scope: ["variable.parameter"],
      settings: { foreground: "var(--astro-code-token-params)" },
    },
    {
      scope: ["variable.other.property", "meta.object-literal.key"],
      settings: { foreground: "var(--astro-code-token-property)" },
    },
    {
      scope: ["entity.name.tag", "entity.name.section"],
      settings: { foreground: "var(--astro-code-token-tag)" },
    },
    {
      scope: ["entity.other.attribute-name"],
      settings: { foreground: "var(--astro-code-token-attribute)" },
    },
    {
      scope: ["keyword.operator"],
      settings: { foreground: "var(--astro-code-token-operator)" },
    },
    {
      scope: ["punctuation"],
      settings: { foreground: "var(--astro-code-token-punctuation)" },
    },
    {
      scope: ["string.regexp"],
      settings: { foreground: "var(--astro-code-token-regexp)" },
    },
    {
      scope: ["markup.inserted"],
      settings: { foreground: "var(--astro-code-token-addition)" },
    },
    {
      scope: ["markup.deleted"],
      settings: { foreground: "var(--astro-code-token-deletion)" },
    },
    {
      scope: ["markup.bold"],
      settings: { foreground: "var(--astro-code-token-strong)" },
    },
    {
      scope: ["markup.italic"],
      settings: { foreground: "var(--astro-code-token-emphasis)" },
    },
    {
      scope: ["meta"],
      settings: { foreground: "var(--astro-code-token-meta)" },
    },
  ],
};

function textOf(node: Node): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

export function rehypeShiki() {
  return () =>
    async (tree: Node): Promise<void> => {
      const parents = new WeakMap<Node, { node: Node; index: number }>();
      const index = (node: Node): void => {
        for (const [childIndex, child] of (node.children ?? []).entries()) {
          parents.set(child, { node, index: childIndex });
          index(child);
        }
      };
      index(tree);

      const blocks: Node[] = [];
      walk(tree, (node) => {
        if (node.type === "element" && node.tagName === "pre") blocks.push(node);
      });

      for (const block of blocks) {
        const code = block.children?.find(
          (child) => child.type === "element" && child.tagName === "code",
        );
        if (!code) continue;

        const className = code.properties?.className;
        const classes = Array.isArray(className)
          ? className
          : typeof className === "string"
            ? className.split(/\s+/)
            : [];
        const language = classes
          .find((name) => name.startsWith("language-"))
          ?.slice("language-".length);
        if (!language) continue;

        const hast = await codeToHast(textOf(code).replace(/\n$/, ""), {
          lang: language,
          theme: THEME,
        });
        const root = hast as unknown as Node;
        const pre = (root.children ?? []).find(
          (node) => node.type === "element" && node.tagName === "pre",
        );
        if (!pre) continue;

        pre.properties = {
          ...pre.properties,
          class: ["astro-code", "css-variables"],
          style:
            "background-color:var(--astro-code-background);color:var(--astro-code-foreground); overflow-x: auto;",
          tabindex: "0",
          "data-language": language,
          role: "region",
          "aria-label": `${language} のコード`,
        };

        const parent = parents.get(block);
        if (parent) parent.node.children?.splice(parent.index, 1, pre);
      }
    };
}
