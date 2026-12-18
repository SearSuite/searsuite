import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { type Container, Scope, Inject, Injectable } from '@searsuite/sear-foundation-di';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { FixBoxNode, createDragGuideNode, type Node } from '@searsuite/sear-render-node';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { readSheetColumnSizes, readSheetRowSizes } from '@searsuite/sear-domain-sheet';
import { type CellProperties } from '@searsuite/sear-render-registry';
import { readSheetFreeze } from '@searsuite/sear-plugin-freeze';

import { getSheetOverlayClipRect } from '../getSheetOverlayClipRect';
import { getSheetRangePositionRect } from '../getSheetRangePositionRect';
import { SheetHighlightRegistry, SheetHighlightEdge } from './SheetHighlightRegistry';
import { type SheetConfig } from '@searsuite/sear-assembly-config';

const key = new PluginKey('SheetHighlight');

/** Renders registered range-highlighter output as a single managed scene layer. */
@Injectable()
export class SheetHighlightView extends ViewExtensionBase<SheetPresentationContext, CellProperties> {
  readonly #registry: SheetHighlightRegistry;

  /** DI token for resolving SheetHighlightView. */
  public static readonly symbol = Symbol.for('SheetHighlightView');
  /** Stable plugin key for SheetHighlightView. */
  public static readonly pluginKey = key;

  readonly #unsubscribe: () => void;
  #searCore: SheetPresentationContext | null = null;

  /** Supplies the shared registry when the host has no range-highlight readers yet. */
  public static registerServices({ container }: { readonly container: Container }): void {
    if (!container.hasBinding(SheetHighlightRegistry.symbol))
      container.register(SheetHighlightRegistry.symbol, SheetHighlightRegistry, Scope.Singleton);
  }

  /** Creates a SheetHighlightView instance. */
  constructor(
    @Inject(SheetHighlightRegistry.symbol)
    registry: SheetHighlightRegistry,
  ) {
    super(key);
    this.#registry = registry;
    this.#unsubscribe = this.#registry.subscribe(this.#handleHighlightRegistryChanged.bind(this));
  }

  public destroyView(): void {
    this.#unsubscribe();
    this.#searCore = null;
  }

  #handleHighlightRegistryChanged(): void {
    if (this.#searCore) this.#searCore.requestRender(this);
  }

  /** Renders SheetHighlightView scene output. */
  public render(searCore: SheetPresentationContext): Node<CellProperties>[] {
    this.#searCore = searCore;
    const dataEngine = searCore.getDataEngine();
    const rowSizes = readSheetRowSizes(dataEngine);
    const columnSizes = readSheetColumnSizes(dataEngine);
    if (!rowSizes || !columnSizes) return [];

    const config = searCore.configEngine.getDefaultConfig() as Partial<SheetConfig>;
    const offsetX = config.sheetOffsetX ?? 50;
    const offsetY = config.sheetOffsetY ?? 24;
    return this.#registry.getHighlights({ searCore }).flatMap((highlight) => {
      const positionRect = getSheetRangePositionRect(highlight.start, highlight.end, {
        rowSizes,
        columnSizes,
        offsetX,
        offsetY,
      });
      if (!positionRect) return [];
      const edge = highlight.edge;
      const horizontal = edge === SheetHighlightEdge.Top || edge === SheetHighlightEdge.Bottom;
      if (edge) {
        const scroll = searCore.renderEngine.scrollManager;
        const { x, y } = scroll.getState();
        const [width, height] = scroll.getShape();
        const coordinate = horizontal
          ? positionRect.y + (edge === SheetHighlightEdge.Bottom ? positionRect.height : 0)
          : positionRect.x + (edge === SheetHighlightEdge.Right ? positionRect.width : 0);
        return [
          createDragGuideNode<CellProperties>(
            horizontal
              ? { x1: x, y1: coordinate, x2: x + width, y2: coordinate }
              : { x1: coordinate, y1: y, x2: coordinate, y2: y + height },
            {
              type: highlight.type ?? 'sheet-range-guide',
              depth: highlight.depth ?? 0,
              ...(highlight.stroke !== undefined ? { stroke: highlight.stroke } : {}),
              ...(highlight.strokeWidth !== undefined ? { strokeWidth: highlight.strokeWidth } : {}),
            },
          ),
        ];
      }
      // Overlay coordinates are world-relative. Keep frozen endpoints anchored to the viewport.
      const scroll = searCore.renderEngine.scrollManager;
      const freeze = highlight.overlay ? readSheetFreeze(dataEngine) : undefined;
      const shiftX = freeze?.columns ? scroll.getState().x : 0;
      const shiftY = freeze?.rows ? scroll.getState().y : 0;
      const left = freeze && highlight.start[1] < freeze.columns ? shiftX : 0;
      const top = freeze && highlight.start[0] < freeze.rows ? shiftY : 0;
      const right = freeze && highlight.end[1] < freeze.columns ? shiftX : 0;
      const bottom = freeze && highlight.end[0] < freeze.rows ? shiftY : 0;
      const inset = highlight.inset ?? 0;
      const insetPositionRect = new PositionRect(
        positionRect.x + left + inset,
        positionRect.y + top + inset,
        Math.max(0, positionRect.width + right - left - inset * 2),
        Math.max(0, positionRect.height + bottom - top - inset * 2),
      );
      return [
        new FixBoxNode<CellProperties>(insetPositionRect, {
          type: highlight.type ?? 'sheet-range-highlight',
          depth: highlight.depth ?? 0,
          strokeWidth: highlight.strokeWidth ?? 1,
          strokeInside: highlight.strokeInside,
          stroke: highlight.stroke,
          fill: highlight.fill,
          skipHit: highlight.skipHit ?? true,
          ...(highlight.overlay
            ? {
                isEdit: true,
                overlayClipRect: getSheetOverlayClipRect(scroll, offsetX, offsetY),
              }
            : {}),
        }),
      ];
    });
  }
}
