import type { MiddlewareHandler } from "astro";

export function insertAttributes(tag: string, attributes: string[]): string {
  if (attributes.length === 0) return tag;

  const closing = tag.endsWith("/>") ? "/>" : ">";
  const body = tag.slice(0, tag.length - closing.length).trimEnd();
  const missing = attributes.filter((attribute) => {
    const name = attribute.slice(0, attribute.indexOf("="));
    return !new RegExp(`\\s${name}=`, "i").test(body);
  });

  return missing.length === 0 ? tag : `${body} ${missing.join(" ")}${closing}`;
}

export function removeAttribute(tag: string, name: string): string {
  const pattern = new RegExp(
    `\\s${name}(?=[\\s=>/])(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`,
    "i",
  );
  return tag.replace(pattern, "");
}

export function htmlResponse(
  transform: (html: string) => string | Promise<string>,
): MiddlewareHandler {
  return async (_context, next) => {
    const response = await next();
    const contentType = response.headers.get("content-type") ?? "";

    if (!contentType.includes("text/html") || !response.body) return response;

    const html = await transform(await response.text());

    const headers = new Headers(response.headers);
    headers.delete("content-length");

    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}
