import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { Renderer } from "@takumi-rs/core";
import { render, setGlyphCacheMaxBytes } from "takumi-js";
import { OG_THEME } from "./theme";
import { pageInfo, type PageEntry } from "../content/pages";
import { SITE_DESCRIPTION, SITE_HOST, SITE_LANGUAGE, SITE_NAME } from "../site";

const FONT_FAMILY = "Noto Sans JP";
const TITLE_MAX_CHARS = 48;
const GLYPH_CACHE_BYTES = 64 * 1024 * 1024;

/**
 * 描画オプション。画像の見た目の一部なので、URL の hash に含める。
 * renderer は実体なので含めない。
 */
export const OG_RENDER_OPTIONS = {
  width: 1200,
  height: 630,
  format: "png" as const,
  lang: SITE_LANGUAGE,
  emoji: "from-font" as const,
  fontFamilies: [FONT_FAMILY],
};

const TITLE_SIZE_STEPS = [
  { max: 12, size: 104 },
  { max: 20, size: 84 },
  { max: 28, size: 72 },
  { max: 36, size: 60 },
] as const;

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
export const RENDERER_FINGERPRINT = [
  "takumi-js",
  "@takumi-rs/core",
  "@fontsource-variable/noto-sans-jp",
]
  .map((name) => `${name}@${packageVersion(name) ?? "unknown"}`)
  .join(";");

/** `name` のパッケージが入っている版。解決できなければ undefined。 */
function packageVersion(name: string): string | undefined {
  try {
    let dir = path.dirname(require.resolve(name));
    while (true) {
      const file = path.join(dir, "package.json");
      if (existsSync(file)) {
        const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: string; version?: string };
        if (pkg.name === name) return pkg.version;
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

export async function renderOgImage(entry: PageEntry): Promise<Uint8Array> {
  await acquireRenderSlot();
  try {
    return await renderOgImageNow(entry);
  } finally {
    releaseRenderSlot();
  }
}

async function renderOgImageNow(entry: PageEntry): Promise<Uint8Array> {
  const renderer = await getRenderer();
  const png = await render(ogHtml(entry), { ...OG_RENDER_OPTIONS, renderer });

  return png;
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
    unicode = JSON.parse(await readFile(fontIndex, "utf8")) as Record<string, string>;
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

export function ogHtml(entry: PageEntry): string {
  const title = clipTitle(cleanTitle(pageInfo(entry).title));
  const source = pageInfo(entry).section.toUpperCase();
  const fontSize = titleFontSize(title);
  const breakAll = /[A-Za-z0-9_./:%?&=#-]{24,}/.test(title);

  return `<!doctype html>
<html lang="${SITE_LANGUAGE}">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; }
  body {
    display: flex;
    align-items: center;
    justify-content: center;
    background: ${OG_THEME.background};
    color: ${OG_THEME.text};
    font-family: "${FONT_FAMILY}";
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 1040px;
    height: 470px;
    padding: 64px;
    border: 2px solid ${OG_THEME.border};
    border-radius: 32px;
    background: ${OG_THEME.surface};
    box-shadow: ${OG_THEME.shadow};
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 30px;
    line-height: 1;
  }
  .site { font-weight: 700; }
  .source {
    color: ${OG_THEME.accent};
    font-size: 24px;
    font-weight: 600;
    letter-spacing: 0.08em;
  }
  .title {
    display: flex;
    flex: 1;
    align-items: center;
    overflow: hidden;
    font-size: ${fontSize}px;
    font-weight: 700;
    line-height: 1.1;
    word-break: ${breakAll ? "break-all" : "normal"};
  }
  .title span { display: block; }
  .bottom {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    color: ${OG_THEME.muted};
    font-size: 26px;
    line-height: 1;
  }
  .accent { color: ${OG_THEME.accent}; font-weight: 600; }
</style>
</head>
<body>
  <div class="card">
    <div class="top">
      <span class="site">${escapeHtml(SITE_NAME)}</span>
      <span class="source">${escapeHtml(source)}</span>
    </div>
    <div class="title"><span>${escapeHtml(title)}</span></div>
    <div class="bottom">
      <span class="accent">${escapeHtml(SITE_HOST)}</span>
      <span>${escapeHtml(SITE_DESCRIPTION)}</span>
    </div>
  </div>
</body>
</html>`;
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

function titleFontSize(value: string): number {
  const length = Array.from(value).length;
  return TITLE_SIZE_STEPS.find((step) => length <= step.max)?.size ?? 52;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}
