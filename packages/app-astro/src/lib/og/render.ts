import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { Renderer } from "@takumi-rs/core";
import { escapeHtml } from "@cosense-toolbox/parser/html";
import { render, setGlyphCacheMaxBytes } from "takumi-js";
import { pageInfo, type PageEntry } from "../pages";
import { SITE_HOST, SITE_LANGUAGE, SITE_NAME } from "../site";

/**
 * 配信する OG 画像の形式。
 *
 * 形式も含めて `OG_RENDER_OPTIONS` が URL の hash に入るので、ここを変えれば
 * 全ページの `og:image` が自然に別 URL になる。版を手で上げる必要はない。
 *
 * 形式の選定理由は docs/proposals/asset-pipeline.md。WebP lossless は
 * 文字が劣化せず、PNG より小さく、takumi が追加依存なしで出せる。
 */
export const OG_IMAGE = {
  format: "webp",
  mime: "image/webp",
  extension: "webp",
  width: 1200,
  height: 630,
} as const;

/**
 * OGP カードの固定テーマ。
 *
 * OGP 画像はサイトのパレットに追従させず、共有されたときの見た目を固定する。
 * 紙と青の 2 色だけ。半透明・グレー・第三色は使わず、階層は大きさと面で作る。
 * ここを変えると生成される HTML が変わり、画像の内容も変わる。
 */
const OG_THEME = {
  paper: "#d6d7dc",
  blue: "#1463e4",
} as const;

const FONT_FAMILY = "Noto Sans JP";
const TITLE_MAX_CHARS = 45;
const GLYPH_CACHE_BYTES = 64 * 1024 * 1024;

/** 左に置く青い正方形。1200×630 の左端に付く。 */
const TILE = 630;
const TILE_PADDING = 50;
const TILE_CONTENT = TILE - TILE_PADDING * 2;
const MAX_TITLE_LINES = 3;
const TITLE_SIZE_MAX = 86;
const TITLE_SIZE_MIN = 32;
/** 行幅の見積もりに余裕を持たせ、ブラウザ側で折り返されないようにする。 */
const TITLE_SAFETY = 0.96;

/**
 * 描画オプション。画像の見た目の一部なので、URL の hash に含める。
 * renderer は実体なので含めない。
 *
 * WebP は `quality` も `lossless` も渡さなければ lossless になるが、
 * 意図を hash に残すために明示する。
 */
const OG_RENDER_OPTIONS = {
  width: OG_IMAGE.width,
  height: OG_IMAGE.height,
  format: OG_IMAGE.format,
  lossless: true,
  lang: SITE_LANGUAGE,
  emoji: "from-font" as const,
  fontFamilies: [FONT_FAMILY],
};

const require = createRequire(import.meta.url);
const fontPackageDir = path.dirname(
  require.resolve("@fontsource-variable/noto-sans-jp/package.json"),
);

/**
 * 見た目を左右する外部要素の版。
 *
 * 手で持つ定数にすると上げ忘れるので、実際に入っているパッケージから取る。
 * どれかが変われば画像の URL も変わり、下流のキャッシュも剥がれる。
 */
const RENDERER_FINGERPRINT = ["takumi-js", "@takumi-rs/core", "@fontsource-variable/noto-sans-jp"]
  .map((name) => `${name}@${packageVersion(name) ?? "unknown"}`)
  .join(";");

