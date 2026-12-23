import {
  DocSelectionType, isCollapsed, isDocBlockSelection, isDocTextSelection, normalizeSelection,
  type BaseDocSelection, type DocBlockSelection,
} from '@searsuite/sear-domain-doc';

/** Half-open root block interval in document order. */
export interface DocRootBlockRange {
  readonly from: number;
  readonly to: number;
}

/** Projects selected prose and complete root blocks onto ordered, merged root intervals. */
export function readDocRootBlockMoveRanges(
  selections: readonly BaseDocSelection[],
  blockCount: number,
): readonly DocRootBlockRange[] {
  if (selections.some((selection) => isDocTextSelection(selection) && selection.draft)) return [];
  const ranges: DocRootBlockRange[] = [];
  for (const selection of selections) {
    if (isDocBlockSelection(selection) && !selection.parentPath.length) {
      ranges.push({ from: selection.from, to: selection.to });
    } else if (isDocTextSelection(selection) && !isCollapsed(selection)) {
      const { start, end } = normalizeSelection(selection);
      const from = start.path[0];
      const last = end.path[0];
      const endsBeforeBlock = last > from && end.offset === 0 && end.path.slice(1).every((part) => part === 0);
      ranges.push({ from, to: last + Number(!endsBeforeBlock) });
    }
  }
  const merged: DocRootBlockRange[] = [];
  ranges.sort((left, right) => left.from - right.from);
  for (const range of ranges) {
    if (!Number.isSafeInteger(range.from) || !Number.isSafeInteger(range.to) ||
      range.from < 0 || range.to > blockCount || range.from >= range.to) continue;
    const previous = merged.at(-1);
    if (previous && range.from <= previous.to) merged[merged.length - 1] = { from: previous.from, to: Math.max(previous.to, range.to) };
    else merged.push(range);
  }
  // A text range in one block is still a text selection. Its grip can select the complete block explicitly.
  return merged.length === 1 && merged[0].to === merged[0].from + 1 &&
    !(selections.length === 1 && isDocBlockSelection(selections[0])) ? [] : merged;
}

/** Shared rank mapping for moving sorted, disjoint root intervals into one contiguous selection. */
export class DocBlockMovePlan {
  public readonly count: number;
  public readonly destination: number;
  readonly #ranges: readonly (DocRootBlockRange & { readonly preceding: number })[];
  readonly #boundary: number;

  public constructor(ranges: readonly DocRootBlockRange[], boundary: number) {
    let count = 0;
    this.#ranges = ranges.map((range) => {
      const entry = { ...range, preceding: count };
      count += range.to - range.from;
      return entry;
    });
    this.count = count;
    this.#boundary = boundary;
    this.destination = boundary - this.#countBefore(boundary);
  }

  public get isNoop(): boolean {
    return this.#ranges.length === 1 && this.#ranges[0].from === this.destination;
  }

  /** Maps an original rank into the final document order. */
  public mapIndex(index: number): number {
    const range = this.#ranges[this.#rangeIndex(index)];
    const earlier = this.#countBefore(index);
    return range && range.from <= index
      ? this.destination + earlier
      : index - earlier + (index >= this.#boundary ? this.count : 0);
  }

  /** Emits reversible single-node moves in the order in which their ranks apply. */
  public *moves(): Iterable<{ readonly from: number; readonly to: number }> {
    if (this.isNoop) return;
    if (this.#ranges.length === 1) {
      const { from, to } = this.#ranges[0];
      // Moving the intervening siblings produces the same order with fewer operations for a large selection.
      if (this.#boundary < from && from - this.#boundary < this.count) {
        for (let rank = this.#boundary; rank < from; rank++) yield { from: this.#boundary, to: to - 1 };
        return;
      }
      if (this.#boundary > to && this.#boundary - to < this.count) {
        for (let rank = to; rank < this.#boundary; rank++) yield { from: rank, to: from + rank - to };
        return;
      }
    }
    let destination = this.#boundary - 1;
    for (let i = this.#ranges.length - 1; i >= 0; i--) {
      const range = this.#ranges[i];
      for (let from = Math.min(range.to, this.#boundary) - 1; from >= range.from; from--) {
        if (from !== destination) yield { from, to: destination };
        destination--;
      }
    }
    destination = this.#boundary;
    for (const range of this.#ranges) {
      for (let from = Math.max(range.from, this.#boundary); from < range.to; from++) {
        if (from !== destination) yield { from, to: destination };
        destination++;
      }
    }
  }

  #countBefore(index: number): number {
    const range = this.#ranges[this.#rangeIndex(index)];
    return range ? range.preceding + Math.max(0, index - range.from) : this.count;
  }

  #rangeIndex(index: number): number {
    let left = 0, right = this.#ranges.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (this.#ranges[mid].to <= index) left = mid + 1;
      else right = mid;
    }
    return left;
  }
}

export function createMovedDocBlockSelection(plan: DocBlockMovePlan, previous?: DocBlockSelection): DocBlockSelection {
  return {
    id: previous?.id ?? 'block', groupId: previous?.groupId ?? 'block', type: DocSelectionType.Block, parentPath: [],
    from: plan.destination, to: plan.destination + plan.count,
  };
}
