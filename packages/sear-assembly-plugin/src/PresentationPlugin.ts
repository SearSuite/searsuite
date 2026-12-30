import { registerPluginServices, type PluginImplementation } from './PluginImplementation';
import { type Container } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import type { EditorLifecycleStack } from './EditorLifecycleStack';
import type { PluginKey } from './PluginKey';

/** A plugin owned by one presentation, with no document state or transaction authority. */
export abstract class PresentationPlugin<Context = void> {
  #initialized = false;
  #disposed = false;
  #release: (() => void) | undefined;

  public readonly key: PluginKey;

  protected constructor(key: PluginKey) {
    this.key = key;
  }

  /** Starts the plugin once, after its editor-local dependencies have been registered. */
  public initialize(context: Context): void {
    if (this.#initialized || this.#disposed)
      throw new SearError('Presentation plugin cannot be initialized twice.', { key: this.key.key });
    this.#initialized = true;
    const release = this.onInitialize(context);
    if (release) this.#release = release;
  }

  /** Returns the cleanup for this particular mount. */
  protected abstract onInitialize(context: Context): void | (() => void);

  protected get disposed(): boolean {
    return this.#disposed;
  }

  /** Safe both during explicit editor teardown and when the owning container resets. */
  public dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const release = this.#release;
    this.#release = undefined;
    release?.();
  }
}

/** Installs a single DI-owned plugin using the same lifecycle in every interactive editor. */
export function installPresentationPlugin<Context, T extends PresentationPlugin<Context>>(
  container: Container,
  implementation: PluginImplementation<T>,
  context: Context,
  lifecycle?: EditorLifecycleStack,
): T {
  const token = implementation.symbol;
  registerPluginServices(container, [implementation], 'presentation');
  const plugin = container.resolve<T>(token);
  lifecycle?.add(() => plugin.dispose());
  plugin.initialize(context);
  return plugin;
}

/** Optional feature plugins that can be installed unchanged on any presentation. */
export interface PresentationPluginOptions {
  readonly presentationPlugins?: readonly PluginImplementation<PresentationPlugin>[];
}

/** Install feature plugins after shared services, and release them in reverse registration order. */
export function installPresentationPlugins(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: PresentationPluginOptions,
  views: readonly PluginImplementation<unknown>[],
): void {
  const implementations = options.presentationPlugins ?? [];
  // All tokens must exist before either kind of extension contributes services.
  registerPluginServices(container, [...implementations, ...views], 'presentation');
  for (const implementation of implementations) {
    const plugin = container.resolve<PresentationPlugin>(implementation.symbol);
    lifecycle.add(() => plugin.dispose());
    plugin.initialize(undefined);
  }
}
