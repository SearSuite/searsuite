import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { DocNodeRegistry } from './DocNodeRegistry';
import {
  compareCursor,
  docPathsEqual,
  getTextNodeLength,
  resolveNode,
  type DocCursorPos,
  type DocTextRange,
} from './DocTextRange';
import {
  captureDocSelectionState,
  DocSelectionPointType,
  DocSelectionType,
  docTextPoint,
  emptyDocSelectionState,
  isDocBlockSelection,
  isDocTextSelection,
  nextDocSelectionGroup,
  type BaseDocSelection,
  type DocBoundarySelectionPoint,
  type DocCellSelectionPoint,
  type DocSelectionPoint,
  type DocSelectionState,
  type DocTextSelection,
  type DocBlockSelection,
  type DocSelectionPrimary,
} from './DocSelectionState';
import type { RichDocNode } from './RichDocNode';
import { readDocTextClipboardSelection } from './readDocTextClipboardSelection';
import { cloneRichDocument } from './cloneRichDocument';
import { type DocClipboardFragment } from './DocClipboardFragment';
import { normalizeDocSelectionTargets } from './DocSelectionTargets';

/** Immutable input for selection definitions. */
export interface DocSelectionContext {
  /** Optional paste diagnostic. The planner never writes to the host or clipboard. */
  readonly onMergeConflict?: () => void;
  readonly document: RichDocNode[];
  readonly nodes: DocNodeRegistry;
}

/** Render-neutral semantic targets shared by editing and clipboard operations. */
export enum DocSelectionTargetType {
  Text = 'text',
  Block = 'block',
  Cell = 'cell',
}

export type DocSelectionTarget =
  | { readonly type: DocSelectionTargetType.Text; readonly range: DocTextRange }
  | { readonly type: DocSelectionTargetType.Block; readonly path: readonly number[] }
  | { readonly type: DocSelectionTargetType.Cell; readonly path: readonly number[] };

/** Structural information published by the document command layer for one change. */
export interface DocSelectionChangeMap {
  readonly beforeDocument: RichDocNode[];
  readonly afterDocument: RichDocNode[];
  touchesPath(path: readonly number[]): boolean;
  mapText(position: DocCursorPos): DocCursorPos | undefined;
  mapPath(path: readonly number[]): readonly number[] | undefined;
  mapBoundary(position: DocBoundarySelectionPoint): DocBoundarySelectionPoint | undefined;
  mapBlockRange(
    parentPath: readonly number[],
    from: number,
    to: number,
  ): readonly Pick<DocBlockSelection, 'parentPath' | 'from' | 'to'>[];
  mapCell(position: DocCellSelectionPoint): DocCellSelectionPoint | undefined;
}

/** Content replacement contributed by a selection that supports rectangular pasting. */
export interface DocSelectionContentUpdate {
  readonly path: readonly number[];
  readonly content: readonly import('./RichDocSchema').Schema[];
}

/** Selection owners can plan block attributes alongside child replacements in one transaction. */
export interface DocSelectionAttributeUpdate {
  readonly path: readonly number[];
  readonly attribute: string;
  readonly value: unknown;
}

/** Atomic, selection-local changes accepted by the Doc clipboard command. */
export type DocSelectionPasteUpdate = DocSelectionContentUpdate | DocSelectionAttributeUpdate
  | { readonly path: readonly number[]; readonly remove: true };

