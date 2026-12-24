import { type DocQueryRegistry, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocBlockInteractionRegistry, DocBlockMovePlan, readDocRootBlockMoveRanges, type DocRootBlockRange } from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
import { RenderFrameScheduler } from '@searsuite/sear-assembly-core';
import { resolveDocNodeId, type DocSelectionState, type RichDocNode } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { CoordinateTransformer, type CoordinatePoint } from '@searsuite/sear-render-context';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';
import {
  type DocBlockDragSource, type DocBlockGesturePoint, DocBlockGesturePhase,
  HandleDocBlockGestureCommand, ReadDocBlockDragSourceQuery, ReadDocBlockGestureQuery,
} from './DocBlockGestureCommands';
import {
  DocBlockMoveMotion, docBlockDragEdgeScrollDelta, docBlockMoveOffset, isDocBlockPointerInsideViewport,
  readDocBlockMovePreview, readDocDraggedBlockIndexes, type BlockTransition, type DocBlockMovePreview,
} from './DocBlockMovePreview';
import { DocBlockDragGeometry } from './DocBlockDragGeometry';
import { DocSceneProjectionKey } from '../../DocViewKeys';
import { ScrollDocViewportToCommand } from '../../DocViewportCommands';

const displacementDuration = 190;
const landingDuration = 155;

interface BlockDrag {
  readonly source: DocBlockDragSource;
  readonly document: readonly RichDocNode[];
  readonly selection: DocSelectionState;
  readonly start: DocBlockGesturePoint;
  readonly grabOffset: Readonly<CoordinatePoint>;
  readonly reducedMotion: boolean;
  pointer?: DocBlockGesturePoint;
  moved: boolean;
  boundary?: number | undefined;
  motion?: DocBlockMoveMotion;
}

interface BlockLanding {
  readonly document: WeakRef<readonly RichDocNode[]>;
  readonly sourceIndex: number;
  readonly ranges: readonly DocRootBlockRange[];
  readonly motion: DocBlockMoveMotion;
}

/** Optional presentation plugin for drag sorting using node-contributed move commands. */
@Injectable()
export class DocBlockSortView extends DocView {
  public static readonly symbol = Symbol.for('DocBlockSortView');
  #runtime: DocViewRuntime | undefined;
  #coordinates: CoordinateTransformer | undefined;
  #interactions: DocBlockInteractionRegistry | undefined;
  #drag: BlockDrag | undefined;
  #landing: BlockLanding | undefined;
  #edgeFrames: RenderFrameScheduler | undefined;

  public constructor() { super(new PluginKey('DocBlockSortView')); }

