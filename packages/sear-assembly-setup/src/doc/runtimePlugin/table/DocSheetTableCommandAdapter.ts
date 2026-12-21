import { defaultSheetConfig } from '@searsuite/sear-assembly-config';
import { CommandExecutionPhase } from '@searsuite/sear-foundation-common';
import { ResizeSheetRowsCommand, ResizeSheetColumnsCommand, ReadSheetAxisDimensionsQuery, SheetResizeAxis } from '@searsuite/sear-plugin-resize';
import { createTableAxisDimensions } from '../../../createTableAxisDimensions';
import { convertDocTableToSheet, ReplaceDocTableCellContentsCommand, ResizeDocTableCommand, type ReplaceDocTableCellContentsInput } from '@searsuite/sear-assembly-doc';
import { SheetChangesObservation, type SheetChangesEvent } from '@searsuite/sear-assembly-sheet-kernel';
import { ApplySheetCellProjectionsCommand, SheetDataPlugin, type SheetCellProjectionInput } from '@searsuite/sear-plugin-sheet-data';
import { CellType } from '@searsuite/sear-domain-cell-types';
import { DocTableAttribute, DocTableNodeType, readTableCellSpan, type TableAttrs, type TableAxisCSR } from '@searsuite/sear-domain-doc';
import { RichDocOTActionName, MatrixTransactionOT, isUpdateCellOperation, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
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
  readonly #sourceAddresses: ReturnType<typeof convertDocTableToSheet>['cellAddresses'];
  readonly #sheetAddresses = new Map<number, Map<number, Point>>();
  #view: MountedSheet | undefined;
  #stopCommands: (() => void) | undefined;
  #stopChanges: (() => void) | undefined;
  #applyingDocChange = false;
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
    this.#editor = createDocEmbeddedSearCoreEditor(data);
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

  public bind(snapshot: DocTableViewSnapshot, host: DocTableViewHost, viewportWidth: number): void {
    this.#snapshot = snapshot;
    this.#tableHost = host;
    this.#viewportWidth = viewportWidth;
    this.#view?.resizeViewport(viewportWidth);
  }

  public getView(): MountedSheet {
    if (this.#view) return this.#view;
    if (!this.#editor) throw new SearError('The embedded table session has been disposed.');
    this.#view = this.#editor.mount(this.sheetHost, this.#viewportWidth);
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

  /** Reads cell addresses from the common committed owner-operation observation. */
  #translateCellChanges(events: readonly SheetChangesEvent[]): void {
    const view = this.#view;
    const snapshot = this.#snapshot;
    const host = this.#tableHost;
    if (!view || !snapshot || !host) return;
    const reader = view.queries.run(ReadSheetCellDataQuery, undefined);
    const changes = new Map<string, SheetCellProjectionInput>();
    for (const change of events.flatMap((event) => event.changes.flatMap(({ modules, detail }) => {
      if (!modules.includes(SheetDataPlugin.documentState.key) || !detail ||
        detail.family !== MatrixTransactionOT.id || detail.version !== MatrixTransactionOT.version) return [];
      return detail.batches.flatMap((batch) => MatrixTransactionOT.decode(batch).filter(isUpdateCellOperation).map((operation) => {
        const [row, column] = operation.p;
        return { row, column, value: reader.getItem(row, column) };
      }));
    }))) changes.set(`${change.row}:${change.column}`, change);
    if (!changes.size) return;
    const cells: ReplaceDocTableCellContentsInput['cells'][number][] = [];
    let accepted = false;
    try {
      for (const change of changes.values()) {
        const address = this.#sourceAddresses.get(change.row)?.get(change.column);
        const value = change.value;
        if (!address || (value && (value.type !== CellType.RichText || !Array.isArray(value.value)))) return;
        cells.push({ ...address, content: value ? value.value as readonly DocTableViewNode[] : [] });
      }
      accepted = host.runCommand(snapshot.revision, ReplaceDocTableCellContentsCommand, { cells })?.applied === true;
    } finally {
      // A rejected Doc write restores every affected cell together from the latest source.
      if (!accepted) this.#restoreCells([...changes.values()]);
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
    for (const ot of operations) {
      const [, row, column, child] = ot.p;
      if (ot.p.length === 2 && RichDocOTActionName.UpdateAttrs in ot &&
        (row === DocTableAttribute.RowHeights || row === DocTableAttribute.ColumnWidths)) {
        axes.add(row);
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
