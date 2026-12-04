import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VISIBILITY_LINKS, VISIBILITY_MEDIA } from "@saqula/content";
import { CONTENT_FORMATS, PAGE_FORMATS, PAGE_TYPES } from "@saqula/content/formats";
import { visibilityInputSchema } from "../src/lib/site/visibility-schema";
import { registeredEmbedProviders } from "../src/lib/links/embeds";
import { EMBED_PROVIDERS } from "../src/lib/links/embeds/types";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const sourceRoots = [
  "packages/app/src",
  "packages/app/scripts",
  "packages/content/src",
  "packages/satteri-dialects/src",
  "scripts",
];
const sourceExtensions = new Set([".ts", ".tsx", ".astro"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(relative);
    return sourceExtensions.has(path.extname(entry.name)) ? [relative] : [];
  });
}

describe("型の迂回を禁止する", () => {
  test("as unknown as / @ts-ignore / any を使わない", () => {
    const forbidden = [
      /\bas unknown as\b/u,
      /@ts-(?:ignore|expect-error)\b/u,
      /:\s*any\b/u,
      /<any>/u,
    ];
    const violations: string[] = [];

    for (const file of sourceRoots.flatMap(sourceFiles)) {
      const source = readFileSync(path.join(root, file), "utf8");
      for (const pattern of forbidden) {
        if (pattern.test(source)) violations.push(`${file}: ${pattern}`);
      }
    }

    expect(violations).toEqual([]);
  });
});

describe("単一情報源と実行時の値が一致する", () => {
  test("PageFormat はすべて拡張子を持つ", () => {
    const formats = new Set(PAGE_TYPES.map(({ format }) => format));
    expect([...formats].sort()).toEqual([...PAGE_FORMATS].sort());
  });

  test("ContentFormat は PageFormat の md 以外と一致する", () => {
    const pageContentFormats = PAGE_FORMATS.filter((format) => format !== "mdx");
    expect([...CONTENT_FORMATS]).toEqual(pageContentFormats);
  });

  test("EmbedProvider は登録済みの provider と一致する", () => {
    expect([...registeredEmbedProviders()].sort()).toEqual([...EMBED_PROVIDERS].sort());
  });

  test("visibility の zod enum は公開している literal と一致する", () => {
    for (const links of VISIBILITY_LINKS) {
      expect(visibilityInputSchema.safeParse({ links }).success).toBe(true);
    }
    for (const media of VISIBILITY_MEDIA) {
      expect(visibilityInputSchema.safeParse({ media }).success).toBe(true);
    }

    expect(visibilityInputSchema.safeParse({ links: "unknown" }).success).toBe(false);
    expect(visibilityInputSchema.safeParse({ media: "unknown" }).success).toBe(false);
  });
});
