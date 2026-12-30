import { cloneSessionStateValue } from '@searsuite/sear-assembly-plugin';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { PointerPlugin } from '@searsuite/sear-render-cursor';
import { ViewExtensionRegistry } from '@searsuite/sear-render-event-engine';
import type { NodeProperties } from '@searsuite/sear-render-node';
import { assembleViews } from '../ViewAssembly';
import { sealViewWrites } from '../sealViewWrites';
import { BaseViewport } from './runtimePlugin/viewport/BaseViewport';
import { BaseView, type BaseViewSetupContext } from './BaseView';
import type { BaseBookViewport } from './BaseBookViewCommands';
import { ReadBaseHistoryStatusQuery, UndoBaseCommand, RedoBaseCommand } from '@searsuite/sear-assembly-base';
import { bindHistoryActions } from '../PresentationInfrastructure';
import { QueryRegistry } from '@searsuite/sear-assembly-commands';
import { assembleEditor, installPresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { Scope } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { RenderContext, snapshotRenderViewport } from '@searsuite/sear-render-context';
import { ViewportRenderEngine } from '@searsuite/sear-render-engine';
import { registerSceneGraph } from '../registerSceneGraph';
import { registerPresentationInfrastructure } from '../PresentationInfrastructure';
import { BaseBookConnection } from './BaseBookConnection';
import type { BaseBookEditorConfiguration, BaseBookEditor } from './BaseBookEditor';
import { BaseBookNavigationController } from './runtimePlugin/navigation/BaseBookNavigationController';
import { BaseBookNavigationView } from './runtimePlugin/navigation/BaseBookNavigationView';
import { BaseBookViewCommandBus } from './BaseBookViewCommandBus';
import { ResizeBaseViewportCommand } from './BaseBookViewCommands';
import { bindBaseBookInput } from './bindBaseBookInput';

/** Attaches one independent presentation to an existing BaseBook through its three public channels. */
export function createBaseBookEditor(options: BaseBookEditorConfiguration): BaseBookEditor {
  if (!options.views?.navigation) {
    throw new SearError('Missing BaseBook navigation view.', { option: 'views.navigation' });
  }
  return assembleEditor((container, lifecycle) => {
    let disposing = false;
    container.register(Platform.symbol, options.adapters.platform, Scope.Singleton);
    const platform = container.resolve<Platform>(Platform.symbol);
    const context = options.adapters.createRenderContext(platform);
    container.registerBorrowedInstance(RenderContext.symbol, context);
    registerSceneGraph(container, { x: 0, y: 0, width: 1, height: 1 });
    container.register(ViewportRenderEngine.symbol, ViewportRenderEngine, Scope.Singleton);
    container.registerInstance(BaseBookConnection.symbol, new BaseBookConnection(options));
    container.register(BaseBookViewCommandBus.symbol, BaseBookViewCommandBus, Scope.Singleton);
    container.register(QueryRegistry.symbol, QueryRegistry, Scope.Singleton);
    container.register(BaseBookNavigationView.symbol, options.views.navigation, Scope.Singleton);
    container.register(ObservationRegistry.symbol, ObservationRegistry, Scope.Singleton);
    const registry = new ViewExtensionRegistry<BaseBookViewport, NodeProperties, BaseView>();
    container.registerBorrowedInstance(ViewExtensionRegistry.symbol, registry);
    options.adapters.registerEnvironment?.(container);
    const sealPresentation = registerPresentationInfrastructure(container, lifecycle, context.getRoot(), options);

    const commands = container.resolve<BaseBookViewCommandBus>(BaseBookViewCommandBus.symbol);
    const queries = container.resolve<QueryRegistry>(QueryRegistry.symbol);
    const book = container.resolve<BaseBookConnection>(BaseBookConnection.symbol);
    bindHistoryActions(container, lifecycle, {
      read: () => book.queries.run(ReadBaseHistoryStatusQuery, undefined),
      undo: () => book.commands.run(UndoBaseCommand, undefined),
      redo: () => book.commands.run(RedoBaseCommand, undefined),
    });
    const observations = container.resolve<ObservationRegistry>(ObservationRegistry.symbol);
    const setup: BaseViewSetupContext = {
      container, runtime: {
        book, commands, queries, observations,
        initialViewport: snapshotRenderViewport(options.viewport, 'BaseBook'),
        navigationWidth: options.navigationWidth ?? 240,
        renderOnly: options.renderOnly ?? false,
      },
    };
    installPresentationPlugin(container, BaseViewport, undefined, lifecycle);
    const assembly = assembleViews<BaseView, BaseViewSetupContext, BaseViewSetupContext>(
      container, lifecycle, options, registry, [BaseBookNavigationController, ...options.viewExtensions ?? []], BaseView,
    );
    assembly.configure(setup, setup.runtime);
    assembly.initialize(setup);
    lifecycle.add(() => { disposing = true; });
    const assertRegistration = () => {
      if (!disposing && !commands.isExecuting())
        throw new SearError('BaseBook presentation registration is closed.', { scope: 'baseBookView' });
    };
    const editor: BaseBookEditor = Object.freeze({
      commands: Object.freeze({ run: commands.run.bind(commands) }),
      queries: Object.freeze({ run: queries.run.bind(queries) }),
      observations: Object.freeze({
        subscribe: observations.subscribe.bind(observations), getSnapshot: observations.getSnapshot.bind(observations),
      }),
      destroy: () => lifecycle.dispose(),
    });
    editor.commands.run(ResizeBaseViewportCommand, setup.runtime.initialViewport);
    assembly.start(setup);
    if (!options.renderOnly)
      bindBaseBookInput(editor, context, container.resolve<PointerPlugin>(PointerPlugin.symbol), lifecycle);
    commands.enforceRegistrationBoundary(assertRegistration);
    observations.enforceWriteBoundary(assertRegistration, (run) => commands.runWithoutMutationAuthority(run),
      (value) => cloneSessionStateValue(value));
    sealViewWrites(registry, assertRegistration);
    sealPresentation(assertRegistration);
    queries.enforceWriteBoundary(assertRegistration);
    return editor;
  });
}
