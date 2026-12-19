# @saqula/media

ローカル画像の取り込み、変種生成、HTML の `<img>` 書き換え、配布用コピー。

```ts
import { createMedia } from "@saqula/media";

const media = createMedia({ cacheDir: ".cache/media" });
const used = new Set<string>();
// html を書き換える。resolve は src を /media/... や ResolvedImage に解決する
const rewritten = await media.rewriteHtmlImages(html, resolve);
for (const pathname of rewritten.used) used.add(pathname);
await media.flushMetadata();
const { copied, removed } = await media.syncMediaFiles("dist/media", used, { prune: true });
```

- 状態は `createMedia` が返すインスタンスに閉じる。複数サイトやテストでキャッシュを分けられる。
- `ingestLocalImage` は内容ハッシュの `/media/<sha>.<ext>` をキャッシュに置いて返す。
- `resolveMedia` は JXL / AVIF / WebP の変種を生成し、`srcset` と `picture` 用の情報を返す。
- `syncMediaFiles(targetDir, pathnames, { prune })` は `cacheDir` から配布先へコピーする。`prune: true` のときだけ、対象外の管理下ファイル（`<sha>.<ext>` と `<sha>-<width>q<quality>.<ext>`）を消す。空の `pathnames` でも prune は動く。利用者が置いたファイルは消さない。
- `detectImageType` / `detectImageTypeFromFile` は状態を持たない純粋な判定関数。
