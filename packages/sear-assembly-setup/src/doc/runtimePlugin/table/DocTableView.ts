import { PluginKey } from '@searsuite/sear-assembly-plugin';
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
      layouts.register({ nodeType: 'table', layout: layoutDocTable }),
      layouts.register({ nodeType: 'tableRow', layout: layoutDocTableRow }),
      layouts.register({ nodeType: 'tableHeader', layout: layoutDocTableRow }),
      layouts.register({ nodeType: 'tableCell', layout: layoutDocTableCell }),
    ];
  }

  /** Releases the table presentation contribution during editor teardown. */
  public destroyView(): void {
    this.#dispose.forEach((dispose) => dispose());
    this.#dispose = [];
  }
}
