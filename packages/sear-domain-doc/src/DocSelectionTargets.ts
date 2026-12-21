import { compareCursor, normalizeSelection, resolveNode, type DocTextRange } from './DocTextRange';
import { DocSelectionTargetType, type DocSelectionContext, type DocSelectionTarget } from './DocSelectionRegistry';
import { findSelectionTextPoint } from './resolveDocSelectionGesture';

/** Logical extent of a target, for deterministic document-order transfer and editing. */
export function docSelectionTargetPath(target: DocSelectionTarget): readonly number[] {
  return target.type === DocSelectionTargetType.Text ? normalizeSelection(target.range).start.path : target.path;
}

/** Orders semantic targets without imposing a rendering order. */
export function compareDocSelectionTargets(left: DocSelectionTarget, right: DocSelectionTarget): number {
  const a = docSelectionTargetPath(left),
    b = docSelectionTargetPath(right);
  const start = (target: DocSelectionTarget) =>
    target.type === DocSelectionTargetType.Text ? normalizeSelection(target.range).start.offset : 0;
  return compareCursor({ path: [...a], offset: start(left) }, { path: [...b], offset: start(right) });
}

/** Deduplicates structural and text targets; overlapping text ranges are merged exactly. */
export function normalizeDocSelectionTargets(targets: readonly DocSelectionTarget[]): DocSelectionTarget[] {
  type StructuralTarget = Exclude<DocSelectionTarget, { type: DocSelectionTargetType.Text }>;
  const unique = new Map<string, StructuralTarget>();
  const text: DocTextRange[] = [];
  for (const target of targets) {
    if (target.type === DocSelectionTargetType.Text) text.push(target.range);
    else unique.set(JSON.stringify(target), target);
  }
  const structural = [...unique.values()];
  const blockPaths = new Set(
    structural.filter((target) => target.type === DocSelectionTargetType.Block).map((target) => target.path.join('.')),
  );
  const containsPrefix = (paths: ReadonlySet<string>, path: readonly number[], length: number) => {
    for (let depth = 1; depth <= length; depth++) {
      if (paths.has(path.slice(0, depth).join('.'))) return true;
    }
    return false;
  };
  const retained = structural.filter((target) => !containsPrefix(blockPaths, target.path, target.path.length - 1));
  const retainedPaths = new Set(retained.map((target) => target.path.join('.')));
  const ranges = text.map(normalizeSelection).sort((a, b) => compareCursor(a.start, b.start));
  const merged: typeof ranges = [];
  for (const range of ranges) {
    let commonDepth = 0;
    while (commonDepth < range.start.path.length && range.start.path[commonDepth] === range.end.path[commonDepth])
      commonDepth++;
    if (containsPrefix(retainedPaths, range.start.path, commonDepth)) continue;
    const previous = merged.at(-1);
    if (previous && compareCursor(previous.end, range.start) >= 0) {
      if (compareCursor(previous.end, range.end) < 0) previous.end = range.end;
    } else merged.push({ ...range });
  }
  return [
    ...retained,
    ...merged.map(({ start, end }) => ({
      type: DocSelectionTargetType.Text as const,
      range: { anchor: start, head: end },
    })),
  ].sort(compareDocSelectionTargets);
}

/** Projects selected blocks and cells into their editable text ranges for formatting. */
export function resolveDocSelectionTextRanges(
  targets: readonly DocSelectionTarget[],
  context: DocSelectionContext,
): readonly DocTextRange[] {
  const ranges = targets.flatMap((target): DocTextRange[] => {
    if (target.type === DocSelectionTargetType.Text) return [target.range];
    const node = resolveNode(context.document, [...target.path]);
    if (!node) return [];
    // Each paragraph is an independent flow, including paragraphs in merged cell anchors.
    function visit(current: typeof node, path: readonly number[]): DocTextRange[] {
      if (!current) return [];
      if (current.content.some((child) => context.nodes.isTextType(child.type))) {
        const anchor = findSelectionTextPoint(current, path, 'start', context);
        const head = findSelectionTextPoint(current, path, 'end', context);
        return anchor && head ? [{ anchor, head }] : [];
      }
      return current.content.flatMap((child, index) => visit(child, [...path, index]));
    }
    return visit(node, target.path);
  });
  return normalizeDocSelectionTargets(ranges.map((range) => ({ type: DocSelectionTargetType.Text, range }))).flatMap(
    (target) => (target.type === DocSelectionTargetType.Text ? [target.range] : []),
  );
}
