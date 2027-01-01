import { readSheetGeometry } from '@searsuite/sear-domain-sheet';
import { SearError } from '@searsuite/sear-foundation-error';

import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { GetActiveCell } from '../GetActiveCell';
import {
  RectOT,
  RectOTActionName,
  MatrixOTActionName,
  createUpdateRectOTOperation,
  isMatrixStructureOperation,
  isUpdateCellOperation,
  isResizeColOperation,
  isResizeRowOperation,
  type MatrixStructureOTOperation,
} from '@searsuite/sear-domain-ot';
import {
  Plugin,
  PluginKey,
  SessionStateRegistry,
  SessionStateRestorePhase,
  defineSessionState,
  SheetRangeMoveRegistry,
  SheetRangeMoveStatus,
  SheetRangeMoveRejectedError,
  SheetFormatTransferRegistry,
  type SheetRangeMoveAnalysis,
  type SheetRangeMoveContext,
} from '@searsuite/sear-assembly-plugin';

import { Injectable } from '@searsuite/sear-foundation-di';

import { readSheetCellMerges, SheetCellMergePlugin, type SheetCellMerge } from '@searsuite/sear-plugin-cell-merge';
import { SheetCellInputValidationRegistry } from '@searsuite/sear-domain-cell-types';

import { expandGridSelection, Rect as RectRange, Point, createEmptyRect } from '@searsuite/sear-foundation-rect';
import { Platform } from '@searsuite/sear-foundation-platform';
import { Transaction } from '@searsuite/sear-domain-transaction';

import { SheetDataPlugin } from '@searsuite/sear-plugin-sheet-data';
import { ReadSheetCellDataQuery, readSheetRowVisibility, readSheetRowSizes, type SheetCellDataReader } from '@searsuite/sear-domain-sheet';
import { type DataEngine } from '@searsuite/sear-domain-state';
import { type DimensionsCSRMatrix } from '@searsuite/sear-domain-matrix';

import {
  SheetSelectionInteractionName,
  SheetSelectionPipelineName,
  SheetSelectionPipelineStepName,
  SheetSelectionSource,
} from '../SheetSelectionPipelineNames';
import { registerSheetSelectionInteractionReducers } from '../SheetSelectionInteractionReducer';
import { MoveSheetRangeCommand, GetSheetRangeMoveConflict, type MoveSheetRangeInput } from '../SheetRangeMoveCommands';
import { resolveSheetRangeMove } from '../resolveSheetRangeMove';
import { AnalyzeSheetRangeMove } from '../AnalyzeSheetRangeMove';
import { SheetRangeMoveError, SheetRangeMoveErrorCode } from '../SheetRangeMoveError';

import {
  createSheetTransaction,
  createClearRangeContentsOperations,
  InsertColumnCommand,
  InsertRowCommand,
  type SheetRangeBounds,
  extendSelection,
  moveSelection,
  PipelineExecutionCommand,
  LocalActionCommand,
  TransactionPipelineCommand,
  selectRange,
  SelectionMoveDirection,
  SheetCommandBus,
  type SheetCommandResult,
  SheetQueryRegistry,
} from '@searsuite/sear-assembly-commands';
import {
  EnsureSelectionVisibleCommand,
  ClearSelectedContentsCommand,
  GetSelections,
  GetSelectionNavigation,
  registerSelectionQueries,
  SelectRangeCommand,
  NavigateSheetSelectionCommand,
  NavigateSheetTabCommand,
  NavigateSheetEnterCommand,
  SheetAdditionalSelectionMode,
  type SheetSelectRangeInput,
} from '../SheetSelectionCommands';

import { ReconcileSelectionVisibilityCommand } from '../SheetSelectionCommands';
import { GetSheetDataRegion, sheetDataRegion } from '../SheetDataRegion';
import { GetSelectionStats, summarizeSelection } from '../SheetSelectionStats';
import { type SheetSelectionOptions } from '../SheetSelectionOptions';
import { registerSheetFillRangeCommand } from '../SheetFillRangeCommand';

const key = new PluginKey('SheetSelection');

export type SheetSelectionSessionState = readonly [RectRange, RectRange];

export const SheetSelectionSessionStateDefinition = defineSessionState<SheetSelectionSessionState>('sheet.selection');

export const SheetAdditionalSelectionsSessionStateDefinition =
  defineSessionState<readonly RectRange[]>('sheet.selection.additional');


function normalizeDeletedSelection(selection: RectRange, lastRow: number, lastColumn: number): void {
  const start = selection.getPoint(0);
  const end = selection.getPoint(1);
  if (start[0] > end[0]) {
    const row = Math.max(0, Math.min(end[0], lastRow));
    start[0] = row;
    end[0] = row;
  }
  if (start[1] > end[1]) {
    const column = Math.max(0, Math.min(end[1], lastColumn));
    start[1] = column;
    end[1] = column;
  }
}

function selectionContainsPoint(selection: RectRange, point: Point): boolean {
  const start = selection.getPoint(0);
  const end = selection.getPoint(1);
  return point[0] >= start[0] && point[0] <= end[0] && point[1] >= start[1] && point[1] <= end[1];
}

