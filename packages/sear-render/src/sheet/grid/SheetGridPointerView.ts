import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { CoordinateEngine } from '@searsuite/sear-render-coord';
import { CursorPlugin, type PointerPosition, CursorToken, PointerPlugin, registerPointerTarget } from '@searsuite/sear-render-cursor';
import { ViewExtensionBase, type EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';
import { CellRegion, type CellProperties } from '@searsuite/sear-render-registry';

/** Semantic keys shared by features that defer to each other's targets. */
export const SheetPointerTarget = {
  Resize: 'sheet.resize',
  Unhide: 'sheet.unhide',
  Fill: 'sheet.selection.fill-handle',
  Move: 'sheet.selection.move',
} as const;

/** Sheet-local hit and scroll geometry available to pointer contributions. */
export interface SheetPointerPosition extends PointerPosition {
  readonly core: SheetPresentationContext;
  readonly world: CoordinatePoint;
  readonly target: Partial<CellProperties> | null;
}

/** Translates Sheet pointer input and contributes the default grid and header cursors. */
@Injectable()
export class SheetGridPointerView extends ViewExtensionBase<SheetPresentationContext, CellProperties> {
  public static readonly symbol = Symbol.for('SheetGridPointerView');
  readonly #unregister: () => void;
  readonly #pointer: PointerPlugin<SheetPointerPosition>;
  readonly #coordinates: CoordinateEngine;

  public constructor(
    @Inject(CursorPlugin.symbol) cursor: CursorPlugin<SheetPointerPosition>,
    @Inject(CoordinateEngine.symbol) coordinates: CoordinateEngine,
    @Inject(PointerPlugin.symbol) pointer: PointerPlugin<SheetPointerPosition>,
  ) {
    super(new PluginKey('SheetGridPointer'));
    this.#coordinates = coordinates;
    this.#pointer = pointer;
    this.#unregister = registerPointerTarget(pointer, cursor, {
      key: 'sheet.grid',
      priority: 0,
      hit: ({ target }) => target?.region,
      token: (region) => {
        switch (region) {
          case CellRegion.Grid: return CursorToken.Cell;
          case CellRegion.RowHeader: return CursorToken.RowSelect;
          case CellRegion.ColumnHeader: return CursorToken.ColumnSelect;
          default: return undefined;
        }
      },
    });
  }

  public onMouseMove(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>): void {
    const { offsetX, offsetY } = event.origin;
    this.#pointer.update({
      ...this.#coordinates.screenToView(offsetX, offsetY),
      world: this.#coordinates.screenToWorld(offsetX, offsetY),
      core,
      target: event.target?.properties ?? null,
    });
  }

  public onPointerRefresh(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>): void {
    this.onMouseMove(core, event);
  }

  public onMouseLeave(): void {
    this.#pointer.leave();
  }

  public destroyView(): void {
    this.#unregister();
  }
}
