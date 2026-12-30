import { QueryRegistry } from '@searsuite/sear-assembly-commands';
import { EditorLifecycleStack, installPresentationPlugin, installPresentationPlugins } from '@searsuite/sear-assembly-plugin';
import { Container, Scope } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { RenderContext } from '@searsuite/sear-render-context';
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
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  let disposing = false;
  lifecycle.add(() => container.reset());
  try {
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
    options.adapters.registerEnvironment?.(container);
    const sealPresentation = registerPresentationInfrastructure(container, lifecycle, context.getRoot(), options);

    const commands = container.resolve<BaseBookViewCommandBus>(BaseBookViewCommandBus.symbol);
    const queries = container.resolve<QueryRegistry>(QueryRegistry.symbol);
    installPresentationPlugin(container, BaseBookNavigationController, options.navigationWidth ?? 240, lifecycle);
    installPresentationPlugins(container, lifecycle, options);
    lifecycle.add(() => { disposing = true; });
    const assertRegistration = () => {
      if (!disposing) throw new SearError('BaseBook presentation registration is closed.', { scope: 'baseBookView' });
    };
    commands.enforceRegistrationBoundary(assertRegistration);
    sealPresentation(() => {
      if (!commands.isExecuting()) assertRegistration();
    });
    queries.enforceWriteBoundary(assertRegistration);
    const editor: BaseBookEditor = Object.freeze({
      commands: Object.freeze({ run: commands.run.bind(commands) }),
      queries: Object.freeze({ run: queries.run.bind(queries) }),
      destroy: () => lifecycle.dispose(),
    });
    editor.commands.run(ResizeBaseViewportCommand, options.viewport);
    if (!options.renderOnly) bindBaseBookInput(editor, context, platform, lifecycle);
    return editor;
  } catch (error) {
    lifecycle.dispose();
    throw error;
  }
}
