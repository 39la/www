# @saqula/content

ページ形式の判定と、Markdown / Cosense に共通する小さなユーティリティ。

| サブパス        | 主な export                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| `.`             | 下記すべて                                                                                             |
| `./formats`     | `PAGE_TYPES` / `pageType` / `pageFormat` / `contentFormatOf` / `includeForFormats` / `isPageExtension` |
| `./frontmatter` | `splitFrontmatter`（YAML frontmatter を `data` / `body` / `header` に分ける）                          |
| `./slug`        | `routeSlug` / `trimSlashes`                                                                            |
| `./key`         | `normalizeKey`（NFC + 小文字）                                                                         |
| `./links`       | `parseLinkTarget` / `findLinkProblems`（`.ln` の検証）                                                 |
| `./resolve`     | `searchHref` / `type ResolvedLink`                                                                     |

可視性ポリシーは `@saqula/visibility`、ページの読み込み・索引・出力は `@saqula/app-core` にある。
