import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { type KeyboardRouterHandlers, type TextInputHandlers } from '@searsuite/sear-render-input';
import { type TextInputEvent } from '@searsuite/sear-domain-commands';

/** Registry that lets multiple document plugins contribute handlers to single-subscription input adapters. */
@Injectable()
export class DocInputBindingRegistry {
  /** DI token for resolving the input binding registry. */
  public static readonly symbol = Symbol.for('DocInputBindingRegistry');

  readonly #textHandlers = new Set<TextInputHandlers>();
  readonly #keyboardHandlers = new Set<KeyboardRouterHandlers>();
  readonly #keyboardChanges = new Set<() => void>();
  readonly #embeddedInputOwners = new Set<() => boolean>();
  #isCommandExecuting: (() => boolean) | null = null;
  #isTearingDown: (() => boolean) | null = null;
  #destroyed = false;

  /** Closes registration changes after editor startup. */
  public enforceCommandBoundary(isCommandExecuting: () => boolean, isTearingDown: () => boolean): void {
    if (this.#isCommandExecuting) throw new SearError('Doc input binding command boundary is already installed.');
    this.#isCommandExecuting = isCommandExecuting;
    this.#isTearingDown = isTearingDown;
    Object.freeze(this);
  }

  #assertWritable(allowTeardown = false): void {
    if (this.#destroyed) throw new SearError('Doc input bindings have been destroyed.');
    if (this.#isCommandExecuting && !this.#isCommandExecuting() && !(allowTeardown && this.#isTearingDown?.())) {
      throw new SearError('Doc input bindings must change through editor.commands.run(...).');
    }
  }

  /** Adds text-input handlers and returns a disposer. */
  public registerTextHandlers(handlers: TextInputHandlers): () => void {
    this.#assertWritable();
    const registered = Object.freeze({ ...handlers });
    this.#textHandlers.add(registered);
    return this.#unregisterTextHandlers.bind(this, registered);
  }

  /** Adds keyboard-action handlers and returns a disposer. */
  public registerKeyboardHandlers(handlers: KeyboardRouterHandlers): () => void {
    this.#assertWritable();
    const registered = Object.freeze({ ...handlers });
    this.#keyboardHandlers.add(registered);
    this.#publishKeyboardChanges();
    return this.#unregisterKeyboardHandlers.bind(this, registered);
  }

  /** Lets an embedded view claim native input while it has a local selection. */
  public registerEmbeddedInputOwner(isActive: () => boolean): () => void {
    this.#assertWritable();
    this.#embeddedInputOwners.add(isActive);
    return () => {
      if (!this.#embeddedInputOwners.has(isActive)) return;
      this.#assertWritable(true);
      this.#embeddedInputOwners.delete(isActive);
    };
  }

  /** Reports whether native input belongs to an embedded view. */
  public hasEmbeddedInputOwner(): boolean {
    for (const isActive of this.#embeddedInputOwners) if (isActive()) return true;
    return false;
  }

  /** Creates the composed text handlers passed to the host text adapter. */
  public createTextHandlers(): TextInputHandlers {
    return {
      onTextInput: this.#dispatchTextInput.bind(this),
      onDelete: this.#dispatchTextDelete.bind(this),
    };
  }

  /** Creates the composed keyboard handlers passed to the host keyboard adapter. */
  public createKeyboardHandlers(): KeyboardRouterHandlers {
    const handlers: KeyboardRouterHandlers = {};
    for (const registered of this.#keyboardHandlers) {
      for (const key of Object.keys(registered)) {
        if (Reflect.get(handlers, key) || typeof Reflect.get(registered, key) !== 'function') continue;
        Reflect.set(handlers, key, (...args: unknown[]) => {
          if (this.hasEmbeddedInputOwner()) return false;
          const results: unknown[] = [];
          for (const contribution of this.#keyboardHandlers) {
            const callback: unknown = Reflect.get(contribution, key);
            if (typeof callback === 'function') results.push(Reflect.apply(callback, contribution, args));
          }
          if (results.some((result) => result === true)) return true;
          if (results.length && results.every((result) => result === false)) return false;
          return undefined;
        });
      }
    }
    return handlers;
  }

  /** Observes the supported keyboard action set, including later extension registration and removal. */
  public observeKeyboardBindings(listener: () => void): () => void {
    this.#keyboardChanges.add(listener);
    return () => {
      this.#keyboardChanges.delete(listener);
    };
  }

  #publishKeyboardChanges(): void {
    for (const listener of this.#keyboardChanges) listener();
  }

  /** Removes every registered handler. */
  public clear(): void {
    this.#assertWritable(true);
    this.#textHandlers.clear();
    this.#keyboardHandlers.clear();
    this.#embeddedInputOwners.clear();
    this.#publishKeyboardChanges();
    this.#keyboardChanges.clear();
    this.#destroyed = true;
  }

  #unregisterTextHandlers(handlers: TextInputHandlers): void {
    if (!this.#textHandlers.has(handlers)) return;
    this.#assertWritable(true);
    this.#textHandlers.delete(handlers);
  }

  #unregisterKeyboardHandlers(handlers: KeyboardRouterHandlers): void {
    if (!this.#keyboardHandlers.has(handlers)) return;
    this.#assertWritable(true);
    this.#keyboardHandlers.delete(handlers);
    this.#publishKeyboardChanges();
  }

  #dispatchTextInput(event: TextInputEvent): void {
    if (this.hasEmbeddedInputOwner()) return;
    for (const handler of this.#textHandlers) handler.onTextInput?.(event);
  }

  #dispatchTextDelete(): void {
    if (this.hasEmbeddedInputOwner()) return;
    for (const handler of this.#textHandlers) handler.onDelete?.();
  }
}
