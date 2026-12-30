import type { DocDeleteIntent, DocNavigationIntent } from '@searsuite/sear-domain-commands';
import { Input } from './Input';
import { InputReceiver } from './InputReceiver';

/** Native adapters normalize modifiers and platform-specific text navigation before dispatch. */
export interface ShortcutEvent {
  /** Logical key after keyboard layout and modifier mapping. */
  readonly key: string;
  /** Physical key location when supplied by the host. */
  readonly code?: string;
  /** Whether Control is pressed. */
  readonly ctrlKey?: boolean;
  /** Whether the system Meta key is pressed. */
  readonly metaKey?: boolean;
  /** Whether Shift is pressed. */
  readonly shiftKey?: boolean;
  /** Whether Alt or Option is pressed. */
  readonly altKey?: boolean;
  /** True for repeated events while the key stays down. */
  readonly repeat?: boolean;
  /** Key release or loss of this host's focus ends a held shortcut without invoking keydown bindings. */
  readonly release?: 'keyup' | 'blur';
  /** Marks a shortcut that a focused native control declined to consume. */
  readonly fallback?: boolean;
  /** Text navigation or deletion intent normalized by the host platform. */
  readonly text?: { readonly kind: 'navigate'; readonly intent: DocNavigationIntent }
    | { readonly kind: 'delete'; readonly intent: DocDeleteIntent } | null;
}

/** Consume the native event only when a presentation handled the shortcut. */
export type ShortcutReceiver = (event: ShortcutEvent) => boolean;

/** Single host event source. Feature registration and priority belong to ShortcutPlugin. */
export abstract class KeyboardRouter extends Input {
  /** DI token for the editor's platform keyboard adapter. */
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
