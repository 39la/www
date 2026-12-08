import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { generateOgImages, resolveOgImageOptions } from "@ox-content/vite-plugin";
import sharp from "sharp";

const OG_ROOT = path.resolve(".cache/og");
const TEMPLATE_PATH = path.resolve("og-template.ts");
const TEMPLATE_HASH = createHash("sha1")
  .update(readFileSync(TEMPLATE_PATH))
  .digest("hex")
  .slice(0, 8);
const require = createRequire(import.meta.url);
const FONT_DIR = path.dirname(require.resolve("@fontsource-variable/noto-sans-jp/package.json"));
const FONT_FAMILY = "Noto Sans JP";
const FONT_FILES = readdirSync(path.join(FONT_DIR, "files"))
  .filter((name) => name.startsWith("noto-sans-jp-") && name.endsWith("-wght-normal.woff2"))
  .map((name) => ({
    path: path.join(FONT_DIR, "files", name),
    name: FONT_FAMILY,
    weight: 700 as const,
  }));

const OPTIONS = resolveOgImageOptions({
  renderer: "takumi",
  cache: false,
  template: TEMPLATE_PATH,
  takumi: { fonts: FONT_FILES, systemFontFallback: true },
});

export async function renderOg(
  title: string,
  description: string | undefined,
  siteName: string,
): Promise<Uint8Array> {
  const key = createHash("sha1")
    .update(`${title}\n${description ?? ""}\n${siteName}\n${TEMPLATE_HASH}`)
    .digest("hex")
    .slice(0, 16);
  const webpPath = path.join(OG_ROOT, `${key}.webp`);

  if (existsSync(webpPath)) return new Uint8Array(await readFile(webpPath));

  await mkdir(OG_ROOT, { recursive: true });
  const pngPath = path.join(OG_ROOT, `${key}.png`);
  const [result] = await generateOgImages(
    [{ props: { title, description, siteName }, outputPath: pngPath }],
    OPTIONS,
    process.cwd(),
  );

  if (result?.error) throw new Error(result.error);

  const png = await readFile(pngPath);
  const webp = await sharp(png).webp({ lossless: true }).toBuffer();
  await writeFile(webpPath, webp);
  return new Uint8Array(webp);
}
