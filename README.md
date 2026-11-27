# www

Astro 7 製の静的サイトエンジン。Markdown / MDX と Cosense 記法（`.csn`）を同じ「ページ」として扱う。

**このリポジトリはコンテンツを持たない。** 任意のドキュメント repo / ディレクトリを `content.sources` に指定して使う。CI/CD もこのリポジトリではなく、コンテンツ側の repo が持つ想定。

設定は **`site.config.json` 1 つ**に集約する。

## Quick start

```bash
bun install
cp site.config.example.json site.config.json
# site.config.json の content.sources[].dir を自分のドキュメントに書き換える
bun run dev
```

`site.config.json` は git 管理外（ローカル設定）。repo の外に置きたい場合だけ `WWW_CONFIG` でパスを指定する。

```bash
WWW_CONFIG=/path/to/site.config.json bun run build
```

### Development

```bash
bun run dev
bun run build
bun run preview
```

バックグラウンドで動かす場合:

```bash
bun run dev:background
bun run dev:status
bun run dev:logs
bun run dev:stop
```

整形・lint・型チェックは Vite+（`vp`）と tsrs に寄せている。設定は `vite.config.ts`。

```bash
bun run format        # vp fmt（整形）
bun run lint          # vp lint（型情報つき）
bun run typecheck     # tsrs --noEmit --fast
bun run check         # vp check（整形チェック + lint + 型チェック）
bun run check:astro   # astro check（.astro を含む検査）
```

## Configuration

設定ファイルは次の順で探す。

1. 環境変数 `WWW_CONFIG` が指す JSON
2. repo 直下の `site.config.json`（git 管理外）

`site.config.example.json` の例:

```json
{
  "site": {
    "url": "https://example.com",
    "name": "my-docs",
    "description": "My documentation.",
    "languages": ["ja", "en"]
  },
  "content": {
    "sources": [
      {
        "name": "docs",
        "dir": "/path/to/docs",
        "include": ["**/*.{md,mdx,csn}"],
        "formats": ["markdown", "cosense"],
        "ignoreFiles": [".contentignore"]
      }
    ],
    "duplicates": {
      "mode": "prefer-markdown"
    },
    "conflicts": {
      "mode": "skip"
    }
  },
  "build": {
    "outDir": "dist"
  }
}
```

### `site`

| フィールド    | 説明                                                 |
| ------------- | ---------------------------------------------------- |
| `url`         | 絶対 URL                                             |
| `name`        | サイト名                                             |
| `description` | サイト説明                                           |
| `author`      | JSON-LD / Atom の作者名。省略時は `name`             |
| `languages`   | 使う言語。先頭が既定言語（省略時は `["ja"]`）        |
| `security`    | `/.well-known/security.txt` の中身（`contact` など） |

### `content.sources`

| フィールド    | 説明                                                                              |
| ------------- | --------------------------------------------------------------------------------- |
| `name`        | ログ・エラー表示に使う名前                                                        |
| `dir`         | コンテンツのルート。`~` 可。JSON 内の相対パスは JSON の位置基準                   |
| `include`     | `dir` からの相対 glob。省略時は形式ごとの全ファイル（`.md`/`.mdx` または `.csn`） |
| `formats`     | `markdown`（`.md` / `.mdx`）と `cosense`（`.csn`）。省略時は両方                  |
| `ignoreFiles` | `dir` からの相対パス。gitignore と同じ書式。省略時は `.contentignore`             |
| `ignore`      | ignore ファイルに加えるパターン                                                   |

複数の source を並べると、同じ `pages` / `cosense` コレクションにまとまる。URL はディレクトリを無視したファイル名ベース（`foo/bar.mdx` → `/bar/`）。

同じ URL になるページ（例: `a/foo.md` と `b/foo.csn`）は `content.duplicates` で扱いを決める。

| `mode`            | 動作              |
| ----------------- | ----------------- |
| `error`（既定）   | ビルドを止める    |
| `prefer-markdown` | Markdown 側を優先 |
| `prefer-cosense`  | Cosense 側を優先  |

本文と frontmatter が完全に同じ重複は黙って 1 つにまとめる。内容が違う重複を捨てたときは、どちらを採用したかをビルドログに出す。source 名は内部 id の接頭辞になるので、別 source の同名ファイル（`docs/foo.md` と `notes/foo.csn`）はそのまま共存できる。

### `content.conflicts`

システムが使っている URL とページの URL が衝突したときの扱い。

| `mode`         | 動作                             |
| -------------- | -------------------------------- |
| `error`        | ビルドを止める                   |
| `skip`（既定） | そのページを出力せず、警告を出す |

衝突の種類は 1 箇所（`src/lib/conflicts.ts`）で扱う。システムのパスは `src/pages` と `public/` の走査から作るので、ルートを足しても予約リストを手で更新しなくてよい。

