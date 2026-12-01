import type { Blockquote, Image, Link } from "mdast";
import type {
  ContainerDirective,
  LeafDirective,
  MdastContent,
  MdastPluginDefinition,
  MdastPluginEntry,
  MdastVisitorContext,
  PluginFactoryContext,
  TextDirective,
} from "satteri";
import { transformCallout } from "./core/callouts";
import { transformContainer } from "./core/containers";
import { transformInlineFootnotes } from "./core/inline-footnotes";
import { transformWikiImage, transformWikiLink } from "./core/wiki-links";
import {
  resolveCalloutOptions,
  resolveContainerOptions,
  resolveInlineFootnotes,
  resolveWikiLinksOptions,
} from "./options";
import type { SatteriDialectsOptions } from "./types";

/**
 * Sätteri の mdast プラグイン。
 *
 * ページ単位の方言指定は取らず、構文と解決結果で解釈する。
 *
 * `features.directive` は container / leaf / text の3種類を作る。
 * Sätteri はハンドラの無い directive を出力しない（＝中身が消える）ので、
 * 扱わない directive にも「子要素に展開する」ハンドラを必ず置く。
 *
 * MDX は要素を作れないため、コンテナと callout は展開だけ行う。
 * リンクの URL 書き換えは MDX でも安全なので、wikiLinks は両方で動かす。
 */
export function satteriDialects(options: SatteriDialectsOptions = {}): MdastPluginEntry {
  const containers = resolveContainerOptions(options.containers);
  const callouts = resolveCalloutOptions(options.callouts);
  const wikiLinks = resolveWikiLinksOptions(options.wikiLinks);
  const inlineFootnotes = resolveInlineFootnotes(options.footnotes);

  return (context: PluginFactoryContext) => {
    const mdx = context.sourceFormat === "mdx";

    return {
      name: "@saqula/satteri-dialects",
      options: { position: true },
      ...(inlineFootnotes ? { before: transformInlineFootnotes } : {}),
      containerDirective:
        mdx || !containers
          ? unwrapDirective(
              mdx ? "MDX では `:::` を要素にできません。" : "`:::` コンテナは無効です。",
            )
          : (node: ContainerDirective, visitor: MdastVisitorContext) =>
              transformContainer(node, visitor, containers),
      leafDirective: unwrapDirective("`::name[...]` は未対応です。"),
      textDirective: unwrapDirective("`:name[...]` は未対応です。"),
      ...(callouts && !mdx
        ? {
            blockquote: (node: Blockquote, visitor: MdastVisitorContext) =>
              transformCallout(node, visitor, callouts),
          }
        : {}),
      ...(wikiLinks
        ? {
            link: (node: Link, visitor: MdastVisitorContext) =>
              transformWikiLink(node, visitor, wikiLinks),
            image: (node: Image, visitor: MdastVisitorContext) =>
              transformWikiImage(node, visitor, wikiLinks),
          }
        : {}),
    } as MdastPluginDefinition;
  };
}

type DirectiveNode = ContainerDirective | LeafDirective | TextDirective;

/**
 * directive を子要素に展開する。中身を落とさないための最後の受け皿。
 *
 * 返す関数は container / leaf / text のどれにも渡せる（引数が広いので代入できる）。
 */
function unwrapDirective(reason: string) {
  return (node: DirectiveNode, context: MdastVisitorContext): void => {
    context.report({
      message: `${reason}中身だけを出力します。`,
      node,
      severity: "warning",
    });

    context.replaceNode(node, (node.children ?? []) as MdastContent[]);
  };
}
