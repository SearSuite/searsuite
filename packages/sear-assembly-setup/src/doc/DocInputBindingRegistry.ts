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

/** Returns true for every move after the contribution claims the current text-selection gesture. */
export type DocSelectionDragHandler = (pointer: DocPointerInput) => boolean;

/** Chooses the optional selection behavior for a new document pointer gesture. */
export type DocSelectionDragContribution = (pointer: DocPointerInput) => DocSelectionDragHandler | undefined;

/** Registry that lets multiple document plugins contribute handlers to single-subscription input adapters. */
@Injectable()
export class DocInputBindingRegistry {
  /** DI token for resolving the input binding registry. */
  public static readonly symbol = Symbol.for('DocInputBindingRegistry');

  readonly #textHandlers = new Set<TextInputHandlers>();
  readonly #keyboardHandlers = new Map<KeyboardRouterHandlers, DocKeyboardHandlerScope>();
  readonly #keyboardChanges = new Set<() => void>();
  readonly #embeddedInputOwners = new Set<DocEmbeddedInputOwner>();
  readonly #selectionDrags = new Set<DocSelectionDragContribution>();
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

  /** Registers a container-specific selection drag contribution and returns its disposer. */
  public registerSelectionDrag(contribution: DocSelectionDragContribution): () => void {
    this.#assertWritable();
    this.#selectionDrags.add(contribution);
    return () => {
      if (!this.#selectionDrags.has(contribution)) return;
      this.#assertWritable(true);
      this.#selectionDrags.delete(contribution);
    };
  }

  /** Resolves a contribution for this gesture, allowing ordinary text selection until it claims a move. */
  public beginSelectionDrag(pointer: DocPointerInput): DocSelectionDragHandler | undefined {
    for (const contribution of this.#selectionDrags) {
      const handler = contribution(pointer);
      if (handler) return handler;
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
          if (owner && docHandlers.length === 0) {
            const callback: unknown = Reflect.get(owner.keyboard ?? {}, key);
            return typeof callback === 'function' ? Reflect.apply(callback, owner.keyboard, args) : false;
          }
          const results: unknown[] = [];
          for (const [contribution] of docHandlers) {
            results.push(Reflect.apply(Reflect.get(contribution, key), contribution, args));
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
    this.#selectionDrags.clear();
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
