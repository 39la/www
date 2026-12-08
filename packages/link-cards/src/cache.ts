import { mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/** 途中まで書いたファイルを読み手に見せないよう、一時ファイルから置き換える。 */
export async function writeFileAtomic(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });

  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  if (typeof data === "string") await writeFile(temporary, data, "utf8");
  else await writeFile(temporary, data);

  try {
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

export async function fileExists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}
