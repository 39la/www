import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { defaultTreeAdapter, parse, parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { fallbackTitle, resolveWebUrl } from "./url";

type Element = DefaultTreeAdapterTypes.Element;
type ChildNode = DefaultTreeAdapterTypes.ChildNode;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

const run = promisify(execFile);

const TIMEOUT = 8_000;
const MAX_BYTES = 512 * 1024;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BASE_HEADERS = {
  "accept-language": "ja,en;q=0.8",
  "user-agent": USER_AGENT,
};
const HTML_ACCEPT = "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8";
const JSON_ACCEPT = "application/json,text/html;q=0.9,*/*;q=0.8";

interface FetchHtmlOptions {
  accept?: string;
  maxBytes?: number;
  retryWhen?: (html: string) => boolean;
  fallbackToCurl?: boolean;
}

interface FetchedHtml {
  html: string;
  finalUrl: string;
}

export function fetchUrl(input: URL | string, init: RequestInit): Promise<Response> {
  if (typeof Bun !== "undefined" && typeof Bun.fetch === "function") {
    return Bun.fetch(input, init);
  }

  return fetch(input, init);
}

async function fetchTextWithCurl(
  input: URL | string,
  options: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<string | null> {
  const url = typeof input === "string" ? input : input.href;
  const seconds = Math.max(1, Math.ceil((options.timeoutMs ?? TIMEOUT) / 1000));
  const args = [
    "-q",
    "--silent",
    "--show-error",
    "--location",
    "--compressed",
    "--proto",
    "=https,http",
    "--proto-redir",
    "=https,http",
    "--max-time",
    String(seconds),
  ];

  for (const [key, value] of Object.entries(options.headers ?? {})) {
    args.push("--header", `${key}: ${value}`);
  }
  args.push("--", url);

  try {
    const { stdout } = await run("curl", args, { maxBuffer: 8 * 1024 * 1024 });
    return stdout;
  } catch {
    return null;
  }
}

export async function fetchHtml(
  input: URL | string,
  options: FetchHtmlOptions = {},
): Promise<FetchedHtml | null> {
  const headers = { ...BASE_HEADERS, accept: options.accept ?? HTML_ACCEPT };
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const retryWhen = options.retryWhen ?? isChallengeHtml;

  let html: string | null = null;
  let finalUrl = String(input);

  try {
    const response = await fetchUrl(input, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT),
      headers,
    });

    if (response.ok && isHtmlResponse(response)) {
      html = await readBody(response, maxBytes);
      if (html) finalUrl = response.url || finalUrl;
    }
  } catch {
    html = null;
  }

  const retry = html === null ? options.fallbackToCurl === true : retryWhen(html);
  if (!retry) return html === null ? null : { html, finalUrl };

  const retried = await fetchTextWithCurl(input, { headers, timeoutMs: TIMEOUT });
  if (!retried || retryWhen(retried)) return null;

  return { html: retried, finalUrl: String(input) };
}

export async function fetchJson<T>(input: URL | string): Promise<T | null> {
  try {
    const response = await fetchUrl(input, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { ...BASE_HEADERS, accept: JSON_ACCEPT },
    });
    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/json|html/i.test(contentType)) return null;

    const text = await readBody(response, MAX_BYTES);
    if (!text) return null;

    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

function isHtmlResponse(response: Response): boolean {
  const contentType = response.headers.get("content-type") ?? "";
  return !contentType || /html/i.test(contentType);
}

async function readBody(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    chunks.push(value);
    total += value.byteLength;
    if (total >= maxBytes) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return decodeHtmlBytes(buffer, response.headers.get("content-type"));
}

function decodeHtmlBytes(buffer: Uint8Array, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(buffer.subarray(0, 4096));
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(contentType ?? "")?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];

  try {
    return new TextDecoder(charset ?? "utf-8").decode(buffer);
  } catch {
    return new TextDecoder().decode(buffer);
  }
}

const META_HEAD_LIMIT = 200_000;

function attribute(element: Element, name: string): string | undefined {
  return defaultTreeAdapter.getAttrList(element).find((attr) => attr.name === name)?.value;
}

function elements(root: ParentNode, visit: (element: Element) => void): void {
  for (const child of root.childNodes as ChildNode[]) {
    if (defaultTreeAdapter.isElementNode(child)) {
      visit(child);
      elements(child, visit);
    } else if (defaultTreeAdapter.isDocumentTypeNode(child) === false) {
      const parent = child as unknown as ParentNode;
      if (parent.childNodes) elements(parent, visit);
    }
  }
}