/** Business behavior contributed by the selection kind's owner. */
export interface DocSelectionDefinition {
  readonly type: string;
  normalize(selection: BaseDocSelection, context: DocSelectionContext): readonly BaseDocSelection[];
  /** Removes overlapping coverage owned by a newer selection of the same type. */
  subtract?(
    selection: BaseDocSelection,
    covered: BaseDocSelection,
    context: DocSelectionContext,
  ): readonly BaseDocSelection[];
  contains?(selection: BaseDocSelection, point: DocSelectionPoint, context: DocSelectionContext): boolean;
  requiresDocumentMapping?(selection: BaseDocSelection): boolean;
  map(selection: BaseDocSelection, changes: DocSelectionChangeMap): readonly BaseDocSelection[];
  resolveTargets(selection: BaseDocSelection, context: DocSelectionContext): readonly DocSelectionTarget[];
  /** Captures a structured selection fragment without mutating document state. */
  capture?(selection: BaseDocSelection, context: DocSelectionContext): DocClipboardFragment | null;
  paste?(
    selection: BaseDocSelection,
    fragment: DocClipboardFragment,
    context: DocSelectionContext,
    /** Destination rank in the same logical order used for capture. */
    destination?: { readonly index: number; readonly count: number },
  ): readonly DocSelectionPasteUpdate[] | undefined;
  caret?(selection: BaseDocSelection, context: DocSelectionContext): DocCursorPos | undefined;
  selectAll?(selection: BaseDocSelection, context: DocSelectionContext): BaseDocSelection | undefined;
  navigate?(
    selection: BaseDocSelection,
    delta: { readonly row: number; readonly column: number; readonly lineEdge?: boolean },
    extend: boolean,
    context: DocSelectionContext,
  ): BaseDocSelection | undefined;
  bounds(selection: BaseDocSelection): { readonly anchor: DocSelectionPoint; readonly head: DocSelectionPoint };
}

/** Selection behavior of a container that accepts domain-specific hit points. */
export interface DocSelectionContainer {
  readonly nodeType: string;
  mapCell?(
    node: RichDocNode,
    point: DocCellSelectionPoint,
    changes: Omit<DocSelectionChangeMap, 'mapCell'>,
  ): DocCellSelectionPoint | undefined;
  textScope?(node: RichDocNode, path: readonly number[], point: DocSelectionPoint): readonly number[] | undefined;
  resolvePoint(node: RichDocNode, path: readonly number[], point: DocSelectionPoint): DocSelectionPoint | undefined;
  resolveRange(
    node: RichDocNode,
    path: readonly number[],
    anchor: DocSelectionPoint,
    head: DocSelectionPoint,
    identity: Pick<BaseDocSelection, 'id' | 'groupId'>,
  ): BaseDocSelection | undefined;
  readPlainText?(node: RichDocNode): string;
  boundary(node: RichDocNode, path: readonly number[], edge: 'start' | 'end'): DocSelectionPoint | undefined;
}

/** Editor-local semantic selection registry. It stores definitions, never editor selections. */
@Injectable()
export class DocSelectionRegistry {
  public static readonly symbol = Symbol.for('DocSelectionRegistry');
  readonly #definitions = new Map<string, DocSelectionDefinition>();
  readonly #containers = new Map<string, DocSelectionContainer>();
  #assertWrite: (() => void) | undefined;

  public constructor() {
    this.register(textDefinition);
    this.register(blockDefinition);
  }

  public enforceWriteBoundary(assertWrite: () => void): void {
    this.#assertWrite = assertWrite;
    Object.freeze(this);
  }

