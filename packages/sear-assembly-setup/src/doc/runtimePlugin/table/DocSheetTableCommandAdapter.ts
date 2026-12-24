import { applyDocSheetFormatProjections, resolveDocSheetFormatAttribute, type FormatProjection } from '../../../sheet/embedded/DocEmbeddedSheetFormats';
import { MoveRowsCommand, MoveColumnsCommand, type SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { DocSelectionType, DocSelectionUpdateMode, createDocTextSelectionState, getPrimaryDocSelection, isDocTextSelection, DocTableSelectionMode, docPathsEqual, isDocTableSelection, type RichDocNode } from '@searsuite/sear-domain-doc';
import { SheetAdditionalSelectionMode, type SheetSelectionProjection } from '@searsuite/sear-plugin-selection';
import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { CommandExecutionPhase } from '@searsuite/sear-foundation-common';
import { ResizeSheetRowsCommand, ResizeSheetColumnsCommand, ReadSheetAxisDimensionsQuery, SheetResizeAxis } from '@searsuite/sear-plugin-resize';
import { createTableAxisDimensions, convertDocTableToSheet, diffDocTableCellFormat, resolveDocTableSelectionRange, ReplaceDocTableCellContentsCommand, ResizeDocTableCommand, MoveDocTableRowsCommand, MoveDocTableColumnsCommand, type ReplaceDocTableCellContentsInput } from '@searsuite/sear-assembly-doc';
import { SheetChangesObservation, type SheetChangesEvent } from '@searsuite/sear-assembly-sheet-kernel';
import { ApplySheetCellProjectionsCommand, SheetDataPlugin, type SheetCellProjectionInput } from '@searsuite/sear-plugin-sheet-data';
import { CellType } from '@searsuite/sear-domain-cell-types';
import { DocTableAttribute, DocTableCellFormatAttribute, DocTableNodeType, readTableCellSpan, type TableAttrs, type TableAxisCSR } from '@searsuite/sear-domain-doc';
import { RichDocOTActionName, MatrixTransactionOT, MatrixOT, type UpdateCellOTOperation, isUpdateCellOperation, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { SearError } from '@searsuite/sear-foundation-error';
import { type Point } from '@searsuite/sear-foundation-rect';
import { cloneCellMatrixElement, ReadSheetCellDataQuery } from '@searsuite/sear-domain-sheet';
import { CancelCellEditCommand, CommitCellEditCommand } from '@searsuite/sear-plugin-cell-editor';
import { PasteRangeCommand } from '@searsuite/sear-plugin-clipboard';
import { createDocEmbeddedSearCoreEditor, type DocEmbeddedSearCoreEditor } from '../../../sheet/embedded/createDocEmbeddedSearCoreEditor';
import { type EmbeddedSheetHost } from '../../../sheet/embedded/mountEmbeddedSheetView';
import { type DocTableViewHost, type DocTableViewNode, type DocTableViewSnapshot } from './DocTableViewProtocol';

type MountedSheet = ReturnType<DocEmbeddedSearCoreEditor['mount']>;

/** Translates supported cell commands between the Doc table protocol and Sheet's business runtime. */
export class DocSheetTableCommandAdapter {
  #editor: DocEmbeddedSearCoreEditor | undefined;
  #viewportWidth = 0;
  #initialOffset = 0;
  readonly #shape: readonly [number, number];
  readonly #sourceAddresses: ReturnType<typeof convertDocTableToSheet>['cellAddresses'];
  readonly #sheetAddresses = new Map<number, Map<number, Point>>();
  #view: MountedSheet | undefined;
  #stopCommands: (() => void) | undefined;
  #stopChanges: (() => void) | undefined;
  #applyingDocChange = false;
  #draftSessionId: string | undefined;
  readonly #pendingCommands: { id: string; changes: SheetChangesEvent[] }[] = [];
  readonly #translations = new Map<string, (changes: readonly SheetChangesEvent[]) => void>([
    [CommitCellEditCommand.id, (changes) => this.#translateCellChanges(changes)],
    [PasteRangeCommand.id, (changes) => this.#translateCellChanges(changes)],
    [ResizeSheetRowsCommand.id, () => this.#translateResize(DocTableAttribute.RowHeights)],
    [ResizeSheetColumnsCommand.id, () => this.#translateResize(DocTableAttribute.ColumnWidths)],
  ]);
  #snapshot: DocTableViewSnapshot | undefined;
  #tableHost: DocTableViewHost | undefined;

  public constructor(table: DocTableViewNode, private readonly sheetHost: EmbeddedSheetHost) {
    const data = convertDocTableToSheet(table);
    this.#editor = createDocEmbeddedSearCoreEditor({ ...data, tableAttrs: table.attrs as TableAttrs | undefined });
    this.#shape = [data.sheetMatrix.shape[0], data.sheetMatrix.shape[1]];
    this.#sourceAddresses = data.cellAddresses;
    for (const [row, columns] of data.cellAddresses) {
      const addresses = new Map<number, Point>();
      for (const [column, source] of columns) addresses.set(source.column, [row, column]);
      this.#sheetAddresses.set(row, addresses);
    }
  }

  public getSize(availableWidth: number) {
    if (this.#view) return this.#view.getSize(availableWidth);
    if (!this.#editor) throw new SearError('The embedded table session has been disposed.');
    return this.#editor.getSize(availableWidth);
  }

  /** Reads geometry from the current Sheet projection, including before its first paint. */
  public readGridGeometry() {
    return this.#view?.readGridGeometry() ?? this.#editor?.readGridGeometry(this.#viewportWidth, this.#initialOffset);
  }

  public bind(snapshot: DocTableViewSnapshot, host: DocTableViewHost, viewportWidth: number, initialOffset?: number): void {
    this.#snapshot = snapshot;
    this.#tableHost = host;
    this.#viewportWidth = viewportWidth;
    if (initialOffset !== undefined) this.#initialOffset = initialOffset;
    this.#view?.resizeViewport(viewportWidth);
  }

  public getView(): MountedSheet {
    if (this.#view) return this.#view;
    if (!this.#editor) throw new SearError('The embedded table session has been disposed.');
    this.#view = this.#editor.mount({
      ...this.sheetHost,
      selectionProjection: this.#selectionProjection(),
      registerCommands: (commands) => {
        this.sheetHost.registerCommands?.(commands);
        if (!this.#snapshot?.previewSource) this.#registerAxisCommands(commands);
      },
    }, this.#viewportWidth);
    if (this.#initialOffset) this.#view.scrollHorizontally(this.#initialOffset * this.sheetHost.renderContext.getViewScale());
    if (this.#snapshot?.previewSource) {
      this.#editor = undefined;
      return this.#view;
    }
    this.#stopChanges = this.#view.observations.subscribe(SheetChangesObservation, (change) => {
      this.#pendingCommands.at(-1)?.changes.push(change);
    });
    this.#stopCommands = this.#view.commands.subscribe((event) => {
      const translate = this.#translations.get(event.id);
      if (!translate || this.#applyingDocChange) return;
      if (event.phase === CommandExecutionPhase.Started) {
        this.#pendingCommands.push({ id: event.id, changes: [] });
        return;
      }
      const index = this.#pendingCommands.map((pending) => pending.id).lastIndexOf(event.id);
      if (index < 0) return;
      const [pending] = this.#pendingCommands.splice(index, 1);
      if (event.phase === CommandExecutionPhase.Completed && event.result?.success) translate(pending.changes);
    });
    // The mounted Sheet kernel now owns the cells; release the initial projection.
    this.#editor = undefined;
    return this.#view;
  }

  /** Delegates structural Sheet commands to the current immutable Doc table source. */
  #registerAxisCommands(commands: SheetCommandBus): void {
    for (const [sheetCommand, docCommand] of [
      [MoveRowsCommand, MoveDocTableRowsCommand], [MoveColumnsCommand, MoveDocTableColumnsCommand],
    ] as const) {
      commands.register(sheetCommand, (input) => ({
        id: sheetCommand.id,
        execute: () => {
          const snapshot = this.#snapshot;
          const host = this.#tableHost;
          return {
            pipeline: new Pipeline(sheetCommand.id),
            selectionHandled: true,
            // The owning Doc transaction may replace this mounted projection. Leave the child command
            // boundary before committing, so the gesture and its local pipeline can finish first.
            completion: Promise.resolve().then(() => {
              if (!snapshot || !host || !host.runCommand(snapshot.revision, docCommand, input)?.applied)
                throw new SearError('The table changed before the axis move could be committed.');
            }),
          };
        },
      }));
    }
  }

  /** Publishes the shared text selection of the live cell document in its draft scope. */
  public publishDraftSelection(): void {
    const host = this.#tableHost, editing = this.#view?.editing;
    const cell = editing?.readAnchor(), selection = editing?.readSelection();
    if (!host || !cell || !selection) return;
    const source = this.#sourceAddresses.get(cell[0])?.get(cell[1]);
    if (!source) return;
    this.#draftSessionId ??= this.sheetHost.platform.createId('doc-table-cell-draft');
    host.setSelection(createDocTextSelectionState({
      anchor: { path: selection.anchor.path.map(Number), offset: selection.anchor.offset },
      head: { path: selection.head.path.map(Number), offset: selection.head.offset },
    }, { tablePath: host.tablePath, cellPath: [...host.tablePath, source.row, source.column],
      row: cell[0], column: cell[1], sessionId: this.#draftSessionId }));
  }

  /** Converts a completed draft to the committed table's cell selection. */
  public finishDraftSelection(): void {
    const host = this.#tableHost;
    if (!host) return;
    const primary = getPrimaryDocSelection(host.readSelection());
    if (primary && isDocTextSelection(primary) && primary.draft?.sessionId === this.#draftSessionId) {
      const point = { row: primary.draft!.row, column: primary.draft!.column };
      host.select({ id: '', groupId: '', type: DocSelectionType.Table, tablePath: host.tablePath,
        mode: DocTableSelectionMode.Cells, anchor: point, head: point }, DocSelectionUpdateMode.Replace);
    }
    this.#draftSessionId = undefined;
  }

  public get tablePath(): readonly number[] { return this.#tableHost?.tablePath ?? []; }

  #selectionProjection(): SheetSelectionProjection {
    return {
      read: () => {
        const host = this.#tableHost, table = this.#snapshot?.table;
        if (!host || !table) return { active: null, ranges: [] };
        const state = host.readSelection();
        const focus = getPrimaryDocSelection(state);
        if (focus && isDocTextSelection(focus) && focus.draft && docPathsEqual(focus.draft.tablePath, host.tablePath)) {
          const point: Point = [focus.draft.row, focus.draft.column];
          return { active: point, navigation: { origin: point, cursor: point }, ranges: [{ start: point, end: point }] };
        }
        const selected = state.selections.filter(isDocTableSelection).filter((item) => docPathsEqual(item.tablePath, host.tablePath));
        const primary = selected.find((item) => item.id === state.primary?.selectionId);
        const ordered = primary ? [...selected.filter((item) => item !== primary), primary] : selected;
        const point = (cell: { row: number; column: number }): Point => [Math.min(cell.row, this.#shape[0] - 1), Math.min(cell.column, this.#shape[1] - 1)];
        return {
          active: primary?.mode === DocTableSelectionMode.Cells ? point(primary.activeCell ?? primary.head) : null,
          ...(primary ? { navigation: { origin: point(primary.anchor),
            cursor: point(primary.head) } } : {}),
          ranges: ordered.flatMap((item) => {
            const range = resolveDocTableSelectionRange(item, table as RichDocNode);
            return range ? [{ start: [...range.getPoint(0)], end: [...range.getPoint(1)] }] : [];
          }),
        };
      },
      request: (input) => {
        const host = this.#tableHost;
        if (!host) return;
        const mode = input.additionalSelectionMode === SheetAdditionalSelectionMode.AppendCurrent
          ? DocSelectionUpdateMode.Add : DocSelectionUpdateMode.Replace;
        const active = input.activeFocus ?? input.activeAnchor;
        const carriesActiveCell = active && (active[0] !== input.focus[0] || active[1] !== input.focus[1]);
        host.select({ id: '', groupId: '', type: DocSelectionType.Table, tablePath: host.tablePath,
          mode: DocTableSelectionMode.Cells, anchor: { row: input.anchor[0], column: input.anchor[1] },
          head: { row: input.focus[0], column: input.focus[1] },
          ...(carriesActiveCell ? { activeCell: { row: active[0], column: active[1] } } : {}),
        }, mode);
      },
    };
  }

  public readView(): MountedSheet | undefined {
    return this.#view;
  }

  /** Commits the draft through the same Sheet command observed by the adapter. */
  public commitCellEdit(): boolean {
    const view = this.#view;
    if (!view || !this.#snapshot || !this.#tableHost || !view.editing.isEditing()) return true;
    view.commands.run(CommitCellEditCommand, undefined);
    return !view.editing.isEditing();
  }

  public cancelCellEdit(): void {
    if (this.#view?.editing.isEditing()) this.#view.commands.run(CancelCellEditCommand, undefined);
  }

  /** Collects data and sparse format owners from one completed command into one Doc transaction. */
  #translateCellChanges(events: readonly SheetChangesEvent[]): void {
    const view = this.#view;
    const snapshot = this.#snapshot;
    const host = this.#tableHost;
    if (!view || !snapshot || !host) return;
    const reader = view.queries.run(ReadSheetCellDataQuery, undefined);
    const changes = new Map<string, SheetCellProjectionInput>();
    const formats: Partial<Record<DocTableCellFormatAttribute, UpdateCellOTOperation<unknown>[]>> = {};
    for (const { modules, detail } of events.flatMap((event) => event.changes)) {
      const data = modules.includes(SheetDataPlugin.documentState.key);
      const attribute = data ? undefined : resolveDocSheetFormatAttribute(modules);
      if ((!data && !attribute) || detail?.family !== MatrixTransactionOT.id ||
        detail.version !== MatrixTransactionOT.version) continue;
      for (const batch of detail.batches) {
        for (const operation of MatrixTransactionOT.decode(batch)) {
          if (!isUpdateCellOperation(operation)) continue;
          if (attribute) {
            (formats[attribute] ??= []).push(operation);
          } else {
            const [row, column] = operation.p;
            changes.set(`${row}:${column}`, { row, column, value: reader.getItem(row, column) });
          }
        }
      }
    }
    const attributes = Object.values(DocTableCellFormatAttribute).filter((attribute) => formats[attribute]?.length);
    if (!changes.size && !attributes.length) return;
    const cells: ReplaceDocTableCellContentsInput['cells'][number][] = [];
    let accepted = false;
    try {
      for (const change of changes.values()) {
        const address = this.#sourceAddresses.get(change.row)?.get(change.column);
        const value = change.value;
        if (!address || (value && (value.type !== CellType.RichText || !Array.isArray(value.value)))) return;
        cells.push({ ...address, content: value ? value.value as readonly DocTableViewNode[] : [] });
      }
      const input = attributes.length ? { cells, formats } : { cells };
      accepted = host.runCommand(snapshot.revision, ReplaceDocTableCellContentsCommand, input)?.applied === true;
    } finally {
      // A rejected Doc write restores every affected cell together from the latest source.
      if (!accepted) {
        if (changes.size) this.#restoreCells([...changes.values()]);
        if (attributes.length) view.commands.run(applyDocSheetFormatProjections, attributes.map((attribute): FormatProjection => ({
          attribute,
          operations: MatrixOT.invert(formats[attribute]!).filter(isUpdateCellOperation),
        })));
      }
    }
  }

  #restoreCells(changes: readonly SheetCellProjectionInput[]): void {
    this.#updateSheetCells(changes.map(({ row, column }) => {
      const address = this.#sourceAddresses.get(row)?.get(column);
      return { row, column, content: address && this.#snapshot?.table.content?.[address.row]?.content?.[address.column]?.content };
    }));
  }

  /** Sheet resize commands project only the changed axis back to the source TableNode. */
  #translateResize(attribute: DocTableAttribute.RowHeights | DocTableAttribute.ColumnWidths): void {
    const view = this.#view;
    const snapshot = this.#snapshot;
    const host = this.#tableHost;
    if (!view || !snapshot || !host) return;
    const sizes = view.queries.run(ReadSheetAxisDimensionsQuery, attribute === DocTableAttribute.RowHeights ? SheetResizeAxis.Row : SheetResizeAxis.Column);
    const previous = (snapshot.table.attrs as TableAttrs | undefined)?.[attribute];
    const fallback = attribute === DocTableAttribute.RowHeights ? defaultSheetConfig.defaultRowSize : defaultSheetConfig.defaultColumnSize;
    const original = createTableAxisDimensions(previous, sizes.shape[1], fallback);
    if (original.getDefaultValue() === sizes.defaultValue &&
      JSON.stringify(original.toCSRData()) === JSON.stringify({ data: sizes.data, indices: sizes.indices, indptr: sizes.indptr })) return;
    let accepted = false;
    try {
      accepted = host.runCommand(snapshot.revision, ResizeDocTableCommand, { attribute, sizes })?.applied === true;
    } finally {
      if (!accepted) this.#updateSheetAxis(attribute, (this.#snapshot?.table.attrs as TableAttrs | undefined)?.[attribute]);
    }
  }

  #updateSheetAxis(
    attribute: DocTableAttribute.RowHeights | DocTableAttribute.ColumnWidths,
    source: TableAxisCSR | undefined,
  ): boolean {
    const view = this.#view;
    if (!view) return false;
    const row = attribute === DocTableAttribute.RowHeights;
    const current = view.queries.run(ReadSheetAxisDimensionsQuery, row ? SheetResizeAxis.Row : SheetResizeAxis.Column);
    const fallback = row ? defaultSheetConfig.defaultRowSize : defaultSheetConfig.defaultColumnSize;
    if ((source && source.shape[1] !== current.shape[1]) || (source?.defaultValue ?? fallback) !== current.defaultValue) {
      return false;
    }
    const target = createTableAxisDimensions(source, current.shape[1], fallback);
    const before = createTableAxisDimensions(current, current.shape[1], fallback);
    // Only explicit CSR entries can differ when both axes share a default.
    const indices = new Set([...current.indptr, ...(source?.indptr ?? [])]);
    const sizes = [...indices].flatMap((index) => {
      const size = target.getItem(0, index)!;
      return size === before.getItem(0, index) ? [] : [{ index, size }];
    });
    if (sizes.length === 0) return true;
    this.#applyingDocChange = true;
    try {
      return view.commands.run(row ? ResizeSheetRowsCommand : ResizeSheetColumnsCommand, { sizes }).success === true;
    } finally {
      this.#applyingDocChange = false;
    }
  }

  /**
   * Translates committed Doc cell and dimension operations to the live Sheet.
   * Undo/redo uses the same commands and preserves the session.
   * Structural table replacements start a new view session.
   */
  public translateDocCommands(
    previous: DocTableViewNode,
    table: DocTableViewNode,
    operations: readonly RichDocOTOperation[],
  ): boolean {
    if (!this.#view || table.type !== DocTableNodeType.Table) return false;
    const updates = new Map<Point, readonly DocTableViewNode[] | undefined>();
    const axes = new Set<DocTableAttribute.RowHeights | DocTableAttribute.ColumnWidths>();
    const formats = new Set<DocTableCellFormatAttribute>();
    for (const ot of operations) {
      const [, row, column, child] = ot.p;
      if (ot.p.length === 2 && RichDocOTActionName.UpdateAttrs in ot &&
        (row === DocTableAttribute.RowHeights || row === DocTableAttribute.ColumnWidths)) {
        axes.add(row);
        continue;
      }
      if (ot.p.length === 2 && RichDocOTActionName.UpdateAttrs in ot &&
        Object.values(DocTableCellFormatAttribute).includes(row as DocTableCellFormatAttribute)) {
        formats.add(row as DocTableCellFormatAttribute);
        continue;
      }
      if (typeof row !== 'number' || typeof column !== 'number') return false;
      const cell = table.content?.[row]?.content?.[column];
      const oldCell = previous.content?.[row]?.content?.[column];
      const point = this.#sheetAddresses.get(row)?.get(column);
      if (!point || cell?.type !== DocTableNodeType.Cell || oldCell?.type !== DocTableNodeType.Cell) return false;
      if (ot.p.length === 3) {
        // The Doc cell command replaces the cell payload while retaining its span and identity.
        if (!(RichDocOTActionName.NodeInsert in ot && RichDocOTActionName.NodeDelete in ot) ||
          JSON.stringify(readTableCellSpan(cell.attrs)) !== JSON.stringify(readTableCellSpan(oldCell.attrs))) return false;
      } else if (typeof child !== 'number') return false;
      updates.set(point, cell.content);
    }
    for (const axis of axes) {
      if (!this.#updateSheetAxis(axis, (table.attrs as TableAttrs | undefined)?.[axis])) return false;
    }
    if (formats.size) {
      const before = previous.attrs as TableAttrs | undefined;
      const after = table.attrs as TableAttrs | undefined;
      this.#view.commands.run(applyDocSheetFormatProjections, [...formats].map((attribute) => ({
        attribute,
        operations: diffDocTableCellFormat(before?.[attribute], after?.[attribute], [...this.#shape]),
      })));
    }
    this.#updateSheetCells([...updates].map(([[row, column], content]) => ({ row, column, content })));
    return true;
  }

  #updateSheetCells(updates: readonly { row: number; column: number; content: readonly DocTableViewNode[] | undefined }[]): void {
    const view = this.#view;
    if (!view || !updates.length) return;
    const active = view.editing.readAnchor();
    if (active && updates.some(({ row, column }) => active[0] === row && active[1] === column)) {
      view.commands.run(CancelCellEditCommand, undefined);
    }
    view.commands.run(ApplySheetCellProjectionsCommand, updates.map(({ row, column, content }) => ({
      row, column,
      value: content?.length ? { type: CellType.RichText, value: cloneCellMatrixElement(content) } : null,
    })));
  }

  public dispose(): void {
    this.#stopCommands?.();
    this.#stopChanges?.();
    this.#stopCommands = undefined;
    this.#stopChanges = undefined;
    this.#pendingCommands.length = 0;
    this.#view?.dispose();
    this.#view = undefined;
    this.#editor = undefined;
    this.#snapshot = undefined;
    this.#tableHost = undefined;
  }
}
