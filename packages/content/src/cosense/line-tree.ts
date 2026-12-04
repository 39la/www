export interface LineTreeNode<T> {
  block: T;
  indent: number;
  blanksBefore: number;
  end: number;
  children: LineTreeNode<T>[];
}

export function buildLineTree<T>(
  blocks: readonly T[],
  lineCount: number,
  start: (block: T) => number,
  indent: (block: T) => number,
  isBlank?: (block: T) => boolean,
): LineTreeNode<T>[] {
  const roots: LineTreeNode<T>[] = [];
  const stack: LineTreeNode<T>[] = [];
  let blanks = 0;

  for (const block of blocks) {
    if (isBlank?.(block)) {
      blanks += 1;
      continue;
    }

    const depth = Math.max(0, indent(block));
    const node: LineTreeNode<T> = {
      block,
      indent: depth,
      blanksBefore: blanks,
      end: lineCount,
      children: [],
    };
    blanks = 0;

    while (true) {
      const top = stack.at(-1);
      if (!top || top.indent < depth) break;
      stack.pop();
      top.end = start(block) - 1;
    }

    const parent = stack.at(-1);
    if (parent) parent.children.push(node);
    else roots.push(node);

    stack.push(node);
  }

  return roots;
}
