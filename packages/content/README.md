# @saqula/content

サイトの本文まわりのローカルパッケージ。旧 `astro-visibility` と
`astro-cosense` を統合した。

| サブパス              | 中身                                                               | 主な export                                                                                   |
| --------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `.`                   | ページ・区間の可視性ポリシー、gitignore 形式のルール、スコープ解決 | `Visibility` / `normalizeVisibility` / `resolveVisibilityScopes` / `createVisibilityResolver` |
| `./fragments`         | 区間マーカーのエンジン（計画・本文フィルタ・redaction）            | `planFragments` / `filterFragmentBody` / `redactFragmentBody`                                 |
| `./markdown`          | Markdown / MDX の行スキャナとコードフェンス走査                    | `markdownSyntax` / `fenceLines`                                                               |
| `./satteri`           | Sätteri mdast プラグイン（非表示ブロックの除去）                   | `visibilityMdastPlugin`                                                                       |
| `./cosense`           | Cosense 記法のパース・メタ情報・HTML レンダラ                      | `renderCosense` / `cosenseTitle` / `getCosensePage` / `collectCosenseUrlBlocks`               |
| `./cosense/fragments` | Cosense の行ツリーを使う区間スキャナ                               | `cosenseSyntax`                                                                               |
| `./formats`           | ページ形式・拡張子・既定の include glob                            | `pageFormat` / `contentFormatOf` / `includeForFormats`                                        |
| `./frontmatter`       | YAML frontmatter の分離                                            | `splitFrontmatter`                                                                            |
| `./ignore`            | `.contentignore` と gitignore 形式の走査                           | `createIgnoreRules` / `createIgnoreMatcher`                                                   |
| `./summary`           | 本文からの要約・サムネイル抽出                                     | `markdownPlainText` / `truncateExcerpt` / `firstContentImage`                                 |
| `./dates`             | git 履歴とファイル時刻から日付を解決                               | `pageDates` / `dateTime`                                                                      |
| `./naming`            | タイトル・slug・セクション名の決定                                 | `pageTitle` / `resolveSlug` / `sectionLabel`                                                  |
| `./describe-page`     | ページ記述と catalog ページへの変換                                | `describePage` / `catalogPageOf`                                                              |
| `./catalog`           | ページ解決の索引                                                   | `PageCatalog` / `isTypedRef`                                                                  |
| `./links`             | `.ln` の読み取りと検証                                             | `parseLinkTarget` / `findLinkProblems`                                                        |
| `./slug`              | URL と出力パス向けの slug 正規化                                   | `routeSlug` / `trimSlashes`                                                                   |
| `./key`               | 索引キーの正規化                                                   | `normalizeKey`                                                                                |

可視性の zod スキーマは Astro に依存するため app 側
（`packages/app/src/lib/site/visibility-schema.ts`）にある。