  public register(definition: DocSelectionDefinition): void {
    this.#assertWrite?.();
    if (this.#definitions.has(definition.type)) throw new SearError('Duplicate Doc selection definition.');
    this.#definitions.set(definition.type, definition);
  }

  public registerContainer(contribution: DocSelectionContainer): void {
    this.#assertWrite?.();
    if (this.#containers.has(contribution.nodeType)) throw new SearError('Duplicate Doc selection container.');
    this.#containers.set(contribution.nodeType, contribution);
  }

  public getContainer(type: string): DocSelectionContainer | undefined {
    return this.#containers.get(type);
  }

  public normalize(state: DocSelectionState, context: DocSelectionContext): DocSelectionState {
    const items: BaseDocSelection[] = [];
    const seen = new Set(state.selections.map(({ id }) => id));
    if (seen.size !== state.selections.length) throw new SearError('Duplicate Doc selection identity.');
    for (const candidate of state.selections) {
      const definition = this.#definition(candidate);
      for (const incoming of definition.normalize(candidate, context)) {
        const previous = items.flatMap((item) => {
          if (item.type !== incoming.type || item.groupId === incoming.groupId) return [item];
          const remaining = definition.subtract?.(item, incoming, context) ?? [item];
          return remaining.map((fragment, index) =>
            index === 0 ? fragment : { ...fragment, id: allocateFragmentId(item.id, seen) },
          );
        });
        items.splice(0, items.length, ...previous, incoming);
      }
    }
    const blocks = items.filter(isDocBlockSelection);
    const primaryItem = items.find((item) => item.id === state.primary?.selectionId);
    const selections = items.filter((selection) => {
      const bounds = this.#definition(selection).bounds(selection);
      if (blocks.some((block) => block.id !== selection.id && strictlyCovers(block, bounds.anchor, bounds.head)))
        return false;
      if (isDocTextSelection(selection) && !selection.draft) {
        return !items.some(
          (item) =>
            item.type !== selection.type &&
            this.#definition(item).contains?.(item, bounds.anchor, context) &&
            this.#definition(item).contains?.(item, bounds.head, context),
        );
      }
      return true;
    });
    const primary = primaryItem && selections.includes(primaryItem) ? state.primary : null;
    return this.withPrimary(selections, primary);
  }

  public withPrimary(
    selections: readonly BaseDocSelection[],
    primary: DocSelectionPrimary | null = null,
  ): DocSelectionState {
    const item = selections.find((selection) => selection.id === primary?.selectionId) ?? selections.at(-1);
    if (!item) return emptyDocSelectionState();
    return {
      selections,
      primary:
        item.id === primary?.selectionId ? primary : { selectionId: item.id, ...this.#definition(item).bounds(item) },
    };
  }

  /** Determines whether registered selection definitions need each intermediate document shape. */
  public requiresDocumentMapping(state: DocSelectionState): boolean {
    return state.selections.some((item) => this.#definition(item).requiresDocumentMapping?.(item));
  }

  public map(state: DocSelectionState, base: Omit<DocSelectionChangeMap, 'mapCell'>): DocSelectionState {
    const changes: DocSelectionChangeMap = {
      ...base,
      mapCell: (point) => {
        const table = resolveNode(base.beforeDocument, [...point.tablePath]);
        return table && this.#containers.get(table.type)?.mapCell?.(table, point, base);
      },
    };
    if (
      state.selections.some(
        (item) => isDocTextSelection(item) && item.draft && changes.touchesPath(item.draft.cellPath),
      )
    ) {
      state = captureDocSelectionState(state);
    }
    const seen = new Set(state.selections.map(({ id }) => id));
    const selections = state.selections.flatMap((item) =>
      this.#definition(item)
        .map(item, changes)
        .map((fragment, index) => (index === 0 ? fragment : { ...fragment, id: allocateFragmentId(item.id, seen) })),
    );
    const primary = selections.find((item) => item.id === state.primary?.selectionId);
    if (
      primary &&
      isDocBlockSelection(primary) &&
      state.primary?.anchor.type === DocSelectionPointType.Boundary &&
      state.primary.head.type === DocSelectionPointType.Boundary
    )
      return this.withPrimary(selections, { selectionId: primary.id, ...this.#definition(primary).bounds(primary) });
    const anchor = state.primary && mapSelectionPoint(state.primary.anchor, changes);
    const head = state.primary && mapSelectionPoint(state.primary.head, changes);
    return this.withPrimary(
      selections,
      state.primary && anchor && head ? { selectionId: state.primary.selectionId, anchor, head } : null,
    );
  }

  public targets(state: DocSelectionState, context: DocSelectionContext): readonly DocSelectionTarget[] {
    const targets = state.selections.flatMap((item) => this.#definition(item).resolveTargets(item, context));
    return normalizeDocSelectionTargets(targets);
  }

  public caret(selection: BaseDocSelection, context: DocSelectionContext): DocCursorPos | undefined {
    return this.#definition(selection).caret?.(selection, context);
  }

  /** Selects the focused container before escalating to the whole document. */
  public selectAll(state: DocSelectionState, context: DocSelectionContext): DocSelectionState | undefined {
    if (state.selections.length !== 1) return undefined;
    const item = state.selections[0];
    const selected = this.#definition(item).selectAll?.(item, context);
    return selected && this.normalize(this.withPrimary([selected]), context);
  }

  public navigate(
    selection: BaseDocSelection,
    delta: { row: number; column: number; lineEdge?: boolean },
    extend: boolean,
    context: DocSelectionContext,
  ): BaseDocSelection | undefined {
    return this.#definition(selection).navigate?.(selection, delta, extend, context);
  }

  public bounds(selection: BaseDocSelection) {
    return this.#definition(selection).bounds(selection);
  }

  #orderedSelections(state: DocSelectionState, context: DocSelectionContext): readonly BaseDocSelection[] {
    const compare = (a: DocSelectionPoint, b: DocSelectionPoint): number => {
      const cell = a.type === DocSelectionPointType.Cell ? a : b.type === DocSelectionPointType.Cell ? b : undefined;
      const text = a.type === DocSelectionPointType.Text ? a : b.type === DocSelectionPointType.Text ? b : undefined;
      if (cell && text) {
        const node = resolveNode(context.document, [...cell.tablePath]);
        const projected = node && this.#containers.get(node.type)?.resolvePoint(node, cell.tablePath, text);
        if (projected)
          return a === cell ? compareSelectionPoints(cell, projected) : compareSelectionPoints(projected, cell);
      }
      return compareSelectionPoints(a, b);
    };
    return [...state.selections].sort((a, b) => {
      const bound = (item: BaseDocSelection) => {
        const { anchor, head } = this.#definition(item).bounds(item);
        return compare(anchor, head) <= 0 ? anchor : head;
      };
      return compare(bound(a), bound(b));
    });
  }

  /** Plans configured range pastes before any content mutations are accepted. */
  public paste(
    state: DocSelectionState,
    fragment: DocClipboardFragment,
    context: DocSelectionContext,
  ): readonly DocSelectionPasteUpdate[] | undefined {
    if (!state.selections.length) return undefined;
    const updates = new Map<string, DocSelectionPasteUpdate>();
    const destinations = this.#orderedSelections(state, context);
    for (const [index, item] of destinations.entries()) {
      const planned = this.#definition(item).paste?.(item, fragment, context, { index, count: destinations.length });
      if (!planned) return undefined;
      for (const update of planned) {
        const key = update.path.join('.');
        updates.set('attribute' in update ? `${key}:${update.attribute}` : key, update);
      }
    }
    // All plans refer to the same input tree. Remove siblings in descending order after editing
    // anchors, including when disjoint selections in a row were supplied in reverse order.
    const edits: DocSelectionPasteUpdate[] = [], removals: DocSelectionPasteUpdate[] = [];
    for (const update of updates.values()) {
      if ('remove' in update) removals.push(update);
      else edits.push(update);
    }
    removals.sort((a, b) => compareCursor(
      { path: [...b.path], offset: 0 },
      { path: [...a.path], offset: 0 },
    ));
    return edits.concat(removals);
  }

  public capture(state: DocSelectionState, context: DocSelectionContext): DocClipboardFragment {
    const ordered = this.#orderedSelections(state, context);
    const blocks: DocClipboardFragment['blocks'][number][] = [];
    const lines: string[] = [];
    for (const item of ordered) {
      const definition = this.#definition(item);
      const fragment = definition.capture?.(item, context);
      if (!fragment) continue;
      blocks.push(...fragment.blocks);
      lines.push(
        fragment.plainText ??
          fragment.blocks
            .map(
              (block) =>
                this.#containers.get(block.type)?.readPlainText?.(block as RichDocNode) ?? readBlockText(block),
            )
            .join('\n'),
      );
    }
    const first = ordered[0], last = ordered.at(-1);
    const whole = ordered.length && (ordered.every(isDocBlockSelection) || (
      state.primary?.anchor.type === DocSelectionPointType.Boundary &&
      state.primary.head.type === DocSelectionPointType.Boundary &&
      ordered.some(isDocBlockSelection) && ordered.every(item => item.groupId === first.groupId)
    ));
    const continuous = first && last && isDocTextSelection(first) && isDocTextSelection(last) &&
      ordered.every((item) => item.groupId === first.groupId);
    return {
      blocks, plainText: lines.join('\n'),
      ...(whole ? { boundary: 'blocks' } : continuous ? { boundary: 'text' } : {}),
    };
  }

  public selectGroup(
    state: DocSelectionState,
    items: readonly BaseDocSelection[],
    anchor: DocSelectionPoint,
    head: DocSelectionPoint,
    mode: DocSelectionUpdateMode,
    context: DocSelectionContext,
  ): DocSelectionState {
    if (mode === DocSelectionUpdateMode.Toggle) {
      const selected = [...state.selections]
        .reverse()
        .find((item) => this.#definition(item).contains?.(item, head, context));
      if (selected)
        return this.withPrimary(
          state.selections.filter((item) => item.groupId !== selected.groupId),
          state.primary,
        );
    }
    const activeGroup = state.selections.find((item) => item.id === state.primary?.selectionId)?.groupId;
    const groupId = mode === DocSelectionUpdateMode.Extend && activeGroup ? activeGroup : nextDocSelectionGroup(state);
    const previous =
      mode === DocSelectionUpdateMode.Replace
        ? []
        : mode === DocSelectionUpdateMode.Extend
        ? state.selections.filter((item) => item.groupId !== groupId)
        : state.selections;
    const next = items.map((item, index) => ({ ...item, groupId, id: `${groupId}:${index}` }));
    const last = next.at(-1);
    return this.normalize(
      { selections: [...previous, ...next], primary: last ? { selectionId: last.id, anchor, head } : state.primary },
      context,
    );
  }

  #definition(selection: BaseDocSelection): DocSelectionDefinition {
    const definition = this.#definitions.get(selection.type);
    if (!definition) throw new SearError('Unknown Doc selection type.', { type: selection.type });
    return definition;
  }
}

export enum DocSelectionUpdateMode {
  Toggle = 'toggle',
  Replace = 'replace',
  Add = 'add',
  Extend = 'extend',
}

/** Returns the node path associated with a logical point. */
export function docSelectionPointPath(point: DocSelectionPoint): readonly number[] {
  if (point.type === DocSelectionPointType.Cell) return point.tablePath;
  if (point.type === DocSelectionPointType.Text && point.draft) return point.draft.cellPath;
  if (point.type === DocSelectionPointType.Boundary) return [...point.path, point.offset];
  return point.path;
}

/** Compares logical positions in document order, including offsets and grid coordinates. */
export function compareSelectionPoints(a: DocSelectionPoint, b: DocSelectionPoint): number {
  const ap = docSelectionPointPath(a),
    bp = docSelectionPointPath(b);
  if (a.type === DocSelectionPointType.Cell && b.type === DocSelectionPointType.Cell && docPathsEqual(ap, bp))
    return a.row - b.row || a.column - b.column;
  return compareCursor(
    { path: [...ap], offset: a.type === DocSelectionPointType.Text ? a.offset : 0 },
    { path: [...bp], offset: b.type === DocSelectionPointType.Text ? b.offset : 0 },
  );
}

/** Maps one logical position through the shared change map. */
export function mapSelectionPoint(
  point: DocSelectionPoint,
  changes: DocSelectionChangeMap,
): DocSelectionPoint | undefined {
  if (point.type === DocSelectionPointType.Cell) return changes.mapCell(point);
  if (point.type === DocSelectionPointType.Boundary) return changes.mapBoundary(point);
  if (point.draft) {
    const cellPath = changes.mapPath(point.draft.cellPath),
      tablePath = changes.mapPath(point.draft.tablePath);
    return cellPath && tablePath ? { ...point, draft: { ...point.draft, cellPath, tablePath } } : undefined;
  }
  const mapped = changes.mapText(point);
  return mapped && docTextPoint(mapped);
}

function allocateFragmentId(id: string, seen: Set<string>): string {
  let index = 1;
  while (seen.has(`${id}:${index}`)) index++;
  const next = `${id}:${index}`;
  seen.add(next);
  return next;
}

function strictlyCovers(block: DocBlockSelection, anchor: DocSelectionPoint, head: DocSelectionPoint): boolean {
  function inside(point: DocSelectionPoint): boolean {
    const path = docSelectionPointPath(point);
    if (point.type === DocSelectionPointType.Boundary && docPathsEqual(point.path, block.parentPath)) {
      return point.offset > block.from && point.offset < block.to;
    }
    return (
      block.parentPath.every((index, depth) => path[depth] === index) &&
      path[block.parentPath.length] >= block.from &&
      path[block.parentPath.length] < block.to
    );
  }
  return inside(anchor) && inside(head);
}

const textDefinition: DocSelectionDefinition = {
  type: DocSelectionType.Text,
  requiresDocumentMapping: (selection) => isDocTextSelection(selection) && !!selection.draft,
  normalize(selection, { document, nodes }) {
    if (!isDocTextSelection(selection)) return [];
    if (selection.draft) {
      return resolveNode(document, [...selection.draft.cellPath]) &&
        [selection.anchor, selection.head].every(
          (position) =>
            Number.isSafeInteger(position.offset) &&
            position.offset >= 0 &&
            position.path.every((part) => Number.isSafeInteger(part) && part >= 0),
        )
        ? [selection]
        : [];
    }
    const normalize = (position: DocCursorPos) => {
      const node = resolveNode(document, position.path);
      return node && nodes.isTextType(node.type)
        ? {
            path: [...position.path],
            offset: Math.max(0, Math.min(getTextNodeLength(document, position.path), position.offset)),
            ...(position.affinity ? { affinity: position.affinity } : {}),
          }
        : undefined;
    };
    const anchor = normalize(selection.anchor),
      head = normalize(selection.head);
    return anchor && head ? [{ ...selection, anchor, head }] : [];
  },
  contains(selection, point) {
    if (
      !isDocTextSelection(selection) ||
      point.type !== DocSelectionPointType.Text ||
      selection.draft?.sessionId !== point.draft?.sessionId
    )
      return false;
    const { start, end } = orderedText(selection);
    return compareCursor(start, point) <= 0 && compareCursor(point, end) <= 0;
  },
  subtract(selection, covered) {
    if (
      !isDocTextSelection(selection) ||
      !isDocTextSelection(covered) ||
      selection.draft?.sessionId !== covered.draft?.sessionId
    )
      return [selection];
    const { start, end } = orderedText(selection),
      next = orderedText(covered);
    if (compareCursor(end, next.start) < 0 || compareCursor(start, next.end) > 0) return [selection];
    if (compareCursor(next.start, next.end) === 0 && compareCursor(start, end) !== 0) return [selection];
    const result: DocTextSelection[] = [];
    if (compareCursor(start, next.start) < 0) result.push({ ...selection, anchor: start, head: next.start });
    if (compareCursor(next.end, end) < 0) result.push({ ...selection, anchor: next.end, head: end });
    return result;
  },
  map(selection, changes) {
    if (!isDocTextSelection(selection)) return [];
    if (selection.draft) {
      const cellPath = changes.mapPath(selection.draft.cellPath),
        tablePath = changes.mapPath(selection.draft.tablePath);
      return cellPath && tablePath ? [{ ...selection, draft: { ...selection.draft, cellPath, tablePath } }] : [];
    }
    const anchor = changes.mapText(selection.anchor),
      head = changes.mapText(selection.head);
    return anchor && head ? [{ ...selection, anchor, head }] : [];
  },
  resolveTargets(selection) {
    return isDocTextSelection(selection) && !selection.draft
      ? [{ type: DocSelectionTargetType.Text, range: selection }]
      : [];
  },
  capture(selection, context) {
    return isDocTextSelection(selection) && !selection.draft
      ? readDocTextClipboardSelection(context.document, selection, context.nodes)?.fragment ?? null
      : null;
  },
  bounds(selection) {
    const text = selection as DocTextSelection;
    return { anchor: docTextPoint(text.anchor, text.draft), head: docTextPoint(text.head, text.draft) };
  },
};

const blockDefinition: DocSelectionDefinition = {
  type: DocSelectionType.Block,
  normalize(selection, { document }) {
    if (!isDocBlockSelection(selection)) return [];
    const siblings = selection.parentPath.length ? resolveNode(document, [...selection.parentPath])?.content : document;
    if (!siblings || !Number.isSafeInteger(selection.from) || !Number.isSafeInteger(selection.to)) return [];
    const from = Math.max(0, selection.from),
      to = Math.min(siblings.length, selection.to);
    return from < to ? [{ ...selection, from, to }] : [];
  },
  contains(selection, point) {
    return isDocBlockSelection(selection) && strictlyCovers(selection, point, point);
  },
  subtract(selection, covered) {
    if (
      !isDocBlockSelection(selection) ||
      !isDocBlockSelection(covered) ||
      !docPathsEqual(selection.parentPath, covered.parentPath) ||
      selection.to <= covered.from ||
      selection.from >= covered.to
    )
      return [selection];
    const result: DocBlockSelection[] = [];
    if (selection.from < covered.from) result.push({ ...selection, to: covered.from });
    if (selection.to > covered.to) result.push({ ...selection, from: covered.to });
    return result;
  },
  map(selection, changes) {
    if (!isDocBlockSelection(selection)) return [];
    return changes
      .mapBlockRange(selection.parentPath, selection.from, selection.to)
      .map((range) => ({ ...selection, ...range }));
  },
  resolveTargets(selection) {
    if (!isDocBlockSelection(selection)) return [];
    return Array.from({ length: selection.to - selection.from }, (_, index) => ({
      type: DocSelectionTargetType.Block,
      path: [...selection.parentPath, selection.from + index],
    }));
  },
  capture(selection, { document }) {
    if (!isDocBlockSelection(selection)) return null;
    const siblings = selection.parentPath.length ? resolveNode(document, [...selection.parentPath])?.content : document;
    const blocks = siblings?.slice(selection.from, selection.to) ?? [];
    return { blocks: cloneRichDocument(blocks) };
  },
  bounds(selection) {
    const block = selection as DocBlockSelection;
    return {
      anchor: { type: DocSelectionPointType.Boundary, path: block.parentPath, offset: block.from },
      head: { type: DocSelectionPointType.Boundary, path: block.parentPath, offset: block.to },
    };
  },
};

/** Orders text ranges in document order for disjoint edit planning. */
export function compareDocTextRanges(a: DocTextRange, b: DocTextRange): number {
  return compareCursor(a.anchor, b.anchor) || compareCursor(a.head, b.head);
}

/** Plain-text projection of a portable block and its nested text leaves. */
function readBlockText(block: import('./RichDocSchema').Schema): string {
  if ('text' in block) return block.text ?? '';
  const content = block.content ?? [];
  return content.map(readBlockText).join(content.some((child) => !('text' in child)) ? '\n' : '');
}

function orderedText(selection: DocTextRange) {
  return compareCursor(selection.anchor, selection.head) <= 0
    ? { start: selection.anchor, end: selection.head }
    : { start: selection.head, end: selection.anchor };
}
