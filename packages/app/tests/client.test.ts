import { expect, test } from "bun:test";
import { clientScriptPaths } from "../src/lib/client/integration";
import type { ClientSettings } from "../src/lib/site/config";

const allOn: ClientSettings = {
  enabled: true,
  linkPreview: true,
  tocScrollSpy: true,
  embedResize: true,
  pageList: true,
  imageFallback: true,
  imageViewer: true,
};

test("有効な機能のスクリプトだけを返す", () => {
  expect(clientScriptPaths(allOn)).toEqual([
    "/src/scripts/link-preview",
    "/src/scripts/toc",
    "/src/scripts/embed-resize",
    "/src/scripts/index",
    "/src/scripts/image-viewer",
  ]);

  expect(clientScriptPaths({ ...allOn, linkPreview: false, pageList: false })).toEqual([
    "/src/scripts/toc",
    "/src/scripts/embed-resize",
    "/src/scripts/image-viewer",
  ]);
});

test("enabled が false なら何も出さない", () => {
  expect(clientScriptPaths({ ...allOn, enabled: false })).toEqual([]);
});
