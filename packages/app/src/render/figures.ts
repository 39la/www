type Node = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
  value?: string;
};

function isMedia(node: Node | undefined): node is Node {
  if (!node) return false;
  if (node.type !== "element") return false;
  if (node.tagName === "img") return true;
  if (node.tagName !== "a") return false;
  const children = (node.children ?? []).filter(
    (child) => !(child.type === "text" && child.value?.trim() === ""),
  );
  return children.length === 1 && children[0]?.type === "element" && children[0].tagName === "img";
}

function isLineBreak(node: Node): boolean {
  if (node.type === "element" && node.tagName === "br") return true;
  return node.type === "text" && Boolean(node.value?.includes("\n")) && node.value?.trim() === "";
}

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

export function rehypeFigures() {
  return () =>
    (tree: Node): void => {
      const parents = new WeakMap<Node, { node: Node; index: number }>();
      const index = (node: Node): void => {
        for (const [childIndex, child] of (node.children ?? []).entries()) {
          parents.set(child, { node, index: childIndex });
          index(child);
        }
      };
      index(tree);

      const paragraphs: Node[] = [];
      walk(tree, (node) => {
        if (node.type === "element" && node.tagName === "p") paragraphs.push(node);
      });

      for (const paragraph of paragraphs) {
        const [media, ...rest] = paragraph.children ?? [];
        if (!isMedia(media) || rest.length < 2) continue;

        const caption = rest.at(-1);
        if (!caption || caption.type !== "element" || caption.tagName !== "em") continue;
        if (!rest.slice(0, -1).every(isLineBreak)) continue;

        const parent = parents.get(paragraph);
        if (!parent) continue;

        parent.node.children?.splice(parent.index, 1, {
          type: "element",
          tagName: "figure",
          properties: { className: ["image"] },
          children: [
            media,
            {
              type: "element",
              tagName: "figcaption",
              properties: {},
              children: caption.children ?? [],
            },
          ],
        });
      }
    };
}
