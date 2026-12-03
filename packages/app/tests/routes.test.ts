import { expect, test } from "bun:test";
import path from "node:path";
import { findSystemPath, normalizeUrlPath, systemPaths } from "../src/lib/routing/routes";

const appRoot = path.resolve(import.meta.dir, "..");

test("src/pages と public の静的ルートを拾う", () => {
  const paths = systemPaths(appRoot);

  for (const urlPath of [
    "/robots.txt",
    "/sitemap.xml",
    "/feed.xml",
    "/atom.xml",
    "/feed.json",
    "/404.html",
    "/llms.txt",
    "/llms-full.txt",
    "/link-previews.json",
    "/oembed.json",
    "/favicon.svg",
    "/apple-touch-icon.png",
    "/og.webp",
    "/.well-known/security.txt",
  ]) {
    expect(paths.has(urlPath)).toBe(true);
  }
});

test("動的ルートと内容ページは含めない", () => {
  const paths = systemPaths(appRoot);

  expect(paths.has("/raw")).toBe(false);
  expect(paths.has("/og/name.png")).toBe(false);
  expect(paths.has("/hello")).toBe(false);
});

test("末尾スラッシュを正規化する", () => {
  expect(normalizeUrlPath("/robots.txt/")).toBe("/robots.txt");
  expect(normalizeUrlPath("robots.txt")).toBe("/robots.txt");
  expect(normalizeUrlPath("/")).toBe("/");
  expect(findSystemPath("/robots.txt/", appRoot)?.path).toBe("/robots.txt");
});
