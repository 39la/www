/**
 * フォント比較ラボ用のサブセットフォントを作る。
 *
 * 合成フォントは 1 ウェイト 5–15MB あるので、そのまま配ると比較ページが重すぎる。
 * ページに出る文字だけを切り出して woff2 にし、@font-face も一緒に生成する。
 *
 * 源フォントはローカル（~/Library/Fonts）と .tmp/font-src の両方を見る。
 * .tmp/font-src が無い場合は、各リポジトリの Releases から取って展開しておく:
 *
 *   yuru7/bizin-gothic v0.0.4 / yuru7/mint-mono v0.0.1 /
 *   yuru7/guguru-sans-code v0.0.3 / yuru7/NOTONOTO v0.0.3 /
 *   JetBrains/JetBrainsMono v2.304 / tonsky/FiraCode 6.2 /
 *   IBM/plex @ibm/plex-mono@2.5.0
 *
 * 生成物は .cache/font-lab に置く（git 管理外）。
 * dev では lib/dev/preview/font-lab.ts が /font-lab/* として配信する。
 * 実行: cd packages/app && bun run fonts:lab
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fontFaceRule, subsetWoff2, writeWoff2 } from "./lib/font-face";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const mdxPath = path.join(repoRoot, "content", "lab", "font-lab.mdx");
const outDir = path.join(packageDir, ".cache", "font-lab");
const cssPath = path.join(outDir, "font-lab.css");
const srcDir = path.join(repoRoot, ".tmp", "font-src");
const home = os.homedir();

const local = (relative: string): string => path.join(home, "Library", "Fonts", relative);
const tmp = (relative: string): string => path.join(srcDir, relative);

interface FontSource {
  slug: string;
  family: string;
  regular: string;
  bold?: string;
}

const FONTS: FontSource[] = [
  {
    slug: "hackgen",
    family: "FL HackGen",
    regular: local("HomeManager/hackgen-nf/HackGenConsoleNF-Regular.ttf"),
    bold: local("HomeManager/hackgen-nf/HackGenConsoleNF-Bold.ttf"),
  },
  {
    slug: "udev",
    family: "FL UDEV Gothic",
    regular: local("HomeManager/truetype/UDEVGothicNFLG-Regular.ttf"),
    bold: local("HomeManager/truetype/UDEVGothicNFLG-Bold.ttf"),
  },
  {
    slug: "udev35",
    family: "FL UDEV Gothic 35",
    regular: local("HomeManager/truetype/UDEVGothic35NF-Regular.ttf"),
  },
  {
    slug: "moralerspace",
    family: "FL Moralerspace HW",
    regular: local("HomeManager/moralerspace-hw/MoralerspaceNeonHW-Regular.ttf"),
    bold: local("HomeManager/moralerspace-hw/MoralerspaceNeonHW-Bold.ttf"),
  },
  {
    slug: "moralerspace-neon",
    family: "FL Moralerspace Neon",
    regular: local("HomeManager/moralerspace-hw/MoralerspaceNeonHW-Regular.ttf"),
  },
  {
    slug: "moralerspace-argon",
    family: "FL Moralerspace Argon",
    regular: local("HomeManager/moralerspace-hw/MoralerspaceArgonHW-Regular.ttf"),
  },
  {
    slug: "moralerspace-xenon",
    family: "FL Moralerspace Xenon",
    regular: local("HomeManager/moralerspace-hw/MoralerspaceXenonHW-Regular.ttf"),
  },
  {
    slug: "moralerspace-radon",
    family: "FL Moralerspace Radon",
    regular: local("HomeManager/moralerspace-hw/MoralerspaceRadonHW-Regular.ttf"),
  },
  {
    slug: "moralerspace-krypton",
    family: "FL Moralerspace Krypton",
    regular: local("HomeManager/moralerspace-hw/MoralerspaceKryptonHW-Regular.ttf"),
  },
  {
    slug: "plemoljp",
    family: "FL PlemolJP",
    regular: local("HomeManager/truetype/plemoljp-nf-console/PlemolJPConsoleNF-Regular.ttf"),
    bold: local("HomeManager/truetype/plemoljp-nf-console/PlemolJPConsoleNF-Bold.ttf"),
  },
  {
    slug: "plemoljp35",
    family: "FL PlemolJP 35",
    regular: local("HomeManager/truetype/plemoljp-nf-35console/PlemolJP35ConsoleNF-Regular.ttf"),
  },
  {
    slug: "firge",
    family: "FL Firge",
    regular: local("FirgeNerdConsole-Regular.ttf"),
    bold: local("FirgeNerdConsole-Bold.ttf"),
  },
  {
    slug: "bizin",
    family: "FL Bizin Gothic",
    regular: tmp("BizinGothic_v0.0.4/BizinGothic-Regular.ttf"),
    bold: tmp("BizinGothic_v0.0.4/BizinGothic-Bold.ttf"),
  },
  {
    slug: "mint",
    family: "FL Mint Mono",
    regular: tmp("MintMono_v0.0.1/MintMono/MintMono-Regular.ttf"),
    bold: tmp("MintMono_v0.0.1/MintMono/MintMono-Bold.ttf"),
  },
  {
    slug: "guguru",
    family: "FL Guguru Sans Code",
    regular: tmp("GuguruSansCode_v0.0.3/GuguruSansCode/GuguruSansCode-Regular.ttf"),
    bold: tmp("GuguruSansCode_v0.0.3/GuguruSansCode/GuguruSansCode-Bold.ttf"),
  },
  {
    slug: "notonoto",
    family: "FL NOTONOTO",
    regular: tmp("NOTONOTO_v0.0.3/NOTONOTO/NOTONOTO-Regular.ttf"),
    bold: tmp("NOTONOTO_v0.0.3/NOTONOTO/NOTONOTO-Bold.ttf"),
  },
  {
    slug: "maple",
    family: "FL Maple Mono CN",
    regular: local("HomeManager/truetype/MapleMono-NF-CN-Regular.ttf"),
    bold: local("HomeManager/truetype/MapleMono-NF-CN-Bold.ttf"),
  },
  {
    slug: "jetbrains",
    family: "FL JetBrains Mono",
    regular: tmp("fonts/ttf/JetBrainsMono-Regular.ttf"),
    bold: tmp("fonts/ttf/JetBrainsMono-Bold.ttf"),
  },
  {
    slug: "fira",
    family: "FL Fira Code",
    regular: tmp("ttf/FiraCode-Regular.ttf"),
    bold: tmp("ttf/FiraCode-Bold.ttf"),
  },
  {
    slug: "plex",
    family: "FL IBM Plex Mono",
    regular: tmp("ibm-plex-mono/fonts/complete/ttf/IBMPlexMono-Regular.ttf"),
    bold: tmp("ibm-plex-mono/fonts/complete/ttf/IBMPlexMono-Bold.ttf"),
  },
  {
    slug: "noto",
    family: "FL Noto Sans Mono",
    regular: local("HomeManager/noto/NotoSansMono.ttf"),
  },
  {
    slug: "sourcecode",
    family: "FL Source Code Pro",
    regular: local("HomeManager/opentype/SourceCodePro-Regular.otf"),
    bold: local("HomeManager/opentype/SourceCodePro-Bold.otf"),
  },
];

/** MDX から、見本に出る文字だけを集める。 */
async function collectText(): Promise<string> {
  const mdx = await readFile(mdxPath, "utf8");
  const chunks: string[] = [];

  for (const match of mdx.matchAll(/<pre class="fl-code"><code>\{`([\s\S]*?)`\}<\/code><\/pre>/g)) {
    const chunk = match[1];
    if (chunk !== undefined) chunks.push(chunk);
  }
  for (const match of mdx.matchAll(/<p class="fl-ja">([\s\S]*?)<\/p>/g)) {
    const chunk = match[1];
    if (chunk !== undefined) chunks.push(chunk);
  }
  for (const match of mdx.matchAll(/<p class="fl-kana">\{`([\s\S]*?)`\}<\/p>/g)) {
    const chunk = match[1];
    if (chunk !== undefined) chunks.push(chunk);
  }
  for (const match of mdx.matchAll(/<p class="fl-glyph">[\s\S]*?\{`([\s\S]*?)`\}<\/p>/g)) {
    const chunk = match[1];
    if (chunk !== undefined) chunks.push(chunk);
  }
  for (const match of mdx.matchAll(/<pre class="fl-ruler-code">\{`([\s\S]*?)`\}<\/pre>/g)) {
    const chunk = match[1];
    if (chunk !== undefined) chunks.push(chunk);
  }
  for (const match of mdx.matchAll(/<p class="fl-style-sample">\{`([\s\S]*?)`\}<\/p>/g)) {
    const chunk = match[1];
    if (chunk !== undefined) chunks.push(chunk);
  }
  for (const match of mdx.matchAll(/<p class="fl-style-ja">([\s\S]*?)<\/p>/g)) {
    const chunk = match[1];
    if (chunk !== undefined) chunks.push(chunk);
  }

  const chars = new Set<string>();
  for (const chunk of chunks) {
    for (const ch of chunk) chars.add(ch);
  }

  // 見本で使いそうな記号は、本文に無くても入れておく。
  const ranges: [number, number][] = [
    [0x20, 0x7e],
    [0x3000, 0x303f],
    [0x3041, 0x3096],
    [0x30a1, 0x30fa],
    [0x30fb, 0x30ff],
    [0xff01, 0xff5e],
    [0x2190, 0x21ff],
    [0x2200, 0x22ff],
    [0x2500, 0x257f],
    [0x25a0, 0x25ff],
  ];
  for (const [from, to] of ranges) {
    for (let cp = from; cp <= to; cp++) chars.add(String.fromCodePoint(cp));
  }

  return [...chars].join("");
}

