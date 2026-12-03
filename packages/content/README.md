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

可視性の zod スキーマは Astro に依存するため app 側
（`packages/app/src/lib/site/visibility-schema.ts`）にある。
