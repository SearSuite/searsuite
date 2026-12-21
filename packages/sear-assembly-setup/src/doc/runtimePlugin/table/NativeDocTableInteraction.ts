import {
  ResizeDocTableCommand,
  SetDocSelectionCommand,
  UndoDocCommand,
  RedoDocCommand,
} from '@searsuite/sear-assembly-doc';
import {
  defineDocCommand,
  defineDocQuery,
  type DocCommandBus,
  type DocQueryRegistry,
} from '@searsuite/sear-assembly-commands';
import { type Pipeline } from '@searsuite/sear-assembly-plugin';
import { ReadDocCommittedStateQuery, ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import {
  DocTableAttribute,
  DocTableNodeType,
  computeFirstBaselineY,
  isCollapsed,
  type DocNodeRegistry,
  type DocNodeId,
  type RichDocNode,
  type RichTextBlockBox,
  type DocTableGridCell,
  type TableAttrs,
} from '@searsuite/sear-domain-doc';
import { findDocTextPath } from '@searsuite/sear-domain-commands';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { Rect, expandGridSelection, type Point, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { columnIndexToLabel } from '@searsuite/sear-foundation-utils';
import {
  planAxisResize,
  getSelectedAxisIndices,
  SheetResizeAxis,
  type SheetDimensionResizeInput,
} from '@searsuite/sear-plugin-resize';
import {
  getSheetSelectionShadeRects,
  sheetHeaderHighlightPluginConfig,
  sheetSelectionColors,
} from '@searsuite/sear-render';
import { type CoordinatePoint, type CoordinateTransformer, type RenderContext } from '@searsuite/sear-render-context';
import { ScopedCursorEngine, CursorToken, type CursorEngine } from '@searsuite/sear-render-cursor';
import {
  createSheetCellFont,
  defaultSheetHeaderStyle,
  paintRichTextBoxBorder,
  paintSheetCornerMarker,
  ViewportOverlayNode,
} from '@searsuite/sear-render-node';
import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { type TextShaper } from '@searsuite/sear-render-metrics';
import { createTableAxisDimensions } from '../../../createTableAxisDimensions';
import { type DocInputBindingRegistry, type DocSelectionDragHandler } from '../../DocInputBindingRegistry';
import { type DocPointerInput } from '../../DocInteractionRuntime';
import { type DocViewRuntime } from '../../DocViewContracts';
import {
  nativeDocTableHeaderHeight,
  nativeDocTableDefaultRowHeight,
  type NativeDocTableGeometry,
} from './layoutDocTable';

const headerWidth = defaultSheetConfig.sheetOffsetX;
const headerHeight = nativeDocTableHeaderHeight;
const handleTolerance = 4;
const minimumSize = 1;

/** Selection gestures are distinct from the native document's textual selection. */
export enum NativeDocTableSelectionKind {
  Cell = 'cell',
  Row = 'row',
  Column = 'column',
  All = 'all',
}

/** Detached native table range, independent of the document's text selection. */
export interface NativeDocTableSelection {
  readonly tableId: DocNodeId;
  readonly kind: NativeDocTableSelectionKind;
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
}

/** Reads the active native table grid selection. */
export const ReadNativeDocTableSelectionQuery = defineDocQuery<void, NativeDocTableSelection | null>(
  'doc.table.readSelection',
);

/** A native block and its measured grid in document-world coordinates. */
export interface NativeDocTableFrame {
  readonly table: RichDocNode;
  readonly block: DocBlockLayout;
  readonly geometry: NativeDocTableGeometry;
  readonly x: number;
  readonly y: number;
  readonly offsetX: number;
}

interface GridSelection {
  readonly tableId: DocNodeId;
  readonly kind: NativeDocTableSelectionKind;
  readonly anchor: Rect;
  readonly range: Rect;
}

const setNativeTableSelection = defineDocCommand<GridSelection | undefined>('doc.table.selectRange');

interface ResizeHandle {
  readonly axis: SheetResizeAxis;
  readonly index: number;
}

/** Find the logical axis interval containing a coordinate. */
function axisIndex(boundaries: readonly number[], point: number): number {
  let lo = 0;
  let hi = boundaries.length - 1;
  if (hi <= 0) return 0;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (point < boundaries[mid]) hi = mid;
    else lo = mid;
  }
  return lo;
}

function axisBoundaries(frame: NativeDocTableFrame, axis: SheetResizeAxis): readonly number[] {
  return axis === SheetResizeAxis.Row ? frame.geometry.rowBoundaries : frame.geometry.columnBoundaries;
}

function contains(rect: PositionRectProps, point: CoordinatePoint): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
}

