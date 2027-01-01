import { RenderInvalidationPlugin, ViewportPlugin, ZoomPlugin } from '@searsuite/sear-render-scroll';
import { ShortcutPlugin, PointerCapture } from '@searsuite/sear-render-input';
import { ReadBoardHistoryStatusQuery, UndoBoardCommand, RedoBoardCommand } from '@searsuite/sear-assembly-board';
import { bindHistoryActions } from '../PresentationInfrastructure';
import { assembleViews } from '../ViewAssembly';
import { sealViewWrites } from '../sealViewWrites';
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
import { assembleEditor, installPresentationPlugin, type PresentationPluginOptions } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { SearError } from '@searsuite/sear-foundation-error';
import { type Platform, PlatformEventName } from '@searsuite/sear-foundation-platform';
import { getViewHandlerName, ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import { PointerPlugin } from '@searsuite/sear-render-cursor';
import { type NodeProperties } from '@searsuite/sear-render-node';
import { BoardView, type BoardViewImplementation, type BoardViewSetupContext } from './BoardView';
import {
  EmbeddedEditorViewRegistry,
  type EmbeddedEditorReference,
  RenderContext, snapshotRenderViewport,
} from '@searsuite/sear-render-context';
import { FrameDirtyTracker, Tree } from '@searsuite/sear-render-node';
import { registerSceneGraph } from '../registerSceneGraph';
import { registerPresentationInfrastructure, type PresentationAdapters } from '../PresentationInfrastructure';
import { BoardPanPlugin } from './runtimePlugin/pan/BoardPanPlugin';
import {
  BoardCameraObservation,
  PanBoardCameraCommand,
  ReadBoardCameraQuery,
  RenderBoardCommand,
  ResizeBoardViewportCommand,
  ZoomBoardCameraCommand,
  type BoardViewport,
} from './BoardViewCommands';

const RenderBoardCommitCommand = defineCommand<'board', void, void>('board.render.commit');

export interface BoardEditorConfiguration extends PresentationPluginOptions, Omit<BoardKernelConfiguration, 'adapters'> {
  /** Supply the platform, input adapters and render context factory for this mount. */
  readonly adapters: BoardKernelConfiguration['adapters'] & PresentationAdapters & {
    createRenderContext(platform: Platform): RenderContext;
  };
  /** Initial logical size and backing density of the Board surface. */
  readonly viewport: BoardViewport;
  /** Optional camera position and zoom to apply when the presentation mounts. */
  readonly camera?: BoardCameraState;
  /** Presentation contributions selected independently of business plugins. */
  readonly viewExtensions?: readonly BoardViewImplementation[];
  /** Parent resource chain used to reject cycles when embedding editors. */
  readonly ancestry?: readonly EmbeddedEditorReference[];
  /** Nested viewports are controlled by their parent instead of resize observation. */
  readonly renderOnly?: boolean;
}

/** Assembles Board presentation on top of the same business kernel as Headless. */
export function createBoardEditor(options: BoardEditorConfiguration): BoardEditor {
  return assembleEditor((container, lifecycle) => {
    const business = prepareBoardKernel(container, lifecycle, options);
    const { editor, runtime } = business;
    const { platform } = runtime;
    const { commands, queries, observations } = editor;
    const context = options.adapters.createRenderContext(platform);
    const viewport = snapshotRenderViewport(options.viewport, 'Board');
    context.initialize(viewport.rasterScale);
    context.resize(viewport.width, viewport.height, viewport.rasterScale);
    const camera = new BoardCamera(options.camera);
    const embeddedViews = new EmbeddedEditorViewRegistry();
    container.registerBorrowedInstance(EmbeddedEditorViewRegistry.symbol, embeddedViews);
    container.registerBorrowedInstance(RenderContext.symbol, context);
    const sealPresentation = registerPresentationInfrastructure(container, lifecycle, context.getRoot(), options);
    const pointer = container.resolve<PointerPlugin>(PointerPlugin.symbol);
    const extensions = new ViewExtensionRegistry<SearCoreBoard, NodeProperties, BoardPresentationExtension>();
    container.registerBorrowedInstance(ViewExtensionRegistry.symbol, extensions);
    const implementations = options.viewExtensions ?? [];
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
    const listeners = new Set<(state: BoardCameraState) => void>();
    lifecycle.add(() => listeners.clear());
    const invalidation = container.resolve<RenderInvalidationPlugin>(RenderInvalidationPlugin.symbol).register({
      key: 'board.scene', priority: 0,
      render: () => {
        core.render();
        pointer.refresh();
      },
    });
    lifecycle.add(() => invalidation.dispose());
    const paint = () => invalidation.renderNow();
    const zoomPlugin = container.resolve<ZoomPlugin>(ZoomPlugin.symbol);
    const zoomKey = 'board.camera';
    lifecycle.add(zoomPlugin.register({
      key: zoomKey, priority: 0, ...BoardCamera.limits, step: 0.1,
      read: () => camera.read().zoom,
      apply: (zoom, anchor) => {
        const { width, height } = core.readFrame().viewport;
        commands.run(ZoomBoardCameraCommand, { zoom, anchor: anchor ?? { x: width / 2, y: height / 2 } });
      },
    }));
    lifecycle.add(container.resolve<ShortcutPlugin>(ShortcutPlugin.symbol).bind(zoomKey, 10, zoomPlugin.shortcuts));
    function renderFrame(committed: boolean): void {
      if (committed) core.onCommit();
      core.reconcile(queries.run(ReadBoardDocumentQuery, undefined));
      paint();
    }
    commands.register(RenderBoardCommand, () => renderFrame(false));
    commands.register(RenderBoardCommitCommand, () => renderFrame(true));
    function publishCamera(): void {
      paint();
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
      if (zoom <= 0) throw new SearError('Invalid Board zoom.', { zoom });
      const previous = camera.read().zoom;
      camera.zoom(zoomPlugin.normalize(zoomKey, zoom), anchor);
      if (previous !== camera.read().zoom) zoomPlugin.publish(zoomKey);
      publishCamera();
    });
    commands.register(ResizeBoardViewportCommand, (size) => {
      core.resize(size);
      paint();
    });
    queries.register(ReadBoardCameraQuery, () => camera.read());
    if (commands.has(UndoBoardCommand)) bindHistoryActions(container, lifecycle, {
      read: () => queries.run(ReadBoardHistoryStatusQuery, undefined),
      undo: () => commands.run(UndoBoardCommand, undefined),
      redo: () => commands.run(RedoBoardCommand, undefined),
    });
    installPresentationPlugin(container, BoardPanPlugin, {
      commands,
      viewportHeight: () => core.readFrame().viewport.height,
    }, lifecycle);
    const assembly = assembleViews<BoardView, BoardViewSetupContext, BoardViewSetupContext>(
      container, lifecycle, options, extensions, implementations, BoardView,
    );
    const { views } = assembly;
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
      for (const factory of view.registerEmbeddedViews?.() ?? []) assembly.own(view, embeddedViews.register(factory));
      for (const unit of view.registerConfig()) business.config.registerConfig(unit.key, unit.config);
    }
    assembly.configure(setup, {
      commands, queries, observations, session: runtime.session, extensions: runtime.extensions,
    });
    let initialized = false;
    lifecycle.add(
      business.kernel.subscribe(() => {
        if (initialized) commands.run(RenderBoardCommitCommand, undefined);
      }),
    );
    let tearingDown = false;
    business.initialize();
    core.initialize();
    assembly.initialize(setup);
    initialized = true;
    commands.run(RenderBoardCommand, undefined);
    assembly.start(setup, business);
    if (!options.renderOnly) {
      const capture = container.resolve<PointerCapture>(PointerCapture.symbol);
      if (capture.listenStart) lifecycle.add(capture.listenStart(({ view, shiftKey, altKey }, pointerId) =>
        pointer.dispatchInput({ kind: 'down', pointerId, button: 0, position: view, shiftKey, altKey })));
      for (const [name, kind] of [
        [PlatformEventName.Click, 'click'],
        [PlatformEventName.DoubleClick, 'dblclick'],
        [PlatformEventName.MouseDown, 'down'],
        [PlatformEventName.MouseMove, 'move'],
        [PlatformEventName.MouseUp, 'up'],
        [PlatformEventName.MouseLeave, 'leave'],
      ] as const) {
        const dispatch = views.some((view) => typeof Reflect.get(view, getViewHandlerName(name)) === 'function');
        const track = name === PlatformEventName.MouseMove || name === PlatformEventName.MouseLeave;
        const route = kind !== 'down' || !capture.listenStart;
        if (!dispatch && !track && !(route && pointer.handles(kind))) continue;
        lifecycle.add(context.addEventListener(name, (event) => {
          if (name === PlatformEventName.MouseLeave) pointer.leave();
          else if (track) pointer.update({ x: event.offsetX, y: event.offsetY });
          if (route && pointer.handles(kind) && pointer.dispatchInput({
            kind, position: { x: event.offsetX, y: event.offsetY }, button: event.button,
            shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
          })) return;
          if (dispatch) core.dispatchInput(name, event);
        }));
      }
      lifecycle.add(container.resolve<ViewportPlugin>(ViewportPlugin.symbol).register({
        key: 'board.viewport', priority: 0, current: () => core.readFrame().viewport,
        resize: (size) => commands.run(ResizeBoardViewportCommand, { ...size, rasterScale: context.getRasterScale() }),
      }));
    }
    lifecycle.add(() => {
      tearingDown = true;
      business.beginTeardown();
    });
    const assertViewWrite = () => {
      if (!tearingDown && !commands.isExecuting()) throw new SearError('Board views require a command.');
    };
    sealViewWrites(extensions, assertViewWrite);
    sealPresentation(assertViewWrite);
    embeddedViews.enforceWriteBoundary(assertViewWrite);
    core.enforceViewBoundary(assertViewWrite, coreToken);
    business.seal();
    options.onCreated?.(editor);
    business.sealCommands();
    return editor;
  });
}
