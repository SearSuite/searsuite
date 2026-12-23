import { type DocQueryRegistry, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { ReadDocBlockInteractionQuery, type DocBlockInteraction } from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
import { RenderFrameScheduler } from '@searsuite/sear-assembly-core';
import { type RichDocNode } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { CoordinateTransformer, type CoordinatePoint } from '@searsuite/sear-render-context';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';
import { type DocBlockGesturePoint, DocBlockGesturePhase, HandleDocBlockGestureCommand, ReadDocBlockGestureQuery } from './DocBlockGestureCommands';
import {
  DocBlockMoveMotion, docBlockDragEdgeScrollDelta, docBlockMoveOffset, docBlockTargetOffset, isDocBlockPointerInsideViewport,
  projectDocBlockMove, readDocBlockMovePreview, readDocDraggedBlockIndex, type BlockTransition, type DocBlockMovePreview,
} from './DocBlockMovePreview';
import { DocSceneProjectionKey } from '../../DocViewKeys';
import { ReadDocBlockBoundsQuery } from '../../DocViewQueries';
import { ScrollDocViewportToCommand } from '../../DocViewportCommands';

const displacementDuration = 190;
const landingDuration = 155;

interface BlockDrag {
  readonly source: DocBlockInteraction;
  readonly document: readonly RichDocNode[];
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
  readonly motion: DocBlockMoveMotion;
}

/** Owns the command-driven block gesture and its presentation-only motion. */
@Injectable()
export class DocBlockInteractionView extends DocView {
  public static readonly symbol = Symbol.for('DocBlockInteractionView');
  #runtime: DocViewRuntime | undefined;
  #coordinates: CoordinateTransformer | undefined;
  #drag: BlockDrag | undefined;
  #landing: BlockLanding | undefined;
  #edgeFrames: RenderFrameScheduler | undefined;

  public constructor() { super(new PluginKey('DocBlockInteractionView')); }

  public configure({ container, runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
    this.#coordinates = container.resolve(CoordinateTransformer.symbol);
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
            const source = runtime.queries.run(ReadDocBlockInteractionQuery, input.index);
            const layout = runtime.layout.core.getDocRenderLayoutState();
            const block = layout?.layoutCache.getBlockByIndex(input.index);
            if (source?.selected && source.id === input.id && layout && block) {
              const world = this.#coordinates!.viewToWorld(input.pointer.point);
              this.#drag = {
                source,
                document: this.#document(),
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
    if (!drag.source.moveCommandId || this.#document() !== drag.document) return false;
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
    drag.boundary = boundary === source.index || boundary === source.index + 1 ? undefined : boundary;
    if (drag.boundary !== previous && !drag.reducedMotion) {
      const before = previous === undefined ? undefined : projectDocBlockMove(layout.layoutCache, source, previous);
      const after = drag.boundary === undefined ? undefined : projectDocBlockMove(layout.layoutCache, source, drag.boundary);
      const now = this.#runtime!.platform.now();
      const transitions = new Map<number, BlockTransition>();
      for (const { index } of layout.visibleBlocks) {
        if (index === source.index) continue;
        const offset = { x: 0, y: docBlockTargetOffset(before, index) };
        const from = drag.motion?.sample(index, now, offset) ?? offset;
        const to = { x: 0, y: docBlockTargetOffset(after, index) };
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
      const target = runtime.queries.run(ReadDocBlockInteractionQuery, drag.source.index);
      const command = runtime.commands.getRegisteredCommands().find((item) => item.id === drag.source.moveCommandId);
      if (target?.selected && target.id === drag.source.id && target.moveCommandId === drag.source.moveCommandId && command) {
        runtime.commands.run(command, { boundary: drag.boundary });
        if (this.#document() !== drag.document) boundary = drag.boundary;
      }
    }
    const newLayout = runtime.layout.core.getDocRenderLayoutState();
    if (painted && oldLayout && newLayout && !drag.reducedMotion) {
      const source = drag.source.index;
      const destination = boundary === undefined ? source : boundary - Number(boundary > source);
      const transitions = new Map<number, BlockTransition>();
      for (const block of oldLayout.visibleBlocks) {
        const index = block.index;
        const newIndex = index === source ? destination :
          index >= destination && index < source ? index + 1 :
          index > source && index <= destination ? index - 1 : index;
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
      const target = drag.boundary === undefined ? undefined : projectDocBlockMove(layout.layoutCache, source, drag.boundary);
      const offsets: Record<number, Readonly<CoordinatePoint>> = {};
      for (const { index } of layout.visibleBlocks) {
        if (index === source.index) continue;
        const offset = { x: 0, y: docBlockTargetOffset(target, index) };
        offsets[index] = drag.motion?.sample(index, now, offset) ?? offset;
      }
      const pointerWorld = this.#coordinates!.viewToWorld(this.#clampPointer(drag.pointer));
      offsets[source.index] = {
        x: pointerWorld.x - layout.documentRect.x - drag.grabOffset.x,
        y: pointerWorld.y - layout.documentRect.y - source.rect.y - drag.grabOffset.y,
      };
      return {
        sourceIndex: source.index,
        slotOffset: target?.sourceOffset ?? 0,
        animating: drag.motion?.isAnimating(now) ?? false,
        offsets,
      };
    }
    const landing = this.#landing;
    if (!landing || !landing.motion.isAnimating(now) || this.#document() !== landing.document.deref()) return null;
    const offsets: Record<number, Readonly<CoordinatePoint>> = {};
    for (const { index } of layout.visibleBlocks) offsets[index] = landing.motion.sample(index, now);
    return {
      sourceIndex: landing.sourceIndex,
      animating: true,
      offsets,
    };
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(readDocDraggedBlockIndex, () => {
      const drag = this.#drag;
      return drag?.pointer && this.#document() === drag.document ? drag.source.index : null;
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
    queries.register(ReadDocBlockBoundsQuery, () => this.#readBlockBounds());
  }

  #readBlockBounds() {
    const runtime = this.#runtime;
    const layout = runtime?.layout.core.getDocRenderLayoutState();
    const coordinates = this.#coordinates;
    if (!runtime || !layout || !coordinates) return [];
    const scale = runtime.render.context.getViewScale();
    return layout.visibleBlocks.map((block) => {
      const point = coordinates.worldToView({ x: layout.documentRect.x + block.rect.x, y: layout.documentRect.y + block.rect.y });
      return { index: block.index, id: block.id, rect: { ...point, width: block.rect.width * scale, height: block.rect.height * scale } };
    });
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#edgeFrames?.destroy();
    this.#edgeFrames = undefined;
    this.#drag = undefined;
    this.#landing = undefined;
    this.#runtime = undefined;
    this.#coordinates = undefined;
  }
}
