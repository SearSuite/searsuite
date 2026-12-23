import { ReadBoardDocumentQuery } from '@searsuite/sear-assembly-board';
import {
  prepareBoardKernel,
  type BoardEditor,
  type BoardKernelConfiguration,
} from '@searsuite/sear-assembly-board-kernel';
import {
  BoardCamera,
  SearCoreBoard,
  type BoardCameraState,
  type BoardPresentationExtension,
} from '@searsuite/sear-assembly-core';
import { EditorLifecycleStack, sealSheetContributionWrites } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { PlatformEventName } from '@searsuite/sear-foundation-platform';
import { getViewHandlerName, ViewExtensionBase, ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { KeyboardRouter, PointerCapture } from '@searsuite/sear-render-input';
import { CursorEngine } from '@searsuite/sear-render-cursor';
import { type NodeProperties } from '@searsuite/sear-render-node';
import { BoardView, type BoardViewImplementation, type BoardViewSetupContext } from './BoardView';
import {
  EmbeddedEditorViewRegistry,
  type EmbeddedEditorReference,
  RenderContext,
} from '@searsuite/sear-render-context';
import { FrameDirtyTracker, Tree } from '@searsuite/sear-render-node';
import { registerSceneGraph } from '../registerSceneGraph';
import {
  BoardCameraObservation,
  PanBoardCameraCommand,
  HandleBoardPanGestureCommand, BoardPanGesturePhase,
  ReadBoardCameraQuery,
  RenderBoardCommand,
  ResizeBoardViewportCommand,
  ZoomBoardCameraCommand,
  type BoardViewport,
} from './BoardViewCommands';

const RenderBoardCommitCommand = defineCommand<'board', void, void>('board.render.commit');

export interface BoardEditorConfiguration extends Omit<BoardKernelConfiguration, 'adapters'> {
  readonly adapters: BoardKernelConfiguration['adapters'] & {
    createRenderContext(): RenderContext;
    readonly pointerCapture?: new (...args: never[]) => PointerCapture;
    readonly cursorEngine?: new (...args: never[]) => CursorEngine;
    readonly keyboardRouter?: new (...args: never[]) => KeyboardRouter;
  };
  readonly viewport: BoardViewport;
  readonly camera?: BoardCameraState;
  /** Presentation contributions selected independently of business plugins. */
  readonly viewExtensions?: readonly BoardViewImplementation[];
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
    const { editor, runtime } = business;
    const { platform } = runtime;
    const { commands, queries, observations } = editor;
    const context = options.adapters.createRenderContext();
    const viewport = options.viewport;
    validateViewport(viewport);
    context.initialize(viewport.rasterScale);
    context.resize(viewport.width, viewport.height, viewport.rasterScale);
    const camera = new BoardCamera(options.camera);
    const embeddedViews = new EmbeddedEditorViewRegistry();
    container.registerBorrowedInstance(EmbeddedEditorViewRegistry.symbol, embeddedViews);
    container.registerBorrowedInstance(RenderContext.symbol, context);
    if (!options.renderOnly) {
      const { pointerCapture, cursorEngine, keyboardRouter } = options.adapters;
      if (pointerCapture) container.register(PointerCapture.symbol, pointerCapture, Scope.Singleton);
      if (cursorEngine) container.register(CursorEngine.symbol, cursorEngine, Scope.Singleton);
      if (keyboardRouter) container.register(KeyboardRouter.symbol, keyboardRouter, Scope.Singleton);
    }
    const extensions = new ViewExtensionRegistry<SearCoreBoard, NodeProperties, BoardPresentationExtension>();
    container.registerBorrowedInstance(ViewExtensionRegistry.symbol, extensions);
    const implementations = options.viewExtensions ?? [];
    const symbols = new Set<symbol>();
    for (const implementation of implementations) {
      if (symbols.has(implementation.symbol) || container.hasBinding(implementation.symbol))
        throw new SearError('Duplicate Board view implementation.', { symbol: String(implementation.symbol) });
      symbols.add(implementation.symbol);
      container.register(implementation.symbol, implementation, Scope.Singleton);
      implementation.registerServices?.({ container });
    }
    const stage = registerSceneGraph(container, { x: 0, y: 0, width: 1, height: 1 });
    const core = new SearCoreBoard(
      stage,
      container.resolve(Tree.symbol),
      container.resolve(FrameDirtyTracker.symbol),
      context,
      embeddedViews,
      camera,
      options.ancestry ?? [],
      viewport,
      extensions,
    );
    container.registerBorrowedInstance(SearCoreBoard.symbol, core);
    const coreToken = {};
    lifecycle.add(() => core.destroyView(coreToken));
    const viewRegistrations = new Map<BoardPresentationExtension, EditorLifecycleStack>();
    const viewLifecycle = new EditorLifecycleStack();
    lifecycle.add(() => viewLifecycle.dispose());
    lifecycle.add(() => extensions.destroy());
    const views = implementations.map((implementation) => {
      const view = container.resolve<BoardView>(implementation.symbol);
      if (!(view instanceof BoardView)) throw new SearError('Board presentation requires a BoardView.');
      extensions.register(view);
      return view;
    });
    lifecycle.add(
      extensions.subscribeRemovals((view) => {
        const owned = viewRegistrations.get(view);
        viewRegistrations.delete(view);
        owned?.dispose();
      }),
    );
    for (const view of views) {
      const owned = new EditorLifecycleStack();
      viewRegistrations.set(view, owned);
      viewLifecycle.add(() => owned.dispose());
      for (const factory of view.registerEmbeddedViews?.() ?? []) owned.add(embeddedViews.register(factory));
    }
    const listeners = new Set<(state: BoardCameraState) => void>();
    lifecycle.add(() => listeners.clear());
    function renderFrame(committed: boolean): void {
      if (committed) core.onCommit();
      core.reconcile(queries.run(ReadBoardDocumentQuery, undefined));
      core.render();
    }
    commands.register(RenderBoardCommand, () => renderFrame(false));
    commands.register(RenderBoardCommitCommand, () => renderFrame(true));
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
    let pan: { readonly pointerId: number; readonly point: { readonly x: number; readonly y: number } } | undefined;
    commands.register(HandleBoardPanGestureCommand, (input) => {
      if (input.phase === BoardPanGesturePhase.Begin) {
        if (![input.point.x, input.point.y].every(Number.isFinite)) return;
        pan = { pointerId: input.pointerId, point: { ...input.point } };
      } else if (pan?.pointerId === input.pointerId) {
        if (input.phase === BoardPanGesturePhase.Update) {
          const previous = pan.point;
          commands.run(PanBoardCameraCommand, { x: previous.x - input.point.x, y: previous.y - input.point.y });
          pan = { pointerId: input.pointerId, point: { ...input.point } };
        } else pan = undefined;
      }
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
    const setup: BoardViewSetupContext = {
      container,
      core,
      runtime: {
        commands,
        queries,
        observations,
        platform,
        extensions: runtime.extensions,
        session: runtime.session,
        render: { context },
        renderOnly: options.renderOnly ?? false,
      },
    };
    for (const view of views) {
      for (const unit of view.registerConfig()) business.config.registerConfig(unit.key, unit.config);
      view.configure?.(setup);
      view.registerCommands?.(commands);
      view.registerQueries?.(queries);
      view.registerObservations?.(observations);
      view.registerSessionState?.(runtime.session);
      view.registerCapabilities?.(runtime.extensions);
    }
    let initialized = false;
    lifecycle.add(
      business.kernel.subscribe(() => {
        if (initialized) commands.run(RenderBoardCommitCommand, undefined);
      }),
    );
    if (!options.renderOnly) {
      if (container.hasBinding(KeyboardRouter.symbol)) {
        const router = container.resolve<KeyboardRouter>(KeyboardRouter.symbol);
        for (const view of views) {
          const dispose = view.registerKeyboardHandlers?.(router);
          if (dispose) viewRegistrations.get(view)!.add(dispose);
        }
        if (views.some((view) => view.registerKeyboardHandlers)) {
          router.startListener();
          lifecycle.add(() => router.stopListener());
        }
      }
      for (const name of [
        PlatformEventName.Click,
        PlatformEventName.DoubleClick,
        PlatformEventName.MouseDown,
        PlatformEventName.MouseMove,
        PlatformEventName.MouseUp,
        PlatformEventName.MouseLeave,
      ]) {
        if (views.some((view) => typeof Reflect.get(view, getViewHandlerName(name)) === 'function'))
          lifecycle.add(context.addEventListener(name, (event) => core.dispatchInput(name, event)));
      }
      lifecycle.add(
        platform.observeResize(context.getRoot(), (size) => {
          if (size.width > 0 && size.height > 0)
            commands.run(ResizeBoardViewportCommand, { ...size, rasterScale: context.getRasterScale() });
        }),
      );
    }
    let tearingDown = false;
    lifecycle.add(() => {
      tearingDown = true;
      business.beginTeardown();
    });
    business.initialize();
    core.initialize();
    for (const view of views) view.initialize?.(setup);
    initialized = true;
    commands.run(RenderBoardCommand, undefined);
    for (const view of views) view.start?.(setup);
    business.start();
    const assertViewWrite = () => {
      if (!tearingDown && !commands.isExecuting()) throw new SearError('Board views require a command.');
    };
    for (const view of views) ViewExtensionBase.prototype.enforceRuntimeWriteBoundary.call(view, assertViewWrite);
    sealSheetContributionWrites(extensions, assertViewWrite);
    embeddedViews.enforceWriteBoundary(assertViewWrite);
    core.enforceViewBoundary(assertViewWrite, coreToken);
    business.seal();
    options.onCreated?.(editor);
    business.sealCommands();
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
