import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

/** Optional host projection for work priority and viewport-dependent functions. */
export interface SheetFormulaPriorityProvider {
  readRange(): {
    readonly startRow: number;
    readonly endRow: number;
    readonly startCol: number;
    readonly endCol: number;
  };
  readOrigin(): { readonly row: number; readonly col: number };
  subscribe(listener: () => void): () => void;
}

/** Owns an optional work-priority projection without constructing a view. */
@Injectable()
export class SheetFormulaPriority {
  public static readonly symbol = Symbol.for('SheetFormulaPriority');
  #provider: SheetFormulaPriorityProvider | undefined;
  readonly #pending = new Set<(provider: SheetFormulaPriorityProvider) => void>();

  /** A visual host is assembled after the kernel may already have resolved its scheduler. */
  public bind(provider: SheetFormulaPriorityProvider): void {
    if (this.#provider) throw new SearError('Sheet formula priority is already bound.');
    this.#provider = Object.freeze({
      readRange: provider.readRange.bind(provider),
      readOrigin: provider.readOrigin.bind(provider),
      subscribe: provider.subscribe.bind(provider),
    });
    for (const attach of this.#pending) attach(this.#provider);
    this.#pending.clear();
  }

  /** Accept subscriptions in either assembly order. Headless has no host to subscribe to. */
  public subscribe(listener: () => void): () => void {
    if (this.#provider) return this.#provider.subscribe(listener);
    let release: (() => void) | undefined;
    const attach = (provider: SheetFormulaPriorityProvider) => {
      release = provider.subscribe(listener);
    };
    this.#pending.add(attach);
    return () => {
      this.#pending.delete(attach);
      release?.();
      release = undefined;
    };
  }

  /** Reads the optional host work-priority projection. */
  public read(): SheetFormulaPriorityProvider | undefined {
    return this.#provider;
  }
}
