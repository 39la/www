import {
  DEFAULT_PREVIEW_MODE,
  isPreviewMode,
  PREVIEW_ATTRIBUTE,
  PREVIEW_ENDPOINT,
  type PreviewMode,
} from "./contract";

interface ToolbarEventTarget extends EventTarget {
  toggleNotification(options: { state: boolean; level?: "info" | "warning" | "error" }): void;
}

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 5c-5.5 0-9.6 4.5-10.9 6.4a1 1 0 0 0 0 1.2C2.4 14.5 6.5 19 12 19s9.6-4.5 10.9-6.4a1 1 0 0 0 0-1.2C21.6 9.5 17.5 5 12 5Zm0 12c-4 0-7.3-3.1-8.7-5 1.4-1.9 4.7-5 8.7-5s7.3 3.1 8.7 5c-1.4 1.9-4.7 5-8.7 5Zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`;

const LABELS: Record<PreviewMode, { title: string; description: string }> = {
  all: {
    title: "すべて（contentignore のみ）",
    description:
      "visibility を無視して、.contentignore を通ったページ・区間・リンクをすべて表示します。",
  },
  visibility: {
    title: "visibility 適用後",
    description: "本番ビルドと同じ条件です。build: false のページや非表示区間は出ません。",
  },
};

export default {
  id: "www:preview",
  name: "Preview",
  icon: ICON,

  init(canvas: ShadowRoot, eventTarget: ToolbarEventTarget): void {
    const current = currentMode();
    const windowElement = document.createElement("astro-dev-toolbar-window");
    windowElement.setAttribute("placement", "bottom-right");

    windowElement.innerHTML = `
      <style>
        .preview-app {
          display: grid;
          gap: 14px;
          min-width: min(420px, calc(100vw - 48px));
        }

        .preview-app h1 {
          margin: 0;
          font-size: 20px;
          font-weight: 600;
          color: #fff;
        }

        .preview-app p {
          margin: 0;
          color: rgba(191, 193, 201, 0.85);
          font-size: 13px;
          line-height: 1.55;
        }

        .preview-app fieldset {
          display: grid;
          gap: 8px;
          margin: 0;
          padding: 0;
          border: 0;
        }

        .preview-app legend {
          margin-bottom: 8px;
          color: rgba(191, 193, 201, 0.7);
          font-size: 12px;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }

        .preview-app label {
          display: grid;
          grid-template-columns: auto 1fr;
          gap: 10px;
          align-items: start;
          padding: 11px 12px;
          border: 1px solid rgba(52, 56, 65, 1);
          border-radius: 8px;
          cursor: pointer;
        }

        .preview-app label:has(input:checked) {
          border-color: rgba(224, 204, 250, 0.8);
          background: rgba(224, 204, 250, 0.08);
        }

        .preview-app label:has(input:disabled) {
          cursor: progress;
          opacity: 0.6;
        }

        .preview-app input {
          margin: 2px 0 0;
          accent-color: #e0ccfa;
        }

        .preview-app strong {
          display: block;
          color: #fff;
          font-size: 14px;
          font-weight: 600;
        }

        .preview-app small {
          display: block;
          margin-top: 4px;
          color: rgba(191, 193, 201, 0.72);
          font-size: 12px;
          line-height: 1.45;
        }

        .preview-app .note {
          padding-top: 2px;
          border-top: 1px solid rgba(52, 56, 65, 1);
          color: rgba(191, 193, 201, 0.6);
          font-size: 12px;
        }

        .preview-app .error {
          color: #f9c4d7;
          font-size: 12px;
        }
      </style>

      <div class="preview-app">
        <h1>プレビュー</h1>
        <p>dev の表示だけを切り替えます。ビルド結果には影響しません。</p>

        <fieldset>
          <legend>表示モード</legend>
          ${(["all", "visibility"] as const)
            .map(
              (mode) => `
            <label>
              <input type="radio" name="preview-mode" value="${mode}" ${
                mode === current ? "checked" : ""
              } />
              <span>
                <strong>${LABELS[mode].title}</strong>
                <small>${LABELS[mode].description}</small>
              </span>
            </label>`,
            )
            .join("")}
        </fieldset>

        <p class="error" hidden></p>
        <p class="note">切り替えるとページを再読み込みします。</p>
      </div>
    `;

    canvas.append(windowElement);
    eventTarget.toggleNotification({ state: current === "all", level: "warning" });

    const inputs = windowElement.querySelectorAll<HTMLInputElement>('input[name="preview-mode"]');
    const error = windowElement.querySelector<HTMLParagraphElement>(".preview-app .error");

    for (const input of inputs) {
      input.addEventListener("change", () => {
        if (!input.checked || input.value === current || !isPreviewMode(input.value)) return;
        void applyMode(input.value, inputs, error);
      });
    }
  },
};

function currentMode(): PreviewMode {
  const value = document.documentElement.getAttribute(PREVIEW_ATTRIBUTE);
  return isPreviewMode(value) ? value : DEFAULT_PREVIEW_MODE;
}

async function applyMode(
  mode: PreviewMode,
  inputs: NodeListOf<HTMLInputElement>,
  error: HTMLParagraphElement | null,
): Promise<void> {
  for (const input of inputs) input.disabled = true;
  if (error) {
    error.hidden = true;
    error.textContent = "";
  }

  try {
    const response = await fetch(PREVIEW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });

    if (!response.ok) {
      throw new Error((await response.text()) || `HTTP ${response.status}`);
    }

    location.reload();
  } catch (cause) {
    for (const input of inputs) input.disabled = false;

    if (error) {
      error.hidden = false;
      error.textContent = `切り替えに失敗しました: ${
        cause instanceof Error ? cause.message : String(cause)
      }`;
    }
  }
}
