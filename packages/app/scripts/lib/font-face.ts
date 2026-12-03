import { writeFile } from "node:fs/promises";
import path from "node:path";
import subsetFont, { type SubsetFontOptions } from "subset-font";

export function subsetWoff2(
  source: Buffer,
  text: string,
  options: SubsetFontOptions = {},
): Promise<Buffer> {
  return subsetFont(source, text, { ...options, targetFormat: "woff2" }).then((subset) =>
    Buffer.from(subset),
  );
}

export function writeWoff2(dir: string, file: string, subset: Buffer): Promise<void> {
  return writeFile(path.join(dir, file), subset);
}

export function fontFaceRule(family: string, weight: string, url: string, range?: string): string {
  const unicodeRange = range ? `\n  unicode-range: ${range};` : "";
  return `@font-face {\n  font-family: "${family}";\n  font-style: normal;\n  font-weight: ${weight};\n  font-display: swap;\n  src: url("${url}") format("woff2");${unicodeRange}\n}`;
}
