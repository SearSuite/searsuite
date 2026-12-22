import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { MoveColumnsCommand, MoveRowsCommand, type SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { Injectable, Inject, Scope, type Container } from '@searsuite/sear-foundation-di';
import { createEmptyRect } from '@searsuite/sear-foundation-rect';
import { SheetSelectionPlugin } from '@searsuite/sear-plugin-selection';
import { ViewExtensionBase, type EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { SheetHighlightView } from '../highlight/SheetHighlightView';
import { SheetRangeDrag, SheetRangeDragScope } from './SheetRangeDrag';

/** Assembles the existing Sheet drag controller for hosts that own the selection and axis writes. */
@Injectable()
export class SheetAxisReorderView extends ViewExtensionBase<SheetPresentationContext, CellProperties> {
  public static readonly symbol = Symbol.for('SheetAxisReorderView');
  readonly #ownerToken = {};
  #enabled = false;

  public static registerServices(context: { readonly container: Container }): void {
    SheetHighlightView.registerServices(context);
    if (!context.container.hasBinding(SheetRangeDrag.symbol))
      context.container.register(SheetRangeDrag.symbol, SheetRangeDrag, Scope.Singleton);
  }

  public constructor(
    @Inject(SheetRangeDrag.symbol) private readonly drag: SheetRangeDrag,
    @Inject(SheetSelectionPlugin.symbol) private readonly selection: SheetSelectionPlugin,
  ) {
    super(new PluginKey('SheetAxisReorder'));
  }

  public registerCommands(commands: SheetCommandBus): void {
    this.#enabled = commands.has(MoveRowsCommand) && commands.has(MoveColumnsCommand);
    if (this.#enabled) this.drag.registerCommands(commands);
  }

  public initializeView(core: SheetPresentationContext): void {
    if (this.#enabled)
      this.drag.bind(core, () => {
        const [active, range] = this.selection.readSelectionState();
        // A projected structural selection has navigation but no active cell. A cell range
        // covering the same rectangle (such as a cell in a one-row table) remains a cell range.
        return active.getPoint(0)[0] < 0 && this.selection.getNavigation().origin ? range : createEmptyRect();
      }, this.#ownerToken, SheetRangeDragScope.Axes);
  }

  public onMouseDown(_core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>): boolean | void {
    const { button, shiftKey, metaKey, ctrlKey } = event.origin;
    if (this.#enabled && button === 0 && !shiftKey && !metaKey && !ctrlKey && this.drag.onMouseDown(event)) return false;
  }

  public cancelInteraction(): boolean {
    return this.#enabled && this.drag.cancelInteraction();
  }

  public destroyView(): void {
    if (this.#enabled) this.drag.destroy(this.#ownerToken);
  }
}
