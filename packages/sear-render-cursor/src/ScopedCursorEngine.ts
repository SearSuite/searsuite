import { CursorEngine } from './CursorEngine';
import { type CursorToken } from './CursorToken';

/** Scopes cursor presentation on a shared host surface to one hovered presentation. */
export class ScopedCursorEngine extends CursorEngine {
  #target: unknown;
  #mounted = false;
  #active = false;
  #presenting = false;
  #token: CursorToken | undefined;
  #override: CursorToken | null = null;

  public constructor(private readonly host: CursorEngine | undefined) {
    super();
  }

  public mount(target: unknown): void {
    this.#target = target;
    this.#mounted = true;
    this.#present();
  }

  public activate(): void {
    this.#active = true;
    this.#present();
  }

  public deactivate(): void {
    this.#active = false;
    if (this.#presenting) this.host?.unmount();
    this.#presenting = false;
  }

  public apply(token: CursorToken): void {
    this.#token = token;
    if (this.#presenting) this.host?.apply(token);
  }

  public override(token: CursorToken | null): void {
    this.#override = token;
    if (this.#presenting) this.host?.override(token);
  }

  public unmount(): void {
    this.deactivate();
    this.#mounted = false;
    this.#target = undefined;
    this.#token = undefined;
    this.#override = null;
  }

  #present(): void {
    if (!this.#active || !this.#mounted || this.#presenting || !this.host) return;
    this.host.mount(this.#target);
    this.#presenting = true;
    if (this.#token !== undefined) this.host.apply(this.#token);
    if (this.#override !== null) this.host.override(this.#override);
  }
}
