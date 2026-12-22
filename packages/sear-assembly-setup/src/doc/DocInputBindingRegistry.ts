import { type DocSelectionPoint } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  type KeyboardRouterHandlers,
  type TextInputHandlers,
  type TextClipboardHandlers,
} from '@searsuite/sear-render-input';
import { type TextInputEvent } from '@searsuite/sear-domain-commands';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { DocKeyboardHandlerScope, type DocPointerInput } from './DocViewCapabilities';

/** Native input contributions owned by an embedded presentation. */
export interface DocEmbeddedInputOwner {
  readonly isActive: () => boolean;
  readonly text?: TextInputHandlers;
  readonly keyboard?: KeyboardRouterHandlers;
  readonly clipboard?: TextClipboardHandlers;
  readonly getCaret?: () => CoordinatePoint | undefined;
}

/** A visual container publishes logical selection points in the outer document. */
export type DocSelectionPointResolver = (pointer: DocPointerInput) => DocSelectionPoint | undefined;

/** Registry that lets multiple document plugins contribute handlers to single-subscription input adapters. */
@Injectable()
export class DocInputBindingRegistry {
  /** DI token for resolving the input binding registry. */
  public static readonly symbol = Symbol.for('DocInputBindingRegistry');

  readonly #textHandlers = new Set<TextInputHandlers>();
  readonly #keyboardHandlers = new Map<KeyboardRouterHandlers, DocKeyboardHandlerScope>();
  readonly #keyboardChanges = new Set<() => void>();
  readonly #embeddedInputOwners = new Set<DocEmbeddedInputOwner>();
  readonly #selectionPoints = new Set<DocSelectionPointResolver>();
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
  public registerKeyboardHandlers(
    handlers: KeyboardRouterHandlers,
    scope = DocKeyboardHandlerScope.FocusedContent,
  ): () => void {
    this.#assertWritable();
    const registered = Object.freeze({ ...handlers });
    this.#keyboardHandlers.set(registered, scope);
    this.#publishKeyboardChanges();
    return this.#unregisterKeyboardHandlers.bind(this, registered);
  }

  /** Lets an embedded view claim native input and contribute its own handlers. */
  public registerEmbeddedInputOwner(owner: DocEmbeddedInputOwner): () => void {
    this.#assertWritable();
    const registered = Object.freeze({
      ...owner,
      text: Object.freeze({ ...owner.text }),
      keyboard: Object.freeze({ ...owner.keyboard }),
      clipboard: Object.freeze({ ...owner.clipboard }),
    });
    this.#embeddedInputOwners.add(registered);
    this.#publishKeyboardChanges();
    return () => {
      if (!this.#embeddedInputOwners.has(registered)) return;
      this.#assertWritable(true);
      this.#embeddedInputOwners.delete(registered);
      this.#publishKeyboardChanges();
    };
  }

  /** Registers a container's hit-test projection into the common document selection protocol. */
  public registerSelectionPoint(resolver: DocSelectionPointResolver): () => void {
    this.#assertWritable();
    this.#selectionPoints.add(resolver);
    return () => {
      if (!this.#selectionPoints.has(resolver)) return;
      this.#assertWritable(true);
      this.#selectionPoints.delete(resolver);
    };
  }

  /** Reads a logical point from a mounted container before falling back to text hit testing. */
  public resolveSelectionPoint(pointer: DocPointerInput): DocSelectionPoint | undefined {
    for (const resolve of this.#selectionPoints) {
      const point = resolve(pointer);
      if (point) return point;
    }
    return undefined;
  }

  /** Returns the active embedded input contribution, if any. */
  public getEmbeddedInputOwner(): DocEmbeddedInputOwner | undefined {
    for (const owner of this.#embeddedInputOwners) if (owner.isActive()) return owner;
    return undefined;
  }

  /** Reports whether native input belongs to an embedded view. */
  public hasEmbeddedInputOwner(): boolean {
    return this.getEmbeddedInputOwner() !== undefined;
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
    const contributions = [
      ...this.#keyboardHandlers.keys(),
      ...[...this.#embeddedInputOwners].map((owner) => owner.keyboard ?? {}),
    ];
    for (const registered of contributions) {
      for (const key of Object.keys(registered)) {
        if (Reflect.get(handlers, key) || typeof Reflect.get(registered, key) !== 'function') continue;
        Reflect.set(handlers, key, (...args: unknown[]) => {
          const owner = this.getEmbeddedInputOwner();
          const docHandlers = [...this.#keyboardHandlers].filter(([contribution, scope]) =>
            (!owner || scope === DocKeyboardHandlerScope.Editor) && typeof Reflect.get(contribution, key) === 'function',
          );
          const results: unknown[] = [];
          for (const [contribution] of docHandlers) {
            results.push(Reflect.apply(Reflect.get(contribution, key), contribution, args));
          }
          // Editor-wide contributions may decline an action (e.g. Escape when no gesture is active).
          if (owner && results.every((result) => result === false)) {
            const callback: unknown = Reflect.get(owner.keyboard ?? {}, key);
            return typeof callback === 'function' ? Reflect.apply(callback, owner.keyboard, args) : false;
          }
          if (results.some((result) => result === true)) return true;
          if (results.every((result) => result === false)) return false;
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
    this.#selectionPoints.clear();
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
    const owner = this.getEmbeddedInputOwner();
    if (owner) {
      owner.text?.onTextInput?.(event);
      return;
    }
    for (const handler of this.#textHandlers) handler.onTextInput?.(event);
  }

  #dispatchTextDelete(): void {
    const owner = this.getEmbeddedInputOwner();
    if (owner) {
      owner.text?.onDelete?.();
      return;
    }
    for (const handler of this.#textHandlers) handler.onDelete?.();
  }
}
