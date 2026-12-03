/**
 * 画像の実体から MIME と拡張子を決める。
 *
 * Content-Type は `application/octet-stream` のことも、`image/jpg` のような
 * 非標準のこともある。拡張子はキャッシュファイル名と配信ヘッダに使うので、
 * 先頭バイトを見て決める。SVG だけはテキストなので別扱い。
 */

export interface ImageType {
  mime: string;
  extension: string;
}

const PNG: ImageType = { mime: "image/png", extension: "png" };
const JPEG: ImageType = { mime: "image/jpeg", extension: "jpg" };
const GIF: ImageType = { mime: "image/gif", extension: "gif" };
const WEBP: ImageType = { mime: "image/webp", extension: "webp" };
const AVIF: ImageType = { mime: "image/avif", extension: "avif" };
const JXL: ImageType = { mime: "image/jxl", extension: "jxl" };
const SVG: ImageType = { mime: "image/svg+xml", extension: "svg" };
const BMP: ImageType = { mime: "image/bmp", extension: "bmp" };
const ICO: ImageType = { mime: "image/x-icon", extension: "ico" };

const BY_MIME: Record<string, ImageType> = {
  "image/png": PNG,
  "image/apng": PNG,
  "image/jpeg": JPEG,
  "image/jpg": JPEG,
  "image/pjpeg": JPEG,
  "image/gif": GIF,
  "image/webp": WEBP,
  "image/avif": AVIF,
  "image/jxl": JXL,
  "image/svg+xml": SVG,
  "image/bmp": BMP,
  "image/x-ms-bmp": BMP,
  "image/x-icon": ICO,
  "image/vnd.microsoft.icon": ICO,
};

const BY_EXTENSION: Record<string, ImageType> = {
  png: PNG,
  apng: PNG,
  jpg: JPEG,
  jpeg: JPEG,
  jpe: JPEG,
  gif: GIF,
  webp: WEBP,
  avif: AVIF,
  jxl: JXL,
  svg: SVG,
  bmp: BMP,
  ico: ICO,
};

export function detectImageType(
  bytes: Uint8Array,
  contentType: string | null,
): ImageType | undefined {
  const magic = sniff(bytes);
  if (magic) return magic;

  const mime = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  if (mime && BY_MIME[mime]) return BY_MIME[mime];

  return undefined;
}

export function typeFromExtension(extension: string): ImageType | undefined {
  return BY_EXTENSION[extension.toLowerCase()];
}

function sniff(bytes: Uint8Array): ImageType | undefined {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return PNG;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return JPEG;
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return GIF;
  if (startsWith(bytes, [0x42, 0x4d])) return BMP;
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return ICO;

  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return WEBP;

  // ISO BMFF: size(4) + "ftyp" + major_brand(4)
  if (ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    if (brand === "avif" || brand === "avis") return AVIF;
  }

  // JPEG XL: コンテナ（12 バイトの署名ボックス）か裸の codestream。
  if (startsWith(bytes, [0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20])) return JXL;
  if (startsWith(bytes, [0xff, 0x0a])) return JXL;

  const text = new TextDecoder().decode(bytes.subarray(0, 1024)).trimStart();
  if (text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg"))) return SVG;

  return undefined;
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) return "";
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += String.fromCharCode(bytes[offset + index]!);
  }
  return value;
}
