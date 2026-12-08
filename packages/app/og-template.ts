interface OgTemplateProps {
  title: string;
  description?: string;
  siteName?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function clip(value: string | undefined, length: number): string {
  if (!value) return "";
  const chars = Array.from(value.trim());
  return chars.length > length ? `${chars.slice(0, length).join("")}…` : chars.join("");
}

export default function template({ title, description, siteName }: OgTemplateProps): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    background: #f7f5f0;
    color: #10243e;
    font-family: "Noto Sans JP", sans-serif;
  }
  .page {
    position: relative;
    width: 1200px;
    height: 630px;
    background: #f7f5f0;
  }
  .tile {
    position: absolute;
    left: 0;
    top: 0;
    width: 630px;
    height: 630px;
    padding: 50px;
    background: #1463e4;
    color: #ffffff;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .title {
    font-size: 68px;
    font-weight: 700;
    line-height: 1.08;
    letter-spacing: -0.02em;
    word-break: break-word;
  }
  .site {
    font-size: 24px;
    font-weight: 500;
    letter-spacing: 0.06em;
  }
  .body {
    position: absolute;
    left: 630px;
    top: 0;
    width: 570px;
    height: 630px;
    padding: 64px;
    background: #f7f5f0;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
  }
  .description {
    font-size: 30px;
    line-height: 1.55;
    color: #4b5b70;
    word-break: break-word;
  }
</style>
</head>
<body>
  <div class="page">
    <div class="tile">
      <div class="title">${escapeHtml(clip(title, 48))}</div>
      <div class="site">${escapeHtml(siteName ?? "")}</div>
    </div>
    <div class="body">
      <div class="description">${escapeHtml(clip(description, 110))}</div>
    </div>
  </div>
</body>
</html>`;
}
