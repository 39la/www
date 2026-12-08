type Node = {
  type: string;
  children?: Node[];
  position?: {
    start: { line: number; column: number; offset?: number };
    end: { line: number; column: number; offset?: number };
  };
  [key: string]: unknown;
};

type Root = Node & { type: "root"; children?: Node[] };

export interface Diagnostic {
  message: string;
  severity: string;
}

export function createVisitor(root: Root, source: string, fileURL?: URL) {
  const parents = new WeakMap<Node, Node>();
  const diagnostics: Diagnostic[] = [];

  const index = (node: Node, parent?: Node): void => {
    if (parent) parents.set(node, parent);
    if (!Array.isArray(node.children)) return;
    for (const child of node.children) index(child, node);
  };

  index(root);

  const replaceNode = (node: Node, replacement: Node | Node[]): void => {
    const parent = parents.get(node);
    if (!parent?.children) return;
    const position = parent.children.indexOf(node);
    if (position === -1) return;
    const next = Array.isArray(replacement) ? replacement : [replacement];
    parent.children.splice(position, 1, ...next);
    for (const child of next) index(child, parent);
  };

  const appendChild = (node: Node, child: Node | Node[]): void => {
    if (!node.children) node.children = [];
    const next = Array.isArray(child) ? child : [child];
    node.children.push(...next);
    for (const item of next) index(item, node);
  };

  const textContent = (node: Node): string => {
    if (node.type === "text" || node.type === "inlineCode") {
      return typeof node.value === "string" ? node.value : "";
    }
    if (node.type === "break") return " ";
    if (!Array.isArray(node.children)) return "";
    return node.children.map(textContent).join("");
  };

  const visitor = {
    source,
    fileURL,
    data: {} as Record<string, unknown>,
    sourceFormat: "markdown",
    replaceNode,
    removeNode(node: Node) {
      replaceNode(node, []);
    },
    appendChild,
    setField(node: Node, key: string, value: unknown) {
      node[key] = value;
    },
    setProperty(node: Node, key: string, value: unknown) {
      node[key] = value;
    },
    parent(node: Node) {
      return parents.get(node);
    },
    indexOf(node: Node) {
      const parent = parents.get(node);
      return parent?.children?.indexOf(node);
    },
    textContent,
    wrapNode(node: Node, wrapper: Node) {
      if (!wrapper.children) wrapper.children = [];
      wrapper.children.unshift(node);
      replaceNode(node, wrapper);
    },
    report({ message, severity = "warning" }: { message: string; severity?: string }) {
      diagnostics.push({ message, severity });
    },
    getCommandBuffer() {
      return new Uint8Array();
    },
    getDiagnostics() {
      return diagnostics;
    },
    reindex() {
      index(root);
    },
  };

  return {
    visitor,
    diagnostics,
    reindex: () => index(root),
  };
}

export type Visitor = ReturnType<typeof createVisitor>["visitor"];
export type { Node };
