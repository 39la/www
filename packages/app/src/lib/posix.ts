import path from "node:path";

/** OS の区切りを `/` に揃える。 */
export function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}
