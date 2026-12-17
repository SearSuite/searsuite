import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocTableNodeType } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { DocView, type DocViewSetupContext } from '../../DocViewContracts';
import { DocTableBlockRenderer } from './DocTableBlockRenderer';
import { layoutDocTable, layoutDocTableCell, layoutDocTableRow } from './layoutDocTable';

/** Contributes native table layout while leaving schema and editing ownership in TablePlugin. */
@Injectable()
export class DocTableView extends DocView {
  public static readonly symbol = Symbol.for('DocTableView');
  #dispose: Array<() => void> = [];

  public constructor() {
    super(new PluginKey('DocTableView'));
  }

  /** Registers table measurement only in this visual document editor. */
  public configure({ container }: DocViewSetupContext): void {
    const layouts = container.resolve<DocBlockLayoutRegistry>(DocBlockLayoutRegistry.symbol);
    const renderer = container.hasBinding(DocTableBlockRenderer.symbol)
      ? container.resolve<DocTableBlockRenderer>(DocTableBlockRenderer.symbol)
      : undefined;
    this.#dispose = [
      layouts.register({
        nodeType: DocTableNodeType.Table,
        layout: (input) =>
          renderer && input.path.length === 1 ? { lines: [], ...renderer.measure(input.node) } : layoutDocTable(input),
        ...(renderer ? { createBlock: renderer.createBlock.bind(renderer) } : {}),
      }),
      layouts.register({ nodeType: DocTableNodeType.Row, layout: layoutDocTableRow }),
      layouts.register({ nodeType: DocTableNodeType.HeaderRow, layout: layoutDocTableRow }),
      layouts.register({ nodeType: DocTableNodeType.Cell, layout: layoutDocTableCell }),
    ];
  }

  /** Releases the table presentation contribution during editor teardown. */
  public destroyView(): void {
    this.#dispose.forEach((dispose) => dispose());
    this.#dispose = [];
  }
}
