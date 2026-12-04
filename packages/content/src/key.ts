export function normalizeKey(value: string): string {
  return value.normalize("NFC").toLowerCase();
}
