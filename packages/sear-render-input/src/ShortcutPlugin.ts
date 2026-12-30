import { PluginKey, PresentationPlugin, PresentationContributions, type PresentationContribution } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { FocusPlugin, EditorShortcutScope, type InputScope } from './FocusPlugin';
import { KeyboardRouter, type ShortcutEvent } from './KeyboardRouter';
import { createShortcutHandler, type ShortcutHandlers } from './ShortcutBindings';

/** False declines a shortcut so a lower priority feature or the native host can handle it. */
export interface ShortcutContribution extends PresentationContribution {
  /** Required focus owner. Omit to handle shortcuts in the main content. */
  readonly scope?: InputScope;
  /** Recheck the feature's eligibility immediately before dispatch. */
  readonly when?: () => boolean;
  /** Return true to consume this event and prevent lower-priority handling. */
  readonly handle: (event: ShortcutEvent) => boolean;
  /** Clean up a held shortcut even if its focus scope has changed since keydown. */
  readonly release?: (event: ShortcutEvent) => void;
}

/** Routes one host keyboard stream to active features, independent of adapter registration order. */
@Injectable()
export class ShortcutPlugin extends PresentationPlugin {
  /** DI token for the editor-local ShortcutPlugin. */
  public static readonly symbol = Symbol.for('ShortcutPlugin');
  readonly #rules = new PresentationContributions<ShortcutContribution>();
  readonly #focus: FocusPlugin;
  readonly #router: KeyboardRouter | undefined;

  /** Connect the platform keyboard stream to editor-local focus arbitration. */
  public constructor(
    @Inject(FocusPlugin.symbol) focus: FocusPlugin,
    @Inject(KeyboardRouter.symbol, { optional: true }) router?: KeyboardRouter,
  ) {
    super(new PluginKey('ShortcutPlugin'));
    this.#focus = focus;
    this.#router = router;
  }

  protected onInitialize(): () => void {
    const unsubscribe = this.#router?.subscribe((event) => this.dispatch(event));
    try {
      this.#router?.startListener();
    } catch (error) {
      unsubscribe?.();
      this.#router?.stopListener();
      throw error;
    }
    return () => {
      this.#rules.clear();
      unsubscribe?.();
      this.#router?.stopListener();
    };
  }

  /** Require the editor's write permission for later registrations and removals. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#rules.enforceRegistrationBoundary(assertWrite);
  }

  /** Register a shortcut binding and return its cleanup function. */
  public register(contribution: ShortcutContribution): () => void {
    if (this.disposed) throw new SearError('Shortcut plugin has been disposed.');
    if (typeof contribution.handle !== 'function') throw new SearError('A shortcut contribution requires a handler.');
    return this.#rules.register(contribution);
  }

  /** Convenience for features that share the built-in platform-independent key bindings. */
  public bind(key: InputScope, priority: number, handlers: ShortcutHandlers, scope?: InputScope): () => void {
    return this.register({ key, priority, handle: createShortcutHandler(handlers), ...(scope === undefined ? {} : { scope }) });
  }

  /** Offer a key press to eligible bindings or notify all release handlers when a key is released. */
  public dispatch(event: ShortcutEvent): boolean {
    if (this.disposed) return false;
    if (event.release) {
      for (const rule of this.#rules.ordered) rule.release?.(event);
      return false;
    }
    const active = this.#focus.active;
    for (const rule of this.#rules.ordered) {
      if (rule.scope !== EditorShortcutScope && rule.scope !== active) continue;
      if (rule.when && !rule.when()) continue;
      if (rule.handle(event)) return true;
    }
    return false;
  }
}
