import { existsSync } from "node:fs";
import { cp, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { localizeImage } from "../content/media";
import { flushMediaMetadata, mediaProfile, rewriteHtmlImages } from "@saqula/app-core/media/render";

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
