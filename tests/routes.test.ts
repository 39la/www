import { expect, test } from "bun:test";
import { findSystemPath, normalizeUrlPath, systemPaths } from "../src/lib/routes";

test("src/pages と public の静的ルートを拾う", () => {
  const paths = systemPaths();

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
    "/favicon.svg",
    "/og.png",
    "/.well-known/security.txt",
  ]) {
    expect(paths.has(urlPath)).toBe(true);
  }
});

test("動的ルートと内容ページは含めない", () => {
  const paths = systemPaths();

  expect(paths.has("/raw")).toBe(false);
  expect(paths.has("/og/name.png")).toBe(false);
  expect(paths.has("/hello")).toBe(false);
});

test("末尾スラッシュを正規化する", () => {
  expect(normalizeUrlPath("/robots.txt/")).toBe("/robots.txt");
  expect(normalizeUrlPath("robots.txt")).toBe("/robots.txt");
  expect(normalizeUrlPath("/")).toBe("/");
  expect(findSystemPath("/robots.txt/")?.path).toBe("/robots.txt");
});
