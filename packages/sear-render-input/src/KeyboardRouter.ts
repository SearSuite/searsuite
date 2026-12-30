import type { DocDeleteIntent, DocNavigationIntent } from '@searsuite/sear-domain-commands';
import { Input } from './Input';
import { InputReceiver } from './InputReceiver';

/** Native adapters normalize modifiers and platform-specific text navigation before dispatch. */
export interface ShortcutEvent {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly repeat?: boolean;
  /** Key release or loss of this host's focus ends a held shortcut without invoking keydown bindings. */
  readonly release?: 'keyup' | 'blur';
  readonly fallback?: boolean;
  readonly text?: { readonly kind: 'navigate'; readonly intent: DocNavigationIntent }
    | { readonly kind: 'delete'; readonly intent: DocDeleteIntent } | null;
}

/** Consume the native event only when a presentation handled the shortcut. */
export type ShortcutReceiver = (event: ShortcutEvent) => boolean;

/** Single host event source. Feature registration and priority belong to ShortcutPlugin. */
export abstract class KeyboardRouter extends Input {
  public static readonly symbol: symbol = Symbol.for('KeyboardRouter');
  readonly #receiver = new InputReceiver<ShortcutReceiver>();

  /** One presentation owns this stream. Features subscribe through its ShortcutPlugin. */
  public subscribe(receiver: ShortcutReceiver): () => void {
    return this.#receiver.subscribe(receiver);
  }

  protected emitShortcut(event: ShortcutEvent): boolean {
    return this.#receiver.current?.(event) ?? false;
  }
}
