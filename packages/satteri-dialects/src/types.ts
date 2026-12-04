/**
 * callout の種類。
 *
 * GitHub alerts の 5 種（note / tip / important / warning / caution）と、
 * Obsidian の組込タイプを 1 つの union にしている。
 */
export type CalloutKind =
  | "note"
  | "tip"
  | "important"
  | "warning"
  | "caution"
  | "abstract"
  | "info"
  | "todo"
  | "success"
  | "question"
  | "failure"
  | "danger"
  | "bug"
  | "example"
  | "quote";

/** Qiita の `:::note` の強さ。 */
export type NoteSeverity = "info" | "warn" | "alert";

export interface ContainerOptions {
  /** Zenn の `:::message` / `:::message alert` を変換する。 */
  message?: boolean;
  /** Zenn の `:::details` を `<details>` に変換する。 */
  details?: boolean;
  /** Qiita の `:::note info|warn|alert` を変換する。 */
  note?: boolean;
  /**
   * 未対応の `:::` の扱い。
   *
   * Sätteri は handler の無い containerDirective を出力しないため、
   * 既定では内容を保つために `<div>` で包んで警告する。
   */
  unknown?: "render" | "drop";
  /** `:::details` のタイトルが無いときの文言。 */
  detailsFallbackTitle?: string;
}

export interface CalloutOptions {
  /** `> [!NOTE]` などの GitHub alerts を変換する。 */
  github?: boolean;
  /** Obsidian callouts を変換する。 */
  obsidian?: boolean;
  /** 既定タイトルの上書き。 */
  titles?: Partial<Record<CalloutKind, string>>;
  /** `<aside>` のタイトルを出す。`<details>` は summary が必須なので常に出す。 */
  showTitle?: boolean;
}

export type WikiLinkResolution =
  | {
      /** 遷移先。サイト内のパスか絶対 URL。 */
      href: string;
      /** 画像埋め込みのときの解決先の種類。 */
      kind?: "note" | "attachment";
    }
  | {
      /** リンクにせずテキストにする（links: text）。 */
      text: true;
      label?: string;
    }
  | {
      /** 赤リンクにする（links: missing / build: false）。 */
      missing: true;
      label?: string;
    };

export interface WikiLinkContext {
  target: string;
  heading: string | null;
  block: string | null;
  alias: string | null;
  fileURL?: URL;
  isEmbed?: boolean;
}

export interface WikiLinksOptions {
  /** `[[target]]` を解決する。undefined なら未解決として扱う。 */
  resolve: (target: string, context: WikiLinkContext) => WikiLinkResolution | undefined;
  /**
   * 未解決の通常リンクの扱い。
   *
   * - `link`: `/?q=<target>` への赤リンク（Cosense と同じ）
   * - `text`: リンクにせずテキストにする
   */
  missing?: "link" | "text";
  /** `missing: "link"` の遷移先。省略時は `/?q=<target>`。 */
  searchHref?: (target: string) => string;
}

export interface FigureOptions {
  /**
   * Zenn の画像キャプション（画像の直後の行の `*caption*`）を
   * `figure > figcaption` にする。既定で有効。
   */
  zenn?: boolean;
}

export interface LocalImagesOptions {
  resolve(url: string, fileURL: URL | undefined): string | undefined;
}

export interface FootnoteOptions {
  /**
   * Obsidian / Zenn のインライン脚注 `^[text]` を GFM の脚注にする。
   * `[^id]` は Sätteri の GFM 脚注で、このオプションの対象外。
   */
  inline?: boolean;
}

export interface SatteriDialectsOptions {
  /** `:::` コンテナ。false で無効。 */
  containers?: boolean | ContainerOptions;
  /** `> [!TYPE]` callout。false で無効。 */
  callouts?: boolean | CalloutOptions;
  /** `[[...]]` / `![[...]]`。false または未指定で無効。 */
  wikiLinks?: WikiLinksOptions | false;
  /** 相対 URL の画像を、サイト内の画像 URL に解決する。 */
  localImages?: LocalImagesOptions | false;
  /** 画像キャプション。false で無効。 */
  figures?: boolean | FigureOptions;
  /** `^[text]` のインライン脚注。false で無効。 */
  footnotes?: boolean | FootnoteOptions;
}
