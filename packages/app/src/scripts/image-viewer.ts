let dialog: HTMLDialogElement | undefined;
let dialogImage: HTMLImageElement | undefined;
let dialogCaption: HTMLElement | undefined;

function ensureDialog(): HTMLDialogElement {
  if (dialog) return dialog;

  const element = document.createElement("dialog");
  element.className = "image-viewer";
  element.setAttribute("aria-label", "画像を拡大");

  const image = document.createElement("img");
  image.decoding = "async";
  image.addEventListener("error", () => {
    if (dialogCaption) dialogCaption.textContent = "画像を開けませんでした";
  });

  const caption = document.createElement("p");
  caption.className = "image-viewer-caption";

  const close = document.createElement("button");
  close.type = "button";
  close.className = "image-viewer-close";
  close.textContent = "閉じる";
  close.addEventListener("click", () => element.close());

  element.append(image, caption, close);
  element.addEventListener("click", (event) => {
    if (event.target === element) element.close();
  });
  element.addEventListener("close", () => {
    image.removeAttribute("src");
    caption.textContent = "";
  });

  document.body.append(element);
  dialog = element;
  dialogImage = image;
  dialogCaption = caption;
  return element;
}

function openViewer(image: HTMLImageElement): void {
  const source = image.dataset.original;
  if (!source) return;

  const element = ensureDialog();
  if (!dialogImage || !dialogCaption) return;

  const figure = image.closest("figure");
  const caption = figure?.querySelector("figcaption")?.textContent?.trim();
  const label = caption || image.alt;

  dialogCaption.replaceChildren();
  if (label) dialogCaption.append(label);

  if (image.dataset.source) {
    const link = document.createElement("a");
    link.href = image.dataset.source;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "原本を開く";
    dialogCaption.append(" ", link);
  }

  dialogImage.alt = image.alt;
  dialogImage.src = source;

  if (element.open) element.close();
  element.showModal();
}

document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;

  const image = event.target.closest<HTMLImageElement>("img[data-original]");
  if (!image) return;

  if (image.closest("a[href]") && !event.altKey) return;

  event.preventDefault();
  openViewer(image);
});
