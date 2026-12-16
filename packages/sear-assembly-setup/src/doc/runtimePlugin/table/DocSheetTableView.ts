import { defineDocCommand, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { PositionRect } from '@searsuite/sear-foundation-rect';
import { CoordinateTransformer, RenderContext, type CoordinatePoint } from '@searsuite/sear-render-context';
import { TextShaper } from '@searsuite/sear-render-metrics';
import { SceneGraph, ViewportOverlayNode, type NodeProperties } from '@searsuite/sear-render-node';
import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { type DocPointerInput } from '../../DocInteractionRuntime';
import { addDocPointerStartCapture } from '../../DocRootEventListeners';
import {
  DocView,
  type DocViewRuntime,
  type DocViewServiceContext,
  type DocViewSetupContext,
} from '../../DocViewContracts';
import { DocSheetTableBlockNode } from './DocSheetTableBlockNode';
import { DocTableBlockRenderer } from './DocTableBlockRenderer';
import { SheetTableBlockRenderer } from './SheetTableBlockRenderer';

const refreshSheetTableSelection = defineDocCommand<void>('doc.sheetTable.refreshSelection');

/** Selects the Sheet table renderer for this Doc editor through DI. */
@Injectable()
export class DocSheetTableView extends DocView {
  public static readonly symbol = Symbol.for('DocSheetTableView');

  #runtime: DocViewRuntime | undefined;
  #coordinates: CoordinateTransformer | undefined;
  #scene: SceneGraph<NodeProperties> | undefined;
  #active: DocSheetTableBlockNode | undefined;
  #stopPointerStart: (() => void) | undefined;
  #stopPointerDrag: (() => void) | undefined;
  #releaseInputOwner: (() => void) | undefined;

  public constructor() {
    super(new PluginKey('DocSheetTableView'));
  }

  public static registerServices({ container }: DocViewServiceContext): void {
    container.registerFactory(
      DocTableBlockRenderer.symbol,
      () =>
        new SheetTableBlockRenderer({
          renderContext: container.resolve(RenderContext.symbol),
          platform: container.resolve(Platform.symbol),
          textShaper: container.resolve(TextShaper.symbol),
        }),
    );
  }

  public configure({ container, runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
    this.#coordinates = container.resolve(CoordinateTransformer.symbol);
    this.#scene = container.resolve(SceneGraph.symbol);
    const input = container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol);
    this.#releaseInputOwner = input.registerEmbeddedInputOwner(() => this.#getActiveTable() !== undefined);
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(refreshSheetTableSelection, () => ({
      id: refreshSheetTableSelection.id,
      execute: () => ({ pipeline: Pipeline.fromInvalidation(refreshSheetTableSelection.id, this.key) }),
    }));
  }

  public start(): void {
    const runtime = this.#runtime;
    if (!runtime) return;
    this.#stopPointerStart = addDocPointerStartCapture(runtime.platform, runtime.render.context.getRoot(), (pointer) =>
      this.#handlePointerStart(runtime, pointer),
    );
  }

  public render(): ViewportOverlayNode[] {
    const table = this.#getActiveTable();
    const runtime = this.#runtime;
    if (!runtime || !table) return [];
    return [
      new ViewportOverlayNode({
        nodeKey: `${this.key.key}:selection`,
        rect: table.positionRect,
        drawOverlay: (context) => {
          const scroll = runtime.scroll.manager.getState();
          context.translate(table.x - scroll.x, table.y - scroll.y);
          table.paintSelection(context);
        },
      }),
    ];
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#stopPointerDrag?.();
    this.#stopPointerStart?.();
    this.#releaseInputOwner?.();
    this.#stopPointerDrag = undefined;
    this.#stopPointerStart = undefined;
    this.#releaseInputOwner = undefined;
    this.#active = undefined;
    this.#runtime = undefined;
    this.#coordinates = undefined;
    this.#scene = undefined;
  }

  #getActiveTable(): DocSheetTableBlockNode | undefined {
    const table = this.#active;
    return table && this.#scene?.getNodeByNodeKey(table.nodeKey) === table ? table : undefined;
  }

  #handlePointerStart(runtime: DocViewRuntime, pointer: DocPointerInput): void {
    if ((pointer.button ?? 0) !== 0 || !this.#coordinates || !this.#scene) return;
    this.#stopPointerDrag?.();
    this.#stopPointerDrag = undefined;
    const offset = runtime.platform.readViewOffset(runtime.render.context.getRoot());
    const point = this.#coordinates.viewToWorld({ x: pointer.viewX - offset.x, y: pointer.viewY - offset.y });
    const table = this.#scene
      .query(new PositionRect(point.x, point.y, 1, 1))
      .find(
        (node): node is DocSheetTableBlockNode =>
          node instanceof DocSheetTableBlockNode &&
          point.x >= node.x &&
          point.x < node.x + node.width &&
          point.y >= node.y &&
          point.y < node.y + node.height,
      );
    if (!table?.startSelection(point)) {
      if (this.#active) {
        this.#active = undefined;
        runtime.commands.run(refreshSheetTableSelection, undefined);
      }
      return;
    }
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
    this.#active = table;
    runtime.commands.run(refreshSheetTableSelection, undefined);
    const extend = (view: CoordinatePoint): void => {
      if (this.#scene?.getNodeByNodeKey(table.nodeKey) !== table || !this.#coordinates) return;
      if (table.extendSelection(this.#coordinates.viewToWorld(view)))
        runtime.commands.run(refreshSheetTableSelection, undefined);
    };
    this.#stopPointerDrag = runtime.input.pointer.start({
      onMove: ({ view }) => extend(view),
      onRelease: ({ view }) => {
        this.#stopPointerDrag = undefined;
        extend(view);
      },
    });
  }
}
