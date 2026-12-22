import { type RichDocOTOperation } from '@searsuite/sear-domain-ot';
import { type RichDocNode } from '@searsuite/sear-domain-doc';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { type DocTableViewNode, type DocTableViewSnapshot, type DocTableViewHost, type DocTableGridGeometry } from './DocTableViewProtocol';

/** DI contract for a renderer that owns the whole table block and its intrinsic size. */
export abstract class DocTableBlockRenderer {
  public static readonly symbol = Symbol.for('DocTableBlockRenderer');

  public abstract measure(table: DocTableViewNode, availableWidth: number): { readonly width: number; readonly height: number };

  /** Reads measured geometry for a mounted table without reflowing it. */
  public abstract readGridGeometry(table: DocTableViewNode): DocTableGridGeometry | undefined;

  /** Synchronizes committed source operations before layout. */
  public abstract updateDocument(previous: readonly RichDocNode[], document: readonly RichDocNode[], operations: readonly RichDocOTOperation[]): void;

  /** Retains the view sessions of visible tables across render passes. */
  public abstract retainVisibleTables(tables: readonly DocTableViewNode[]): void;

  /** Disposes presentation-owned table sessions. */
  public abstract dispose(): void;

  /** Mounts the snapshot with the table-scoped Doc mutation endpoint. */
  public abstract createBlock(
    snapshot: DocTableViewSnapshot,
    block: DocBlockLayout,
    rect: PositionRectProps,
    host: DocTableViewHost,
  ): Node<NodeProperties>;
}