@Injectable()
export class SheetSelectionPlugin extends Plugin<[RectRange, RectRange]> {
  public readonly interactionOnly = true;
  readonly #data: DataEngine;
  readonly #options: SheetSelectionOptions;
  public constructor(options: SheetSelectionOptions) {
    super({ key, state: [createEmptyRect(), createEmptyRect()] });
    this.#data = options.data;
    this.#options = options;
    this.#queries = options.queries;
    this.#sheetCellMergePlugin = options.merges;
    this.#rangeMoves = options.rangeMoves;
    this.#inputValidation = options.validation;
    this.#formats = options.formats;
    this.#platform = options.platform;
    if (options.interactionReducers) registerSheetSelectionInteractionReducers(options.interactionReducers);
  }

  /** Reads the range used by views and commands, supplied by the owning editor when embedded. */
  public readSelectionState(): [RectRange, RectRange] {
    const projection = this.#options.projection?.read();
    if (!projection) return this.getState();
    const active = projection.active;
    const range = projection.ranges.at(-1);
    return [active ? new RectRange([[...active], [...active]]) : createEmptyRect(),
      range ? new RectRange([[...range.start], [...range.end]]) : createEmptyRect()];
  }

  public getNavigation(): { readonly origin: Point | null; readonly cursor: Point | null } {
    const projection = this.#options.projection?.read();
    if (projection) return projection.navigation ?? { origin: null, cursor: null };
    return {
      origin: this.#selectionOrigin ? [...this.#selectionOrigin] : null,
      cursor: this.#selectionCursor ? [...this.#selectionCursor] : null,
    };
  }

