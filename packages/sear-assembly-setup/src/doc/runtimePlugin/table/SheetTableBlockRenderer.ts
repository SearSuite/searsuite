import { type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { DocTableNodeType, type RichDocNode } from '@searsuite/sear-domain-doc';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type EmbeddedSheetHost } from '../../../sheet/embedded/mountEmbeddedSheetView';
import { DocSheetTableBlockNode } from './DocSheetTableBlockNode';
import { DocSheetTableCommandAdapter } from './DocSheetTableCommandAdapter';
import { DocTableBlockRenderer } from './DocTableBlockRenderer';
import { type DocTableViewHost, type DocTableViewNode, type DocTableViewSnapshot } from './DocTableViewProtocol';

/** Owns visible Sheet table sessions independently of disposable Doc render nodes. */
export class SheetTableBlockRenderer extends DocTableBlockRenderer {
  readonly #projections = new WeakMap<DocTableViewNode, DocSheetTableCommandAdapter>();
  readonly #mounted = new Map<DocTableViewNode, DocSheetTableCommandAdapter>();
  readonly #initialOffsets = new WeakMap<DocTableViewNode, number>();

  public constructor(private readonly host: EmbeddedSheetHost) {
    super();
  }

  public measure(table: DocTableViewNode, availableWidth: number) {
    return this.#getAdapter(table).getSize(availableWidth);
  }

  public readGridGeometry(table: DocTableViewNode) {
    return this.#mounted.get(table)?.readGridGeometry();
  }

  public createBlock(
    snapshot: DocTableViewSnapshot,
    block: DocBlockLayout,
    rect: PositionRectProps,
    tableHost: DocTableViewHost,
  ): DocSheetTableBlockNode {
    const adapter = this.#getAdapter(snapshot.table);
    const offset = snapshot.previewSource
      ? this.#mounted.get(snapshot.previewSource)?.readGridGeometry()?.offsetX
      : this.#initialOffsets.get(snapshot.table);
    adapter.bind(snapshot, tableHost, rect.width, offset);
    this.#initialOffsets.delete(snapshot.table);
    this.#mounted.set(snapshot.table, adapter);
    return new DocSheetTableBlockNode(block, rect, adapter);
  }

  public updateDocument(previous: readonly RichDocNode[], document: readonly RichDocNode[], operations: readonly RichDocOTOperation[]): void {
    if (!operations.length || !this.#mounted.size) return;
    // Root structure changes have their own node lifecycle. Cell and dimension commands retain the root rank.
    if (operations.some((operation) => operation.p.length <= 1)) {
      const retained = new Set(document);
      for (const [table, adapter] of this.#mounted) {
        if (retained.has(table as RichDocNode)) continue;
        adapter.dispose();
        this.#mounted.delete(table);
        this.#projections.delete(table);
      }
      return;
    }
    const affected = new Map<number, RichDocOTOperation[]>();
    for (const operation of operations) {
      const index = operation.p[0];
      if (typeof index !== 'number' || !this.#mounted.has(previous[index])) continue;
      const group = affected.get(index) ?? [];
      group.push(operation);
      affected.set(index, group);
    }
    for (const [index, group] of affected) {
      const before = previous[index];
      const next = document[index];
      const adapter = this.#mounted.get(before);
      if (!adapter || before === next) continue;
      if (!next || !adapter.translateDocCommands(before, next, group)) {
        // Structural edits remount the Sheet projection, keeping the user's horizontal viewport.
        const offset = adapter.readGridGeometry()?.offsetX;
        if (next?.type === DocTableNodeType.Table && offset) this.#initialOffsets.set(next, offset);
        adapter.dispose();
        this.#mounted.delete(before);
        this.#projections.delete(before);
        continue;
      }
      this.#mounted.delete(before);
      this.#projections.delete(before);
      this.#mounted.set(next, adapter);
      this.#projections.set(next, adapter);
    }
  }

  public retainVisibleTables(tables: readonly DocTableViewNode[]): void {
    const visible = new Set(tables);
    for (const [table, adapter] of this.#mounted) {
      if (visible.has(table) || adapter.readView()?.editing.isEditing()) continue;
      adapter.dispose();
      this.#mounted.delete(table);
      this.#projections.delete(table);
    }
  }

  public dispose(): void {
    for (const adapter of this.#mounted.values()) adapter.dispose();
    this.#mounted.clear();
  }

  #getAdapter(table: DocTableViewNode): DocSheetTableCommandAdapter {
    const cached = this.#projections.get(table);
    if (cached) return cached;
    const adapter = new DocSheetTableCommandAdapter(table, this.host);
    this.#projections.set(table, adapter);
    return adapter;
  }
}
