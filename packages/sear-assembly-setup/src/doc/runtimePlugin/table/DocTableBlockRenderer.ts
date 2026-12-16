import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { type DocTableViewNode } from './DocTableViewProtocol';

/** DI contract for a renderer that owns the whole table block and its intrinsic size. */
export abstract class DocTableBlockRenderer {
  public static readonly symbol = Symbol.for('DocTableBlockRenderer');

  public abstract measure(table: DocTableViewNode): { readonly width: number; readonly height: number };

  public abstract createBlock(table: DocTableViewNode, block: DocBlockLayout, rect: PositionRectProps): Node<NodeProperties>;
}
