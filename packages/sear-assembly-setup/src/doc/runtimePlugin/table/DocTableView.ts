import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocTableNodeType } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { DocView, type DocViewSetupContext } from '../../DocViewContracts';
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
    this.#dispose = [
      layouts.register({ nodeType: DocTableNodeType.Table, layout: layoutDocTable }),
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
