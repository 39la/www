import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadPages } from "../src";

const roots: string[] = [];

async function createSite(files: Record<string, string>, config: unknown): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "saqula-loader-"));
  roots.push(root);

  await writeFile(path.join(root, "site.config.json"), JSON.stringify(config));

  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }

  return root;
}

afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

describe("loadPages の可視性と ignore", () => {
  test("build: false のページと .contentignore のページを含めない", async () => {
    const root = await createSite(
      {
        "content/visible.md": "# Visible\n",
        "content/private.md": "---\nvisibility:\n  build: false\n---\n\n# Private\n",
        "content/ignored/ignored.md": "# Ignored\n",
        "content/.contentignore": "ignored/\n",
      },
      {
        site: { url: "https://example.com", name: "test" },
        content: {
          sources: [
            {
              name: "notes",
              dir: "content",
              include: ["**/*.md"],
              ignoreFiles: [".contentignore"],
            },
          ],
        },
      },
    );

    const { pages } = await loadPages(root);

    expect(pages.map((page) => page.relativePath)).toEqual(["visible.md"]);
  });

  test("区間の visibility を本文から外し、raw 用のソースには [redacted] を残す", async () => {
    const root = await createSite(
      {
        "content/visible.md": [
          "---",
          "title: Visible",
          "---",
          "# Visible",
          "",
          "before",
          "",
          "<!-- visibility:private -->",
          "",
          "secret",
          "",
          "<!-- /visibility:private -->",
          "",
          "after",
          "",
        ].join("\n"),
      },
      {
        site: { url: "https://example.com", name: "test" },
        content: {
          sources: [
            {
              name: "notes",
              dir: "content",
              include: ["**/*.md"],
              ignoreFiles: [".contentignore"],
            },
          ],
          visibility: {
            markers: {
              private: { render: false },
            },
          },
        },
      },
    );

    const [page] = (await loadPages(root)).pages;

    expect(page?.body).not.toContain("secret");
    expect(page?.body).not.toContain("visibility:private");
    expect(page?.body).toContain("after");

    expect(page?.source).not.toContain("secret");
    expect(page?.source).not.toContain("visibility:private");
    expect(page?.source).toContain("[redacted]");
    expect(page?.source).toContain("title: Visible");
    expect(page?.redactedLines).toBeGreaterThan(0);
  });
});
