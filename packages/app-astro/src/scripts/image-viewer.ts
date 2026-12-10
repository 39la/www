let dialog: HTMLDialogElement | undefined;
let dialogImage: HTMLImageElement | undefined;
let dialogCaption: HTMLElement | undefined;

function ensureDialog(): HTMLDialogElement {
  if (dialog) return dialog;

  const element = document.createElement("dialog");
  element.className = "image-viewer";
  element.setAttribute("closedby", "any");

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
  close.autofocus = true;
  close.addEventListener("click", () => element.close());

  element.append(image, caption, close);

  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (event: PointerEvent): boolean => {
      const rect = element.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    element.addEventListener("pointerdown", (event) => {
      pressedOutside = outside(event);
    });
    element.addEventListener("pointerup", (event) => {
      if (pressedOutside && outside(event)) element.close();
    });
  }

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

  element.setAttribute("aria-label", label ? `画像: ${label}` : "画像を拡大");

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

  const trigger = event.target.closest<HTMLAnchorElement>("a[data-viewer]");
  if (!trigger) return;

  const image = trigger.querySelector<HTMLImageElement>("img[data-original]");
  if (!image) return;

  event.preventDefault();
  openViewer(image);
});