function fill(context: RenderContext, rect: PositionRectProps, color: string): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  context.beginPath();
  context.setFillStyle(color);
  context.rect(rect.x, rect.y, rect.width, rect.height);
  context.fill();
}

function headerRects(frame: NativeDocTableFrame, viewport: CoordinatePoint) {
  const margin = Math.max(0, frame.x - viewport.x);
  // In an edge-to-edge host, keep a narrow native row handle inside the cell's padding.
  const rowHandleWidth = Math.max(6, Math.min(headerWidth, margin));
  const left = frame.x - Math.min(margin, rowHandleWidth);
  const top = frame.y - headerHeight;
  return {
    rows: { x: left, y: frame.y, width: rowHandleWidth, height: frame.geometry.contentHeight },
    columns: { x: frame.x, y: top, width: frame.block.rect.width, height: headerHeight },
    corner: { x: left, y: top, width: rowHandleWidth, height: headerHeight },
  };
}

function clip(context: RenderContext, rect: PositionRectProps): void {
  context.beginPath();
  context.rect(rect.x, rect.y, rect.width, rect.height);
  context.clip();
}

/** Owns hover chrome, cell-range selection and axis resizing for the native Doc table. */
export class NativeDocTableInteraction {
  readonly #cursor: ScopedCursorEngine;
  readonly #releaseInput: () => void;
  readonly #releaseSelectionDrag: () => void;
  #hovered: DocNodeId | undefined;
  #selected: GridSelection | undefined;
  #drag: (() => void) | undefined;
  #guide: { readonly frame: NativeDocTableFrame; readonly handle: ResizeHandle; readonly position: number } | undefined;

