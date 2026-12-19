# @saqula/og

OG 画像のキャッシュ付きサービス。描画そのものは注入する。

```ts
import { createOg } from "@saqula/og";

const og = createOg({
  renderer: async ({ title }) => renderBitmap(title),
  digest: ({ title }) => `${title}\n${TEMPLATE_VERSION}`,
  cacheDir: ".cache/og",
  extension: "webp",
  validate: (bytes) => isWebp(bytes),
});

const { fileName, bytes } = await og.render({ title: "Hello" });
await og.prune(keepFileNames);
```

- `digest` は画像の内容を左右する入力（タイトル・説明・テンプレート版・レンダラ版など）から安定した文字列を作る。ファイル名は `extension` と `digest` から決まる。
- 同じファイル名の同時ミスは 1 回の描画にまとめる。描画は `concurrency`（既定 8）まで。
- 書き込みは一時ファイルから rename する。読み出し時は `validate` を通らないファイルをミスとして扱い、描き直す。
- `prune(keep)` はこのサービスの `extension` を持つ 16 桁 hash 名のファイルと一時ファイルだけを消す。別サービスや利用者のファイルには触らない。