/** `<head>` の範囲だけを parse5 で読み、meta を出現順で返す。 */
export function parseMetaTags(html: string): Map<string, string> {
  const meta = new Map<string, string>();
  const document = parse(html.slice(0, META_HEAD_LIMIT));

  elements(document, (element) => {
    if (element.tagName !== "meta") return;
    const key = (attribute(element, "property") ?? attribute(element, "name") ?? "").toLowerCase();
    const content = attribute(element, "content");
    if (key && content && !meta.has(key)) meta.set(key, content);
  });

  return meta;
}

export function titleTag(html: string): string | undefined {
  let title: string | undefined;
  const document = parse(html.slice(0, META_HEAD_LIMIT));

  elements(document, (element) => {
    if (title !== undefined || element.tagName !== "title") return;
    title = textOf(element).trim();
  });

  return title;
}

export function tagAttribute(tag: string, name: string): string | undefined {
  const fragment = parseFragment(tag);
  for (const node of fragment.childNodes) {
    if (defaultTreeAdapter.isElementNode(node)) return attribute(node, name.toLowerCase());
  }
  return undefined;
}

export function decodeHtmlEntities(value: string): string {
  return textOf(parseFragment(value));
}

export function htmlText(value: string | undefined): string {
  if (!value) return "";
  return textOf(parseFragment(value)).replace(/\s+/g, " ").trim();
}

function textOf(node: ParentNode | ChildNode): string {
  if (defaultTreeAdapter.isTextNode(node as ChildNode))
    return (node as { value?: string }).value ?? "";
  const parent = node as ParentNode;
  if (!parent.childNodes) return "";
  return parent.childNodes.map(textOf).join("");
}

export function isChallengeHtml(html: string): boolean {
  const title = titleTag(html);
  if (title && isChallengeTitle(title)) return true;
  return /(?:cf-chl-|challenge-platform|__cf_chl|cf_chl_opt)/i.test(html);
}

export function isChallengeTitle(title: string): boolean {
  return /^(client challenge|just a moment|attention required|access denied|checking your browser)/i.test(
    title,
  );
}

export interface ParsedMetadata {
  title: string;
  description: string;
  image: string | null;
  site: string;
}

export async function fetchCardMetadata(key: string): Promise<ParsedMetadata | null> {
  const page = await fetchHtml(key);
  return page ? parseCardMetadata(page.html, page.finalUrl) : null;
}

export function parseCardMetadata(html: string, finalUrl: string): ParsedMetadata {
  const meta = parseMetaTags(html);
  const url = resolveWebUrl(finalUrl, finalUrl);
  const host = url?.host ?? finalUrl;

  const rawTitle = htmlText(pick(meta, "og:title", "twitter:title") ?? titleTag(html));
  const candidateTitle = rawTitle && !isChallengeTitle(rawTitle) ? rawTitle : "";
  const title = /^https?:\/\//iu.test(candidateTitle)
    ? url
      ? fallbackTitle(url)
      : host
    : candidateTitle || (url ? fallbackTitle(url) : host);
  const description = limit(
    htmlText(pick(meta, "og:description", "twitter:description", "description")),
    400,
  );
  const resolvedImage = resolveImage(
    pick(
      meta,
      "og:image:secure_url",
      "og:image",
      "og:image:url",
      "twitter:image",
      "twitter:image:src",
    ),
    finalUrl,
  );
  const image = resolvedImage && resolvedImage !== finalUrl ? resolvedImage : null;
  const rawSite = htmlText(pick(meta, "og:site_name")) || host;
  const site = /^https?:\/\//iu.test(rawSite) ? host : rawSite;

  return { title: limit(title, 200), description, image, site };
}

const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });

function limit(value: string, length: number): string {
  const segments = [...graphemes.segment(value)].map((segment) => segment.segment);
  return segments.length > length ? `${segments.slice(0, length - 1).join("")}…` : value;
}

function pick(meta: Map<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = meta.get(key);
    if (value) return value;
  }
  return undefined;
}

function resolveImage(value: string | undefined, finalUrl: string): string | null {
  if (!value) return null;
  return resolveWebUrl(decodeHtmlEntities(value), finalUrl)?.href ?? null;
}
