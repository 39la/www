import type { Paragraph } from "mdast";
import type { DialectContext } from "./context";
import type { ResolvedContainerOptions } from "../options";
import type { NoteSeverity } from "../types";
import { element, text, textContent, type Directive, type ElementProperties } from "./nodes";
import { containerRest } from "./source";

export type ContainerPlan =
  | { kind: "drop" }
  | { kind: "unwrap" }
  | {
      kind: "element";
      tag: "aside" | "details" | "div";
      properties: ElementProperties;
      title?: string;
      wrapContent?: boolean;
      warning?: string;
    };

export function resolveContainer(
  name: string,
  rest: string,
  attributes: Directive["attributes"],
  options: ResolvedContainerOptions | null,
): ContainerPlan {
  const lower = name.toLowerCase();

  if (!options) return { kind: "unwrap" };

  switch (lower) {
    case "message": {
      if (!options.message) return { kind: "unwrap" };
      const alert = rest.toLowerCase() === "alert";
      const warning =
        rest !== "" && !alert
          ? `:::message の "${rest}" は解釈できません。alert だけ対応しています。`
          : undefined;
      return {
        kind: "element",
        tag: "aside",
        properties: { className: alert ? ["message", "message-alert"] : "message" },
        warning,
      };
    }

    case "details": {
      if (!options.details) return { kind: "unwrap" };
      const openValue = attributes?.open;
      const open = openValue !== undefined && openValue !== "false";
      const properties: ElementProperties = { className: "details" };
      if (open) properties.open = true;
      return {
        kind: "element",
        tag: "details",
        properties,
        title: rest || options.detailsFallbackTitle,
        wrapContent: true,
      };
    }

    case "note": {
      if (!options.note) return { kind: "unwrap" };
      const severity = noteSeverity(rest);
      return {
        kind: "element",
        tag: "aside",
        properties: { className: ["note", `note-${severity.severity}`] },
        warning: severity.warning,
      };
    }

    default: {
      if (options.unknown === "drop") return { kind: "drop" };
      const safeName = lower.replace(/[^a-z0-9-]/gu, "-");
      return {
        kind: "element",
        tag: "div",
        properties: { className: ["directive", "directive-unknown", `directive-${safeName}`] },
        warning: `未対応の :::${lower} です。内容をそのまま出力します。`,
      };
    }
  }
}

export function transformContainer(
  node: Directive,
  context: DialectContext,
  options: ResolvedContainerOptions | null,
): void {
  const plan = resolveContainer(
    node.name,
    directiveLabel(node) ?? containerRest(node, context.source),
    node.attributes,
    options,
  );

  if (plan.kind === "unwrap") {
    context.replaceNode(
      node,
      node.children.filter((child) => !isDirectiveLabel(child)),
    );
    return;
  }

  if (plan.kind === "drop") {
    context.removeNode(node);
    return;
  }

  if (plan.warning) {
    context.report({ message: plan.warning, node, severity: "warning" });
  }

  const children = node.children.filter((child) => !isDirectiveLabel(child));

  if (plan.tag === "details") {
    const content =
      plan.wrapContent && children.length > 0
        ? [element("div", { className: "details-content" }, children)]
        : [];
    context.replaceNode(
      node,
      element("details", plan.properties, [
        element("summary", {}, [text(plan.title ?? "")]),
        ...content,
      ]),
    );
    return;
  }

  context.replaceNode(node, element(plan.tag, plan.properties, children));
}

function noteSeverity(rest: string): { severity: NoteSeverity; warning?: string } {
  const value = rest.toLowerCase();

  if (value === "" || value === "info") return { severity: "info" };
  if (value === "warn" || value === "warning") return { severity: "warn" };
  if (value === "alert") return { severity: "alert" };

  return {
    severity: "info",
    warning: `:::note の "${rest}" は解釈できません。info / warn / alert のどれかを使ってください。`,
  };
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

function directiveLabel(node: Directive): string | undefined {
  const first = node.children[0];

  if (!isDirectiveLabel(first)) return undefined;

  return textContent(first.children).trim() || undefined;
}