除外設定はコンテンツ側に置く。`dir/.contentignore` を gitignore と同じ書式で書ける。リポジトリ側には特定のコンテンツ用 ignore を置かない。

`.csn` も読む場合:

```json
{
  "content": {
    "sources": [
      {
        "name": "scraps",
        "dir": "/path/to/scraps",
        "include": ["**/*.csn"],
        "formats": ["cosense"]
      }
    ]
  }
}
```

### `build`

| フィールド | 説明                                                |
| ---------- | --------------------------------------------------- |
| `outDir`   | 出力先。省略時は `dist`。相対パスは repo ルート基準 |

## CI/CD

このリポジトリは CI 設定を持たない。コンテンツ repo 側の CI から、このリポジトリを checkout して次のようにビルドする。

```bash
bun install --frozen-lockfile
WWW_CONFIG=/path/to/content/site.config.json bun run build
```

サイト URL や出力先もコンテンツ側の `site.config.json` に書く。出力は `build.outDir`（既定 `dist/`）に静的ファイルとして出る。デプロイはコンテンツ側の責務。

日付はコンテンツ repo の git 履歴から取るので、checkout は `fetch-depth: 0` にする。浅い clone だと「全ページ同じ日付」になる。

## URL と frontmatter

- `foo.mdx` → `/foo/`
- `foo.<lang>.mdx` → `/<lang>/foo/`（例: `foo.en.mdx` → `/en/foo/`）
- `dir/foo.mdx` も `/foo/`（ディレクトリは URL に含めない）
- frontmatter の `title` が最優先。無ければ Cosense の 1 行目、Markdown の最初の h1、ファイル名の順
- `summary` で一覧・OGP・llms の要約を指定。無ければ本文から約 140 字
- `date` / `updated` で日付を明示上書き。無ければ git の author date（初コミット / 最終コミット）を使う
- `thumbnail`（`/images/...` か `https://...`）で一覧カードの画像を指定。無ければ本文の最初のリモート画像
- `section` で一覧・llms のセクション名を上書き。無ければ source 内の先頭ディレクトリ、直下なら `pages`
- `visibility` で build / index / noindex / graph / links / feed / llms / raw を制御する

`visibility` の既定値と `build: false` の扱いは [src/lib/visibility.ts](src/lib/visibility.ts) を参照。

## 配信

- `/sitemap.xml`: `index` と `noindex` を見て絞り込む。日付が取れれば `lastmod` を出す
- `/feed.xml`（RSS 2.0）、`/atom.xml`（Atom 1.0）、`/feed.json`（JSON Feed 1.1）
  - 全言語を 1 本にまとめる。最大 50 件。日付が取れないページは載せない
  - 言語が混在するときはフィード単位の言語を省略し、Atom は entry ごとに `xml:lang` を出す
  - head に `<link rel="alternate">` を出す
- `/.well-known/security.txt`: RFC 9116。`site.security` が無くてもサイト URL を Contact として出す
- `/<slug>/index.<ext>`（英語は `/en/...`）: 生データ。`raw: true` のページだけ。`/raw/<slug>.<ext>` は同じ内容の別名
- `/robots.txt`、`/llms.txt`、`/llms-full.txt`、`/link-previews.json`

ページには Schema.org の JSON-LD（`WebSite` / `Person` / `Article` / `WebPage`）を出す。日付は git 由来のみで、無ければ `datePublished` / `dateModified` を省略する。

## Design

見た目は配色だけで切り替える。本文・トップ・装飾は Cobalt / plain 固定。ヘッダーの select は配色だけで、`localStorage` の `palette` に保存される。

| 軸     | 値                                                           | 既定       |
| ------ | ------------------------------------------------------------ | ---------- |
| 配色   | `scrapbox` / `rosepine` / `brutal` / `cobalt` / `catppuccin` | `scrapbox` |
| 本文   | `cobalt`（固定）                                             | `cobalt`   |
| トップ | `cobalt`（固定）                                             | `cobalt`   |
| 装飾   | `plain`（固定）                                              | `plain`    |

見出し・目次は装飾なし（plain）で固定。内部リンクは hover / focus でプレビュー（`/link-previews.json` + Popover API）を表示する。

CSS は `src/styles/` 以下で、`tokens` / `colors` / `base` / `layout/` / `components/` / `utilities` と、`palettes` / `decor/` に分かれている。色は「パレット生値（`--palette-*`）→ 意味トークン（`--base` / `--ink` / `--line` / `--primary`）→ UIトークン（`--card-*` / `--topbar-*` など）」の3層。トークン契約と追加手順は [src/styles/README.md](src/styles/README.md)、設計意図は [DESIGN.md](DESIGN.md)、HTML の契約は [HTML.md](HTML.md) を参照。

## Docs

- [DESIGN.md](DESIGN.md): 組版・テーマ・CSS 設計
- [HTML.md](HTML.md): HTML 契約・可視性・メタデータ
- [TODO.md](TODO.md): 実装状況と残課題