  public constructor(
    private readonly runtime: DocViewRuntime,
    private readonly coordinates: CoordinateTransformer,
    private readonly autoFit: (
      frame: NativeDocTableFrame,
      axis: SheetResizeAxis,
      indices: readonly number[],
    ) => readonly SheetDimensionResizeInput[],
    private readonly refresh: () => void,
    private readonly interactionPipeline: (name: string) => Pipeline,
    input: DocInputBindingRegistry,
    private readonly nodes: DocNodeRegistry,
    private readonly textShaper: TextShaper,
    cursor: CursorEngine | undefined,
  ) {
    this.#cursor = new ScopedCursorEngine(cursor);
    this.#cursor.mount(runtime.render.context.getRoot());
    this.#releaseSelectionDrag = input.registerSelectionDrag((pointer) => this.#beginTextSelectionDrag(pointer));
    this.#releaseInput = input.registerEmbeddedInputOwner({
      isActive: () => !!this.#activeSelection(),
      text: {
        onTextInput: (event) => {
          if (this.#selected?.kind === NativeDocTableSelectionKind.Cell && this.#enterCell()) {
            input.createTextHandlers().onTextInput?.(event);
          }
        },
      },
      keyboard: {
        onEscape: () => {
          this.clear();
          return true;
        },
        onEnter: () => this.#enterCell(),
        onEdit: () => this.#enterCell(),
        onUndo: () => {
          if (this.runtime.commands.has(UndoDocCommand)) this.runtime.commands.run(UndoDocCommand, undefined);
        },
        onRedo: () => {
          if (this.runtime.commands.has(RedoDocCommand)) this.runtime.commands.run(RedoDocCommand, undefined);
        },
        onSelectAll: () => {
          const frame = this.#selected && this.#frame(this.#selected.tableId);
          if (frame) this.#select(frame, NativeDocTableSelectionKind.All, [0, 0]);
        },
      },
    });
  }

  /** Registers the local native grid selection on the owning Doc command bus. */
  public registerCommands(commands: DocCommandBus): void {
    commands.register(setNativeTableSelection, (selection) => ({
      id: setNativeTableSelection.id,
      execute: () => ({
        pipeline: this.interactionPipeline(setNativeTableSelection.id).addLocalAction(
          setNativeTableSelection.id,
          () => {
            selection?.anchor.lockMutations();
            if (selection?.range !== selection?.anchor) selection?.range.lockMutations();
            this.#selected = selection;
          },
        ),
      }),
    }));
  }

  /** Exposes detached grid bounds to the native Doc host. */
  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadNativeDocTableSelectionQuery, () => {
      const selection = this.#activeSelection();
      if (!selection) return null;
      const [start, end] = selection.range.shape;
      return {
        tableId: selection.tableId,
        kind: selection.kind,
        start: [start[0], start[1]] as const,
        end: [end[0], end[1]] as const,
      };
    });
  }

  #setSelection(selection: GridSelection | undefined): void {
    this.runtime.commands.run(setNativeTableSelection, selection);
  }

  public destroy(): void {
    this.#drag?.();
    this.#releaseInput();
    this.#releaseSelectionDrag();
    this.#cursor.unmount();
    this.#selected = undefined;
    this.#hovered = undefined;
  }

  public clear(): void {
    if (!this.#selected) return;
    this.#setSelection(undefined);
  }

  #frames(): NativeDocTableFrame[] {
    const layout = this.runtime.layout.core.getDocRenderLayoutState();
    if (!layout) return [];
    const document = this.runtime.queries.run(ReadDocCommittedStateQuery, undefined).document;
    return layout.visibleBlocks.flatMap((block) => {
      const table = document[block.index];
      const geometry =
        table?.type === DocTableNodeType.Table ? (block.viewGeometry as NativeDocTableGeometry | undefined) : undefined;
      return geometry
        ? [
            {
              table,
              block,
              geometry,
              x: layout.documentRect.x,
              y: layout.documentRect.y + block.rect.y + geometry.contentTop,
              offsetX: block.horizontalViewport?.offsetX ?? 0,
            },
          ]
        : [];
    });
  }

  #frame(id: DocNodeId): NativeDocTableFrame | undefined {
    return this.#frames().find((frame) => frame.block.id === id);
  }

  #activeSelection(frame?: NativeDocTableFrame): GridSelection | undefined {
    const selection = this.#selected;
    if (!selection) return undefined;
    const current = frame ?? this.#frame(selection.tableId);
    if (!current || current.block.id !== selection.tableId) return undefined;
    const end = selection.range.getPoint(1);
    return end[0] < current.geometry.grid.rows.length && end[1] < current.geometry.grid.columns ? selection : undefined;
  }

  #world(pointer: DocPointerInput): CoordinatePoint {
    const offset = this.runtime.platform.readViewOffset(this.runtime.render.context.getRoot());
    return this.coordinates.viewToWorld({ x: pointer.viewX - offset.x, y: pointer.viewY - offset.y });
  }

  #body(frame: NativeDocTableFrame): PositionRectProps {
    return { x: frame.x, y: frame.y, width: frame.block.rect.width, height: frame.geometry.contentHeight };
  }

  #hit(point: CoordinatePoint): NativeDocTableFrame | undefined {
    const frames = this.#frames();
    const scroll = this.runtime.scroll.manager.getState();
    const active = frames.find(
      (frame) =>
        (frame.block.id === this.#hovered || frame.block.id === this.#selected?.tableId) &&
        Object.values(headerRects(frame, scroll)).some((rect) => contains(rect, point)),
    );
    if (active) return active;
    return frames.find(
      (frame) => contains(this.#body(frame), point) || contains(headerRects(frame, scroll).columns, point),
    );
  }

  #headerKind(frame: NativeDocTableFrame, point: CoordinatePoint): NativeDocTableSelectionKind | undefined {
    const headers = headerRects(frame, this.runtime.scroll.manager.getState());
    if (contains(headers.corner, point)) return NativeDocTableSelectionKind.All;
    if (contains(headers.rows, point)) return NativeDocTableSelectionKind.Row;
    if (contains(headers.columns, point)) return NativeDocTableSelectionKind.Column;
    return undefined;
  }

  #indices(frame: NativeDocTableFrame, point: CoordinatePoint): Point {
    return [
      axisIndex(frame.geometry.rowBoundaries, point.y - frame.y),
      axisIndex(frame.geometry.columnBoundaries, point.x - frame.x + frame.offsetX),
    ];
  }

  #resizeHandle(
    frame: NativeDocTableFrame,
    point: CoordinatePoint,
    kind: NativeDocTableSelectionKind | undefined,
  ): ResizeHandle | undefined {
    // The native grid can resize directly from a cell border as well as its hover headers.
    const row = kind === NativeDocTableSelectionKind.Row || kind === undefined;
    const col = kind === NativeDocTableSelectionKind.Column || kind === undefined;
    const candidates = [
      ...(row ? [{ axis: SheetResizeAxis.Row, value: point.y - frame.y }] : []),
      ...(col ? [{ axis: SheetResizeAxis.Column, value: point.x - frame.x + frame.offsetX }] : []),
    ];
    for (const { axis, value } of candidates) {
      const boundaries = axisBoundaries(frame, axis);
      const index = axisIndex(boundaries, value);
      for (const boundary of [index + 1, index]) {
        if (
          boundary > 0 &&
          boundary < boundaries.length &&
          Math.abs(value - boundaries[boundary]) <= (kind === undefined ? 2 : handleTolerance)
        ) {
          return { axis, index: boundary - 1 };
        }
      }
    }
    return undefined;
  }

  public move(pointer: DocPointerInput): void {
    if (this.#drag) return;
    const point = this.#world(pointer);
    const frame = this.#hit(point);
    const previous = this.#hovered;
    this.#hovered = frame?.block.id;
    if (frame) {
      const kind = this.#headerKind(frame, point);
      const resize = this.#resizeHandle(frame, point, kind);
      if (resize || kind !== undefined) {
        this.#cursor.apply(
          resize
            ? resize.axis === SheetResizeAxis.Row
              ? CursorToken.RowResize
              : CursorToken.ColumnResize
            : kind === NativeDocTableSelectionKind.Row
            ? CursorToken.RowSelect
            : kind === NativeDocTableSelectionKind.Column
            ? CursorToken.ColumnSelect
            : CursorToken.Pointer,
        );
        this.#cursor.activate();
      } else this.#cursor.deactivate();
    } else this.#cursor.deactivate();
    if (previous !== this.#hovered) this.refresh();
  }

  public leave(): void {
    if (this.#drag) return;
    this.#cursor.deactivate();
    if (this.#hovered) {
      this.#hovered = undefined;
      this.refresh();
    }
  }

  public start(pointer: DocPointerInput): void {
    if ((pointer.button ?? 0) !== 0) return;
    const point = this.#world(pointer);
    const frame = this.#hit(point);
    if (!frame || !frame.geometry.grid.rows.length || !frame.geometry.grid.columns) {
      this.clear();
      return;
    }
    const kind = this.#headerKind(frame, point);
    const handle = this.#resizeHandle(frame, point, kind);
    if (handle) {
      this.#claim(pointer);
      this.#hovered = frame.block.id;
      if ((pointer.clickCount ?? 1) >= 2) {
        this.#resize(frame, handle.axis, this.autoFit(frame, handle.axis, this.#resizeIndices(frame, handle)));
      } else this.#beginResize(frame, handle, point);
      return;
    }
    const existing = this.#activeSelection(frame);
    const focus = this.#indices(frame, point);
    const tripleClick = (pointer.clickCount ?? 1) >= 3;
    if (kind === undefined && !pointer.metaKey && !pointer.ctrlKey && (pointer.shiftKey || tripleClick)) {
      // A Shift-click can extend an ordinary text anchor into another cell without a prior grid selection.
      const textAnchor = pointer.shiftKey && !existing ? this.#textAnchorCell(frame) : undefined;
      const anchor = textAnchor && this.#selectionRect(frame, NativeDocTableSelectionKind.Cell, textAnchor);
      const focusRect = this.#selectionRect(frame, NativeDocTableSelectionKind.Cell, focus);
      const crossesCell = anchor && !Rect.contains(this.#expand(frame, anchor), focusRect);
      if (crossesCell || tripleClick) {
        this.#claim(pointer);
        this.#hovered = frame.block.id;
        this.#activateCellSelection(frame, crossesCell ? anchor : focusRect, focusRect);
        this.#captureSelection(frame);
        this.runtime.input.text.refocus();
        return;
      }
    }
    if (kind !== undefined || (pointer.shiftKey && existing && !pointer.metaKey && !pointer.ctrlKey)) {
      this.#claim(pointer);
      const mode = kind ?? NativeDocTableSelectionKind.Cell;
      this.#hovered = frame.block.id;
      if (pointer.shiftKey && existing?.kind === mode) {
        this.#extendSelection(frame, existing, this.#selectionRect(frame, mode, focus));
      } else if (pointer.shiftKey && existing && mode === NativeDocTableSelectionKind.Cell) {
        const anchor = this.#selectionRect(frame, mode, existing.anchor.getPoint(0));
        this.#activateCellSelection(frame, anchor, this.#selectionRect(frame, mode, focus));
      } else this.#select(frame, mode, focus);
      this.#captureSelection(frame);
      this.runtime.input.text.refocus();
      return;
    }
    // A normal click inside the table keeps native text editing and caret placement.
    this.clear();
  }

  #claim(pointer: DocPointerInput): void {
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
  }

  #selectionRect(frame: NativeDocTableFrame, kind: NativeDocTableSelectionKind, point: Point): Rect {
    const [row, col] = point;
    const bottom = frame.geometry.grid.rows.length - 1;
    const right = frame.geometry.grid.columns - 1;
    const start: Point = [
      kind === NativeDocTableSelectionKind.Column || kind === NativeDocTableSelectionKind.All ? 0 : row,
      kind === NativeDocTableSelectionKind.Row || kind === NativeDocTableSelectionKind.All ? 0 : col,
    ];
    const end: Point = [
      kind === NativeDocTableSelectionKind.Column || kind === NativeDocTableSelectionKind.All ? bottom : row,
      kind === NativeDocTableSelectionKind.Row || kind === NativeDocTableSelectionKind.All ? right : col,
    ];
    return new Rect([start, end]);
  }

  #expand(frame: NativeDocTableFrame, range: Rect): Rect {
    if (!frame.geometry.grid.hasSpans) return range;
    const merges = frame.geometry.grid.rows.flatMap(({ cells }) =>
      cells
        .filter((cell) => cell.endRow > cell.row + 1 || cell.end > cell.start + 1)
        .map(
          (cell) =>
            new Rect([
              [cell.row, cell.start],
              [cell.endRow - 1, cell.end - 1],
            ]),
        ),
    );
    return expandGridSelection(range, merges);
  }

  #select(frame: NativeDocTableFrame, kind: NativeDocTableSelectionKind, point: Point): void {
    if (!frame.geometry.grid.rows.length || !frame.geometry.grid.columns) return;
    const anchor = this.#selectionRect(frame, kind, point);
    this.#setSelection({ tableId: frame.block.id, kind, anchor, range: this.#expand(frame, anchor) });
  }

  /** Resolves the text anchor to its logical cell, including a merged cell's source coordinates. */
  #textAnchorCell(frame: NativeDocTableFrame): Point | undefined {
    const { path } = this.runtime.queries.run(ReadDocSelectionQuery, undefined).anchor;
    if (path[0] !== frame.block.index || path.length < 4) return undefined;
    const cell = frame.geometry.grid.rows[path[1]]?.cells[path[2]];
    return cell && [cell.row, cell.start];
  }

  /** Transfers an ordinary text-selection gesture to the native table's local cell selection. */
  #activateCellSelection(frame: NativeDocTableFrame, anchor: Rect, focus: Rect): void {
    const textSelection = this.runtime.queries.run(ReadDocSelectionQuery, undefined);
    if (!isCollapsed(textSelection)) {
      const { anchor: textAnchor } = textSelection;
      this.runtime.commands.run(SetDocSelectionCommand, { selection: { anchor: textAnchor, head: textAnchor } });
    }
    this.#setSelection({
      tableId: frame.block.id,
      kind: NativeDocTableSelectionKind.Cell,
      anchor,
      range: this.#expand(frame, Rect.findBoundingRectangle([anchor, focus])),
    });
  }

  #beginTextSelectionDrag(pointer: DocPointerInput): DocSelectionDragHandler | undefined {
    if (pointer.metaKey || pointer.ctrlKey) return undefined;
    const point = this.#world(pointer);
    const frame = this.#hit(point);
    if (!frame || !contains(this.#body(frame), point) || !frame.geometry.grid.rows.length || !frame.geometry.grid.columns) {
      return undefined;
    }
    const anchor = this.#selectionRect(frame, NativeDocTableSelectionKind.Cell, this.#indices(frame, point));
    const source = this.#expand(frame, anchor);
    let activated = false;
    return (move) => {
      const current = this.#frame(frame.block.id);
      if (!current) return activated;
      const target = this.#world(move);
      const focus = contains(this.#body(current), target)
        ? this.#selectionRect(current, NativeDocTableSelectionKind.Cell, this.#indices(current, target))
        : undefined;
      if (!activated) {
        // Logical coordinates within one merged anchor are still a single rich-text cell.
        if (focus && Rect.contains(source, focus)) return false;
        activated = true;
        this.#activateCellSelection(current, anchor, focus ?? anchor);
      } else if (focus) {
        const selection = this.#activeSelection(current);
        if (selection) this.#extendSelection(current, selection, focus);
      }
      // Once claimed, this gesture stays a cell selection, including when it returns to its anchor.
      return true;
    };
  }

  #extendSelection(frame: NativeDocTableFrame, selection: GridSelection, focus: Rect): void {
    const range = this.#expand(frame, Rect.findBoundingRectangle([selection.anchor, focus]));
    if (!Rect.contains(range, selection.range) || !Rect.contains(selection.range, range))
      this.#setSelection({ ...selection, range });
  }

  #captureSelection(frame: NativeDocTableFrame): void {
    this.#drag?.();
    const stop = this.runtime.input.pointer.start({
      onMove: ({ view }) => {
        const selection = this.#selected;
        const current = this.#frame(frame.block.id);
        if (!selection || !current) return;
        const point = this.coordinates.viewToWorld(view);
        if (selection.kind === NativeDocTableSelectionKind.Cell && !contains(this.#body(current), point)) return;
        const focus = this.#selectionRect(current, selection.kind, this.#indices(current, point));
        this.#extendSelection(current, selection, focus);
      },
      onRelease: () => {
        this.#drag = undefined;
      },
    });
    this.#drag = stop;
  }

  #resizeIndices(frame: NativeDocTableFrame, handle: ResizeHandle): number[] {
    const selection = this.#activeSelection(frame);
    if (!selection) return [handle.index];
    const [start, end] = selection.range.shape;
    return (
      getSelectedAxisIndices(handle.axis, handle.index, start, end, [
        frame.geometry.grid.rows.length,
        frame.geometry.grid.columns,
      ]) ?? [handle.index]
    );
  }

  #beginResize(frame: NativeDocTableFrame, handle: ResizeHandle, start: CoordinatePoint): void {
    this.#drag?.();
    const boundaries = axisBoundaries(frame, handle.axis);
    const sizes = new Map(
      this.#resizeIndices(frame, handle).map((index) => [index, boundaries[index + 1] - boundaries[index]]),
    );
    const row = handle.axis === SheetResizeAxis.Row;
    const delta = (point: CoordinatePoint) => (row ? point.y - start.y : point.x - start.x);
    this.#cursor.apply(row ? CursorToken.RowResize : CursorToken.ColumnResize);
    this.#cursor.activate();
    const stop = this.runtime.input.pointer.start({
      onMove: ({ view }) => {
        const position =
          boundaries[handle.index] +
          Math.max(minimumSize, (sizes.get(handle.index) ?? 0) + delta(this.coordinates.viewToWorld(view)));
        this.#guide = { frame, handle, position };
        this.refresh();
      },
      onRelease: ({ view }) => {
        this.#guide = undefined;
        this.#drag = undefined;
        const current = this.#frame(frame.block.id);
        if (current?.table === frame.table)
          this.#resize(
            current,
            handle.axis,
            planAxisResize(handle.index, sizes, delta(this.coordinates.viewToWorld(view)), minimumSize),
          );
        this.refresh();
      },
    });
    this.#drag = stop;
  }

  #resize(frame: NativeDocTableFrame, axis: SheetResizeAxis, changes: readonly SheetDimensionResizeInput[]): void {
    const changed = changes.filter(
      ({ size, previousSize }) => previousSize === undefined || Math.abs(size - previousSize) > 0.001,
    );
    if (!changed.length || !this.runtime.commands.has(ResizeDocTableCommand)) return;
    const row = axis === SheetResizeAxis.Row;
    const attribute = row ? DocTableAttribute.RowHeights : DocTableAttribute.ColumnWidths;
    const count = row ? frame.geometry.grid.rows.length : frame.geometry.grid.columns;
    if (count <= 0) return;
    const fallback = row ? nativeDocTableDefaultRowHeight : frame.geometry.contentWidth / count;
    const sizes = createTableAxisDimensions((frame.table.attrs as TableAttrs)[attribute], count, fallback);
    for (const { index, size } of changed) sizes.addItem(0, index, size);
    this.runtime.commands.run(ResizeDocTableCommand, {
      tableIndex: frame.block.index,
      table: frame.table,
      attribute,
      sizes: { ...sizes.toCSRData(), shape: [1, count], defaultValue: sizes.getDefaultValue() ?? fallback },
    });
  }

  #enterCell(): boolean {
    const selection = this.#activeSelection();
    const frame = selection && this.#frame(selection.tableId);
    if (!frame || !selection) return false;
    const [row, column] = selection.range.getPoint(0);
    const anchor = frame.geometry.grid.rows
      .flatMap(({ cells }) => cells)
      .find(
        (cell: DocTableGridCell) => row >= cell.row && row < cell.endRow && column >= cell.start && column < cell.end,
      );
    if (!anchor) return false;
    const document = this.runtime.queries.run(ReadDocCommittedStateQuery, undefined).document;
    const path = findDocTextPath(document as RichDocNode[], 'first', this.nodes, [
      frame.block.index,
      anchor.row,
      anchor.childIndex,
    ]);
    if (!path) return false;
    this.#setSelection(undefined);
    const position = { path, offset: 0 };
    this.runtime.commands.run(SetDocSelectionCommand, { selection: { anchor: position, head: position } });
    this.refresh();
    this.runtime.input.text.refocus();
    return true;
  }

  public render(): ViewportOverlayNode[] {
    if (!this.#hovered && !this.#selected) return [];
    const ids = new Set([this.#hovered, this.#selected?.tableId]);
    return this.#frames()
      .filter((frame) => ids.has(frame.block.id))
      .map(
        (frame) =>
          new ViewportOverlayNode({
            nodeKey: `native-table-chrome:${frame.block.id}`,
            rect: this.#body(frame),
            depth: 10_009,
            drawOverlay: (context) => this.#paint(context, frame),
          }),
      );
  }

  #paint(context: RenderContext, frame: NativeDocTableFrame): void {
    const scroll = this.runtime.scroll.manager.getState();
    const body = this.#body(frame);
    const headers = headerRects(frame, scroll);
    const range = this.#activeSelection(frame)?.range;
    const [start, end] = range?.shape ?? [
      [-1, -1],
      [-1, -1],
    ];
    const { rowBoundaries, columnBoundaries } = frame.geometry;
    const [viewportWidth, viewportHeight] = this.runtime.scroll.manager.getShape();
    const firstRow = axisIndex(rowBoundaries, scroll.y - frame.y);
    const lastRow = axisIndex(rowBoundaries, scroll.y + viewportHeight - frame.y);
    const firstColumn = axisIndex(columnBoundaries, Math.max(0, scroll.x - frame.x) + frame.offsetX);
    const lastColumn = axisIndex(
      columnBoundaries,
      Math.min(frame.block.rect.width, scroll.x + viewportWidth - frame.x) + frame.offsetX,
    );
    context.save();
    context.translate(-scroll.x, -scroll.y);
    // The table body owns its top/left outer edges. A clipped or overlaid row header needs its own right edge.
    const rowHeaderRight = frame.offsetX > 0 || headers.rows.x + headers.rows.width > frame.x;
    const headerFont = createSheetCellFont(defaultSheetConfig);
    const header = (
      rect: PositionRectProps,
      active: boolean,
      borderEdges: NonNullable<RichTextBlockBox['borderEdges']>,
      label?: string,
    ) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      fill(
        context,
        rect,
        active ? sheetHeaderHighlightPluginConfig.headerHighlightBackgroundColor : defaultSheetHeaderStyle.backgroundColor,
      );
      paintRichTextBoxBorder(context, {
        ...rect,
        borderColor: active
          ? sheetHeaderHighlightPluginConfig.headerHighlightBorderColor
          : defaultSheetHeaderStyle.borderColor,
        borderWidthInViewUnits: true,
        borderEdges,
      });
      if (label === undefined) {
        paintSheetCornerMarker(context, rect);
        return;
      }
      const metrics = this.textShaper.shape({ text: label, font: headerFont });
      if (rect.width < metrics.width + 2) return;
      context.setFont(headerFont);
      context.setFillStyle(defaultSheetHeaderStyle.textColor);
      context.fillText(
        label,
        rect.x + (rect.width - metrics.width) / 2,
        computeFirstBaselineY(
          rect.height,
          defaultSheetConfig.cellPadding,
          metrics.fontAscent ?? metrics.height,
          metrics.height,
          rect.y,
        ),
      );
    };
    context.save();
    clip(context, headers.rows);
    for (let row = firstRow; row <= lastRow && row < rowBoundaries.length - 1; row++)
      header(
        {
          x: headers.rows.x,
          y: frame.y + rowBoundaries[row],
          width: headers.rows.width,
          height: rowBoundaries[row + 1] - rowBoundaries[row],
        },
        row >= start[0] && row <= end[0],
        { top: row === 0, right: rowHeaderRight },
        String(row + 1),
      );
    context.restore();
    context.save();
    clip(context, headers.columns);
    for (let col = firstColumn; col <= lastColumn && col < columnBoundaries.length - 1; col++)
      header(
        {
          x: frame.x + columnBoundaries[col] - frame.offsetX,
          y: headers.columns.y,
          width: columnBoundaries[col + 1] - columnBoundaries[col],
          height: headerHeight,
        },
        col >= start[1] && col <= end[1],
        { left: col === 0, bottom: false },
        columnIndexToLabel(col),
      );
    context.restore();
    header(headers.corner, false, { right: rowHeaderRight, bottom: false });
    if (range) {
      const rect = {
        x: frame.x + columnBoundaries[start[1]] - frame.offsetX,
        y: frame.y + rowBoundaries[start[0]],
        width: columnBoundaries[end[1] + 1] - columnBoundaries[start[1]],
        height: rowBoundaries[end[0] + 1] - rowBoundaries[start[0]],
      };
      context.save();
      clip(context, body);
      for (const shade of getSheetSelectionShadeRects(rect, null))
        fill(context, shade, sheetSelectionColors.defaultBackgroundColor);
      const barThickness = sheetHeaderHighlightPluginConfig.headerHighlightActiveBarThickness;
      const activeBarColor = sheetHeaderHighlightPluginConfig.headerHighlightActiveBorderColor;
      fill(
        context,
        { x: headers.rows.x + headers.rows.width, y: rect.y, width: barThickness, height: rect.height },
        activeBarColor,
      );
      fill(context, { x: rect.x, y: frame.y, width: rect.width, height: barThickness }, activeBarColor);
      context.setStrokeStyle(sheetSelectionColors.defaultBorderColor);
      context.setLineWidth(2);
      // The outline stays inside its selected region so the viewport does not clip its outer half.
      if (rect.width >= 2 && rect.height >= 2) {
        context.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
      }
      context.restore();
    }
    if (this.#guide?.frame.block.id === frame.block.id) {
      const { handle, position } = this.#guide;
      const row = handle.axis === SheetResizeAxis.Row;
      context.save();
      clip(context, body);
      fill(
        context,
        row
          ? { x: frame.x, y: frame.y + position, width: body.width, height: 1 }
          : { x: frame.x + position - frame.offsetX, y: frame.y, width: 1, height: body.height },
        sheetSelectionColors.defaultBorderColor,
      );
      context.restore();
    }
    context.restore();
  }
}
