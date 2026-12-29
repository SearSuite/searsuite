import { type DocRenderLayoutState } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import type { PositionRectProps } from '@searsuite/sear-foundation-rect';
import { RectOutlineNode, ViewportOverlayNode, type Node, type NodeProperties } from '@searsuite/sear-render-node';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';

const DOC_DEBUG_OVERLAY_COLORS = {
  blockBounds: 'rgba(0, 128, 255, 0.85)',
  changedBlock: 'rgba(220, 38, 38, 0.9)',
  shiftedBlock: 'rgba(217, 119, 6, 0.9)',
  reusedBlock: 'rgba(22, 163, 74, 0.9)',
  copySource: 'rgba(14, 165, 233, 0.9)',
  copyDestination: 'rgba(99, 102, 241, 0.9)',
  invalidRedraw: 'rgba(244, 63, 94, 0.9)',
} as const;

const DOC_DEBUG_OVERLAY_DASH = [4, 3];

/** Debug overlay for document block-level render bounds. */
@Injectable()
export class DocDebugOverlayView extends DocView {
  /** DI token for resolving DocDebugOverlayView. */
  public static readonly symbol = Symbol.for('DocDebugOverlayView');

  #runtime: DocViewRuntime | null = null;

  /** Creates a DocDebugOverlayView instance. */
  public constructor() {
    super(new PluginKey('DocDebugOverlay'));
  }

  public render(): Node<NodeProperties>[] | null {
    const layout = this.#runtime?.layout.core.getDocRenderLayoutState();
    if (!layout || (layout.visibleBlocks.length === 0 && !layout.blockRender)) return null;
    return [
      new ViewportOverlayNode({
        nodeKey: `${this.key.key}:block-bounds`,
        rect: createVisibleWorldRect(layout),
        role: 'selection',
        depth: 10_030,
        layers: [{ nodes: this.#outlines(layout) }],
      }),
    ];
  }

  public configure(context: DocViewSetupContext): void {
    this.#runtime = context.runtime;
  }

  public start(): void {
    // Debug overlay rendering is returned from render().
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#runtime = null;
  }

  #outlines(layout: DocRenderLayoutState): RectOutlineNode[] {
    const nodes: RectOutlineNode[] = [];
    const viewport = { x: 0, y: 0, width: layout.viewport.width, height: layout.viewport.height };
    const outlines = (role: keyof typeof DOC_DEBUG_OVERLAY_COLORS, rects: readonly PositionRectProps[], dashed = false) => {
      if (!rects.length) return;
      nodes.push(new RectOutlineNode(viewport, rects, {
        nodeKey: `${this.key.key}:${role}`, stroke: DOC_DEBUG_OVERLAY_COLORS[role],
        lineDash: dashed ? DOC_DEBUG_OVERLAY_DASH : undefined,
      }));
    };
    outlines('blockBounds', layout.visibleBlocks.map((block) => toViewportRect({
      x: layout.documentRect.x + block.rect.x,
      y: layout.documentRect.y + block.rect.y,
      width: layout.documentRect.width,
      height: Math.max(block.rect.height, block.flowHeight, 1),
    }, layout)));
    const render = layout.blockRender;
    if (render) {
      const project = (rect: PositionRectProps) => toViewportRect(rect, layout);
      outlines('changedBlock', render.changedBlocks.map(project));
      outlines('shiftedBlock', render.shiftedBlocks.map(project));
      outlines('reusedBlock', render.reusedBlocks.map(project));
      outlines('invalidRedraw', render.invalidRedrawRects.map(project), true);
      outlines('copySource', render.rasterCopies.map((copy) => copy.source), true);
      outlines('copyDestination', render.rasterCopies.map((copy) => copy.destination));
    }
    return nodes;
  }
}

function toViewportRect(
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  layout: DocRenderLayoutState,
) {
  return {
    x: rect.x - layout.scroll.x,
    y: rect.y - layout.scroll.y,
    width: rect.width,
    height: rect.height,
  };
}

function createVisibleWorldRect(layout: DocRenderLayoutState) {
  return {
    x: layout.scroll.x,
    y: layout.scroll.y,
    width: layout.viewport.width,
    height: layout.viewport.height,
  };
}
