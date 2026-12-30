import { Injectable } from '@searsuite/sear-foundation-di';
import { KeyboardRouter, type ShortcutEvent } from '../KeyboardRouter';

/** Keyboard input for presentations driven explicitly by their host. */
@Injectable()
export class HeadlessKeyboardRouter extends KeyboardRouter {
  /** DI token for the editor-local HeadlessKeyboardRouter. */
  public static readonly symbol: symbol = Symbol.for('HeadlessKeyboardRouter');
  #active = false;
  public override startListener(): void { this.#active = true; }
  public override stopListener(): void { this.#active = false; }
  /** Deliver a host-provided key event while listening and report whether it was consumed. */
  public dispatch(event: ShortcutEvent): boolean {
    return this.#active && this.emitShortcut(event);
  }
}
