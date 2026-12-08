import type { Paragraph } from "mdast";
import type { MdastVisitorContext, ContainerDirective } from "satteri";
import type { ResolvedContainerOptions } from "../options";
import type { NoteSeverity } from "../types";
import { element, text, textContent, type ElementProperties, type Node } from "./nodes";
import { containerRest } from "./source";

export function transformContainer(
  node: ContainerDirective,
  context: MdastVisitorContext,
  options: ResolvedContainerOptions,
): void {
  const name = node.name.toLowerCase();
  const label = directiveLabel(node);
  const rest = label ?? containerRest(node, context.source);
  const children = node.children.filter((child) => !isDirectiveLabel(child));

  switch (name) {
    case "message":
      if (!options.message) {
        context.replaceNode(node, children);
        return;
      }

      renderMessage(node, context, rest, children);
      return;

    case "details":
      if (!options.details) {
        context.replaceNode(node, children);
        return;
      }

      renderDetails(node, context, rest, children, options);
      return;

    case "note":
      if (!options.note) {
        context.replaceNode(node, children);
        return;
      }

      renderNote(node, context, rest, children);
      return;

    default:
      renderUnknown(node, context, name, children, options);
  }
}

function renderMessage(
  node: ContainerDirective,
  context: MdastVisitorContext,
  rest: string,
  children: Node[],
): void {
  const alert = rest.toLowerCase() === "alert";

  if (rest !== "" && !alert) {
    context.report({
      message: `:::message の "${rest}" は解釈できません。alert だけ対応しています。`,
      node,
      severity: "warning",
    });
  }

  context.replaceNode(
    node,
    element("aside", { className: alert ? ["message", "message-alert"] : "message" }, children),
  );
}

function renderDetails(
  node: ContainerDirective,
  context: MdastVisitorContext,
  rest: string,
  children: Node[],
  options: ResolvedContainerOptions,
): void {
  const title = rest || options.detailsFallbackTitle;
  const openValue = node.attributes?.open;
  const open = openValue !== undefined && openValue !== "false";
  const properties: ElementProperties = { className: "details" };

  if (open) properties.open = true;

  const content =
    children.length > 0 ? [element("div", { className: "details-content" }, children)] : [];

  context.replaceNode(
    node,
    element("details", properties, [element("summary", {}, [text(title)]), ...content]),
  );
}

function renderNote(
  node: ContainerDirective,
  context: MdastVisitorContext,
  rest: string,
  children: Node[],
): void {
  const severity = noteSeverity(rest, node, context);

  context.replaceNode(
    node,
    element("aside", { className: ["note", `note-${severity}`] }, children),
  );
}

function renderUnknown(
  node: ContainerDirective,
  context: MdastVisitorContext,
  name: string,
  children: Node[],
  options: ResolvedContainerOptions,
): void {
  if (options.unknown === "drop") {
    context.removeNode(node);
    return;
  }

  context.report({
    message: `未対応の :::${name} です。内容をそのまま出力します。`,
    node,
    severity: "warning",
  });

  const safeName = name.replace(/[^a-z0-9-]/gu, "-");

  context.replaceNode(
    node,
    element(
      "div",
      { className: ["directive", "directive-unknown", `directive-${safeName}`] },
      children,
    ),
  );
}

function noteSeverity(
  rest: string,
  node: ContainerDirective,
  context: MdastVisitorContext,
): NoteSeverity {
  const value = rest.toLowerCase();

  if (value === "" || value === "info") return "info";
  if (value === "warn" || value === "warning") return "warn";
  if (value === "alert") return "alert";

  context.report({
    message: `:::note の "${rest}" は解釈できません。info / warn / alert のどれかを使ってください。`,
    node,
    severity: "warning",
  });

  return "info";
}

function isDirectiveLabel(node: unknown): node is Paragraph {
  return (
    typeof node === "object" &&
    node !== null &&
    "type" in node &&
    node.type === "paragraph" &&
    "data" in node &&
    typeof node.data === "object" &&
    node.data !== null &&
    "directiveLabel" in node.data &&
    node.data.directiveLabel === true
  );
}

function directiveLabel(node: ContainerDirective): string | undefined {
  const first = node.children[0];

  if (!isDirectiveLabel(first)) return undefined;

  return textContent(first.children).trim() || undefined;
}
