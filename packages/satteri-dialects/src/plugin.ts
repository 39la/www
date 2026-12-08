import type { Blockquote, Image, Link } from "mdast";
import type {
  ContainerDirective,
  HastPluginEntry,
  HastVisitorContext,
  LeafDirective,
  MdastPluginDefinition,
  MdastPluginEntry,
  MdastVisitorContext,
  PluginFactoryContext,
  TextDirective,
} from "satteri";
import { transformCallout } from "./core/callouts";
import { transformContainer } from "./core/containers";
import type { DialectContext } from "./core/context";
import { transformLocalImage } from "./core/local-images";
import { transformInlineFootnotes } from "./core/inline-footnotes";
import { transformWikiImage, transformWikiLink } from "./core/wiki-links";
import { transformFigureHast, type FigureContext } from "./hast/figures";
import {
  resolveCalloutOptions,
  resolveContainerOptions,
  resolveFigureOptions,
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
 * MDX は要素を作れないため、コンテナ・callout は展開だけ行う。
 * リンクと画像の URL 書き換えは MDX でも安全なので、wikiLinks と localImages は両方で動かす。
 */
export function satteriDialects(options: SatteriDialectsOptions = {}): MdastPluginEntry {
  const containers = resolveContainerOptions(options.containers);
  const callouts = resolveCalloutOptions(options.callouts);
  const wikiLinks = resolveWikiLinksOptions(options.wikiLinks);
  const localImages = options.localImages;
  const inlineFootnotes = resolveInlineFootnotes(options.footnotes);

  return (context: PluginFactoryContext) => {
    const mdx = context.sourceFormat === "mdx";
    const fileURL = context.fileURL;

    return {
      name: "@saqula/satteri-dialects",
      options: { position: true },
      ...(inlineFootnotes
        ? { before: (root, visitor) => transformInlineFootnotes(root, dialectContext(visitor)) }
        : {}),
      containerDirective:
        mdx || !containers
          ? unwrapDirective(
              mdx ? "MDX では `:::` を要素にできません。" : "`:::` コンテナは無効です。",
            )
          : (node: ContainerDirective, visitor: MdastVisitorContext) =>
              transformContainer(node, dialectContext(visitor), containers),
      leafDirective: unwrapDirective("`::name[...]` は未対応です。"),
      textDirective: unwrapDirective("`:name[...]` は未対応です。"),
      ...(callouts && !mdx
        ? {
            blockquote: (node: Blockquote, visitor: MdastVisitorContext) =>
              transformCallout(node, dialectContext(visitor), callouts),
          }
        : {}),
      ...((wikiLinks || localImages) && {
        ...(wikiLinks && {
          link: (node: Link, visitor: MdastVisitorContext) =>
            transformWikiLink(node, dialectContext(visitor), wikiLinks, fileURL),
        }),
        image: (node: Image, visitor: MdastVisitorContext) => {
          const dialect = dialectContext(visitor);
          if (wikiLinks) transformWikiImage(node, dialect, wikiLinks, fileURL);
          if (localImages) transformLocalImage(node, dialect, localImages, fileURL);
        },
      }),
    } satisfies MdastPluginDefinition;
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

    context.replaceNode(node, node.children);
  };
}

/**
 * Sätteri の context を、方言の変換が要求する `DialectContext` に適合させる。
 *
 * ここが Sätteri と変換ロジックの境界。core / hast は Sätteri のクラスを知らない。
 */
function dialectContext(context: MdastVisitorContext): DialectContext {
  return {
    source: context.source,
    replaceNode: (node, replacement) => context.replaceNode(node, replacement),
    removeNode: (node) => context.removeNode(node),
    appendChild: (node, child) => context.appendChild(node, child),
    setUrl: (node, value) => {
      if (node.type === "link") context.setField(node, "url", value);
      else context.setField(node, "url", value);
    },
    setAlt: (node, value) => context.setField(node, "alt", value),
    setData: (node, value) => context.setField(node, "data", value),
    setChildren: (node, children) => context.setField(node, "children", children),
    report: (diagnostic) => context.report(diagnostic),
  };
}

export function satteriDialectsHast(options: SatteriDialectsOptions = {}): HastPluginEntry {
  const figures = resolveFigureOptions(options.figures);
  if (!figures?.zenn) return null;

  return {
    name: "@saqula/satteri-dialects/figures",
    element: {
      filter: ["p"],
      visit(node, context) {
        transformFigureHast(node, hastContext(context));
      },
    },
  };
}

function hastContext(context: HastVisitorContext): FigureContext {
  return {
    replaceNode: (node, replacement) => context.replaceNode(node, replacement),
  };
}
