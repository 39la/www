import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PAGE_EXTENSION, trimSlashes, type PageFormat } from "@saqula/content";
import { cosenseImageUrls, cosensePlainText, cosenseTitle } from "@saqula/cosense";
import { displayText } from "@osdlc/markdown-link";
import { createMedia, type Media, type ResolvedImage } from "@saqula/media";
import { fenceLines } from "@saqula/visibility";

const BARE_URL = /https?:\/\/\S+/giu;
const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\(\s*<?([^\s)>"']+)/gi;
const HTML_IMAGE_RE = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
const SUMMARY_MAX_CHARS = 140;

/** 裸の URL を空白にし、連続する空白を畳む。 */
export function stripBareUrls(text: string): string {
  return text.replace(BARE_URL, " ").replace(/\s+/g, " ").trim();
}

/** 本文から要約の元になるプレーンテキストを作る。 */
export function markdownPlainText(body: string): string {
  const withoutCode = body
    .replace(/^\s*(?:import|export)\s.+$/gm, "")
    .replace(/```[\s\S]*?```/g, " ");

  return displayText(withoutCode)
    .replace(/^\s*:{3,}[^\n]*$/gm, " ")
    .replace(/\[![^\]]+\][-+]?[ \t]*/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, "$1")
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+.*$/gm, " ")
    .replace(/^[>\-*+]\s+/gm, " ")
    .replace(/^\d+\.\s+/gm, " ")
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 要約を短く切る。文末ならその位置、そうでなければ末尾に `…` を付ける。 */
export function truncateExcerpt(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= SUMMARY_MAX_CHARS) return text;

  const slice = chars.slice(0, SUMMARY_MAX_CHARS).join("");
  const cut = Math.max(slice.lastIndexOf("。"), slice.lastIndexOf(". "), slice.lastIndexOf("、"));

  return cut >= SUMMARY_MAX_CHARS * 0.6 ? slice.slice(0, cut + 1) : `${slice.trimEnd()}…`;
}

/** サムネイルに使える URL だけを残す。サイト内の絶対パスか http(s) の URL。 */
export function safeImageUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** 本文の最初の画像。アイコン画像は除く。 */
export function firstContentImage(
  body: string,
  cosense: boolean,
  resolve?: (url: string) => string | undefined,
): string | undefined {
  const urls = cosense ? cosenseImageUrls(body) : markdownImageUrls(body);

  for (const raw of urls) {
    const url = safeImageUrl(resolve?.(raw) ?? raw);
    if (url && !isIconImage(url)) return url;
  }

  return undefined;
}

function markdownImageUrls(body: string): string[] {
  const matches = [...body.matchAll(MARKDOWN_IMAGE_RE), ...body.matchAll(HTML_IMAGE_RE)].sort(
    (a, b) => (a.index ?? 0) - (b.index ?? 0),
  );

  return matches
    .map((match) => match[1])
    .filter((url): url is string => typeof url === "string" && url.length > 0);
}

