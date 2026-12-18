import { assertSheetContributionWrite } from '@searsuite/sear-assembly-plugin';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Shared effect listener ownership, keyed by the feature's discriminant. */
export abstract class CommandEffectRegistry<Effect, Key extends keyof Effect> {
  readonly #listeners = new Map<Effect[Key], Set<(effect: Effect) => void>>();
  readonly #platform: Platform;
  readonly #key: Key;
  readonly #warning: string;
  protected constructor(platform: Platform, key: Key, warning: string) {
    this.#platform = platform;
    this.#key = key;
    this.#warning = warning;
  }
  public register<Kind extends Effect[Key]>(
    kind: Kind,
    handle: (effect: Extract<Effect, Record<Key, Kind>>) => void,
  ): () => void {
    assertSheetContributionWrite(this);
    const listener = (effect: Effect) => handle(effect as Extract<Effect, Record<Key, Kind>>);
    const listeners = this.#listeners.get(kind) ?? new Set();
    listeners.add(listener);
    this.#listeners.set(kind, listeners);
    return () => {
      assertSheetContributionWrite(this);
      listeners.delete(listener);
      if (!listeners.size) this.#listeners.delete(kind);
    };
  }
  /** Delivers independently owned effects after commit. */
  public dispatch(effect: Effect): void {
    for (const handle of this.#listeners.get(effect[this.#key]) ?? []) {
      try {
        handle(effect);
      } catch (error) {
        this.#platform.warn(this.#warning, error);
      }
    }
  }
  public destroy(): void {
    assertSheetContributionWrite(this);
    this.#listeners.clear();
  }
}
