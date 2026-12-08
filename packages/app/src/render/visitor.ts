import { visitParents } from "unist-util-visit-parents";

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
type NodeInput = Node | readonly Node[];

export function walk(input: NodeInput, visit: (node: Node) => void): void {
  const nodes = Array.isArray(input) ? input : [input];
  for (const node of nodes) {
    visitParents(node as never, (current) => {
      visit(current as Node);
    });
  }
}

export function collect(input: NodeInput, predicate: (node: Node) => boolean): Node[] {
  const found: Node[] = [];
  walk(input, (node) => {
    if (predicate(node)) found.push(node);
  });
  return found;
}

export interface Diagnostic {
  message: string;
  severity: string;
}

export function createVisitor(root: Root, source: string, fileURL?: URL) {
  const parents = new WeakMap<Node, Node>();
  const diagnostics: Diagnostic[] = [];

  const index = (node: Node, parent?: Node): void => {
    if (parent) parents.set(node, parent);
    visitParents(node as never, (current, ancestors) => {
      const ancestor = ancestors.at(-1);
      if (ancestor) parents.set(current as Node, ancestor as Node);
    });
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
    setUrl(node: { url?: string }, value: string) {
      node.url = value;
    },
    setAlt(node: { alt?: string | null }, value: string) {
      node.alt = value;
    },
    setData(node: object, value: Record<string, unknown>) {
      Object.assign(node, { data: value });
    },
    setChildren(node: object, children: unknown[]) {
      Object.assign(node, { children });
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
    walk(visit: (node: Node) => void) {
      walk(root, visit);
    },
    collect(predicate: (node: Node) => boolean) {
      return collect(root, predicate);
    },
    hasAncestor(node: Node, predicate: (ancestor: Node) => boolean) {
      let ancestor = parents.get(node);
      while (ancestor) {
        if (predicate(ancestor)) return true;
        ancestor = parents.get(ancestor);
      }
      return false;
    },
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
