import { type SearCoreSheet, type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { CoordinateEngine } from '@searsuite/sear-render-coord';
import { CursorPlugin, type PointerInput, type PointerPosition, CursorToken, PointerPlugin, registerPointerTarget } from '@searsuite/sear-render-cursor';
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

/** Resolve a discrete host action against the current hit layer, including pinned cells. */
export function createSheetPointerPosition(
  core: SearCoreSheet, offsetX: number, offsetY: number,
): SheetPointerPosition {
  const coordinates = core.getViewExtensions().get(CoordinateEngine.viewKey) as CoordinateEngine;
  const target = core.eventEngine.getNodeAtViewPoint(offsetX, offsetY)?.properties ?? null;
  return projectSheetPointer(core, coordinates, offsetX, offsetY, target);
}

function projectSheetPointer(
  core: SheetPresentationContext, coordinates: CoordinateEngine, x: number, y: number,
  target: SheetPointerPosition['target'],
): SheetPointerPosition {
  return { ...coordinates.screenToView(x, y), world: coordinates.screenToWorld(x, y), core, target };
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

  public onMouseMove(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>) {
    this.onPointerRefresh(core, event);
    return this.#route('move', core, event, this.#pointer.position);
  }

  public onPointerRefresh(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>): void {
    const { offsetX, offsetY } = event.origin;
    this.#pointer.update(projectSheetPointer(core, this.#coordinates, offsetX, offsetY, event.target?.properties ?? null));
  }

  public onMouseLeave(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>) {
    this.#pointer.leave();
    return this.#route('leave', core, event);
  }

  public onMouseDown(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>) {
    return this.#route('down', core, event);
  }

  public onMouseUp(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>) {
    return this.#route('up', core, event);
  }

  public onClick(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>) {
    return this.#route('click', core, event);
  }

  public onDblClick(core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>) {
    return this.#route('dblclick', core, event);
  }

  #route(
    kind: PointerInput['kind'], core: SheetPresentationContext, event: EventWithOffsetAndTarget<CellProperties>,
    position?: SheetPointerPosition,
  ): false | void {
    if (!this.#pointer.handles(kind)) return;
    const { offsetX, offsetY, button, shiftKey, altKey, ctrlKey, metaKey } = event.origin;
    if (this.#pointer.dispatchInput({
      kind, button, shiftKey, altKey, ctrlKey, metaKey, clickCount: event.clickCount,
      position: position ?? projectSheetPointer(core, this.#coordinates, offsetX, offsetY, event.target?.properties ?? null),
    })) return false;
  }

  public destroyView(): void {
    this.#unregister();
  }
}