  public getAdditionalSelections(): readonly SheetRangeBounds[] {
    const projection = this.#options.projection?.read();
    if (projection) return projection.ranges.slice(0, -1);
    return this.#additionalRanges.map((range) => ({
      start: [...range.getPoint(0)] as Point,
      end: [...range.getPoint(1)] as Point,
    }));
  }

  #executeSelectionCommand(
    anchor: Point,
    focus: Point,
    source: SheetSelectionSource,
    ensureVisible = false,
    activeAnchor?: Point,
    activeFocus?: Point,
    additionalSelectionMode?: SheetAdditionalSelectionMode,
    navigation?: SheetSelectRangeInput['navigation'],
  ): void {
    if (!this.#commands) throw new SearError('Sheet selection commands are unavailable.');
    this.#commands.run(SelectRangeCommand, {
      anchor,
      focus,
      source,
      ensureVisible,
      ...(activeAnchor ? { activeAnchor } : {}),
      ...(activeFocus ? { activeFocus } : {}),
      ...(additionalSelectionMode ? { additionalSelectionMode } : {}),
      ...(navigation ? { navigation } : {}),
    });
  }
  readonly #platform: Platform | undefined;

  readonly #rangeMoves: SheetRangeMoveRegistry | undefined;

  readonly #inputValidation: SheetCellInputValidationRegistry | undefined;

  readonly #formats: SheetFormatTransferRegistry | undefined;

  public static readonly symbol: symbol = Symbol.for('SheetSelectionPlugin');

  public static readonly pluginKey = key;

  #additionalRanges: RectRange[] = [];

  #selectionOrigin: Point | null = null;

  #selectionCursor: Point | null = null;

  #queries: SheetQueryRegistry | null = null;

  #commands: SheetCommandBus | undefined;

  readonly #sheetCellMergePlugin: Pick<SheetCellMergePlugin, 'isMergedCell'>;

  public registerQueries(queries: SheetQueryRegistry): void {
    this.assertRuntimeWriteAllowed();
    if (this.#queries && this.#queries !== queries) {
      throw new SearError('Sheet selection queries are already bound to an editor.');
    }
    this.#queries = queries;
    if (this.#rangeMoves) {
      queries.register(AnalyzeSheetRangeMove, (input) => this.#analyzeRangeMove(input));
      queries.register(GetSheetRangeMoveConflict, (input) => {
        const analysis = this.#analyzeRangeMove(input);
        if (analysis.status === SheetRangeMoveStatus.Blocked) throw new SheetRangeMoveRejectedError(analysis);
        return analysis.status === SheetRangeMoveStatus.RequiresConfirmation;
      });
    }
    queries.register(GetActiveCell, () => {
      const point = this.readSelectionState()[0].getPoint(0);
      return point[0] < 0 || point[1] < 0 ? null : ([...point] as Point);
    });
    registerSelectionQueries(queries, () => {
      const selection = this.readSelectionState();
      const start = selection[1].getPoint(0);
      const end = selection[1].getPoint(1);
      if (start[0] < 0 || start[1] < 0 || end[0] < 0 || end[1] < 0) return null;
      return { start: [...start], end: [...end] } satisfies SheetRangeBounds;
    });
    queries.register(GetSelections, () => {
      const projection = this.#options.projection?.read();
      if (projection) return projection.ranges;
      const ranges = [...this.#additionalRanges, this.getState()[1]];
      return ranges
        .filter((range) => range.getPoint(0)[0] >= 0)
        .map((range) => ({
          start: [...range.getPoint(0)] as Point,
          end: [...range.getPoint(1)] as Point,
        }));
    });
    queries.register(GetSheetDataRegion, (point) => sheetDataRegion(this.#readCells(), point, this.#options.results?.()));
    queries.register(GetSelectionStats, () => summarizeSelection(
      queries.run(GetSelections, undefined), this.#readCells(), this.#options.results?.(), readSheetRowVisibility(this.#data),
    ));
    queries.register(GetSelectionNavigation, () => this.getNavigation());
  }

  public registerSessionState(registry: SessionStateRegistry): void {
    if (this.#options.projection) return;
    this.registerOwnedSessionState(registry, () => {
      registry.register(SheetSelectionSessionStateDefinition, {
        restorePhase: SessionStateRestorePhase.BeforeInitialize,
        capture: this.#captureSessionState.bind(this),
        restore: (selection) => {
          SessionStateRegistry.prototype.assertRestorationOpen.call(registry);
          this.#restoreSessionState(selection);
        },
      });
      registry.register(SheetAdditionalSelectionsSessionStateDefinition, {
        restorePhase: SessionStateRestorePhase.BeforeInitialize,
        capture: () => this.#additionalRanges.map((range) => range.clone()),
        restore: (ranges) => {
          SessionStateRegistry.prototype.assertRestorationOpen.call(registry);
          this.#additionalRanges = ranges.map((range) => range.clone());
        },
      });
    });
  }

  #captureSessionState(): [RectRange, RectRange] {
    const state = this.getState();
    return [state[0].clone(), state[1].clone()];
  }

  #restoreSessionState(selection: SheetSelectionSessionState): void {
    const next: [RectRange, RectRange] = [selection[0].clone(), selection[1].clone()];
    this.setState(next);
    const focus = next[1].getPoint(1);
    this.#selectionOrigin = focus[0] < 0 ? null : [...focus];
    this.#selectionCursor = focus[0] < 0 ? null : [...focus];
  }

  public override interestedIn = [
    MatrixOTActionName.ResizeRow,
    MatrixOTActionName.ResizeCol,
    MatrixOTActionName.RowInsert,
    MatrixOTActionName.RowDelete,
    MatrixOTActionName.RowMove,
    MatrixOTActionName.ColInsert,
    MatrixOTActionName.ColDelete,
    MatrixOTActionName.ColMove,
  ];

  public isInMergedCell(rangeRect: RectRange) {
    loop: for (let rowIndex = rangeRect.getPoint(0)[0]; rowIndex <= rangeRect.getPoint(1)[0]; rowIndex++) {
      for (let colIndex = rangeRect.getPoint(0)[1]; colIndex <= rangeRect.getPoint(1)[1]; colIndex++) {
        const mergedCell = this.#sheetCellMergePlugin.isMergedCell(rowIndex, colIndex);
        if (mergedCell && !RectRange.contains(rangeRect, mergedCell)) return mergedCell;
      }
    }
    return null;
  }

  #findMergedSelectionRange(point: readonly [number, number]): { start: Point; end: Point } | undefined {
    const merge = this.#sheetCellMergePlugin.isMergedCell(point[0], point[1]);
    return merge ? { start: merge.getPoint(0), end: merge.getPoint(1) } : void 0;
  }

  #readCells(): SheetCellDataReader | null {
    return this.#queries?.has(ReadSheetCellDataQuery) ? this.#queries.run(ReadSheetCellDataQuery, void 0) : null;
  }

  #findDataBoundary(
    cells: SheetCellDataReader,
    current: Point,
    direction: (typeof SelectionMoveDirection)[keyof typeof SelectionMoveDirection],
    lastRow: number,
    lastCol: number,
  ): Point {
    if (!cells.forEachStoredInRange) return current;
    const vertical = direction === SelectionMoveDirection.Up || direction === SelectionMoveDirection.Down;
    const positive = direction === SelectionMoveDirection.Down || direction === SelectionMoveDirection.Right;
    const coordinate = vertical ? current[0] : current[1];
    const limit = vertical ? lastRow : lastCol;
    const currentCell = cells.getItem(current[0], current[1]);
    const occupied = currentCell != null && (currentCell.value != null || Boolean(currentCell.formula));
    const occupiedIndices = new Set<number>();
    const visit = (cell: NonNullable<ReturnType<SheetCellDataReader['getItem']>>, row: number, col: number): void => {
      if (cell.value == null && !cell.formula) return;
      occupiedIndices.add(vertical ? row : col);
    };
    if (vertical) cells.forEachStoredInRange(0, current[1], lastRow, current[1], visit);
    else cells.forEachStoredInRange(current[0], 0, current[0], lastCol, visit);
    const step = positive ? 1 : -1;
    let target = positive ? limit : 0;
    if (occupied && occupiedIndices.has(coordinate + step)) {
      target = coordinate + step;
      while (occupiedIndices.has(target + step)) target += step;
    } else {
      for (const index of occupiedIndices) {
        if (positive && index > coordinate && index < target) target = index;
        if (!positive && index < coordinate && index > target) target = index;
      }
    }
    return vertical ? [target, current[1]] : [current[0], target];
  }

  public getDownwardEntryExtensionIndex(): number | null {
    const geometry = readSheetGeometry(this.#data);
    const row = this.readSelectionState()[0].getPoint(0)[0];
    const lastRow = (geometry?.rowSizes.shape[1] ?? 0) - 1;
    return row >= 0 && row === lastRow && this.#commands?.has(InsertRowCommand) ? lastRow + 1 : null;
  }

  public extendForDownwardEntry(historyGroup?: SheetCommandResult['historyGroup']): void {
    this.#commands?.run(NavigateSheetSelectionCommand, {
      direction: SelectionMoveDirection.Down, extendForEntry: true, entryOnly: true, historyGroup,
    });
  }

  public getRightwardEntryExtensionIndex(): number | null {
    const geometry = readSheetGeometry(this.#data);
    const col = this.readSelectionState()[0].getPoint(0)[1];
    const lastCol = (geometry?.columnSizes.shape[1] ?? 0) - 1;
    return col >= 0 && col === lastCol && this.#commands?.has(InsertColumnCommand) ? lastCol + 1 : null;
  }

  public extendForRightwardEntry(historyGroup?: SheetCommandResult['historyGroup']): void {
    this.#commands?.run(NavigateSheetSelectionCommand, {
      direction: SelectionMoveDirection.Right, extendForEntry: true, entryOnly: true, historyGroup,
    });
  }

  public navigate(
    direction: (typeof SelectionMoveDirection)[keyof typeof SelectionMoveDirection],
    shiftKey: boolean = false,
    metaKey: boolean = false,
    fromActiveCell = false,
  ): void {
    this.#commands?.run(NavigateSheetSelectionCommand, { direction, shiftKey, metaKey, fromActiveCell });
  }

  /** A merged cell is one entry target even though it spans multiple coordinates. */
  public hasEntryRange(): boolean {
    const range = this.readSelectionState()[1];
    const start = range.getPoint(0);
    const end = range.getPoint(1);
    if (start[0] < 0 || (start[0] === end[0] && start[1] === end[1])) return false;
    const merge = this.#findMergedSelectionRange(start);
    return !merge || merge.start[0] !== start[0] || merge.start[1] !== start[1] ||
      merge.end[0] !== end[0] || merge.end[1] !== end[1];
  }

  #navigateEntry(commands: SheetCommandBus, backward: boolean, axis: 0 | 1): void {
    const [activeCell, range] = this.readSelectionState();
    const start = range.getPoint(0);
    const end = range.getPoint(1);
    const target: Point = [...activeCell.getPoint(0)];
    if (start[0] < 0 || target[0] < 0) return;
    if (!this.hasEntryRange()) {
      commands.run(NavigateSheetSelectionCommand, {
        direction: axis === 0
          ? backward ? SelectionMoveDirection.Up : SelectionMoveDirection.Down
          : backward ? SelectionMoveDirection.Left : SelectionMoveDirection.Right,
        extendForEntry: !backward,
      });
      return;
    }
    const other = axis === 0 ? 1 : 0;
    target[axis] += backward ? -1 : 1;
    if (target[axis] > end[axis]) {
      target[axis] = start[axis];
      target[other] = target[other] < end[other] ? target[other] + 1 : start[other];
    } else if (target[axis] < start[axis]) {
      target[axis] = end[axis];
      target[other] = target[other] > start[other] ? target[other] - 1 : end[other];
    }
    this.#executeSelectionCommand([...start], [...end], SheetSelectionSource.Keyboard, false, target, target);
  }

  #navigate(
    direction: (typeof SelectionMoveDirection)[keyof typeof SelectionMoveDirection],
    shiftKey = false,
    metaKey = false,
    fromActiveCell = false,
  ): void {
    const dataEngine = this.#data;
    const selectionState = this.readSelectionState();
    const dataState = readSheetGeometry(dataEngine);
    if (!selectionState || !dataState) return;

    const anchor = selectionState[1].getPoint(0);
    const focus = fromActiveCell ? selectionState[0].getPoint(0) : selectionState[1].getPoint(1);
    if (focus[0] === -1) return;

    const lastRow = dataState.rowSizes.shape[1] - 1;
    const lastCol = dataState.columnSizes.shape[1] - 1;

    let nextAnchor: Point;
    let nextFocus: Point;
    let nextOrigin: Point;
    let nextCursor: Point;

    if (shiftKey) {
      // Extend selection: selectionOrigin is the fixed anchor, selectionCursor tracks the moving end
      const origin: Point = this.#selectionOrigin ?? [...focus];
      const cursor: Point = this.#selectionCursor ?? [...focus];
      const cells = metaKey ? this.#readCells() : null;
      const result = extendSelection({
        origin,
        cursor,
        direction,
        lastRow,
        lastCol,
        jumpToEdge: metaKey,
        ...(cells?.forEachStoredInRange
          ? { jumpTarget: this.#findDataBoundary(cells, cursor, direction, lastRow, lastCol) }
          : {}),
        findMerge: this.#findMergedSelectionRange.bind(this),
      });
      nextOrigin = origin;
      nextCursor = result.cursor;

      // Determine which corner is top-left vs bottom-right
      nextAnchor = result.anchor;
      nextFocus = result.focus;
    } else if (metaKey) {
      // Jump to edge: move focus to the boundary
      let targetRow = focus[0];
      let targetCol = focus[1];
      if (direction === SelectionMoveDirection.Down) {
        targetRow = lastRow;
      } else if (direction === SelectionMoveDirection.Up) {
        targetRow = 0;
      } else if (direction === SelectionMoveDirection.Right) {
        targetCol = lastCol;
      } else {
        targetCol = 0;
      }
      const cells = this.#readCells();
      const target = cells?.forEachStoredInRange
        ? this.#findDataBoundary(cells, [...focus], direction, lastRow, lastCol)
        : ([targetRow, targetCol] as Point);
      nextAnchor = target;
      nextFocus = target;
      nextOrigin = nextFocus;
      nextCursor = nextFocus;
    } else {
      const result = moveSelection({
        focus,
        direction,
        lastRow,
        lastCol,
        findMerge: this.#findMergedSelectionRange.bind(this),
      });
      nextAnchor = result.anchor;
      nextFocus = result.focus;
      nextOrigin = nextFocus;
      nextCursor = nextFocus;
    }

    if (readSheetRowVisibility(this.#data)?.active) this.#options.prepareFilteredNavigation?.();
    const rowDirection = direction === SelectionMoveDirection.Up ? -1 : 1;
    const visibleRow = this.#findVisibleNavigationRow(dataState.rowSizes, nextCursor[0], rowDirection);
    if (visibleRow === null) return;
    if (visibleRow !== nextCursor[0]) {
      nextCursor = [visibleRow, nextCursor[1]];
      if (shiftKey) {
        nextAnchor = [Math.min(nextOrigin[0], visibleRow), Math.min(nextOrigin[1], nextCursor[1])];
        nextFocus = [Math.max(nextOrigin[0], visibleRow), Math.max(nextOrigin[1], nextCursor[1])];
      } else {
        nextAnchor = nextCursor;
        nextFocus = nextCursor;
        nextOrigin = nextCursor;
      }
    }

    this.#executeSelectionCommand(
      nextAnchor,
      nextFocus,
      SheetSelectionSource.Keyboard,
      true,
      nextAnchor,
      nextAnchor,
      void 0,
      { origin: nextOrigin, cursor: nextCursor },
    );
  }

  #findVisibleNavigationRow(rowSizes: DimensionsCSRMatrix, row: number, direction: number): number | null {
    if (rowSizes.getItem(0, row) !== 0) return row;
    const lastRow = rowSizes.shape[1] - 1;
    for (let next = row + direction; next >= 0 && next <= lastRow; next += direction) {
      if (rowSizes.getItem(0, next) !== 0) return next;
    }
    for (let next = row - direction; next >= 0 && next <= lastRow; next -= direction) {
      if (rowSizes.getItem(0, next) !== 0) return next;
    }
    return null;
  }

  public navigateDown(): void {
    this.navigate(SelectionMoveDirection.Down);
  }

  public reconcileActiveCellVisibility(): void {
    const commands = this.#commands;
    if (!commands) return;
    if (readSheetRowVisibility(this.#data)?.active) this.#options.prepareFilteredNavigation?.();
    const geometry = readSheetGeometry(this.#data);
    const active = this.readSelectionState()[0].getPoint(0);
    if (!geometry || active[0] < 0) return;
    const point: Point = [...active];
    for (const axis of [0, 1] as const) {
      const sizes = axis === 0 ? geometry.rowSizes : geometry.columnSizes;
      if (sizes.getItem(0, point[axis]) !== 0) continue;
      let target = active[axis] + 1;
      while (target < sizes.shape[1] && sizes.getItem(0, target) === 0) target++;
      if (target >= sizes.shape[1]) {
        target = active[axis] - 1;
        while (target >= 0 && sizes.getItem(0, target) === 0) target--;
      }
      if (target < 0) return;
      point[axis] = target;
    }
    if (point[0] === active[0] && point[1] === active[1]) return;
    commands.run(SelectRangeCommand, { anchor: point, focus: point, ensureVisible: true });
  }

  #createSelectionPipeline(
    transaction: Transaction,
    anchor: Point,
    focus: Point,
    source: SheetSelectionSource,
  ): Pipeline {
    const pipeline = new Pipeline(SheetSelectionPipelineName.SelectionChange);
    pipeline.add(SheetSelectionPipelineStepName.UpdateSelection, transaction);
    pipeline.addInteraction(SheetSelectionPipelineStepName.RecordSelectionChange, {
      type: SheetSelectionInteractionName.Changed,
      anchor,
      focus,
      source,
    });
    return pipeline;
  }

  #validateRangeMove(input: MoveSheetRangeInput): SheetRangeMoveContext {
    const context = resolveSheetRangeMove(input);
    const geometry = readSheetGeometry(this.#data);
    const valid =
      geometry &&
      [context.source, context.destination].every(
        (range) =>
          [range.start, range.end].every((point) =>
            point.every((value) => Number.isSafeInteger(value) && value >= 0),
          ) &&
          range.end[0] < geometry.rowSizes.shape[1] &&
          range.end[1] < geometry.columnSizes.shape[1],
      );
    if (context.deleteShift) {
      const axis = context.deleteShift === 'up' ? 0 : 1;
      const cross = axis === 0 ? 1 : 0;
      const extent = axis === 0 ? geometry?.rowSizes.shape[1] : geometry?.columnSizes.shape[1];
      if (context.source.start[axis] <= context.destination.start[axis] ||
          context.source.start[cross] !== context.destination.start[cross] ||
          context.source.end[axis] + 1 !== extent)
        throw new SheetRangeMoveError(SheetRangeMoveErrorCode.InvalidRange, 'Invalid cell deletion shift.', { input });
    }
    if (!valid)
      throw new SheetRangeMoveError(SheetRangeMoveErrorCode.InvalidRange, 'Range move is outside sheet bounds.', {
        input,
      });
    const visibility = readSheetRowVisibility(this.#data);
    if (!context.deleteShift && visibility?.active) {
      for (let row = context.source.start[0]; row <= context.source.end[0]; row++) {
        if (visibility.isRowFiltered(row)) {
          throw new SheetRangeMoveError(SheetRangeMoveErrorCode.InvalidRange,
            'Cannot move a range containing filtered rows. Show all rows first.', { input });
        }
      }
    }
    return context;
  }

  #analyzeRangeMove(input: MoveSheetRangeInput): SheetRangeMoveAnalysis {
    let context: SheetRangeMoveContext;
    try {
      context = this.#validateRangeMove(input);
    } catch (error) {
      if (!(error instanceof SheetRangeMoveError)) throw error;
      return {
        status: SheetRangeMoveStatus.Blocked,
        context: resolveSheetRangeMove(input),
        issue: {
          ownerId: 'sheet.selection.rangeMove',
          code: error.code,
          message: error.message,
          details: error.details,
        },
      };
    }
    return this.#rangeMoves!.analyze(context);
  }

  /** Stage the local selection adjustment in the same commit as the merge. */
  public override projectTransaction(state: [RectRange, RectRange], transaction: Transaction): readonly Transaction[] {
    if (this.#options.projection) return [];
    if (transaction.pluginKey !== SheetCellMergePlugin.pluginKey || state[1].getPoint(0)[0] < 0) return [];
    const updates = transaction.operations.filter(isUpdateCellOperation<SheetCellMerge>);
    const added = updates.flatMap(({ p, uc }) =>
      uc.value ? [new RectRange([[p[0], p[1]], [uc.value.endRow, uc.value.endColumn]])] : [],
    );
    const active = state[0].getPoint(0);
    const activeMerge = added.find((merge) => selectionContainsPoint(merge, active));
    const operations = [];
    if (activeMerge) {
      const anchor = activeMerge.getPoint(0);
      if (anchor[0] !== active[0] || anchor[1] !== active[1])
        operations.push(createUpdateRectOTOperation([0], anchor, anchor));
    }
    const expanded = expandGridSelection(state[1], added);
    if (expanded !== state[1]) {
      // Project before publication: exclude old merges replaced or removed by this transaction.
      const touched = new Set(updates.map(({ p }) => p.join(':')));
      const existing = readSheetCellMerges(this.#data)?.getRanges() ?? [];
      const retained = existing.filter((merge) => !touched.has(merge.getPoint(0).join(':')));
      const range = expandGridSelection(expanded, [...retained, ...added]);
      operations.push(createUpdateRectOTOperation([1], range.getPoint(0), range.getPoint(1)));
    }
    return operations.length ? [createSheetTransaction(this.pluginKey, operations)] : [];
  }

  public apply(pluginState: [RectRange, RectRange], transaction: Transaction) {
    if (this.#options.projection) return null;
    let changed = false;
    const geometry = readSheetGeometry(this.#data);
    let lastRow = geometry ? geometry.rowSizes.shape[1] - 1 : Infinity;
    let lastColumn = geometry ? geometry.columnSizes.shape[1] - 1 : Infinity;

    for (const operation of transaction.operations) {
      if (RectOTActionName.UpdateRect in operation && operation.ur !== void 0) {
        pluginState[operation.p[0]] = RectOT.apply(pluginState[operation.p[0]], [operation]);
        changed = true;
      } else if (isMatrixStructureOperation(operation)) {
        if (MatrixOTActionName.RowInsert in operation) lastRow += 1;
        if (MatrixOTActionName.RowDelete in operation) lastRow -= 1;
        if (MatrixOTActionName.ColInsert in operation) lastColumn += 1;
        if (MatrixOTActionName.ColDelete in operation) lastColumn -= 1;
        pluginState[0] = RectOT.apply(pluginState[0], [operation]);
        pluginState[1] = RectOT.apply(pluginState[1], [operation]);
        normalizeDeletedSelection(pluginState[0], lastRow, lastColumn);
        normalizeDeletedSelection(pluginState[1], lastRow, lastColumn);
        changed = true;
      }
    }

    const hasResize = transaction.operations.some(
      (operation) => isResizeRowOperation(operation) || isResizeColOperation(operation),
    );

    if (!changed && !hasResize) return null;
    return pluginState;
  }

  public onTransactionCommitted(transaction: Transaction): void {
    if (this.#options.projection) return;
    if (this.#commands && !this.#commands.isExecuting()) {
      throw new SearError('Sheet selection changes must run through editor.commands.run(...).');
    }
    for (const operation of transaction.operations) {
      if (!isMatrixStructureOperation(operation)) continue;
      this.#selectionOrigin = this.#rebaseSelectionPoint(this.#selectionOrigin, operation);
      this.#selectionCursor = this.#rebaseSelectionPoint(this.#selectionCursor, operation);
    }
    const selection = this.getState();
    const range = selection[1];
    if (range.getPoint(0)[0] < 0) return;
    const active = selection[0].getPoint(0);
    if (this.#selectionOrigin && !selectionContainsPoint(range, this.#selectionOrigin))
      this.#selectionOrigin = [...active];
    if (this.#selectionCursor && !selectionContainsPoint(range, this.#selectionCursor))
      this.#selectionCursor = [...active];
  }

  public override registerState() {
    return { key: this.key, state: this.getState() };
  }

  public override lockCommittedState(state: [RectRange, RectRange]): void {
    state.forEach((range) => range.lockMutations());
    Object.freeze(state);
  }

  #rebaseSelectionPoint(point: Point | null, operation: MatrixStructureOTOperation<unknown>): Point | null {
    if (!point) return null;
    const rect = new RectRange([[...point], [...point]]);
    RectOT.apply(rect, [operation]);
    return [...rect.getPoint(0)];
  }
  /** Adds a selection transition to an existing Sheet operation without creating a second state owner. */
  public appendSelection(pipeline: Pipeline, input: SheetSelectRangeInput, name: string): void {
    if (this.#options.projection) {
      pipeline.addPostCommit(name, () => this.#options.projection?.request(input));
      return;
    }
    const active = input.activeAnchor ?? input.anchor, focus = input.activeFocus ?? input.focus;
    pipeline.add(name, createSheetTransaction(this.pluginKey, [
      createUpdateRectOTOperation([0], active, focus),
      createUpdateRectOTOperation([1], input.anchor, input.focus),
    ]));
  }

  public planSelection(input: SheetSelectRangeInput): SheetCommandResult {
    if (this.#options.projection) {
      const pipeline = new Pipeline(SelectRangeCommand.id);
      pipeline.addPostCommit('request-host-selection', () => this.#options.projection?.request(input));
      return {
        pipeline,
        ...(input.ensureVisible ? {
          effects: [{ kind: 'ensure-selection-visible', anchor: [...input.anchor], focus: [...input.focus] }],
        } : {}),
      };
    }
    const dataState = readSheetGeometry(this.#data);
    const hasActiveRange = input.activeAnchor !== void 0 || input.activeFocus !== void 0;
    const anchor = [...input.anchor] as Point;
    const focus = [...input.focus] as Point;
    const activeAnchor = [...(input.activeAnchor ?? input.anchor)] as Point;
    const activeFocus = [...(input.activeFocus ?? input.focus)] as Point;
    const navigationOrigin = [...(input.navigation?.origin ?? activeFocus)] as Point;
    const navigationCursor = [...(input.navigation?.cursor ?? activeFocus)] as Point;
    if (dataState) {
      const height = dataState.rowSizes.shape[1];
      const width = dataState.columnSizes.shape[1];
      for (const [row, column] of [anchor, focus, activeAnchor, activeFocus, navigationOrigin, navigationCursor]) {
        // The empty selection has its own sentinel, also used by clear/undo.
        if (row === -1 && column === -1) continue;
        if (!Number.isSafeInteger(row) || !Number.isSafeInteger(column) ||
          row < 0 || column < 0 || row >= height || column >= width) {
          throw new SearError('Selection is outside the sheet.');
        }
      }
    }
    const normalized = hasActiveRange
      ? { anchor, focus }
      : selectRange({
          start: input.anchor,
          end: input.focus,
          findMerge: this.#findMergedSelectionRange.bind(this),
          lastRow: dataState?.rowSizes.shape[1] ? dataState.rowSizes.shape[1] - 1 : void 0,
          lastCol: dataState?.columnSizes.shape[1] ? dataState.columnSizes.shape[1] - 1 : void 0,
        });
    const operations = [
      createUpdateRectOTOperation([0], activeAnchor, activeFocus),
      createUpdateRectOTOperation([1], normalized.anchor, normalized.focus),
    ];
    const pipeline = this.#createSelectionPipeline(
      createSheetTransaction(this.pluginKey, operations),
      normalized.anchor,
      normalized.focus,
      input.source ?? SheetSelectionSource.Api,
    );
    pipeline.addPostCommit('update-selection-navigation', () => {
      this.#selectionOrigin = navigationOrigin[0] < 0 ? null : navigationOrigin;
      this.#selectionCursor = navigationCursor[0] < 0 ? null : navigationCursor;
    });
    const additionalMode =
      input.additionalSelectionMode ??
      (input.source === SheetSelectionSource.Pointer
        ? SheetAdditionalSelectionMode.Preserve
        : SheetAdditionalSelectionMode.Clear);
    if (additionalMode === SheetAdditionalSelectionMode.AppendCurrent) {
      const previous = this.getState()[1];
      if (previous.getPoint(0)[0] >= 0) {
        const previousSnapshot = previous.clone();
        pipeline.addPostCommit('append-additional-selection', () => {
          this.#additionalRanges.push(previousSnapshot);
        });
      }
    } else if (additionalMode === SheetAdditionalSelectionMode.Clear) {
      if (this.#additionalRanges.length) {
        pipeline.addPostCommit('clear-additional-selections', () => {
          this.#additionalRanges = [];
        });
      }
    } else if (additionalMode !== SheetAdditionalSelectionMode.Preserve) {
      throw new SearError(`Unsupported additional selection mode: ${String(additionalMode)}`);
    }
    return {
      pipeline,
      ...(input.ensureVisible
        ? {
            effects: [
              {
                kind: 'ensure-selection-visible' as const,
                anchor: [...normalized.anchor] as Point,
                focus: [...normalized.focus] as Point,
              },
            ],
          }
        : {}),
    };
  }
  public registerCommands(commands: SheetCommandBus): void {
    this.assertRuntimeWriteAllowed();
    if (this.#commands && this.#commands !== commands) throw new SearError('Selection commands are already bound.');
    this.#commands = commands;
    if (this.#options.codecs && this.#inputValidation)
      registerSheetFillRangeCommand(
        commands,
        this.#options.queries,
        this.#inputValidation,
        this.#options.codecs,
        () => readSheetCellMerges(this.#data),
        () => readSheetRowVisibility(this.#data),
        this.#formats,
        this.#options.ownerData,
      );
    commands.register(ClearSelectedContentsCommand, () => {
      const cells = this.#readCells();
      if (!cells)
        return new TransactionPipelineCommand(
          ClearSelectedContentsCommand.id,
          createSheetTransaction(SheetDataPlugin.pluginKey, []),
        );
      const rowVisibility = readSheetRowVisibility(this.#data);
      const source = {
        target: SheetDataPlugin.pluginKey,
        getRowCount: () => cells.shape[0],
        getColumnCount: () => cells.shape[1],
        readCell: (row: number, col: number) => cells.getItem(row, col),
        includeCell: (row: number) => !rowVisibility?.active || !rowVisibility.isRowFiltered(row),
        validateClearCell: (row: number, col: number) =>
          this.#inputValidation?.validateClear(row, col) ?? { reject: false },
      };
      const seen = new Set<string>();
      const operations = this.#queries!.run(GetSelections, void 0).flatMap((range) =>
        createClearRangeContentsOperations({ anchor: range.start, focus: range.end }, source).filter((operation) => {
          const key = operation.p.join(':');
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }),
      );
      return new TransactionPipelineCommand(
        ClearSelectedContentsCommand.id,
        createSheetTransaction(SheetDataPlugin.pluginKey, operations),
      );
    });
    if (this.#rangeMoves) {
      commands.register(MoveSheetRangeCommand, (input) => {
        const analysis = this.#analyzeRangeMove(input);
        if (analysis.status === SheetRangeMoveStatus.Blocked) throw new SheetRangeMoveRejectedError(analysis);
        const context = analysis.context;
        const pipeline = new Pipeline(MoveSheetRangeCommand.id);
        if (context.source.start.every((coordinate, axis) => coordinate === context.destination.start[axis]))
          return new PipelineExecutionCommand(MoveSheetRangeCommand.id, pipeline);
        if (analysis.status === SheetRangeMoveStatus.RequiresConfirmation && !input.overwrite)
          throw new SheetRangeMoveError(
            SheetRangeMoveErrorCode.DestinationOccupied,
            'The destination contains existing cell data.',
            { context },
          );
        this.#rangeMoves!.plan(context).forEach((plan, index) => {
          if (plan.operations.length)
            pipeline.add(`move-owner:${index}`, createSheetTransaction(plan.target, [...plan.operations]));
        });
        const { start, end } = context.destination;
        pipeline.addPostCommit('reset-selection-navigation', () => {
          this.#selectionOrigin = [...start];
          this.#selectionCursor = [...start];
        });
        this.appendSelection(pipeline, { anchor: [...start], focus: [...end], activeAnchor: [...start], activeFocus: [...start] }, 'move-selection');
        pipeline.addInteraction('move-selection-changed', {
          type: SheetSelectionInteractionName.Changed,
          anchor: start,
          focus: end,
          source: SheetSelectionSource.Pointer,
        });
        return new PipelineExecutionCommand(MoveSheetRangeCommand.id, pipeline);
      });
    }
    commands.register(ReconcileSelectionVisibilityCommand, () =>
      new LocalActionCommand(ReconcileSelectionVisibilityCommand.id, () => this.reconcileActiveCellVisibility()));
    commands.register(NavigateSheetTabCommand, ({ backward }) =>
      new LocalActionCommand(NavigateSheetTabCommand.id, () => this.#navigateEntry(commands, backward, 1)));
    commands.register(NavigateSheetEnterCommand, ({ backward }) =>
      new LocalActionCommand(NavigateSheetEnterCommand.id, () => this.#navigateEntry(commands, backward, 0)));
    commands.register(NavigateSheetSelectionCommand, (input) =>
      new LocalActionCommand(NavigateSheetSelectionCommand.id, () => {
        if (input.extendForEntry) {
          const row = input.direction === SelectionMoveDirection.Down;
          const index = row ? this.getDownwardEntryExtensionIndex()
            : input.direction === SelectionMoveDirection.Right ? this.getRightwardEntryExtensionIndex() : null;
          if (index !== null) commands.run(row ? InsertRowCommand : InsertColumnCommand, { index, historyGroup: input.historyGroup });
        }
        if (!input.entryOnly) this.#navigate(input.direction, input.shiftKey, input.metaKey, input.fromActiveCell);
      }));
    commands.register(SelectRangeCommand, (input) => ({
      id: SelectRangeCommand.id,
      execute: () => this.planSelection(input),
    }));
    commands.register(EnsureSelectionVisibleCommand, (input) => ({
      id: EnsureSelectionVisibleCommand.id,
      execute: () => ({
        pipeline: new Pipeline(EnsureSelectionVisibleCommand.id),
        effects: [
          {
            kind: 'ensure-selection-visible' as const,
            anchor: [...input.anchor] as Point,
            focus: [...input.focus] as Point,
          },
          ...(input.focusEditor ? [{ kind: 'focus-editor' as const }] : []),
        ],
      }),
    }));
  }
}