/** `name` のパッケージが入っている版。解決できなければ undefined。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function packageVersion(name: string): string | undefined {
  try {
    let dir = path.dirname(require.resolve(name));
    while (true) {
      const file = path.join(dir, "package.json");
      if (existsSync(file)) {
        const pkg: unknown = JSON.parse(readFileSync(file, "utf8"));
        if (isRecord(pkg) && pkg.name === name && typeof pkg.version === "string") {
          return pkg.version;
        }
      }

      const parent = path.dirname(dir);
      if (parent === dir) return undefined;
      dir = parent;
    }
  } catch {
    return undefined;
  }
}

let rendererPromise: Promise<Renderer> | undefined;

// ネイティブレンダラは同時に叩ける。ビルドのバッチ生成と dev の
// オンデマンド生成で同じ上限を使い、リクエストが増えても暴走しないようにする。
const OG_CONCURRENCY = 8;
let active = 0;
const waiters: (() => void)[] = [];

async function acquireRenderSlot(): Promise<void> {
  if (active < OG_CONCURRENCY) {
    active += 1;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  active += 1;
}

function releaseRenderSlot(): void {
  active -= 1;
  waiters.shift()?.();
}

export async function renderOgMarkup(html: string): Promise<Uint8Array> {
  await acquireRenderSlot();
  try {
    const renderer = await getRenderer();
    return await render(html, { ...OG_RENDER_OPTIONS, renderer });
  } finally {
    releaseRenderSlot();
  }
}

async function getRenderer(): Promise<Renderer> {
  rendererPromise ??= createRenderer();
  return rendererPromise;
}

async function createRenderer(): Promise<Renderer> {
  setGlyphCacheMaxBytes(GLYPH_CACHE_BYTES);

  const fonts = await loadFonts();
  const renderer = new Renderer();

  for (const font of fonts) {
    await renderer.registerFont(font);
  }

  return renderer;
}

async function loadFonts() {
  const fontIndex = path.join(fontPackageDir, "unicode.json");

  let unicode: Record<string, string>;
  try {
    const parsed: unknown = JSON.parse(await readFile(fontIndex, "utf8"));
    if (!isRecord(parsed)) {
      throw new Error("unicode.json はオブジェクトにしてください");
    }
    unicode = Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch (error) {
    throw new Error(`OG 用フォントの index を読めません: ${fontIndex}`, { cause: error });
  }

  return Promise.all(
    Object.entries(unicode).map(async ([key, range]) => {
      const subset = key.startsWith("[") ? key.slice(1, -1) : key;
      const file = path.join(fontPackageDir, "files", `noto-sans-jp-${subset}-wght-normal.woff2`);

      let data: Buffer;
      try {
        data = await readFile(file);
      } catch (error) {
        throw new Error(`OG 用フォントがありません: ${file}`, { cause: error });
      }

      return {
        name: FONT_FAMILY,
        data,
        unicodeRange: parseUnicodeRange(range),
      };
    }),
  );
}

function parseUnicodeRange(spec: string): [number, number][] {
  return spec
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [startText, endText] = part.replace(/^U\+/i, "").split("-");
      const start = Number.parseInt(startText ?? "", 16);
      const end = endText ? Number.parseInt(endText, 16) : start;
      return [start, end] as [number, number];
    })
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end));
}

/**
 * OGP カード。`docs/proposals/og-layouts/05-left` のレイアウト。
 *
 * 左端の 630 の青い正方形に題を 3 行まで詰め、下にドメインを置く。
 * 右は紙の空白だけ。文字は題とドメイン、色は紙と青の 2 色。
 */
export function ogHtml(entry: PageEntry): string {
  return ogMarkup(pageInfo(entry).title);
}

/** サイト共通の OG。トップ・404・oEmbed が使う。 */
export function siteOgHtml(): string {
  return ogMarkup(SITE_NAME);
}

/**
 * OGP 画像のファイル名。
 *
 * 実際に描画する HTML そのものと、描画オプション・レンダラ／フォントの実版から
 * 決まる。テンプレート・テーマ・サイト情報のどれを変えても名前が変わるので、
 * 手で上げる版は持たない。
 */
export function ogNameForHtml(html: string): string {
  return createHash("sha1")
    .update(html)
    .update("\n")
    .update(JSON.stringify(OG_RENDER_OPTIONS))
    .update("\n")
    .update(RENDERER_FINGERPRINT)
    .digest("hex")
    .slice(0, 16);
}

function ogMarkup(rawTitle: string): string {
  const title = clipTitle(cleanTitle(rawTitle));
  const { size, lines } = fitTitle(title);

  return `<!doctype html>
<html lang="${SITE_LANGUAGE}">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; }
  body {
    position: relative;
    display: flex;
    overflow: hidden;
    background: ${OG_THEME.paper};
    color: ${OG_THEME.blue};
    font-family: "${FONT_FAMILY}";
  }
  .tile {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: ${TILE}px;
    height: ${TILE}px;
    padding: ${TILE_PADDING}px;
    background: ${OG_THEME.blue};
    color: ${OG_THEME.paper};
  }
  .title {
    max-width: ${TILE_CONTENT}px;
    font-size: ${size}px;
    font-weight: 700;
    line-height: 1.03;
    letter-spacing: -0.02em;
  }
  .title span {
    display: block;
    white-space: nowrap;
  }
  .domain {
    font-size: 24px;
    font-weight: 500;
    letter-spacing: 0.06em;
    line-height: 1;
  }
</style>
</head>
<body>
  <div class="tile">
    <div class="title">${lines.map((line) => `<span>${escapeHtml(line)}</span>`).join("")}</div>
    <div class="domain">${escapeHtml(SITE_HOST)}</div>
  </div>
</body>
</html>`;
}

