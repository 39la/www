import type { Image, Link } from "mdast";
import type { Node } from "./nodes";

export interface DialectDiagnostic {
  message: string;
  node?: Node;
  severity?: "error" | "warning" | "info";
}

/**
 * 方言の変換が使う mdast の編集 API。
 *
 * Sätteri の `MdastVisitorContext` をそのまま要求せず、この形だけを要求する。
 * プラグインとして動かすときは `plugin.ts` が Sätteri の context を適合させる。
 * Sätteri を使わないホスト（ox-content など）は、同じメソッドを持つ自前の
 * visitor をそのまま渡せる。
 */
export interface DialectContext {
  readonly source: string;
  replaceNode(node: Node, replacement: Node | Node[]): void;
  removeNode(node: Node): void;
  appendChild(node: Node, child: Node | Node[]): void;
  setUrl(node: Link | Image, value: string): void;
  setAlt(node: Image, value: string): void;
  setData(node: Node, value: Record<string, unknown>): void;
  setChildren(node: Node, children: Node[]): void;
  report(diagnostic: DialectDiagnostic): void;
}