  public configure({ container, runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
    this.#coordinates = container.resolve(CoordinateTransformer.symbol);
    if (container.hasBinding(DocBlockInteractionRegistry.symbol))
      this.#interactions = container.resolve(DocBlockInteractionRegistry.symbol);
    this.#edgeFrames = new RenderFrameScheduler(runtime.platform, () =>
      runtime.commands.run(HandleDocBlockGestureCommand, { phase: DocBlockGesturePhase.Scroll }));
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(HandleDocBlockGestureCommand, (input) => ({
      id: HandleDocBlockGestureCommand.id,
      execute: () => {
        let repaint = false;
        switch (input.phase) {
          case DocBlockGesturePhase.Begin: {
            this.#edgeFrames?.cancel();
            repaint = !!this.#landing;
            this.#landing = undefined;
            const runtime = this.#runtime!;
            const source = runtime.queries.run(ReadDocBlockDragSourceQuery, input.index);
            const layout = runtime.layout.core.getDocRenderLayoutState();
            const block = layout?.layoutCache.getBlockByIndex(input.index);
            if (source?.id === input.id && layout && block) {
              const { document, selection } = runtime.queries.run(ReadDocCommittedStateQuery, undefined);
              const world = this.#coordinates!.viewToWorld(input.pointer.point);
              this.#drag = {
                source,
                document,
                selection,
                start: { ...input.pointer, point: { ...input.pointer.point } },
                grabOffset: {
                  x: world.x - layout.documentRect.x,
                  y: world.y - layout.documentRect.y - block.rect.y,
                },
                reducedMotion: input.reducedMotion ?? false,
                moved: false,
              };
            }
            break;
          }
          case DocBlockGesturePhase.Update:
            repaint = this.#update(input.pointer);
            this.#scheduleEdgeScroll();
            break;
          case DocBlockGesturePhase.Scroll: repaint = this.#scrollAtEdge(); break;
          case DocBlockGesturePhase.End: repaint = this.#finish(input.pointer); break;
          case DocBlockGesturePhase.Cancel: repaint = this.#finish(); break;
        }
        const pipeline = new Pipeline(HandleDocBlockGestureCommand.id);
        if (repaint) pipeline.invalidate(HandleDocBlockGestureCommand.id, DocSceneProjectionKey);
        return { pipeline };
      },
    }));
  }

  #update(pointer: DocBlockGesturePoint): boolean {
    const drag = this.#drag;
    if (!drag || drag.start.pointerId !== pointer.pointerId) return false;
    const { point: { x, y }, width, height } = pointer;
    if (![x, y, width, height].every(Number.isFinite)) return false;
    if (!drag.moved && Math.hypot(x - drag.start.point.x, y - drag.start.point.y) < 4) return false;
    drag.moved = true;
    if (this.#document() !== drag.document) return false;
    drag.pointer = { pointerId: pointer.pointerId, point: { x, y }, width, height };

    const layout = this.#runtime!.layout.core.getDocRenderLayoutState();
    const source = layout?.layoutCache.getBlockByIndex(drag.source.index);
    if (!layout || !source) return false;
    const previous = drag.boundary;
    const top = this.#coordinates!.viewToWorld({ x: 0, y: 0 }).y - layout.documentRect.y;
    const scale = this.#runtime!.render.context.getViewScale();
    const visible = isDocBlockPointerInsideViewport(pointer)
      ? layout.layoutCache.getBlocksInVerticalRange(top, top + height / scale)
      : [];
    const next = visible.find(({ rect }) => top + y / scale < rect.y + rect.height / 2);
    const last = visible.at(-1);
    const boundary = next?.index ?? (last ? last.index + 1 : undefined);
    const verticalDistance = Math.abs(top + y / scale - source.rect.y - drag.grabOffset.y) * scale;
    drag.boundary = verticalDistance >= 4 && boundary !== undefined &&
      !new DocBlockMovePlan(drag.source.ranges, boundary).isNoop ? boundary : undefined;
    if (drag.boundary !== previous && !drag.reducedMotion) {
      const geometry = new DocBlockDragGeometry(layout.layoutCache, drag.source.ranges);
      const now = this.#runtime!.platform.now();
      const transitions = new Map<number, BlockTransition>();
      for (const block of layout.visibleBlocks) {
        const { index } = block;
        if (geometry.packedTop(block) !== undefined) continue;
        const offset = { x: 0, y: geometry.displacement(block, previous) };
        const from = drag.motion?.sample(index, now, offset) ?? offset;
        const to = { x: 0, y: geometry.displacement(block, drag.boundary) };
        if (from.y !== to.y) transitions.set(index, { from, to });
      }
      drag.motion = new DocBlockMoveMotion(now, displacementDuration, transitions);
    }
    return true;
  }

  #edgeDelta(): number {
    const drag = this.#drag;
    const pointer = drag?.pointer;
    if (!pointer || this.#document() !== drag.document) return 0;
    const delta = docBlockDragEdgeScrollDelta(pointer);
    if (!delta) return 0;
    const runtime = this.#runtime!;
    const scroll = runtime.scroll.manager;
    const y = scroll.getState().y;
    const [, maxY] = scroll.getContentBoundary();
    if ((delta < 0 && y <= 0) || (delta > 0 && y >= maxY)) return 0;
    return delta / runtime.render.context.getViewScale();
  }

  #scheduleEdgeScroll(): void {
    if (this.#edgeDelta()) this.#edgeFrames?.request();
    else this.#edgeFrames?.cancel();
  }

  #scrollAtEdge(): boolean {
    const pointer = this.#drag?.pointer;
    const delta = this.#edgeDelta();
    if (!pointer || !delta) return false;
    const runtime = this.#runtime!;
    const { x, y } = runtime.scroll.manager.getState();
    runtime.commands.run(ScrollDocViewportToCommand, { x, y: y + delta });
    const repaint = this.#update(pointer);
    // The viewport layout may extend an estimated boundary after the scroll.
    this.#edgeFrames?.request();
    return repaint;
  }

  #clampPointer({ point, width, height }: DocBlockGesturePoint): CoordinatePoint {
    return { x: Math.max(0, Math.min(width, point.x)), y: Math.max(0, Math.min(height, point.y)) };
  }

  #finish(pointer?: DocBlockGesturePoint): boolean {
    const drag = this.#drag;
    if (!drag || (pointer && drag.start.pointerId !== pointer.pointerId)) return false;
    this.#edgeFrames?.cancel();
    if (pointer) this.#update(pointer);
    const runtime = this.#runtime!;
    const oldLayout = runtime.layout.core.getDocRenderLayoutState();
    const painted = this.#readPreview();
    this.#drag = undefined;
    let boundary: number | undefined;
    if (pointer && drag.boundary !== undefined && this.#document() === drag.document) {
      const command = runtime.commands.getRegisteredCommands().find((item) => item.id === drag.source.moveCommandId);
      const selection = runtime.queries.run(ReadDocCommittedStateQuery, undefined).selection;
      if (selection === drag.selection && command) {
        runtime.commands.run(command, { boundary: drag.boundary });
        if (this.#document() !== drag.document) boundary = drag.boundary;
      }
    }
    const newLayout = runtime.layout.core.getDocRenderLayoutState();
    if (painted && oldLayout && newLayout && !drag.reducedMotion) {
      const plan = boundary === undefined ? undefined : new DocBlockMovePlan(drag.source.ranges, boundary);
      const destination = plan?.mapIndex(drag.source.index) ?? drag.source.index;
      const transitions = new Map<number, BlockTransition>();
      for (const block of oldLayout.visibleBlocks) {
        const index = block.index;
        const newIndex = plan?.mapIndex(index) ?? index;
        const next = newLayout.layoutCache.getBlockByIndex(newIndex);
        if (!next) continue;
        const offset = docBlockMoveOffset(painted, index);
        const from = {
          x: oldLayout.documentRect.x + offset.x - newLayout.documentRect.x,
          y: oldLayout.documentRect.y + block.rect.y + offset.y - newLayout.documentRect.y - next.rect.y,
        };
        if (Math.hypot(from.x, from.y) > 0.1) transitions.set(newIndex, { from, to: { x: 0, y: 0 } });
      }
      if (transitions.size) this.#landing = {
        document: new WeakRef(this.#document()), sourceIndex: destination,
        ranges: plan ? [{ from: plan.destination, to: plan.destination + plan.count }] : drag.source.ranges,
        motion: new DocBlockMoveMotion(runtime.platform.now(), landingDuration, transitions),
      };
    }
    return drag.pointer !== undefined;
  }

  #document(): readonly RichDocNode[] {
    return this.#runtime!.queries.run(ReadDocCommittedStateQuery, undefined).document;
  }

  #readPreview(): DocBlockMovePreview | null {
    const runtime = this.#runtime;
    const drag = this.#drag;
    if (!runtime || (!drag?.pointer && !this.#landing)) return null;
    const layout = runtime.layout.core.getDocRenderLayoutState();
    if (!layout) return null;
    const now = runtime.platform.now();
    if (drag?.pointer && this.#document() === drag.document) {
      const source = layout.layoutCache.getBlockByIndex(drag.source.index);
      if (!source || source.id !== drag.source.id) return null;
      const geometry = new DocBlockDragGeometry(layout.layoutCache, drag.source.ranges);
      const packedTop = geometry.packedTop(source);
      if (packedTop === undefined) return null;
      const offsets: Record<number, Readonly<CoordinatePoint>> = {};
      const lifted: Record<number, true> = {};
      const pointerWorld = this.#coordinates!.viewToWorld(this.#clampPointer(drag.pointer));
      const x = pointerWorld.x - drag.grabOffset.x;
      const y = pointerWorld.y - drag.grabOffset.y - packedTop;
      for (const block of layout.visibleBlocks) {
        const { index } = block;
        const packed = geometry.packedTop(block);
        if (packed !== undefined) {
          lifted[index] = true;
          offsets[index] = { x: x - layout.documentRect.x, y: y + packed - layout.documentRect.y - block.rect.y };
        } else {
          const offset = { x: 0, y: geometry.displacement(block, drag.boundary) };
          offsets[index] = drag.motion?.sample(index, now, offset) ?? offset;
        }
      }
      const width = drag.source.ranges.length === 1 && drag.source.ranges[0].to === drag.source.ranges[0].from + 1
        ? source.rect.width : layout.documentRect.width;
      const slotBoundary = drag.boundary ?? (drag.source.ranges.length === 1 ? drag.source.ranges[0].from : undefined);
      const slot = slotBoundary === undefined ? undefined : geometry.slotTop(slotBoundary);
      return {
        sourceIndex: source.index,
        lifted,
        backdrop: { x, y, width, height: geometry.height },
        ...(slot === undefined ? {} : { slot: { x: layout.documentRect.x, y: layout.documentRect.y + slot, width, height: geometry.height } }),
        animating: drag.motion?.isAnimating(now) ?? false,
        offsets,
      };
    }
    const landing = this.#landing;
    if (!landing || !landing.motion.isAnimating(now) || this.#document() !== landing.document.deref()) return null;
    const offsets: Record<number, Readonly<CoordinatePoint>> = {};
    const lifted: Record<number, true> = {};
    for (const { index } of layout.visibleBlocks) {
      offsets[index] = landing.motion.sample(index, now);
      if (landing.ranges.some(({ from, to }) => index >= from && index < to)) lifted[index] = true;
    }
    const range = landing.ranges.length === 1 ? landing.ranges[0] : undefined;
    const first = range && layout.layoutCache.getBlockByIndex(range.from);
    const last = range && layout.layoutCache.getBlockByIndex(range.to - 1);
    const top = first && layout.documentRect.y + first.rect.y + landing.motion.sample(first.index, now).y;
    const bottom = last && layout.documentRect.y + last.rect.y + last.rect.height + landing.motion.sample(last.index, now).y;
    return {
      sourceIndex: landing.sourceIndex,
      lifted,
      ...(first && last && first.index !== last.index && typeof top === 'number' && typeof bottom === 'number' ? {
        backdrop: {
          x: layout.documentRect.x + landing.motion.sample(first.index, now).x,
          y: top,
          width: layout.documentRect.width,
          height: bottom - top,
        },
      } : {}),
      animating: true,
      offsets,
    };
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocBlockDragSourceQuery, (index) => this.#readDragSource(index, queries));
    queries.register(readDocDraggedBlockIndexes, () => {
      const drag = this.#drag;
      if (!drag?.pointer || this.#document() !== drag.document) return [];
      const layout = this.#runtime!.layout.core.getDocRenderLayoutState();
      const source = layout?.layoutCache.getBlockByIndex(drag.source.index);
      if (!layout || !source) return [];
      const geometry = new DocBlockDragGeometry(layout.layoutCache, drag.source.ranges);
      const packedTop = geometry.packedTop(source);
      if (packedTop === undefined) return [];
      const scale = this.#runtime!.render.context.getViewScale();
      const top = drag.grabOffset.y + packedTop - this.#clampPointer(drag.pointer).y / scale;
      return geometry.visibleIndexes(top, top + drag.pointer.height / scale);
    });
    queries.register(readDocBlockMovePreview, () => this.#readPreview());
    queries.register(ReadDocBlockGestureQuery, () => {
      const drag = this.#drag;
      if (!drag) return null;
      const snapshot = { pointerId: drag.start.pointerId, moved: drag.moved };
      if (!drag.pointer) return snapshot;
      const scale = this.#runtime!.render.context.getViewScale();
      const point = this.#clampPointer(drag.pointer);
      return { ...snapshot, previewOrigin: {
        x: point.x - drag.grabOffset.x * scale,
        y: point.y - drag.grabOffset.y * scale,
      } };
    });
  }

  #readDragSource(index: number, queries: DocQueryRegistry): DocBlockDragSource | null {
    const interactions = this.#interactions;
    if (!interactions || !Number.isSafeInteger(index)) return null;
    const { document, selection } = queries.run(ReadDocCommittedStateQuery, undefined);
    const node = document[index];
    if (!node) return null;
    const ranges = readDocRootBlockMoveRanges(selection.selections, document.length);
    if (!ranges.some(({ from, to }) => index >= from && index < to)) return null;
    const multiple = ranges.length > 1 || ranges[0].to - ranges[0].from > 1;
    const moveCommandId = interactions.readMove(node.type, multiple);
    if (!moveCommandId) return null;
    if (multiple) {
      for (const { from, to } of ranges)
        for (let rank = from; rank < to; rank++)
          if (interactions.readMove(document[rank].type, true) !== moveCommandId) return null;
    }
    return { index, id: resolveDocNodeId(node, [index]), ranges, moveCommandId };
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#edgeFrames?.destroy();
    this.#edgeFrames = undefined;
    this.#drag = undefined;
    this.#landing = undefined;
    this.#runtime = undefined;
    this.#coordinates = undefined;
    this.#interactions = undefined;
  }
}