/** 使える最大の文字サイズで、3 行に収まる組み方を探す。 */
function fitTitle(title: string): { size: number; lines: string[] } {
  for (let size = TITLE_SIZE_MAX; size >= TITLE_SIZE_MIN; size -= 2) {
    const budget = (TILE_CONTENT * TITLE_SAFETY) / size;
    const lines = breakLines(title, budget);
    if (!lines || lines.length > MAX_TITLE_LINES) continue;

    // 最後の行が 1 文字だけ、のような偏った折り方は避けて、もう一段小さくする。
    const last = lineWidth(lines.at(-1) ?? "");
    if (lines.length > 1 && last < budget * 0.35) continue;

    return { size, lines };
  }

  // ここまで来るのは想定より長い題だけ。入るところまで切って 3 行に収める。
  const trimmed = title.endsWith("…") ? title.slice(0, -1) : title;
  const chars = Array.from(trimmed);
  const budget = (TILE_CONTENT * TITLE_SAFETY) / TITLE_SIZE_MIN;

  for (let length = chars.length - 1; length > 0; length -= 1) {
    const lines = breakLines(`${chars.slice(0, length).join("")}…`, budget);
    if (lines && lines.length <= MAX_TITLE_LINES) return { size: TITLE_SIZE_MIN, lines };
  }

  return { size: TITLE_SIZE_MIN, lines: [title] };
}

const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "word" })
    : undefined;

/**
 * 行に折る。幅は全角 1em・半角 0.55em の概算。
 *
 * 日本語の語の切れ目（Intl.Segmenter）で折り、行頭に句読点が来ないようにする。
 * 1 行に入らない語だけ文字単位に割る。
 */
function breakLines(text: string, budget: number): string[] | undefined {
  const segments = segmenter
    ? [...segmenter.segment(text)].map((part) => part.segment)
    : Array.from(text);

  const lines: string[] = [];
  let current = "";
  let width = 0;

  const push = (): void => {
    lines.push(current.trim());
    current = "";
    width = 0;
  };

  for (const segment of segments) {
    const segmentWidth = lineWidth(segment);

    if (width > 0 && width + segmentWidth > budget) {
      // 「、」や「）」は行頭に置かず、少しはみ出しても前の行に付ける。
      if (isNoLineStart(segment[0] ?? "")) {
        current += segment;
        push();
        continue;
      }
      push();
    }

    if (segmentWidth > budget) {
      // 1 行に入らない語は文字単位で詰める。
      for (const char of Array.from(segment)) {
        const charSize = charWidth(char);
        if (width > 0 && width + charSize > budget) push();
        current += char;
        width += charSize;
      }
      continue;
    }

    current += segment;
    width += segmentWidth;
  }

  if (current) push();
  if (lines.length > MAX_TITLE_LINES) return undefined;
  return lines;
}

function lineWidth(line: string): number {
  return Array.from(line).reduce((width, char) => width + charWidth(char), 0);
}

/** 概算の字幅（em）。 */
function charWidth(char: string): number {
  if (char === " ") return 0.3;
  if (/[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(char)) return 1;
  if (/[A-Z0-9]/.test(char)) return 0.62;
  return 0.55;
}

function isNoLineStart(char: string): boolean {
  return "、。，．：；！？」』）】".includes(char);
}

function cleanTitle(value: string): string {
  const cleaned = value
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\uFE0F|\u200D|\u20E3/gu, "")
    .replace(/\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || SITE_NAME;
}

function clipTitle(value: string): string {
  const chars = Array.from(value);
  if (chars.length <= TITLE_MAX_CHARS) return value;
  return `${chars.slice(0, TITLE_MAX_CHARS).join("")}…`;
}
