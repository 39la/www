import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { configureLinkCards } from "@saqula/link-cards";
import { configureMedia, flushMediaMetadata, mediaProfile, rewriteHtmlImages } from "@saqula/media";
import { createOg, type OgRenderer } from "@saqula/og";
import { generateOgImages, resolveOgImageOptions } from "@ox-content/vite-plugin";
import sharp from "sharp";
import { localizeImage } from "./content";

configureMedia({ cacheDir: path.resolve(".cache/media") });
configureLinkCards({ cacheDir: path.resolve(".cache/links") });

const used = new Set<string>();
let registered = false;

async function copyUsed(): Promise<void> {
  const source = path.resolve(".cache/media");
  const target = path.resolve("dist/media");
  if (!existsSync(source)) return;

  await cp(source, target, { recursive: true });
  const names = new Set([...used].map((pathname) => path.basename(pathname)));
  await Promise.all(
    (await readdir(target))
      .filter((name) => !names.has(name))
      .map((name) => rm(path.join(target, name), { force: true })),
  );
}

export async function rewriteMedia(html: string): Promise<string> {
  const { html: next, used: pageUsed } = await rewriteHtmlImages(html, localizeImage);
  for (const pathname of pageUsed) used.add(pathname);

  if (!registered) {
    registered = true;
    process.once("beforeExit", () => {
      if (process.env.OX_PROFILE === "1") {
        const p = mediaProfile();
        console.log(
          `[profile:media] calls=${p.calls} withImages=${p.withImages} images=${p.images} parse=${p.parse.toFixed(0)}ms resolve=${p.resolve.toFixed(0)}ms serialize=${p.serialize.toFixed(0)}ms variants=${p.variants} cache=${p.cache} meta=${p.meta.toFixed(0)}ms check=${p.check.toFixed(0)}ms encode=${p.encode.toFixed(0)}ms`,
        );
      }
      flushMediaMetadata()
        .then(copyUsed)
        .catch((error) => console.error(`[media] copy failed: ${String(error)}`));
    });
  }

  return next;
}

const OG_RENDER_ROOT = path.resolve(".cache/og-render");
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

const OG_OPTIONS = resolveOgImageOptions({
  renderer: "takumi",
  cache: false,
  template: TEMPLATE_PATH,
  takumi: { fonts: FONT_FILES, systemFontFallback: true },
});

const renderOgImage: OgRenderer = async ({ title, description, siteName }) => {
  const key = createHash("sha1")
    .update(`${title}\n${description ?? ""}\n${siteName}\n${TEMPLATE_HASH}`)
    .digest("hex")
    .slice(0, 16);
  const pngPath = path.join(OG_RENDER_ROOT, `${key}.png`);

  await mkdir(OG_RENDER_ROOT, { recursive: true });
  const [result] = await generateOgImages(
    [{ props: { title, description, siteName }, outputPath: pngPath }],
    OG_OPTIONS,
    process.cwd(),
  );

  if (result?.error) throw new Error(result.error);

  const png = await readFile(pngPath);
  const webp = await sharp(png).webp({ lossless: true }).toBuffer();
  return new Uint8Array(webp);
};

const renderOgImageCached = createOg({
  renderer: renderOgImage,
  cacheKey: TEMPLATE_HASH,
  cacheDir: path.resolve(".cache/og"),
});

export async function renderOg(
  title: string,
  description: string | undefined,
  siteName: string,
): Promise<Uint8Array> {
  return renderOgImageCached({ title, description, siteName });
}