async function main(): Promise<void> {
  if (!existsSync(mdxPath)) {
    throw new Error(`見本ページがありません: ${mdxPath}`);
  }

  const text = await collectText();
  console.log(`[font-lab] ${text.length} 文字をサブセット`);

  await mkdir(outDir, { recursive: true });
  const faces: string[] = [];
  let total = 0;

  for (const font of FONTS) {
    for (const [weight, file] of [
      [400, font.regular],
      [700, font.bold],
    ] as const) {
      if (!file) continue;
      if (!existsSync(file)) {
        console.warn(`[font-lab] 見つかりません: ${font.slug} ${weight} ${file}`);
        continue;
      }

      const source = await readFile(file);
      const subset = await subsetWoff2(source, text, {
        preserveNameIds: [0, 1, 2, 3, 4, 5, 6],
      });
      const name = `${font.slug}-${weight}.woff2`;
      await writeWoff2(outDir, name, subset);
      total += subset.length;

      faces.push(fontFaceRule(font.family, String(weight), `/font-lab/${name}`));

      console.log(`[font-lab] ${name}: ${(subset.length / 1024).toFixed(1)}KB`);
    }
  }

  await writeFile(
    cssPath,
    [
      "/* Generated by scripts/font-lab.ts. Do not edit. */",
      "/* 各フォントのライセンスは upstream のリポジトリを参照。 */",
      "",
      faces.join("\n\n"),
      "",
    ].join("\n"),
  );

  console.log(`[font-lab] ${faces.length} faces / ${(total / 1024 / 1024).toFixed(2)}MB`);
  console.log(`[font-lab] ${cssPath} を更新`);
}

await main();
