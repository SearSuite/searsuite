import { type TextClipboardHandlers } from './TextClipboardHandlers';
import { SearError } from '@searsuite/sear-foundation-error';
import { Input } from './Input';
import { InputReceiver } from './InputReceiver';
import { type TextInputHandlers } from './TextInputEvent';
import { TextInputKind, type TextInputEvent } from '@searsuite/sear-domain-commands';

/** Routes host text and composition input through portable subscriptions. */
export class TextInput extends Input {
  /** DI token for resolving TextInput. */
  public static readonly symbol: symbol = Symbol.for('TextInput');
  /** Classifies text events within a typed input-action union. */
  public static isTextInput<T extends { readonly kind: string }>(event: T): event is T & TextInputEvent {
    return event.kind === TextInputKind.Text || event.kind === TextInputKind.CompositionUpdate;
  }
  /** Creates a TextInput instance. */
  constructor() {
    super();
  }
  /** Starts forwarding host text and composition events. */
  startListener(): void {
    throw new SearError('TextInput.startListener must be implemented by concrete input adapters.');
  }
  /** Stops forwarding host text and composition events. */
  stopListener(): void {
    throw new SearError('TextInput.stopListener must be implemented by concrete input adapters.');
  }
  readonly #text = new InputReceiver<TextInputHandlers>();
  readonly #clipboard = new InputReceiver<TextClipboardHandlers>();

  /** Subscribes to text input and composition for the active presentation. */
  public subscribe(handlers: TextInputHandlers): () => void {
    return this.#text.subscribe(handlers);
  }
  /** Receives optional native clipboard events on a separate channel. */
  public subscribeClipboard(handlers: TextClipboardHandlers): () => void {
    return this.#clipboard.subscribe(handlers);
  }

  protected get textHandlers(): TextInputHandlers | undefined {
    return this.#text.current;
  }
  protected get clipboardHandlers(): TextClipboardHandlers | undefined {
    return this.#clipboard.current;
  }

  /** True only for the active native text control created by this adapter. */
  public owns(_target: unknown): boolean { return false; }

  /** Indicates that the host can request a native clipboard copy from a command. */
  public readonly supportsProgrammaticCopy: boolean = false;
  /** Invokes the same copy path as the host's native clipboard event. */
  public requestCopy(): void {}
  /** Updates the position. */
  setPosition(_x: number, _y: number): void {
    // no-op by default; WebTextInput overrides to move the hidden input
  }
  /** Restores focus to the hidden host text-input surface. */
  refocus(): void {
    // no-op by default; WebTextInput overrides to restore focus
  }
}
