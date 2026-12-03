import type { MdastPluginDefinition, MdastTarget, MdastVisitorContext } from "satteri";
import { planFragments, type FragmentPlan } from "./fragments";
import { markdownSyntax } from "./markdown";
import type { FragmentPolicy } from "./index";

export interface VisibilityMdastOptions {
  /** site.config.json の `content.visibility.markers`。 */
  markers?: Record<string, FragmentPolicy>;
  /**
   * 非表示ノードを削除せず、`data-visibility="hidden"` を付けて残す。
   *
   * dev のプレビュー切り替え（visibility 適用前 / 後）で同じ HTML を使い回すため。
   * 本番ビルドでは必ず false にして、内容ごと出力から消す。
   */
  markHidden?: boolean;
}

/**
 * Sätteri の mdast プラグインとして、区間で隠したブロックを本文から取り除く。
 *
 * Astro 7 の既定プロセッサは Sätteri なので、remark ではなくこちらを使う。
 * `context.source` は frontmatter を空白で置き換えた本文を返すため、mdast の
 * position と行番号がそのまま一致する。区間は本文中で直接指定するので、
 * Astro の frontmatter データには依存しない。
 */
export function visibilityMdastPlugin(options: VisibilityMdastOptions = {}): MdastPluginDefinition {
  const hide = (node: Readonly<MdastTarget>, context: MdastVisitorContext): void => {
    if (!options.markHidden) {
      context.removeNode(node);
      return;
    }

    markHidden(node, context);
  };

  /**
   * MDX の flow expression（`{...}`）は、visibility マーカーの行と
   * 非表示区間の中だけ消す。`{1 + 1}` のような普通の式は残す。
   */
  const removeExpression = (node: Readonly<MdastTarget>, context: MdastVisitorContext): void => {
    const plan = context.data.visibilityPlan as FragmentPlan | undefined;
    const line = node.position?.start.line;

    // マーカー行は制御構文なので、mark 中でも必ず消す（包む先が無い）。
    if (plan && line !== undefined && plan.markerLines.has(line)) {
      context.removeNode(node);
      return;
    }

    remove(node, context);
  };

  const remove = (node: Readonly<MdastTarget>, context: MdastVisitorContext): void => {
    const plan = context.data.visibilityPlan as FragmentPlan | undefined;
    const line = node.position?.start.line;
    if (!plan || line === undefined) return;
    if (plan.policies[line]?.render === false) hide(node, context);
  };

  const removeWhole = (node: Readonly<MdastTarget>, context: MdastVisitorContext): void => {
    const plan = context.data.visibilityPlan as FragmentPlan | undefined;
    if (!plan || !node.position) return;

    for (let line = node.position.start.line; line <= node.position.end.line; line += 1) {
      if (plan.policies[line]?.render) return;
    }

    hide(node, context);
  };

  return {
    name: "@saqula/content",
    options: { position: true },
    before(_root, context): void {
      const source = String(context.source ?? "");

      if (!/visibility\s*:/i.test(source)) {
        context.data.visibilityPlan = undefined;
        return;
      }

      const plan = planFragments({
        body: source,
        syntax: markdownSyntax,
        markers: options.markers,
      });

      context.data.visibilityPlan = plan;

      for (const warning of plan.warnings) {
        context.report({ message: warning, severity: "warning" });
      }
    },

    heading: remove,
    paragraph: remove,
    blockquote: removeWhole,
    list: removeWhole,
    listItem: remove,
    html: remove,
    code: remove,
    yaml: remove,
    thematicBreak: remove,
    table: remove,
    definition: remove,
    footnoteDefinition: remove,
    mdxJsxFlowElement: remove,
    mdxFlowExpression: removeExpression,
    containerDirective: remove,
    leafDirective: remove,
    descriptionList: removeWhole,
    custom: remove,

    mdxjsEsm(node, context): void {
      const plan = context.data.visibilityPlan as FragmentPlan | undefined;
      if (!plan || !node.position) return;

      for (let line = node.position.start.line; line <= node.position.end.line; line += 1) {
        if (plan.policies[line]?.render === false) {
          context.report({
            message: "非表示区間に import / export があります。本文が壊れる可能性があります",
            node,
            severity: "warning",
          });
          return;
        }
      }
    },
  };
}

/**
 * 非表示ノードを、あとから CSS で出し分けられる形で残す。
 *
 * Sätteri は標準ノードの `data.hProperties` を HTML 属性に写さないため、
 * 独自要素で包む。Markdown は生 HTML タグ、MDX は JSX 要素で挟む。
 * `mdxFlowExpression` のマーカー行は包む先が無いため、mark 中でも削除する。
 */
function markHidden(node: Readonly<MdastTarget>, context: MdastVisitorContext): void {
  // MDX は生 HTML の開始 / 終了タグを要素として扱えないので、
  // JSX 要素そのもので包む。
  if (context.sourceFormat === "mdx") {
    context.wrapNode(node, {
      type: "mdxJsxFlowElement",
      name: "x-visibility-hidden",
      attributes: [{ type: "mdxJsxAttribute", name: "data-visibility", value: "hidden" }],
      children: [],
    });
    return;
  }

  const open = `<x-visibility-hidden data-visibility="hidden">`;
  const close = `</x-visibility-hidden>`;
  context.replaceNode(node, [{ type: "html", value: open }, node, { type: "html", value: close }]);
}
