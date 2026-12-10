export function hasAttribute(tag: string, name: string): boolean {
  return new RegExp(`\\s${name}(?=[\\s=>/])`, "i").test(tag);
}

export function attributeValue(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return match?.[1] ?? match?.[2];
}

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

export function setAttribute(tag: string, name: string, value: string): string {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)`, "i");

  if (pattern.test(tag)) return tag.replace(pattern, ` ${name}="${value}"`);

  return insertAttributes(tag, [`${name}="${value}"`]);
}

export function removeAttribute(tag: string, name: string): string {
  const pattern = new RegExp(
    `\\s${name}(?=[\\s=>/])(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`,
    "i",
  );
  return tag.replace(pattern, "");
}
