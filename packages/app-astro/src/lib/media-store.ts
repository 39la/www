import path from "node:path";
import { createMedia } from "@saqula/media";

export const mediaStore = createMedia({ cacheDir: path.resolve(".cache/media") });
