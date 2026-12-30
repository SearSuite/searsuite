import {
  EditorLifecycleStack, installPresentationPlugins, registerPluginContributions,
  type PluginImplementation, type PresentationPluginOptions,
} from '@searsuite/sear-assembly-plugin';
import type { Container } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

interface Registry<View> {
  register(view: View): () => void;
  getAll(): readonly object[];
  subscribeRemovals(listener: (view: object) => void): () => void;
  destroy(): void;
}

interface ViewHooks<Setup, Runtime> {
  destroyView?(): void;
  configure?(setup: Setup): void;
  initialize?(context: Runtime): void;
  start?(context: Runtime): void;
}

/** Shared mount for all presentation families. The registry owns each successfully registered view. */
export function assembleViews<View extends ViewHooks<Setup, Runtime>, Setup, Runtime>(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: PresentationPluginOptions,
  registry: Registry<View>,
  implementations: readonly PluginImplementation<View>[],
  type?: { readonly prototype: View; readonly name: string },
  installDefaults?: () => void,
) {
  const presentation = new EditorLifecycleStack();
  lifecycle.add(() => presentation.dispose());
  const views: View[] = [];
  const removed = new WeakSet<object>();
  const isActive = (view: object) => !removed.has(view);
  const resources = new Map<object, EditorLifecycleStack>();
  const owned = new EditorLifecycleStack();
  lifecycle.add(() => owned.dispose());
  lifecycle.add(registry.subscribeRemovals((view) => {
    removed.add(view);
    const index = views.findIndex((entry) => entry === view);
    if (index !== -1) views.splice(index, 1);
    const stack = resources.get(view);
    resources.delete(view);
    stack?.dispose();
  }));
  lifecycle.add(() => registry.destroy());
  const own = (view: object, release: () => void) => {
    // A contribution can remove itself before its registration hook returns.
    if (!isActive(view)) {
      release();
      return;
    }
    let stack = resources.get(view);
    if (!stack) {
      stack = new EditorLifecycleStack();
      resources.set(view, stack);
      owned.add(stack.dispose.bind(stack));
    }
    stack.add(release);
  };
  try {
    installPresentationPlugins(container, presentation, options, implementations);
    installDefaults?.();
    for (const { symbol } of implementations) {
      const view = container.resolve<View>(symbol);
      if (!isActive(view)) continue;
      if (type && !Object.prototype.isPrototypeOf.call(type.prototype, view))
        throw new SearError('Invalid presentation extension.', { expected: type.name, symbol: String(symbol) });
      registry.register(view);
      views.push(view);
    }
  } catch (error) {
    // DI may also have constructed a later view as a dependency of a failing constructor.
    const accounted = new Set(registry.getAll());
    for (const { symbol } of implementations) {
      if (!container.hasSingleton(symbol)) continue;
      const view = container.resolve<View>(symbol);
      if (accounted.has(view) || !isActive(view)) continue;
      accounted.add(view);
      lifecycle.add(() => view.destroyView?.());
    }
    throw error;
  }
  const visit = (run: (view: View) => void) => {
    // Keep iteration stable if the current hook unregisters itself or a later participant.
    for (const view of [...views]) if (isActive(view)) run(view);
  };
  return {
    views,
    own,
    configure(context: Setup, registries: Parameters<typeof registerPluginContributions>[1]): void {
      visit((view) => view.configure?.(context));
      registerPluginContributions(registry.getAll(), registries, { own, isActive });
    },
    initialize(context: Runtime): void {
      visit((view) => view.initialize?.(context));
    },
    start(context: Runtime, business?: { start(): void }): void {
      // A BaseBook starts once in its own assembly, even when it has several simultaneous presentations.
      business?.start();
      visit((view) => view.start?.(context));
    },
  };
}
