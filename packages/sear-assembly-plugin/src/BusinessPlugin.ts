import { type Container } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Plugin } from './Plugin';
import type { EditorLifecycleStack } from './EditorLifecycleStack';
import type { SessionStateRegistry } from './SessionStateRegistry';

interface RuntimeContext {
  readonly runtime: {
    readonly commands: unknown;
    readonly queries: unknown;
    readonly observations: unknown;
    readonly session: SessionStateRegistry;
    readonly extensions: unknown;
  };
}

/** Business hooks share one contract without giving a feature another editor's command authority. */
export abstract class BusinessPlugin<State, Setup, Context extends RuntimeContext> extends Plugin<State> {
  /** Bind editor-local dependencies before constructing any business plugins. */
  public static registerServices?(context: { readonly container: Container }): void;
  /** Register the typed commands that own this feature's writes. */
  public registerCommands?(commands: Context['runtime']['commands']): void;
  /** Expose read-only projections through the editor's query registry. */
  public registerQueries?(queries: Context['runtime']['queries']): void;
  /** Register snapshots and change subscriptions for consumers of this feature. */
  public registerObservations?(observations: Context['runtime']['observations']): void;
  /** Contribute local state to capture and restore when the editor remounts. */
  public registerSessionState?(registry: SessionStateRegistry): void;
  /** Publish services that other features can resolve during assembly. */
  public registerCapabilities?(registry: Context['runtime']['extensions']): void;
  /** Read the domain setup options and prepare this plugin's dependencies. */
  public configure?(context: Setup): void;
  /** Initialize the feature after the editor has registered its contributions. */
  public initialize?(context: Context): void;
  /** Start subscriptions after all participating plugins finish initialization. */
  public start?(context: Context): void;
  /** Release editor-owned resources during teardown, including partial setup. */
  public onEditorDestroy?(context: Context): void;
}

interface BusinessHooks<Context> {
  initialize?(context: Context): void;
  start?(context: Context): void;
  onEditorDestroy?(context: Context): void;
}

/** Dispatch initialization and start once and release every participant even if one teardown fails. */
export function businessPluginLifecycle<Context>(
  lifecycle: EditorLifecycleStack,
  context: Context,
) {
  const plugins: BusinessHooks<Context>[] = [];
  let initialized = false;
  let started = false;
  return {
    /** Adopt as soon as DI resolves the owner, before registration or later constructors can fail. */
    register(plugin: BusinessHooks<Context>, activate = true): void {
      if (initialized) throw new SearError('Business plugin registration is closed.');
      lifecycle.add(() => plugin.onEditorDestroy?.(context));
      if (activate) plugins.push(plugin);
    },
    initialize(): void {
      if (initialized) return;
      initialized = true;
      for (const plugin of plugins) plugin.initialize?.(context);
    },
    start(): void {
      if (started) return;
      if (!initialized) throw new SearError('Business plugins must initialize before start.');
      started = true;
      for (const plugin of plugins) plugin.start?.(context);
    },
  };
}
