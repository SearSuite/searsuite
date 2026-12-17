import { convertDocTableToSheet } from '@searsuite/sear-assembly-doc';
import { UpdateEmbeddedSheetCellCommand, type EmbeddedSheetCellChange } from '@searsuite/sear-assembly-sheet-kernel';
import { CellType } from '@searsuite/sear-domain-cell-types';
import { DocTableNodeType, readTableCellSpan } from '@searsuite/sear-domain-doc';
import { RichDocOTActionName, type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { SearError } from '@searsuite/sear-foundation-error';
import { type Point } from '@searsuite/sear-foundation-rect';
import { cloneCellMatrixElement } from '@searsuite/sear-domain-sheet';
import { CancelCellEditCommand, CommitCellEditCommand } from '@searsuite/sear-plugin-cell-editor';
import { createDocEmbeddedSearCoreEditor, type DocEmbeddedSearCoreEditor } from '../../../sheet/embedded/createDocEmbeddedSearCoreEditor';
import { type EmbeddedSheetHost } from '../../../sheet/embedded/mountEmbeddedSheetView';
import { type DocTableViewHost, type DocTableViewNode, type DocTableViewSnapshot } from './DocTableViewProtocol';

type MountedSheet = ReturnType<DocEmbeddedSearCoreEditor['mount']>;

/** Translates supported cell commands between the Doc table protocol and Sheet's business runtime. */
export class DocSheetTableCommandAdapter {
  #editor: DocEmbeddedSearCoreEditor | undefined;
  readonly #size: ReturnType<DocEmbeddedSearCoreEditor['getSize']>;
  readonly #sourceAddresses: ReturnType<typeof convertDocTableToSheet>['cellAddresses'];
  readonly #sheetAddresses = new Map<number, Map<number, Point>>();
  #view: MountedSheet | undefined;
  #snapshot: DocTableViewSnapshot | undefined;
  #tableHost: DocTableViewHost | undefined;

  public constructor(table: DocTableViewNode, private readonly sheetHost: EmbeddedSheetHost) {
    const data = convertDocTableToSheet(table);
    this.#editor = createDocEmbeddedSearCoreEditor(data);
    this.#size = this.#editor.getSize();
    this.#sourceAddresses = data.cellAddresses;
    for (const [row, columns] of data.cellAddresses) {
      const addresses = new Map<number, Point>();
      for (const [column, source] of columns) addresses.set(source.column, [row, column]);
      this.#sheetAddresses.set(row, addresses);
    }
  }

  public getSize() {
    return this.#size;
  }

  public bind(snapshot: DocTableViewSnapshot, host: DocTableViewHost): void {
    this.#snapshot = snapshot;
    this.#tableHost = host;
  }

  public getView(): MountedSheet {
    if (this.#view) return this.#view;
    if (!this.#editor) throw new SearError('The embedded table session has been disposed.');
    this.#view = this.#editor.mount(this.sheetHost);
    // The mounted Sheet kernel now owns the cells; release the initial projection.
    this.#editor = undefined;
    return this.#view;
  }

  public readView(): MountedSheet | undefined {
    return this.#view;
  }

  /** CommitCellEditCommand -> DocTableViewHost.requestCellEdit -> ReplaceDocTableCellContentCommand. */
  public commitCellEdit(): boolean {
    const view = this.#view;
    const snapshot = this.#snapshot;
    const host = this.#tableHost;
    if (!view || !snapshot || !host || !view.editing.isEditing()) return true;
    const changes = view.captureCellChanges(() => view.runCommand(CommitCellEditCommand, undefined));
    if (changes.length === 0) return !view.editing.isEditing();
    if (changes.length === 1) this.#translateCommitCellEdit(changes[0], snapshot, host);
    else for (const change of changes) this.#restoreCell(change);
    return true;
  }

  public cancelCellEdit(): void {
    if (this.#view?.editing.isEditing()) this.#view.runCommand(CancelCellEditCommand, undefined);
  }

  #translateCommitCellEdit(change: EmbeddedSheetCellChange, snapshot: DocTableViewSnapshot, host: DocTableViewHost): void {
    const address = this.#sourceAddresses.get(change.row)?.get(change.column);
    const value = change.value;
    let accepted = false;
    try {
      if (address && (!value || (value.type === CellType.RichText && Array.isArray(value.value)))) {
        accepted = host.requestCellEdit({
          revision: snapshot.revision,
          ...address,
          content: value ? value.value as readonly DocTableViewNode[] : [],
        });
      }
    } finally {
      // A rejected Doc write restores just this cell from the latest source.
      if (!accepted) this.#restoreCell(change);
    }
  }

  #restoreCell(change: EmbeddedSheetCellChange): void {
    const address = this.#sourceAddresses.get(change.row)?.get(change.column);
    const content = address && this.#snapshot?.table.content?.[address.row]?.content?.[address.column]?.content;
    this.#updateSheetCell([change.row, change.column], content);
  }

  /**
   * ReplaceDocTableCellContentCommand -> UpdateEmbeddedSheetCellCommand.
   * Undo/redo and descendant content edits use the same committed OT addresses.
   * Structural table replacements start a new view session.
   */
  public translateDocCellCommands(
    previous: DocTableViewNode,
    table: DocTableViewNode,
    operations: readonly RichDocOTOperation[],
  ): boolean {
    if (!this.#view || table.type !== DocTableNodeType.Table) return false;
    const updates = new Map<Point, readonly DocTableViewNode[] | undefined>();
    for (const ot of operations) {
      const [, row, column, child] = ot.p;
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
    for (const [point, content] of updates) this.#updateSheetCell(point, content);
    return true;
  }

  #updateSheetCell(point: Point, content: readonly DocTableViewNode[] | undefined): void {
    const view = this.#view;
    if (!view) return;
    const [row, column] = point;
    const active = view.editing.readAnchor();
    if (active?.[0] === row && active[1] === column) {
      view.runCommand(CancelCellEditCommand, undefined);
    }
    view.runCommand(UpdateEmbeddedSheetCellCommand, {
      row,
      column,
      value: content?.length ? { type: CellType.RichText, value: cloneCellMatrixElement(content) } : null,
    });
  }

  public dispose(): void {
    this.#view?.dispose();
    this.#view = undefined;
    this.#editor = undefined;
    this.#snapshot = undefined;
    this.#tableHost = undefined;
  }
}
