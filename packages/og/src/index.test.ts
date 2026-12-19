import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createOg } from "./index";

const roots: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "saqula-og-"));
  roots.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const valid = (bytes: Uint8Array): boolean =>
  bytes.length >= 2 && bytes[0] === 0x52 && bytes[1] === 0x49;

describe("createOg", () => {
  test("同じリクエストの同時ミスは1回だけ描画する", async () => {
    const cacheDir = await tempDir();
    let renders = 0;
    const og = createOg<{ title: string }>({
      cacheDir,
      digest: (request) => request.title,
      validate: valid,
      renderer: async () => {
        renders += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return new Uint8Array([0x52, 0x49, renders]);
      },
    });

    const results = await Promise.all(
      Array.from({ length: 8 }, () => og.render({ title: "same" })),
    );

    expect(renders).toBe(1);
    expect(new Set(results.map((result) => result.fileName)).size).toBe(1);
    expect(results[0]?.bytes[2]).toBe(1);

    await og.render({ title: "same" });
    expect(renders).toBe(1);
    expect(await readdir(cacheDir)).toEqual([results[0]!.fileName]);
  });

  test("壊れたキャッシュは検証で落として描き直す", async () => {
    const cacheDir = await tempDir();
    let renders = 0;
    const og = createOg<{ title: string }>({
      cacheDir,
      digest: (request) => request.title,
      validate: valid,
      renderer: async () => {
        renders += 1;
        return new Uint8Array([0x52, 0x49, renders]);
      },
    });

    const name = og.fileName({ title: "broken" });
    await writeFile(path.join(cacheDir, name), "broken");
    const image = await og.render({ title: "broken" });

    expect(renders).toBe(1);
    expect(image.bytes[2]).toBe(1);
    expect(image.fileName).toBe(name);
  });

  test("prune は管理下のファイルだけを消し、別サービスや利用者のファイルは残す", async () => {
    const cacheDir = await tempDir();
    const og = createOg<{ title: string }>({
      cacheDir,
      digest: (request) => request.title,
      validate: valid,
      renderer: async () => new Uint8Array([0x52, 0x49]),
    });

    const kept = await og.render({ title: "keep" });
    const dropped = await og.render({ title: "drop" });
    await mkdir(path.join(cacheDir, "nested"), { recursive: true });
    await writeFile(path.join(cacheDir, "other.png"), "other");
    await writeFile(path.join(cacheDir, "user.txt"), "user");
    await writeFile(path.join(cacheDir, `${dropped.fileName}.123.abcdef.tmp`), "tmp");

    const result = await og.prune([kept.fileName]);

    expect(result.removed).toBe(2);
    expect((await readdir(cacheDir)).sort()).toEqual(
      ["nested", kept.fileName, "other.png", "user.txt"].sort(),
    );
  });

  test("digest が違えば別のファイル名になる", async () => {
    const cacheDir = await tempDir();
    const og = createOg<{ title: string }>({
      cacheDir,
      digest: (request) => request.title,
      renderer: async () => new Uint8Array([0x52, 0x49]),
    });

    expect(og.fileName({ title: "a" })).not.toBe(og.fileName({ title: "b" }));
  });
});
