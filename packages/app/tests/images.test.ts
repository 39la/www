import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { ContentSource } from "../src/lib/site/config";
import { createContentImageIndex } from "../src/lib/content/images";

const workspace = path.resolve(import.meta.dir, "../../..");
const sandbox = path.join(workspace, ".tmp", "images-test");

let root = "";

beforeEach(async () => {
  await fs.mkdir(sandbox, { recursive: true });
  root = await fs.mkdtemp(path.join(sandbox, "case-"));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function write(file: string, body: string | Uint8Array): Promise<void> {
  const full = path.join(root, file);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, body);
}

function png(seed: string): Uint8Array {
  const tail = new TextEncoder().encode(seed);
  const bytes = new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    0x00,
    0x00,
    0x00,
    0x0d,
    0x49,
    0x48,
    0x44,
    0x52,
    ...tail,
  ]);
  return bytes;
}

function mediaPath(seed: string): string {
  const hash = createHash("sha256").update(png(seed)).digest("hex").slice(0, 24);
  return `/media/${hash}.png`;
}

function fileURL(file: string): URL {
  return pathToFileURL(path.join(root, file));
}

async function index() {
  const source: ContentSource = { name: "test", dir: root };
  return createContentImageIndex([source]);
}

describe("resolveAttachment", () => {
  test("ベース名とパスの両方で解決する", async () => {
    await write("a/photo.png", png("a/photo.png"));
    const images = await index();

    expect(images.resolveAttachment("photo.png")).toBe(mediaPath("a/photo.png"));
    expect(images.resolveAttachment("a/photo.png")).toBe(mediaPath("a/photo.png"));
  });

  test("拡張子を省いても解決する", async () => {
    await write("a/photo.png", png("a/photo.png"));
    expect((await index()).resolveAttachment("a/photo")).toBe(mediaPath("a/photo.png"));
  });

  test("大文字小文字と NFC の差を吸収する", async () => {
    await write("a/PHOTO.PNG", png("a/PHOTO.PNG"));
    await write("a/post.md", "");
    const images = await index();

    expect(images.resolveAttachment("photo.png")).toBe(mediaPath("a/PHOTO.PNG"));
    expect(images.resolveLocal("./photo.png", fileURL("a/post.md"))).toBe(mediaPath("a/PHOTO.PNG"));
  });

  test("パーセントエンコードと NFC を吸収する", async () => {
    await write("a/画像 1.png", png("a/画像 1.png"));
    const images = await index();

    expect(images.resolveAttachment("a/画像 1.png")).toBe(mediaPath("a/画像 1.png"));
    expect(images.resolveAttachment("a/%E7%94%BB%E5%83%8F%201.png")).toBe(
      mediaPath("a/画像 1.png"),
    );
  });

  test("同じベース名が複数あれば近いファイルを選ぶ", async () => {
    await write("a/same.png", png("a"));
    await write("b/same.png", png("b"));
    await write("a/post.md", "");
    await write("b/post.md", "");
    await write("post.md", "");
    await write("a/unique.png", png("unique"));
    const images = await index();

    expect(images.resolveAttachment("same.png")).toBeUndefined();
    expect(images.resolveAttachment("same.png", fileURL("a/post.md"))).toBe(mediaPath("a"));
    expect(images.resolveAttachment("same.png", fileURL("b/post.md"))).toBe(mediaPath("b"));
    expect(images.resolveAttachment("same.png", fileURL("post.md"))).toBeUndefined();
    expect(images.resolveAttachment("a/unique.png")).toBe(mediaPath("unique"));
  });

  test("見つからなければ undefined", async () => {
    await write("a/photo.png", png("a/photo.png"));
    expect((await index()).resolveAttachment("missing.png")).toBeUndefined();
    expect((await index()).resolveAttachment("a/missing.png")).toBeUndefined();
    expect((await index()).resolveAttachment("")).toBeUndefined();
  });

  test("ignore されたファイルは解決しない", async () => {
    await write(".contentignore", "secret/\nignored.png\n");
    await write("secret/img.png", png("secret"));
    await write("ignored.png", png("ignored"));
    await write("ok.png", png("ok"));
    const images = await index();

    expect(images.resolveAttachment("img.png")).toBeUndefined();
    expect(images.resolveAttachment("secret/img.png")).toBeUndefined();
    expect(images.resolveAttachment("ignored.png")).toBeUndefined();
    expect(images.resolveAttachment("ok.png")).toBe(mediaPath("ok"));
  });

  test("画像でないファイルは解決しない", async () => {
    await write("fake.png", "not an image");
    expect((await index()).resolveAttachment("fake.png")).toBeUndefined();
  });
});

describe("resolveLocal", () => {
  test("同じ階層と親階層の相対パスを解決する", async () => {
    await write("notes/photo.png", png("notes/photo.png"));
    await write("photo.png", png("photo.png"));
    const images = await index();
    const note = fileURL("notes/post.md");

    expect(images.resolveLocal("./photo.png", note)).toBe(mediaPath("notes/photo.png"));
    expect(images.resolveLocal("../photo.png", note)).toBe(mediaPath("photo.png"));
    expect(images.resolveLocal("photo.png", note)).toBe(mediaPath("notes/photo.png"));
  });

  test("パーセントエンコードを解く", async () => {
    await write("notes/画像 1.png", png("notes/画像 1.png"));
    const note = fileURL("notes/post.md");

    expect((await index()).resolveLocal("%E7%94%BB%E5%83%8F%201.png", note)).toBe(
      mediaPath("notes/画像 1.png"),
    );
  });

  test("ignore されたファイルは解決しない", async () => {
    await write(".contentignore", "notes/ignored.png\n");
    await write("notes/ignored.png", png("notes/ignored.png"));
    await write("notes/ok.png", png("notes/ok.png"));
    const images = await index();
    const note = fileURL("notes/post.md");

    expect(images.resolveLocal("./ignored.png", note)).toBeUndefined();
    expect(images.resolveLocal("./ok.png", note)).toBe(mediaPath("notes/ok.png"));
  });

  test("相対パス以外と fileURL 無しは解決しない", async () => {
    await write("photo.png", png("photo.png"));
    const images = await index();
    const note = fileURL("post.md");

    expect(images.resolveLocal("https://example.com/photo.png", note)).toBeUndefined();
    expect(images.resolveLocal("//example.com/photo.png", note)).toBeUndefined();
    expect(images.resolveLocal("data:image/png;base64,AAAA", note)).toBeUndefined();
    expect(images.resolveLocal("/photo.png", note)).toBeUndefined();
    expect(images.resolveLocal("./photo.png", undefined)).toBeUndefined();
  });

  test("content の外へ出る相対パスは解決しない", async () => {
    await write("photo.png", png("photo.png"));
    const images = await index();

    expect(images.resolveLocal("../../photo.png", fileURL("notes/post.md"))).toBeUndefined();
  });

  test("見つからなければ undefined", async () => {
    const images = await index();
    expect(images.resolveLocal("./missing.png", fileURL("post.md"))).toBeUndefined();
  });
});
