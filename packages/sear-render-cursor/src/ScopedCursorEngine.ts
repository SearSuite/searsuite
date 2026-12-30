import { CursorEngine } from './CursorEngine';
import type { CursorPlugin } from './CursorPlugin';
import type { CursorToken } from './CursorToken';

/** Forwards the active embedded presentation's winning token to the owning surface as a single claim. */
export class ScopedCursorEngine extends CursorEngine {
  readonly #key = Symbol('embedded-cursor');
  #mounted = false;
  #active = false;
  #token: CursorToken | undefined;
  #release: (() => void) | undefined;

  readonly #host: Pick<CursorPlugin, 'claim'> | undefined;
  readonly #priority: number;

  /** Forward this child surface's cursor at the specified host priority. */
  public constructor(host: Pick<CursorPlugin, 'claim'> | undefined, priority: number) {
    super();
    this.#host = host;
    this.#priority = priority;
  }

  public mount(_target: unknown): void {
    this.#mounted = true;
    this.#present();
  }

  /** Apply the current child cursor when the pointer enters its surface. */
  public activate(): void {
    if (this.#active) return;
    this.#active = true;
    this.#present();
  }

  /** Release the parent's temporary claim when the pointer leaves. */
  public deactivate(): void {
    this.#active = false;
    this.#release?.();
    this.#release = undefined;
  }

  public apply(token: CursorToken): void {
    if (token === this.#token) return;
    this.#token = token;
    this.#present();
  }

  public unmount(): void {
    this.deactivate();
    this.#mounted = false;
    this.#token = undefined;
  }

  #present(): void {
    if (!this.#active || !this.#mounted || this.#token === undefined || !this.#host) return;
    const previous = this.#release;
    this.#release = this.#host.claim({ key: this.#key, priority: this.#priority, token: this.#token });
    previous?.();
  }
}
