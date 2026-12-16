import { convertDocTableToSheet } from '@searsuite/sear-assembly-doc';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import {
  createDocEmbeddedSearCoreEditor,
  type DocEmbeddedSearCoreEditor,
} from '../../../sheet/embedded/createDocEmbeddedSearCoreEditor';
import { type EmbeddedSheetHost } from '../../../sheet/embedded/mountEmbeddedSheetView';
import { DocSheetTableBlockNode } from './DocSheetTableBlockNode';
import { DocTableBlockRenderer } from './DocTableBlockRenderer';
import { type DocTableViewNode } from './DocTableViewProtocol';

/** Projects committed Doc tables once per source node for Sheet measurement and painting. */
export class SheetTableBlockRenderer extends DocTableBlockRenderer {
  readonly #editors = new WeakMap<DocTableViewNode, DocEmbeddedSearCoreEditor>();

  public constructor(private readonly host: EmbeddedSheetHost) {
    super();
  }

  public measure(table: DocTableViewNode) {
    return this.#getEditor(table).getSize();
  }

  public createBlock(table: DocTableViewNode, block: DocBlockLayout, rect: PositionRectProps): DocSheetTableBlockNode {
    const editor = this.#getEditor(table);
    return new DocSheetTableBlockNode(block, rect, () => editor.mount(this.host));
  }

  #getEditor(table: DocTableViewNode): DocEmbeddedSearCoreEditor {
    const cached = this.#editors.get(table);
    if (cached) return cached;
    const editor = createDocEmbeddedSearCoreEditor(convertDocTableToSheet(table));
    this.#editors.set(table, editor);
    return editor;
  }
}
