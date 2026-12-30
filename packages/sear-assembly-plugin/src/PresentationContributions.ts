import { SearError } from '@searsuite/sear-foundation-error';

/** Independently owned registration, scoped to one mounted presentation. */
export interface PresentationContribution {
  readonly key: string | symbol;
  readonly priority: number;
}

/**
 * Maintains a stable snapshot for input and render paths. A newer registration
 * shadows its own key until released. Other keys compete by priority, then recency.
 */
export class PresentationContributions<T extends PresentationContribution> {
  readonly #entries: T[] = [];
  readonly #onChanged: (() => void) | undefined;
  #ordered: readonly T[] = Object.freeze([]);
  #assertWrite: (() => void) | undefined;

  public constructor(onChanged?: () => void) {
    this.#onChanged = onChanged;
  }

  /** Reading and iterating do not sort or allocate a new list. */
  public get ordered(): readonly T[] {
    return this.#ordered;
  }

  /** Apply the host's command and teardown boundary after initial assembly. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    if (this.#assertWrite) throw new SearError('Presentation contribution boundary already installed.');
    this.#assertWrite = assertWrite;
  }

  /** Registers one contribution, with independent, idempotent cleanup. */
  public register(entry: T): () => void {
    this.#assertWrite?.();
    if (!entry || (typeof entry.key !== 'symbol' && (typeof entry.key !== 'string' || !entry.key.trim())))
      throw new SearError('A presentation contribution requires a key.');
    if (!Number.isFinite(entry.priority)) throw new SearError('Presentation priority must be finite.');
    const owned = Object.freeze({ ...entry });
    this.#entries.push(owned);
    this.#reorder();
    try {
      this.#onChanged?.();
    } catch (error) {
      const index = this.#entries.indexOf(owned);
      if (index >= 0) this.#entries.splice(index, 1);
      this.#reorder();
      throw error;
    }
    return () => {
      const index = this.#entries.indexOf(owned);
      if (index < 0) return;
      this.#assertWrite?.();
      this.#entries.splice(index, 1);
      if (!this.#ordered.includes(owned)) return;
      this.#reorder();
      this.#onChanged?.();
    };
  }

  /** Drops all owners without notifying features that are already tearing down. */
  public clear(): void {
    this.#entries.length = 0;
    this.#ordered = Object.freeze([]);
  }

  #reorder(): void {
    const keys = new Set<string | symbol>();
    const live: T[] = [];
    for (let i = this.#entries.length - 1; i >= 0; i--) {
      const entry = this.#entries[i];
      if (keys.has(entry.key)) continue;
      keys.add(entry.key);
      live.push(entry);
    }
    this.#ordered = Object.freeze(live.sort((left, right) => right.priority - left.priority));
  }
}