function isIconImage(url: string): boolean {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    pathname = url.split(/[?#]/)[0] ?? url;
  }
  pathname = pathname.toLowerCase();
  return pathname.endsWith(".svg") || pathname.endsWith("/icon") || /\/icon\./.test(pathname);
}

const HEADING_RE = /^ {0,3}#[ \t]+(.*)$/;
const CLOSING_HASHES_RE = /[ \t]+#+[ \t]*$/;
const ORDER_PREFIX = /^\d+_/;

/** Markdown 本文の最初の h1。コードブロックの中の `#` は読み飛ばす。 */
export function markdownTitle(body: string): string | undefined {
  const lines = body.split(/\r?\n/);
  const fenced = fenceLines(lines);

  for (const [index, line] of lines.entries()) {
    if (fenced.has(index + 1)) continue;

    const match = HEADING_RE.exec(line);
    if (!match) continue;

    const captured = match[1];
    if (captured === undefined) continue;
    const text = captured.replace(CLOSING_HASHES_RE, "").trim();
    if (text) return text;
  }

  return undefined;
}

/** タイトルと、その出どころ。 */
export interface PageTitle {
  title: string;
  /** タイトルを本文の見出しから取ったか。true なら本文が h1 を描く。 */
  fromBody: boolean;
}

/** 本文の見出し。Cosense は 1 行目、Markdown は最初の h1。`.ln` は本文を持たない。 */
function pageHeading(body: string, format: PageFormat): string | undefined {
  if (format === "cosense") return cosenseTitle(body);
  if (format === "link") return undefined;
  return markdownTitle(body);
}

/** 表示用のタイトル。本文の見出し > frontmatter > ファイル名。 */
export function resolveTitle(
  input: {
    /** 本文の見出し。無ければ `undefined`。 */
    heading?: string;
    frontmatterTitle?: string;
  },
  fallback: string,
): PageTitle {
  const heading = input.heading?.trim();
  if (heading) return { title: heading, fromBody: true };

  return { title: input.frontmatterTitle?.trim() || fallback, fromBody: false };
}

/** 表示用のタイトル。本文の見出し > frontmatter > ファイル名。 */
export function pageTitle(
  body: string,
  format: PageFormat,
  frontmatterTitle: string | undefined,
  fallback: string,
): PageTitle {
  return resolveTitle({ heading: pageHeading(body, format), frontmatterTitle }, fallback);
}

/** 拡張子を除いたファイル名。MDX の id はドットが落ちるので filePath を優先する。 */
export function fileStem(filePath: string): string {
  const name = filePath.split(/[\\/]/).at(-1) ?? filePath;
  return name.replace(PAGE_EXTENSION, "");
}

/** URL の slug。frontmatter > ファイル名。前後の `/` は落とす。 */
export function resolveSlug(explicit: string | undefined, fallback: string): string {
  return trimSlashes(explicit?.trim() ?? "") || fallback;
}

/** `02_scraps` → `Scraps`、`01_diary` → `Diary`。 */
export function sectionLabel(section: string): string {
  const label = section.replace(ORDER_PREFIX, "").replace(/[_-]+/g, " ").trim();
  if (!label) return section;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function createLocalizeImage(
  contentSourceDirs: () => string[],
  media: Media = createMedia(),
) {
  const sourceCache = new Map<string, string | null>();
  let sourceIndex: Map<string, string> | undefined;

  function ingestContentMedia(name: string): void {
    if (!/^[a-f0-9]{24}(?:-\d+q\d+)?\.[a-z0-9]+$/.test(name)) return;

    const target = path.join(media.root, name);
    if (existsSync(target)) return;

    for (const dir of contentSourceDirs()) {
      const source = path.join(dir, "_media", name);
      try {
        if (!statSync(source).isFile()) continue;
        mkdirSync(media.root, { recursive: true });
        copyFileSync(source, target);
        return;
      } catch {
        continue;
      }
    }
  }

  function contentMediaSource(name: string): string | undefined {
    const key = name.slice(0, name.lastIndexOf("."));
    const cached = sourceCache.get(key);
    if (cached !== undefined) return cached ?? undefined;

    for (const dir of contentSourceDirs()) {
      try {
        const raw = readFileSync(path.join(dir, "_media", `${key}.json`), "utf8");
        const parsed: unknown = JSON.parse(raw);
        const source =
          isRecord(parsed) && typeof parsed.source === "string" ? parsed.source : undefined;
        sourceCache.set(key, source ?? null);
        return source;
      } catch {
        continue;
      }
    }

    sourceCache.set(key, null);
    return undefined;
  }

  /**
   * `_media/<hash>.json` の `source` から、元 URL → ローカル名を引く。
   *
   * 本文は Cosense の元 URL のまま持ち、配信時にだけローカルへ差し替える。
   * これで `:/media/...` を本文に書き戻す必要がなくなる。
   */
  function buildSourceIndex(): Map<string, string> {
    const index = new Map<string, string>();
    for (const dir of contentSourceDirs()) {
      const mediaDir = path.join(dir, "_media");
      let entries: string[];
      try {
        entries = readdirSync(mediaDir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.endsWith(".json")) continue;
        const key = entry.slice(0, -5);
        if (!/^[a-f0-9]{24}$/.test(key)) continue;
        let source: unknown;
        try {
          const parsed: unknown = JSON.parse(readFileSync(path.join(mediaDir, entry), "utf8"));
          source = isRecord(parsed) ? parsed.source : undefined;
        } catch {
          continue;
        }
        if (typeof source !== "string" || !source) continue;
        const local = entries.find(
          (candidate) => candidate.startsWith(`${key}.`) && !candidate.endsWith(".json"),
        );
        if (local && !index.has(source)) index.set(source, local);
      }
    }
    return index;
  }

  function contentMediaName(src: string): string | undefined {
    sourceIndex ??= buildSourceIndex();
    return sourceIndex.get(src) ?? sourceIndex.get(src.replace(/[?#].*$/, ""));
  }

  return async function localizeImage(src: string): Promise<ResolvedImage | null> {
    if (src.startsWith("/media/")) {
      const name = path.basename(src);
      ingestContentMedia(name);
      return media.resolveMedia(src, contentMediaSource(name));
    }

    // 本文が Cosense の元 URL のままでも、sidecar があればローカル配信する。
    const name = contentMediaName(src);
    if (!name) return { src };
    ingestContentMedia(name);
    return media.resolveMedia(`/media/${name}`, src);
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface LocalImageIndex {
  resolveLocal(url: string, fileURL: URL | undefined): string | undefined;
}

export interface PageSummaryInput {
  body: string;
  format: PageFormat;
  title: string;
  filePath: string;
  relativePath: string;
  data: Record<string, unknown>;
  images: LocalImageIndex;
}

export interface PageSummary {
  summary: string;
  thumbnail?: string;
  section: string;
}

/** summary / thumbnail / section の優先順位を一箇所に集める。 */
export function resolvePageSummary(input: PageSummaryInput): PageSummary {
  const { body, format, title, filePath, relativePath, data, images } = input;
  const explicitSummary = typeof data.summary === "string" ? data.summary.trim() : "";
  const plain = stripBareUrls(
    format === "cosense" ? cosensePlainText(body) : markdownPlainText(body),
  );
  const summary = explicitSummary || (plain && plain !== title ? truncateExcerpt(plain) : "");

  const fileURL = pathToFileURL(filePath) as unknown as URL;
  const explicitThumbnail = typeof data.thumbnail === "string" ? data.thumbnail.trim() : undefined;
  const thumbnail = explicitThumbnail
    ? (images.resolveLocal(explicitThumbnail, fileURL) ?? safeImageUrl(explicitThumbnail))
    : firstContentImage(body, format === "cosense", (url) => images.resolveLocal(url, fileURL));

  const section =
    typeof data.section === "string"
      ? data.section.trim()
      : relativePath.includes("/")
        ? (relativePath.split("/")[0] ?? "")
        : "";

  return { summary, thumbnail, section };
}
