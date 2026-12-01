import { DEFAULT_PREVIEW_MODE, PREVIEW_ATTRIBUTE } from "./contract";

/**
 * 全ページの `<head>` に差し込む inline script。
 *
 * dev middleware が焼き込んだ `<html data-preview-mode>` を読み、
 * `all` モードで非表示区間のラッパーをレイアウトに影響させないための CSS を足す。
 * `visibility` モードでは middleware がラッパー自体を DOM から取り除くので、
 * ここで目次をいじる必要はない。
 *
 * Layout を触らずに dev だけの見た目を足すための注入で、本番ビルドには入らない。
 */
export function previewHeadScript(): string {
  return `(() => {
  const attribute = ${JSON.stringify(PREVIEW_ATTRIBUTE)};
  const fallback = ${JSON.stringify(DEFAULT_PREVIEW_MODE)};

  if (!document.documentElement.hasAttribute(attribute)) {
    document.documentElement.setAttribute(attribute, fallback);
  }

  const style = document.createElement("style");
  style.textContent = ${JSON.stringify(previewStyle())};
  document.head.append(style);
})();`;
}

function previewStyle(): string {
  return [
    "x-visibility-hidden{display:contents}",
    `html[${PREVIEW_ATTRIBUTE}="visibility"] x-visibility-hidden{display:none!important}`,
  ].join("");
}
