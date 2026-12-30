import { defineDocCommand, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline, type PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import { docTextPoint, type DocSelectionPoint } from '@searsuite/sear-domain-doc';
import { createTableAxisDimensions, MoveDocTableRowsCommand, MoveDocTableColumnsCommand, NavigateDocTableTabCommand, ResizeDocTableCommand, resolveDocTableSelectionRange } from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery, ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import {
  DocTableAttribute,
  DocTableNodeType,
  computeFirstBaselineY,
  findDocTableGridCell,
  DocSelectionPointType, DocTableSelectionMode,
  isDocTableSelection, isDocTextSelection, getPrimaryDocSelection, type DocTableSelection,
  type DocCellPosition,
  type DocNodeId,
  type RichDocNode,
  type RichTextBlockBox,
  type DocTableGridCell,
  type TableAttrs,
} from '@searsuite/sear-domain-doc';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { Rect, clipPositionRect, type Point, type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { columnIndexToLabel } from '@searsuite/sear-foundation-utils';
import {
  planAxisResize,
  getSelectedAxisIndices,
  SheetResizeAxis,
  type SheetDimensionResizeInput,
} from '@searsuite/sear-plugin-resize';
import {
  AxisReorderDrag, AxisReorderDragAction, type AxisReorderDragInput,
  getSheetSelectionShadeRects,
  sheetHeaderHighlightPluginConfig,
  type ThemePlugin,
} from '@searsuite/sear-render';
import { SheetDragAxis, type SheetAxisDragDestination } from '@searsuite/sear-plugin-selection';
import { type SheetMoveRange } from '@searsuite/sear-assembly-plugin';
import { EditorShortcutScope, type PointerCapturePoint } from '@searsuite/sear-render-input';
import { ScrollDocViewportToCommand } from '../../DocViewportCommands';
import { type CoordinatePoint, type CoordinateTransformer } from '@searsuite/sear-render-context';
import { CursorToken, type CursorPlugin, type PointerPlugin, registerPointerTarget } from '@searsuite/sear-render-cursor';
import {
  createDragGuideNode,
  createSheetCellFont,
  defaultSheetHeaderStyle,
  FixBoxNode,
  SheetCornerNode,
  LabelNode,
  type RenderLayer,
  type RenderNode,
  type NodeProperties,
  ViewportOverlayNode,
} from '@searsuite/sear-render-node';
import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { type TextShaper } from '@searsuite/sear-render-metrics';
import { type DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { type DocPointerInput } from '../../DocInteractionRuntime';
import { type DocViewRuntime } from '../../DocViewContracts';
import {
  nativeDocTableHeaderHeight,
  nativeDocTableDefaultRowHeight,
  type NativeDocTableGeometry,
} from './layoutDocTable';

enum NativeTableGesturePhase {
  Begin = 'begin',
  Resize = 'resize',
  ReleaseResize = 'release-resize',
  CancelResize = 'cancel-resize',
  Reorder = 'reorder',
}
type NativeTableGestureInput =
  | { readonly phase: NativeTableGesturePhase.Begin; readonly view: CoordinatePoint; readonly clickCount: number }
  | { readonly phase: NativeTableGesturePhase.Resize | NativeTableGesturePhase.ReleaseResize; readonly point: PointerCapturePoint }
  | { readonly phase: NativeTableGesturePhase.CancelResize }
  | { readonly phase: NativeTableGesturePhase.Reorder; readonly input: AxisReorderDragInput };
const handleNativeTableGesture = defineDocCommand<NativeTableGestureInput>('doc.table.nativeGesture');
const headerWidth = defaultSheetConfig.sheetOffsetX;
const headerHeight = nativeDocTableHeaderHeight;
const handleTolerance = 4;
const minimumSize = 1;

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
  readonly selection: DocTableSelection;
  readonly range: Rect;
}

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

/** Native header chrome is measured against the visible document margin. */
export function nativeTableHeaderRects(body: PositionRectProps, viewportX: number) {
  const margin = Math.max(0, body.x - viewportX);
  // In an edge-to-edge host, keep a narrow native row handle inside the cell's padding.
  const rowHandleWidth = Math.max(6, Math.min(headerWidth, margin));
  const left = body.x - Math.min(margin, rowHandleWidth);
  const top = body.y - headerHeight;
  return {
    rows: { x: left, y: body.y, width: rowHandleWidth, height: body.height },
    columns: { x: body.x, y: top, width: body.width, height: headerHeight },
    corner: { x: left, y: top, width: rowHandleWidth, height: headerHeight },
  };
}

function headerRects(frame: NativeDocTableFrame, viewport: CoordinatePoint) {
  return nativeTableHeaderRects({ x: frame.x, y: frame.y, width: frame.block.rect.width,
    height: frame.geometry.contentHeight }, viewport.x);
}

function gridRangeRect(frame: NativeDocTableFrame, start: readonly [number, number], end: readonly [number, number]): PositionRectProps {
  const { rowBoundaries, columnBoundaries } = frame.geometry;
  return {
    x: frame.x + columnBoundaries[start[1]] - frame.offsetX,
    y: frame.y + rowBoundaries[start[0]],
    width: columnBoundaries[end[1] + 1] - columnBoundaries[start[1]],
    height: rowBoundaries[end[0] + 1] - rowBoundaries[start[0]],
  };
}

function gridCellRect(frame: NativeDocTableFrame, point: DocCellPosition): PositionRectProps | undefined {
  const cell = findDocTableGridCell(frame.geometry.grid, point.row, point.column);
  return cell && gridRangeRect(frame, [cell.row, cell.start], [cell.endRow - 1, cell.end - 1]);
}

/** Owns hover chrome, selection hit testing, resizing and shared axis-reorder projection for the native Doc table. */
export class NativeDocTableInteraction {
  readonly #releaseCursor: () => void;
  readonly #releasePoint: () => void;
  readonly #releaseKeyboard: () => void;
  readonly #releaseCommands: () => void;
  readonly #axisDrag: AxisReorderDrag<NativeDocTableFrame>;
  #reorderDirty = false;
  #hovered: DocNodeId | undefined;
  readonly #targets: PointerPlugin;
  readonly #theme: ThemePlugin;
  #drag: { readonly stop: () => void; readonly frame: NativeDocTableFrame; readonly handle: ResizeHandle;
    readonly sizes: ReadonlyMap<number, number>; readonly start: CoordinatePoint } | undefined;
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
    input: DocInputBindingRegistry,
    private readonly textShaper: TextShaper,
    cursor: CursorPlugin,
    targets: PointerPlugin,
    theme: ThemePlugin,
    private readonly scrollHorizontal: (frame: NativeDocTableFrame, delta: number) => void,
  ) {
    this.#targets = targets;
    this.#theme = theme;
    this.#releaseCursor = registerPointerTarget(targets, cursor, {
      key: 'doc.table.grid',
      priority: 100,
      hit: (view) => this.#targetAt(view),
      token: ({ resize, reorder, kind }) => {
        if (resize) return resize.axis === SheetResizeAxis.Row ? CursorToken.RowResize : CursorToken.ColumnResize;
        if (reorder) return CursorToken.Grab;
        if (kind === DocTableSelectionMode.Rows) return CursorToken.RowSelect;
        if (kind === DocTableSelectionMode.Columns) return CursorToken.ColumnSelect;
        return kind === undefined ? undefined : CursorToken.Pointer;
      },
    });
    this.#releasePoint = input.registerSelectionPoint((pointer) => this.#resolvePoint(pointer));
    this.#axisDrag = new AxisReorderDrag({
      drag: runtime.input.drag,
      owner: 'doc.table.reorder',
      cursor: { priority: 300, token: CursorToken.Grabbing },
      project: (frame, axis, point) => this.#projectReorder(frame, axis, point),
      scrollBy: (frame, axis, delta) => this.#scrollReorder(frame, axis, delta),
      invalidate: () => { this.#reorderDirty = true; },
      commit: (frame, destination) => this.#commitReorder(frame, destination),
      dispatch: (input) => this.#dispatch({ phase: NativeTableGesturePhase.Reorder, input }),
      onError: (error) => runtime.platform.warn('Doc table axis move rejected.', error),
    });
    this.#releaseKeyboard = input.registerKeyboardHandlers({
      onTab: (backward) => this.#navigateTab(backward),
      onEscape: () => {
        if (this.#drag) {
          this.#dispatch({ phase: NativeTableGesturePhase.CancelResize });
          return true;
        }
        if (!this.#axisDrag.preview) return false;
        this.#dispatch({ phase: NativeTableGesturePhase.Reorder, input: { action: AxisReorderDragAction.Cancel } });
        return true;
      },
    }, { scope: EditorShortcutScope, priority: 300 });
    this.#releaseCommands = runtime.commands.subscribe((event) => {
      if (!(event.result?.execution.operationCount)) return;
      if (this.#axisDrag.preview) this.#dispatch({ phase: NativeTableGesturePhase.Reorder, input: { action: AxisReorderDragAction.Cancel } });
      if (this.#drag && this.#frame(this.#drag.frame.block.id)?.table !== this.#drag.frame.table)
        this.#dispatch({ phase: NativeTableGesturePhase.CancelResize });
    });
  }

  public registerCommands(commands: DocCommandBus, viewKey: PluginKey): void {
    commands.register(handleNativeTableGesture, (input) => ({
      id: handleNativeTableGesture.id,
      execute: () => {
        switch (input.phase) {
          case NativeTableGesturePhase.Begin: this.#startGesture(input.view, input.clickCount); break;
          case NativeTableGesturePhase.Resize: this.#updateResize(input.point, false); break;
          case NativeTableGesturePhase.ReleaseResize: this.#updateResize(input.point, true); break;
          case NativeTableGesturePhase.CancelResize: this.#clearResize(); break;
          case NativeTableGesturePhase.Reorder: this.#axisDrag.apply(input.input); break;
        }
        const invalidate = input.phase !== NativeTableGesturePhase.Reorder || this.#reorderDirty;
        this.#reorderDirty = false;
        return { pipeline: invalidate ? Pipeline.fromInvalidation(handleNativeTableGesture.id, viewKey)
          : new Pipeline(handleNativeTableGesture.id) };
      },
    }));
  }

  #dispatch(input: NativeTableGestureInput): void {
    this.runtime.commands.run(handleNativeTableGesture, input);
  }

  #navigateTab(backward: boolean): boolean {
    const { commands, queries } = this.runtime;
    if (this.#drag || this.#axisDrag.preview || !commands.has(NavigateDocTableTabCommand)) return false;
    const { cell } = commands.run(NavigateDocTableTabCommand, { backward });
    if (!cell) return false;

    // Doc's caret layout already reveals text. Grid selections use the native table's viewport.
    const selection = getPrimaryDocSelection(queries.run(ReadDocSelectionQuery, undefined));
    if (!selection || !isDocTableSelection(selection) || cell.tablePath.length !== 1) return true;
    const frame = this.#frames().find(({ block }) => block.index === cell.tablePath[0]);
    const viewport = frame?.block.horizontalViewport;
    const rect = frame && viewport && gridCellRect(frame, cell);
    if (frame && viewport && rect) {
      const left = rect.x - frame.x;
      const right = left + Math.min(rect.width, viewport.width);
      const delta = left < 0 ? left : Math.max(0, right - viewport.width);
      if (delta) this.scrollHorizontal(frame, delta);
    }
    return true;
  }

  public destroy(): void {
    this.#clearResize();
    this.#axisDrag.destroy();
    this.#releaseCommands();
    this.#releaseKeyboard();
    this.#releasePoint();
    this.#releaseCursor();
    this.#hovered = undefined;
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

  /** Resolves the selected logical range using the native layout's measured boundaries. */
  public readSelectionBounds(selection: DocTableSelection): PositionRectProps | undefined {
    const frame = this.#frames().find((frame) => selection.tablePath.length === 1 && selection.tablePath[0] === frame.block.index);
    if (!frame) return undefined;
    const range = resolveDocTableSelectionRange(selection, frame.table, frame.geometry.grid);
    if (!range) return undefined;
    const [start, end] = range.shape;
    return clipPositionRect(gridRangeRect(frame, start, end), this.#body(frame));
  }

  #frame(id: DocNodeId): NativeDocTableFrame | undefined {
    return this.#frames().find((frame) => frame.block.id === id);
  }

  /** Resolves a captured gesture or a row header in the document gutter outside the body hit area. */
  public readHeaderHoveredBlock(point: CoordinatePoint | undefined): DocBlockLayout | undefined {
    const drag = this.#axisDrag.preview;
    if (drag) return this.#currentReorderFrame(drag.context)?.block;
    const layout = this.runtime.layout.core.getDocRenderLayoutState();
    const left = layout?.documentRect.x;
    if (!point || left === undefined || point.x >= left || point.x < left - headerWidth) return undefined;
    return this.#hit(point)?.block;
  }

  #selections(frame: NativeDocTableFrame): GridSelection[] {
    return this.runtime.queries.run(ReadDocSelectionQuery, undefined).selections
      .filter(isDocTableSelection)
      .filter((selection) => selection.tablePath.length === 1 && selection.tablePath[0] === frame.block.index)
      .flatMap((selection) => {
        const range = resolveDocTableSelectionRange(selection, frame.table, frame.geometry.grid);
        return range ? [{ selection, range }] : [];
      });
  }

  #activeSelection(frame: NativeDocTableFrame): GridSelection | undefined {
    const id = this.runtime.queries.run(ReadDocSelectionQuery, undefined).primary?.selectionId;
    return this.#selections(frame).find(({ selection }) => selection.id === id);
  }

  #resolvePoint(pointer: DocPointerInput): DocSelectionPoint | undefined {
    const point = this.#world(pointer), frame = this.#hit(point);
    // Ordinary body text is resolved by the document layout mapper. Header selections use logical grid points.
    if (!frame) return undefined;
    const mode = this.#headerKind(frame, point) ??
      ((pointer.clickCount ?? 1) >= 3 ? DocTableSelectionMode.Cells : undefined);
    if (!mode) {
      const interaction = this.runtime.extensions.get(DocViewRuntimeCapability.Interaction);
      return interaction && docTextPoint(interaction.resolveCursorFromPointer(pointer));
    }
    const [row, column] = this.#indices(frame, point);
    return { type: DocSelectionPointType.Cell, tablePath: [frame.block.index], row, column, mode };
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
        (frame.block.id === this.#hovered || this.#selections(frame).length > 0) &&
        Object.values(headerRects(frame, scroll)).some((rect) => contains(rect, point)),
    );
    if (active) return active;
    return frames.find(
      (frame) => contains(this.#body(frame), point) || contains(headerRects(frame, scroll).columns, point),
    );
  }

  #headerKind(frame: NativeDocTableFrame, point: CoordinatePoint): DocTableSelectionMode | undefined {
    const headers = headerRects(frame, this.runtime.scroll.manager.getState());
    if (contains(headers.corner, point)) return DocTableSelectionMode.All;
    if (contains(headers.rows, point)) return DocTableSelectionMode.Rows;
    if (contains(headers.columns, point)) return DocTableSelectionMode.Columns;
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
    kind: DocTableSelectionMode | undefined,
  ): ResizeHandle | undefined {
    // The native grid can resize directly from a cell border as well as its hover headers.
    const row = kind === DocTableSelectionMode.Rows || kind === undefined;
    const col = kind === DocTableSelectionMode.Columns || kind === undefined;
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

  #targetAt(view: CoordinatePoint) {
    const point = this.coordinates.viewToWorld(view);
    const frame = this.#hit(point);
    if (!frame || !frame.geometry.grid.rows.length || !frame.geometry.grid.columns) return undefined;
    const kind = this.#headerKind(frame, point);
    const resize = this.#resizeHandle(frame, point, kind);
    const reorder = !resize && kind !== undefined && !!this.#reorderSource(frame, kind, point);
    return { id: frame.block.id, resize, reorder, kind };
  }

  public move(view: CoordinatePoint): void {
    if (this.#drag || this.#axisDrag.preview) return;
    const target = this.#targets.current;
    const previous = this.#hovered;
    this.#hovered = target?.key === 'doc.table.grid'
      ? (target.value as { id: DocNodeId }).id
      : this.#hit(this.coordinates.viewToWorld(view))?.block.id;
    if (previous !== this.#hovered) this.refresh();
  }

  public leave(): void {
    if (this.#drag || this.#axisDrag.preview) return;
    if (this.#hovered) {
      this.#hovered = undefined;
      this.refresh();
    }
  }

  public start(pointer: DocPointerInput): void {
    if ((pointer.button ?? 0) !== 0) return;
    const offset = this.runtime.platform.readViewOffset(this.runtime.render.context.getRoot());
    const view = { x: pointer.viewX - offset.x, y: pointer.viewY - offset.y };
    const target = this.#targets.hit(view);
    if (target?.key !== 'doc.table.grid') return;
    const { resize, reorder } = target.value as { resize?: ResizeHandle; reorder: boolean };
    if (!resize && (pointer.shiftKey || pointer.metaKey || pointer.ctrlKey || !reorder)) return;
    this.#claim(pointer);
    this.#dispatch({ phase: NativeTableGesturePhase.Begin, view, clickCount: pointer.clickCount ?? 1 });
  }

  #startGesture(view: CoordinatePoint, clickCount: number): void {
    const point = this.coordinates.viewToWorld(view);
    const frame = this.#hit(point);
    if (!frame) return;
    const kind = this.#headerKind(frame, point);
    const handle = this.#resizeHandle(frame, point, kind);
    this.#hovered = frame.block.id;
    if (handle) {
      if (clickCount >= 2) this.#resize(frame, handle.axis, this.autoFit(frame, handle.axis, this.#resizeIndices(frame, handle)));
      else this.#beginResize(frame, handle, point);
      return;
    }
    const reorder = this.#reorderSource(frame, kind, point);
    if (reorder) this.#axisDrag.start(frame, reorder.axis, reorder.source, { view });
  }

  #reorderSource(
    frame: NativeDocTableFrame, kind: DocTableSelectionMode | undefined, point: CoordinatePoint,
  ): { axis: SheetDragAxis; source: SheetMoveRange } | undefined {
    if (kind !== DocTableSelectionMode.Rows && kind !== DocTableSelectionMode.Columns) return undefined;
    const axis = kind === DocTableSelectionMode.Rows ? SheetDragAxis.Row : SheetDragAxis.Column;
    if (!this.runtime.commands.has(axis === SheetDragAxis.Row ? MoveDocTableRowsCommand : MoveDocTableColumnsCommand)) return undefined;
    if (this.runtime.queries.run(ReadDocSelectionQuery, undefined).selections.length !== 1) return undefined;
    const active = this.#activeSelection(frame);
    if (!active || active.selection.mode !== kind) return undefined;
    const [start, end] = active.range.shape;
    const boundaries = axis === SheetDragAxis.Row ? frame.geometry.rowBoundaries : frame.geometry.columnBoundaries;
    if (start[axis] === 0 && end[axis] === boundaries.length - 2) return undefined;
    const coordinate = axis === SheetDragAxis.Row ? point.y - frame.y : point.x - frame.x + frame.offsetX;
    if (coordinate < boundaries[start[axis]] || coordinate >= boundaries[end[axis] + 1]) return undefined;
    return { axis, source: { start: [...start], end: [...end] } };
  }

  #currentReorderFrame(source: NativeDocTableFrame): NativeDocTableFrame | undefined {
    const frame = this.#frame(source.block.id);
    return frame?.table === source.table ? frame : undefined;
  }

  #projectReorder(source: NativeDocTableFrame, axis: SheetDragAxis, point: PointerCapturePoint) {
    const frame = this.#currentReorderFrame(source);
    if (!frame) return undefined;
    const world = this.coordinates.viewToWorld(point.view);
    const viewport = this.coordinates.getVisibleWorldRect();
    const row = axis === SheetDragAxis.Row;
    const boundaries = row ? frame.geometry.rowBoundaries : frame.geometry.columnBoundaries;
    return {
      geometry: { count: boundaries.length - 1, boundary: (index: number) => boundaries[index],
        indexAt: (coordinate: number) => axisIndex(boundaries, coordinate) },
      coordinate: row ? world.y - frame.y : world.x - frame.x + frame.offsetX,
      viewportCoordinate: row ? world.y : world.x,
      viewportStart: row ? Math.max(frame.y, viewport.y) : Math.max(frame.x, viewport.x),
      viewportEnd: row ? Math.min(frame.y + frame.geometry.contentHeight, viewport.y + viewport.height)
        : Math.min(frame.x + frame.block.rect.width, viewport.x + viewport.width),
    };
  }

  #scrollReorder(source: NativeDocTableFrame, axis: SheetDragAxis, delta: number): void {
    const frame = this.#currentReorderFrame(source);
    if (!frame) return;
    if (axis === SheetDragAxis.Column) {
      this.scrollHorizontal(frame, delta);
      return;
    }
    const { x, y } = this.runtime.scroll.manager.getState();
    const viewport = this.coordinates.getVisibleWorldRect();
    const lower = Math.min(y, frame.y - headerHeight);
    const upper = Math.max(y, frame.y + frame.geometry.contentHeight - viewport.height);
    const next = Math.max(lower, Math.min(upper, y + delta));
    if (next !== y) this.runtime.commands.run(ScrollDocViewportToCommand, { x, y: next });
  }

  #commitReorder(frame: NativeDocTableFrame, { source, axis, before }: SheetAxisDragDestination): void {
    const index = source.start[axis];
    this.runtime.commands.run(axis === SheetDragAxis.Row ? MoveDocTableRowsCommand : MoveDocTableColumnsCommand, {
      table: frame.table, tableIndex: frame.block.index, index, count: source.end[axis] - index + 1, before,
    });
  }

  #claim(pointer: DocPointerInput): void {
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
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
    this.#clearResize();
    const boundaries = axisBoundaries(frame, handle.axis);
    const sizes = new Map(
      this.#resizeIndices(frame, handle).map((index) => [index, boundaries[index + 1] - boundaries[index]]),
    );
    const stop = this.runtime.input.drag.start({
      owner: 'doc.table.resize',
      cursor: { priority: 300, token: handle.axis === SheetResizeAxis.Row ? CursorToken.RowResize : CursorToken.ColumnResize },
      onMove: (point) => this.#dispatch({ phase: NativeTableGesturePhase.Resize, point }),
      onRelease: (point) => this.#dispatch({ phase: NativeTableGesturePhase.ReleaseResize, point }),
      onCancel: () => this.#dispatch({ phase: NativeTableGesturePhase.CancelResize }),
    });
    this.#drag = { stop, frame, handle, sizes, start };
  }

  #updateResize(event: PointerCapturePoint, release: boolean): void {
    const drag = this.#drag;
    if (!drag) return;
    const { frame, start, handle, sizes } = drag;
    const current = this.#frame(frame.block.id);
    if (current?.table !== frame.table) {
      this.#clearResize();
      return;
    }
    const point = this.coordinates.viewToWorld(event.view);
    const delta = handle.axis === SheetResizeAxis.Row ? point.y - start.y : point.x - start.x;
    if (release) {
      this.#clearResize();
      this.#resize(current, handle.axis, planAxisResize(handle.index, sizes, delta, minimumSize));
      return;
    }
    const boundaries = axisBoundaries(frame, handle.axis);
    const position = boundaries[handle.index] + Math.max(minimumSize, (sizes.get(handle.index) ?? 0) + delta);
    this.#guide = { frame, handle, position };
  }

  #clearResize(): void {
    const drag = this.#drag;
    this.#drag = undefined;
    this.#guide = undefined;
    drag?.stop();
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

  public render(moveOffset: (index: number) => Readonly<CoordinatePoint>): ViewportOverlayNode[] {
    return this.#frames()
      .filter((frame) => {
        if (frame.block.id === this.#hovered || this.#selections(frame).length > 0) return true;
        const primary = getPrimaryDocSelection(this.runtime.queries.run(ReadDocSelectionQuery, undefined));
        return !!primary && isDocTextSelection(primary) && !primary.draft && primary.head.path.length >= 3 &&
          primary.head.path[0] === frame.block.index && primary.anchor.path[0] === frame.block.index;
      })
      .map((frame) => {
        const offset = moveOffset(frame.block.index);
        const projected = { ...frame, x: frame.x + offset.x, y: frame.y + offset.y };
        const scroll = this.runtime.scroll.manager.getState();
        return new ViewportOverlayNode({
          nodeKey: `native-table-chrome:${frame.block.id}`,
          rect: this.#body(projected),
          depth: 10_009,
          offset: { x: -scroll.x, y: -scroll.y },
          layers: this.#layers(projected),
        });
      });
  }

  #layers(frame: NativeDocTableFrame): RenderLayer[] {
    const scroll = this.runtime.scroll.manager.getState();
    const body = this.#body(frame);
    const headers = headerRects(frame, scroll);
    const selections = this.#selections(frame);
    const ranges = selections.map(({ range }) => range);
    const { rowBoundaries, columnBoundaries } = frame.geometry;
    const [viewportWidth, viewportHeight] = this.runtime.scroll.manager.getShape();
    const firstRow = axisIndex(rowBoundaries, scroll.y - frame.y);
    const lastRow = axisIndex(rowBoundaries, scroll.y + viewportHeight - frame.y);
    const firstColumn = axisIndex(columnBoundaries, Math.max(0, scroll.x - frame.x) + frame.offsetX);
    const lastColumn = axisIndex(
      columnBoundaries,
      Math.min(frame.block.rect.width, scroll.x + viewportWidth - frame.x) + frame.offsetX,
    );
    const layers: RenderLayer[] = [];
    const rows: RenderNode<NodeProperties>[] = [];
    const columns: RenderNode<NodeProperties>[] = [];
    const corner: RenderNode<NodeProperties>[] = [];
    layers.push({ clip: headers.rows, nodes: rows }, { clip: headers.columns, nodes: columns }, { nodes: corner });
    const key = `table:${frame.block.id}`;
    // The table body owns its top/left outer edges. A clipped or overlaid row header needs its own right edge.
    const rowHeaderRight = frame.offsetX > 0 || headers.rows.x + headers.rows.width > frame.x;
    const headerFont = createSheetCellFont(defaultSheetConfig);
    const header = (
      target: RenderNode<NodeProperties>[],
      nodeKey: string,
      rect: PositionRectProps,
      active: boolean,
      borderEdges: NonNullable<RichTextBlockBox['borderEdges']>,
      label?: string,
    ) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const props = {
        nodeKey, skipHit: true, borderEdges, borderWidthInViewUnits: true,
        fill: active ? sheetHeaderHighlightPluginConfig.headerHighlightBackgroundColor : defaultSheetHeaderStyle.backgroundColor,
        stroke: active ? sheetHeaderHighlightPluginConfig.headerHighlightBorderColor : defaultSheetHeaderStyle.borderColor,
      };
      if (label === undefined) {
        target.push(new SheetCornerNode<NodeProperties>(rect, props));
        return;
      }
      target.push(new FixBoxNode<NodeProperties>(rect, props));
      const metrics = this.textShaper.shape({ text: label, font: headerFont });
      if (rect.width < metrics.width + 2) return;
      const inset = (rect.width - metrics.width) / 2;
      target.push(new LabelNode({ ...rect, x: rect.x + inset, width: rect.width - inset }, {
        nodeKey: nodeKey + ':label', text: label, measuredWidth: metrics.width, font: headerFont, textColor: defaultSheetHeaderStyle.textColor,
        baseline: computeFirstBaselineY(
          rect.height, defaultSheetConfig.cellPadding, metrics.fontAscent ?? metrics.height, metrics.height, 0,
        ),
      }));
    };
    for (let row = firstRow; row <= lastRow && row < rowBoundaries.length - 1; row++)
      header(rows, `${key}:row:${row}`,
        {
          x: headers.rows.x,
          y: frame.y + rowBoundaries[row],
          width: headers.rows.width,
          height: rowBoundaries[row + 1] - rowBoundaries[row],
        },
        ranges.some((range) => row >= range.getPoint(0)[0] && row <= range.getPoint(1)[0]),
        { top: row === 0, right: rowHeaderRight },
        String(row + 1),
      );
    for (let col = firstColumn; col <= lastColumn && col < columnBoundaries.length - 1; col++)
      header(columns, `${key}:column:${col}`,
        {
          x: frame.x + columnBoundaries[col] - frame.offsetX,
          y: headers.columns.y,
          width: columnBoundaries[col + 1] - columnBoundaries[col],
          height: headerHeight,
        },
        ranges.some((range) => col >= range.getPoint(0)[1] && col <= range.getPoint(1)[1]),
        { left: col === 0, bottom: false },
        columnIndexToLabel(col),
      );
    header(corner, key + ':corner', headers.corner, false, { right: rowHeaderRight, bottom: false });
    for (const { range, selection } of selections) {
      const [start, end] = range.shape;
      const rect = gridRangeRect(frame, start, end);
      const active = selection.activeCell && gridCellRect(frame, selection.activeCell);
      const nodes: RenderNode<NodeProperties>[] = [];
      const selectionKey = `${key}:selection:${selection.id}`;
      const box = (name: string, bounds: PositionRectProps, fill: string) => {
        if (bounds.width <= 0 || bounds.height <= 0) return;
        nodes.push(new FixBoxNode<NodeProperties>(bounds, {
          nodeKey: selectionKey + ':' + name, fill, strokeInside: true, skipHit: true,
        }));
      };
      getSheetSelectionShadeRects(rect, active ?? null).forEach((shade, i) =>
        box('shade:' + i, shade, this.#theme.token('selection.fill')));
      const barThickness = sheetHeaderHighlightPluginConfig.headerHighlightActiveBarThickness;
      const activeBarColor = sheetHeaderHighlightPluginConfig.headerHighlightActiveBorderColor;
      box('left', { x: headers.rows.x + headers.rows.width, y: rect.y, width: barThickness, height: rect.height }, activeBarColor);
      box('top', { x: rect.x, y: frame.y, width: rect.width, height: barThickness }, activeBarColor);
      if (rect.width >= 2 && rect.height >= 2) {
        nodes.push(new FixBoxNode<NodeProperties>(rect, {
          nodeKey: selectionKey + ':outline', stroke: this.#theme.token('selection.stroke'),
          strokeWidth: 2, strokeInside: true, skipHit: true,
        }));
      }
      layers.push({ clip: body, nodes });
    }
    const reorder = this.#axisDrag.preview;
    if (reorder?.context.table === frame.table) {
      const { axis, before } = reorder.destination;
      const row = axis === SheetDragAxis.Row;
      const position = row ? frame.y + rowBoundaries[before] : frame.x + columnBoundaries[before] - frame.offsetX;
      const clip = { x: headers.corner.x, y: headers.corner.y,
        width: body.x + body.width - headers.corner.x, height: body.y + body.height - headers.corner.y };
      const guide = createDragGuideNode<NodeProperties>(row
        ? { x1: headers.rows.x, y1: position, x2: body.x + body.width, y2: position }
        : { x1: position, y1: headers.columns.y, x2: position, y2: body.y + body.height }, { nodeKey: key + ':reorder' });
      layers.push({ clip, nodes: [guide] });
    }
    if (this.#guide?.frame.block.id === frame.block.id) {
      const { handle, position } = this.#guide;
      const row = handle.axis === SheetResizeAxis.Row;
      const rect = row
        ? { x: frame.x, y: frame.y + position, width: body.width, height: 1 }
        : { x: frame.x + position - frame.offsetX, y: frame.y, width: 1, height: body.height };
      layers.push({ clip: body, nodes: [new FixBoxNode<NodeProperties>(rect, {
        nodeKey: key + ':resize', fill: this.#theme.token('selection.stroke'), skipHit: true, strokeInside: true,
      })] });
    }
    return layers;
  }
}
