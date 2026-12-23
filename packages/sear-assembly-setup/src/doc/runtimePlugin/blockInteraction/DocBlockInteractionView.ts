import { type DocQueryRegistry, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { ReadDocBlockInteractionQuery, type DocBlockInteraction } from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
import { Injectable } from '@searsuite/sear-foundation-di';
import { CoordinateTransformer } from '@searsuite/sear-render-context';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';
import { type DocBlockGesturePoint, type DocBlockGestureSnapshot, DocBlockGesturePhase, HandleDocBlockGestureCommand, ReadDocBlockGestureQuery } from './DocBlockGestureCommands';
import { ReadDocBlockBoundsQuery } from '../../DocViewQueries';

interface BlockDrag {
  readonly source: DocBlockInteraction;
  readonly document: readonly unknown[];
  readonly start: DocBlockGesturePoint;
  moved: boolean;
  boundary?: number;
  guide?: DocBlockGestureSnapshot['guide'];
}

/** Projects visible block geometry for host interaction controls, independently of node rendering. */
@Injectable()
export class DocBlockInteractionView extends DocView {
  public static readonly symbol = Symbol.for('DocBlockInteractionView');
  #runtime: DocViewRuntime | undefined;
  #coordinates: CoordinateTransformer | undefined;
  #drag: BlockDrag | undefined;

  public constructor() { super(new PluginKey('DocBlockInteractionView')); }

  public configure({ container, runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
    this.#coordinates = container.resolve(CoordinateTransformer.symbol);
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(HandleDocBlockGestureCommand, (input) => ({
      id: HandleDocBlockGestureCommand.id,
      execute: () => {
        const runtime = this.#runtime!;
        switch (input.phase) {
          case DocBlockGesturePhase.Begin: {
            const source = runtime.queries.run(ReadDocBlockInteractionQuery, input.index);
            if (source?.selected && source.id === input.id)
              this.#drag = { source, document: runtime.queries.run(ReadDocCommittedStateQuery, undefined).document,
                start: { ...input.pointer, point: { ...input.pointer.point } }, moved: false };
            break;
          }
          case DocBlockGesturePhase.Update: this.#update(input.pointer); break;
          case DocBlockGesturePhase.End: this.#end(input.pointer); break;
          case DocBlockGesturePhase.Cancel: this.#drag = undefined; break;
        }
        return { pipeline: new Pipeline(HandleDocBlockGestureCommand.id) };
      },
    }));
  }

  #update(pointer: DocBlockGesturePoint): void {
    const drag = this.#drag;
    if (!drag || drag.start.pointerId !== pointer.pointerId) return;
    const { point: { x, y }, width, height } = pointer;
    if (!drag.moved && Math.hypot(x - drag.start.point.x, y - drag.start.point.y) < 4) return;
    drag.moved = true;
    delete drag.boundary;
    delete drag.guide;
    if (!drag.source.moveCommandId || x < 0 || x > width || y < 0 || y > height) return;
    const visible = this.#runtime!.queries.run(ReadDocBlockBoundsQuery, undefined)
      .filter(({ rect }) => rect.y + rect.height > 0 && rect.y < height);
    const next = visible.find(({ rect }) => y < rect.y + rect.height / 2);
    const block = next ?? visible.at(-1);
    if (!block) return;
    drag.boundary = next ? block.index : block.index + 1;
    if (drag.boundary === drag.source.index || drag.boundary === drag.source.index + 1) return;
    const lineY = block.rect.y + (next ? 0 : block.rect.height);
    drag.guide = { x: block.rect.x, y: Math.max(0, Math.min(height - 2, lineY)),
      width: Math.min(block.rect.width, width - block.rect.x), height: 2 };
  }

  #end(pointer: DocBlockGesturePoint): void {
    const drag = this.#drag;
    if (!drag || drag.start.pointerId !== pointer.pointerId) return;
    this.#update(pointer);
    this.#drag = undefined;
    if (!drag.moved || drag.boundary === undefined) return;
    const runtime = this.#runtime!;
    const target = runtime.queries.run(ReadDocBlockInteractionQuery, drag.source.index);
    const command = runtime.commands.getRegisteredCommands().find((item) => item.id === drag.source.moveCommandId);
    if (runtime.queries.run(ReadDocCommittedStateQuery, undefined).document === drag.document &&
      target?.selected && target.id === drag.source.id && target.moveCommandId === drag.source.moveCommandId && command)
      runtime.commands.run(command, { boundary: drag.boundary });
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocBlockGestureQuery, () => {
      const drag = this.#drag;
      return drag ? { pointerId: drag.start.pointerId, moved: drag.moved, ...(drag.guide ? { guide: { ...drag.guide } } : {}) } : null;
    });
    queries.register(ReadDocBlockBoundsQuery, () => {
      const runtime = this.#runtime;
      const layout = runtime?.layout.core.getDocRenderLayoutState();
      const coordinates = this.#coordinates;
      if (!runtime || !layout || !coordinates) return [];
      const scale = runtime.render.context.getViewScale();
      return layout.visibleBlocks.map((block) => {
        const point = coordinates.worldToView({ x: layout.documentRect.x + block.rect.x, y: layout.documentRect.y + block.rect.y });
        return { index: block.index, id: block.id, rect: { ...point, width: block.rect.width * scale, height: block.rect.height * scale } };
      });
    });
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#drag = undefined;
    this.#runtime = undefined;
    this.#coordinates = undefined;
  }
}
