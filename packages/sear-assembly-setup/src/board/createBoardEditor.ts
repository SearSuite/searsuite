import { BoardDocumentObservation, ReadBoardDocumentQuery } from '@searsuite/sear-assembly-board';
import {
  prepareBoardKernel,
  type BoardEditor,
  type BoardKernelConfiguration,
} from '@searsuite/sear-assembly-board-kernel';
import { BoardCamera, SearCoreBoard, type BoardCameraState } from '@searsuite/sear-assembly-core';
import { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { Container } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  EmbeddedEditorViewRegistry,
  type EmbeddedEditorReference,
  type RenderContext,
} from '@searsuite/sear-render-context';
import { FrameDirtyTracker, Tree } from '@searsuite/sear-render-node';
import { registerSceneGraph } from '../registerSceneGraph';
import {
  BoardCameraObservation,
  PanBoardCameraCommand,
  ReadBoardCameraQuery,
  RenderBoardCommand,
  ResizeBoardViewportCommand,
  ZoomBoardCameraCommand,
  type BoardViewport,
} from './BoardViewCommands';

export interface BoardEditorConfiguration extends Omit<BoardKernelConfiguration, 'adapters'> {
  readonly adapters: BoardKernelConfiguration['adapters'] & { createRenderContext(): RenderContext };
  readonly viewport: BoardViewport;
  readonly camera?: BoardCameraState;
  /** Host-provided registry selects concrete editor presentations. */
  readonly nodeViews: EmbeddedEditorViewRegistry;
  readonly ancestry?: readonly EmbeddedEditorReference[];
  /** Nested viewports are controlled by their parent instead of resize observation. */
  readonly renderOnly?: boolean;
}

/** Assembles Board presentation on top of the same business kernel as Headless. */
export function createBoardEditor(options: BoardEditorConfiguration): BoardEditor {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  try {
    const business = prepareBoardKernel(container, lifecycle, options);
    const { editor, platform } = business;
    const { commands, queries, observations } = editor;
    const context = options.adapters.createRenderContext();
    const viewport = options.viewport;
    validateViewport(viewport);
    context.initialize(viewport.rasterScale);
    context.resize(viewport.width, viewport.height, viewport.rasterScale);
    const camera = new BoardCamera(options.camera);
    container.registerBorrowedInstance(EmbeddedEditorViewRegistry.symbol, options.nodeViews);
    const stage = registerSceneGraph(container, { x: 0, y: 0, width: 1, height: 1 });
    const core = new SearCoreBoard(
      stage,
      container.resolve(Tree.symbol),
      container.resolve(FrameDirtyTracker.symbol),
      context,
      container.resolve(EmbeddedEditorViewRegistry.symbol),
      camera,
      options.ancestry ?? [],
      viewport,
    );
    lifecycle.add(() => core.destroyView());
    const listeners = new Set<(state: BoardCameraState) => void>();
    lifecycle.add(() => listeners.clear());
    commands.register(RenderBoardCommand, () => {
      core.reconcile(queries.run(ReadBoardDocumentQuery, undefined));
      core.render();
    });
    function publishCamera(): void {
      core.render();
      commands.runWithoutMutationAuthority(() => {
        for (const listener of listeners) {
          try {
            listener(camera.read());
          } catch (error) {
            platform.warn('Board camera listener failed.', error);
          }
        }
      });
    }
    commands.register(PanBoardCameraCommand, (delta) => {
      camera.pan(delta);
      publishCamera();
    });
    commands.register(ZoomBoardCameraCommand, ({ zoom, anchor }) => {
      camera.zoom(zoom, anchor);
      publishCamera();
    });
    commands.register(ResizeBoardViewportCommand, (size) => {
      validateViewport(size);
      core.resize(size);
      core.render();
    });
    queries.register(ReadBoardCameraQuery, () => camera.read());
    observations.register(BoardCameraObservation, {
      getSnapshot: () => camera.read(),
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    let initialized = false;
    lifecycle.add(
      observations.subscribe(BoardDocumentObservation, () => {
        if (initialized) commands.run(RenderBoardCommand, undefined);
      }),
    );
    if (!options.renderOnly)
      lifecycle.add(
        platform.observeResize(context.getRoot(), (size) => {
          if (size.width > 0 && size.height > 0)
            commands.run(ResizeBoardViewportCommand, { ...size, rasterScale: context.getRasterScale() });
        }),
      );
    commands.run(RenderBoardCommand, undefined);
    initialized = true;
    business.seal();
    return editor;
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}

function validateViewport(viewport: BoardViewport): void {
  if (![viewport.width, viewport.height, viewport.rasterScale].every((value) => Number.isFinite(value) && value > 0))
    throw new SearError('Invalid Board viewport.', { viewport });
}
