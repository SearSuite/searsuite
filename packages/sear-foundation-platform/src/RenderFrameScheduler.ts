import { type Platform } from './Platform';

/** Coalesces an editor's presentation requests into one host animation frame. */
export class RenderFrameScheduler {
  #pending: { handle?: number } | undefined;
  #destroyed = false;

  readonly #platform: Platform;
  readonly #render: () => void;

  public constructor(platform: Platform, render: () => void) {
    this.#platform = platform;
    this.#render = render;
  }

  /** Whether a frame is waiting to consume the latest accumulated presentation state. */
  public get pending(): boolean {
    return this.#pending !== undefined;
  }

  /** Schedules a frame only if no frame is already pending. */
  public request(): void {
    if (this.#destroyed || this.#pending) return;
    const pending: { handle?: number } = {};
    this.#pending = pending;
    pending.handle = this.#platform.requestAnimationFrame(() => {
      if (this.#pending !== pending) return;
      this.#pending = undefined;
      try {
        this.#render();
      } catch (error) {
        this.#platform.warn('Editor render frame failed.', error);
      }
    });
  }

  /** Consumes pending work immediately when a render target must be ready synchronously. */
  public flush(): boolean {
    if (!this.pending) return false;
    this.cancel();
    this.#render();
    return true;
  }

  /** Releases a scheduled callback without consuming its accumulated work. */
  public cancel(): void {
    const pending = this.#pending;
    this.#pending = undefined;
    if (pending?.handle !== undefined) this.#platform.cancelAnimationFrame(pending.handle);
  }

  /** Prevents any deferred presentation work from running after editor teardown. */
  public destroy(): void {
    this.#destroyed = true;
    this.cancel();
  }
}
