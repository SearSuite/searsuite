type Dispose = () => void;

/** An editor-local registry can transfer ownership of registrations without replacing the injected instance. */
export abstract class ScopedRegistry {
  #collect: ((release: Dispose) => void) | undefined;

  /** Capture only synchronous registrations made by this contribution, restoring any outer scope on failure. */
  public collectRegistrations(collect: (release: Dispose) => void, contribute: () => void): void {
    const previous = this.#collect;
    this.#collect = collect;
    try {
      contribute();
    } finally {
      this.#collect = previous;
    }
  }

  /** Keep the original idempotent disposer available to the registering feature. */
  protected recordRegistration(release: Dispose): Dispose {
    this.#collect?.(release);
    return release;
  }
}
