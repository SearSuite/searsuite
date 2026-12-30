import { type SheetCommitNotification } from '@searsuite/sear-domain-sheet';
import { type EventWithOffsetAndTarget, type ViewExtension, type ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';

import { type CellProperties } from '@searsuite/sear-render-registry';
import { type RenderInvalidation, type RenderInvalidationPlugin, type ScrollManagerState } from '@searsuite/sear-render-scroll';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { type HexColor } from '@searsuite/sear-foundation-utils';
import { type Tree } from '@searsuite/sear-render-node';
import { readSheetColumnSizes, readSheetRowSizes } from '@searsuite/sear-domain-sheet';
import { updateSheetContentBoundary } from './SheetContentBoundary';

import { overlayDamage, readOverlayBoxes } from './SheetOverlayDamage';
import { type SearCoreSheet } from './SearCoreSheet';

/** Scene and painting subscriber attached to a Sheet kernel by the visual assembly. */
export class SheetViewRuntime {
  readonly #core: SearCoreSheet;
  readonly #extensions: ViewExtensionRegistry<SearCoreSheet, CellProperties>;
  #stopScrollReRender: (() => void) | undefined;
  readonly #frames: RenderInvalidation;
  #scrollPending = false;
  #pointer: { offsetX: number; offsetY: number } | undefined;
  #contentPending = false;
  #sheetBoundarySize: { width: number; height: number; viewportWidth: number; viewportHeight: number } | null = null;
  #destroyed = false;
  readonly #pendingViews = new Set<ViewExtension<SearCoreSheet, CellProperties>>();

  /** Binds an independent presentation subscriber without taking business state ownership. */
  constructor(
    core: SearCoreSheet,
    extensions: ViewExtensionRegistry<SearCoreSheet, CellProperties>,
    invalidation: RenderInvalidationPlugin,
  ) {
    this.#core = core;
    this.#extensions = extensions;
    this.#frames = invalidation.register({ key: 'sheet.view', priority: 0, render: () => this.#paintFrame() });
  }

  /** Retain only local coordinates, never a host event or a detached scene node. */
  dispatchInput(name: string, event: EventWithOffsetAndTarget<CellProperties>): boolean {
    if (name === 'mouseMove') {
      const { offsetX, offsetY } = event.origin;
      this.#pointer = { offsetX, offsetY };
    } else if (name === 'mouseLeave') {
      this.#pointer = undefined;
    }
    return this.#extensions.dispatchInput(name, this.#core, event);
  }

  /** Refresh hover geometry after the hit layer catches up, without replaying a mouse gesture. */
  readonly #refreshPointer = (): void => {
    if (!this.#pointer || this.#destroyed) return;
    const { offsetX, offsetY } = this.#pointer;
    this.#extensions.dispatchInput('pointerRefresh', this.#core, {
      origin: { offsetX, offsetY, preventDefault() {}, stopPropagation() {} },
      target: this.#core.eventEngine.getNodeAtViewPoint(offsetX, offsetY, false),
    });
  };

  /** Builds the initial scene for one visual contribution. */
  initializeExtension(plugin: ViewExtension<SearCoreSheet, CellProperties>): void {
    if (!plugin.render) return;
    this.#core.getStage().addPluginNode(plugin.key.key, plugin.render(this.#core) || []);
  }

  /** Repaints local visual state without creating a business transaction or commit. */
  public requestRender(views: readonly Pick<ViewExtension<SearCoreSheet, CellProperties>, 'key'>[]): void {
    if (this.#destroyed) return;
    const wasPending = this.#frames.pending;
    let changed = false;
    for (const view of views) {
      const extension = this.#extensions.get(view.key);
      if (!extension) continue;
      this.#pendingViews.add(extension);
      changed = true;
    }
    if (!changed) return;
    // A request can join an already scheduled retained-overlay frame.
    if (!wasPending) this.#contentPending = true;
    this.#frames.request();
  }

  /** Starts visual frame and viewport subscriptions. */
  start(): void {
    if (!this.#frames.flush()) {
      this.#core.renderEngine.render(this.#core.getStage());
      this.#core.eventEngine.render(this.#core.getStage());
    }
    this.refreshBoundaries();
    this.#stopScrollReRender = this.#core.renderEngine.scrollManager.subscribeScroll(
      this.#handleScrollReRender.bind(this),
      true,
    );
  }

  /** Queries committed state after receiving a neutral, immutable publication. */
  onCommit(commit: SheetCommitNotification): void {
    if (this.#destroyed || (!commit.changedOwners.length && !commit.projections.length && !commit.interactionChanged))
      return;
    this.refreshBoundaries();
    this.#extensions.forEach((extension) => extension.onCommit?.(this.#core));
    const views = this.#extensions.getAll();
    const retain = (view: ViewExtension<SearCoreSheet, CellProperties>) =>
      commit.interactionOnly && !commit.projections.length && view.retainOnInteractionChange;
    if (
      views.some(retain) &&
      !views.some((view) => view.invalidatesRetainedViews) &&
      !this.#scrollPending &&
      (this.#contentPending || this.#core.renderEngine.canRestoreOverlay?.())
    ) {
      this.#extensions.forEach((view) => {
        if (!retain(view)) this.#pendingViews.add(view);
      });
      this.#frames.request();
      return;
    }
    // Keep the committed scene current for subsequent commands. The raster pass consumes
    // the final scene together with any local view requests when the host frame arrives.
    this.#pendingViews.clear();
    this.#extensions.forEach((extension) => this.initializeExtension(extension));
    this.#contentPending = true;
    this.#frames.request();
  }

  #paintOverlay(pendingViews: ReadonlySet<ViewExtension<SearCoreSheet, CellProperties>>): void {
    const engine = this.#core.renderEngine;
    const stage = this.#core.getStage();
    const damage: PositionRect<HexColor>[] = [];
    const scroll = engine.scrollManager.getState();
    const viewport = engine.scrollManager.getShape();
    this.#extensions.forEach((view) => {
      if (!pendingViews.has(view) || !view.render) return;
      if (!view.rectangularOverlay) {
        this.initializeExtension(view);
        return;
      }
      const key = view.key.key;
      const previous = readOverlayBoxes(stage.getPluginNodes(key), scroll);
      stage.addPluginNode(key, view.render(this.#core) || [], { markDirty: false });
      damage.push(...overlayDamage(previous, readOverlayBoxes(stage.getPluginNodes(key), scroll), viewport));
    });
    engine.renderOverlay(stage, damage);
    this.#core.eventEngine.render(stage);
  }

  #clearPendingFrame(): void {
    this.#pendingViews.clear();
    this.#scrollPending = false;
    this.#contentPending = false;
  }

  /** Rebuilds retained scene geometry after a view-scale or viewport change. */
  refreshViewport(): void {
    if (this.#destroyed) return;
    this.refreshBoundaries();
    this.#frames.cancel();
    this.#clearPendingFrame();
    this.#core.renderEngine.invalidateScreenCache();
    this.#rebuildViewportNodes();
    this.#core.renderEngine.render(this.#core.getStage());
    this.#core.eventEngine.renderImmediate(this.#core.getStage());
    this.#refreshPointer();
  }

  /** Releases view-owned subscriptions and pending frames. */
  destroy(): void {
    this.#destroyed = true;
    this.#frames.dispose();
    this.#clearPendingFrame();
    this.#stopScrollReRender?.();
    this.#stopScrollReRender = undefined;
  }

  /** Scroll and ordinary view invalidations use the same pending frame. */
  #handleScrollReRender(_scrollState: ScrollManagerState): void {
    this.#scrollPending = true;
    this.#frames.request();
  }

  #paintFrame(): void {
    if (this.#destroyed) return;
    const pendingViews = new Set(this.#pendingViews);
    const scroll = this.#scrollPending;
    const content = this.#contentPending;
    this.#clearPendingFrame();

    if (!scroll && !content) {
      this.#paintOverlay(pendingViews);
      return;
    }
    const engine = this.#core.renderEngine;
    if (scroll) {
      // The latest scene may contain both viewport and data changes. A raster copy is
      // only safe when the retained body represents the previous rendered scroll state.
      if (content || !engine.scrollManager.hasUnrenderedScroll()) engine.invalidateScreenCache();
      this.#rebuildViewportNodes(pendingViews);
    } else {
      this.#extensions.forEach((view) => {
        if (pendingViews.has(view)) this.initializeExtension(view);
      });
    }
    engine.render(this.#core.getStage());
    if (scroll) {
      this.#core.eventEngine.renderHitOnNextFrame(this.#core.getStage(), this.#pointer && this.#refreshPointer);
    } else {
      this.#core.eventEngine.render(this.#core.getStage());
    }
  }

  #rebuildViewportNodes(pendingViews?: ReadonlySet<ViewExtension<SearCoreSheet, CellProperties>>): void {
    const stage = this.#core.getStage();
    this.#extensions.forEach((plugin) => {
      if (!plugin.render) return;
      if (plugin.renderScrolled && pendingViews && !pendingViews.has(plugin)) {
        const shapes = plugin.renderScrolled(this.#core, stage.getPluginNodes(plugin.key.key));
        stage.updateViewportNodes(plugin.key.key, shapes);
        return;
      }
      const shapes = plugin.render(this.#core) || [];
      stage.addPluginNode(plugin.key.key, shapes, { markDirty: false });
    });
  }

  /**
   * Expand the spatial tree boundary and ScrollManager content boundary
   * to cover the full sheet dimensions.
   *
   * - Tree boundary: prevents RenderStrategy.handleScroll from clamping
   *   scroll position to the viewport-sized QuadTree boundary.
   * - Content boundary: ScrollManager.update() uses it to clamp the
   *   scroll position, ensuring getState() always returns the actual
   *   position. This makes ScrollManager the single source of truth.
   */
  refreshBoundaries(): void {
    const rowSizes = readSheetRowSizes(this.#core.dataEngine);
    const columnSizes = readSheetColumnSizes(this.#core.dataEngine);
    if (!rowSizes || !columnSizes) return;

    const totalWidth = columnSizes.getDimensionRightBoundaryByIndex(columnSizes.shape[1] - 1);
    const totalHeight = rowSizes.getDimensionRightBoundaryByIndex(rowSizes.shape[1] - 1);
    const [viewportWidth, viewportHeight] = this.#core.renderEngine.scrollManager.getShape();
    const previous = this.#sheetBoundarySize;
    if (
      previous?.width === totalWidth &&
      previous.height === totalHeight &&
      previous.viewportWidth === viewportWidth &&
      previous.viewportHeight === viewportHeight
    )
      return;

    // Expand QuadTree boundary
    const tree = this.#core.getStage()['positionRectStorage'] as Tree<PositionRect<HexColor>>;
    if (tree) {
      const currentBoundary = tree.getBoundary();
      const fullBoundary = new PositionRect<HexColor>(
        currentBoundary.x,
        currentBoundary.y,
        Math.max(currentBoundary.width, totalWidth),
        Math.max(currentBoundary.height, totalHeight),
      );
      tree.updateBoundary(fullBoundary);
      this.#sheetBoundarySize = { width: totalWidth, height: totalHeight, viewportWidth, viewportHeight };
    }

    updateSheetContentBoundary(this.#core);
  }
}
