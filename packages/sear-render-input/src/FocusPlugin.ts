import { PluginKey, PresentationPlugin, PresentationContributions, type PresentationContribution } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { TextInput } from './TextInput';
import type { TextInputHandlers } from './TextInputEvent';

/** Editor-wide actions such as gesture cancellation may explicitly opt out of content focus. */
export const EditorShortcutScope = Symbol('EditorShortcutScope');
export type InputScope = string | symbol;

/** A scope is active while its condition holds, including when no native text field exists. */
export interface FocusContribution extends PresentationContribution {
  readonly when?: () => boolean;
  readonly text?: TextInputHandlers;
}

/** Arbitrates input ownership and routes text/IME without exposing host controls to feature plugins. */
@Injectable()
export class FocusPlugin extends PresentationPlugin {
  public static readonly symbol = Symbol.for('FocusPlugin');
  readonly #owners = new PresentationContributions<FocusContribution>();
  readonly #text = new PresentationContributions<PresentationContribution & { readonly handlers: TextInputHandlers }>();
  readonly #input: TextInput | undefined;

  public constructor(@Inject(TextInput.symbol, { optional: true }) input?: TextInput) {
    super(new PluginKey('FocusPlugin'));
    this.#input = input;
  }

  protected onInitialize(): () => void {
    const unsubscribe = this.#input?.subscribe({
      onTextInput: (event) => this.#dispatch((handlers) => handlers.onTextInput?.(event)),
      onDelete: () => this.#dispatch((handlers) => handlers.onDelete?.()),
    });
    return () => {
      unsubscribe?.();
      this.#owners.clear();
      this.#text.clear();
    };
  }

  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#owners.enforceRegistrationBoundary(assertWrite);
    this.#text.enforceRegistrationBoundary(assertWrite);
  }

  public register(owner: FocusContribution): () => void {
    if (this.disposed) throw new SearError('Focus plugin has been disposed.');
    return this.#owners.register(owner.text ? { ...owner, text: Object.freeze({ ...owner.text }) } : owner);
  }

  /** Multiple independent observers may handle committed text and composition in the main scope. */
  public registerText(key: InputScope, handlers: TextInputHandlers): () => void {
    if (this.disposed) throw new SearError('Focus plugin has been disposed.');
    return this.#text.register({ key, priority: 0, handlers: Object.freeze({ ...handlers }) });
  }

  public get active(): InputScope | undefined {
    return this.#current()?.key;
  }

  public isActive(scope?: InputScope): boolean {
    return scope === EditorShortcutScope || scope === this.active;
  }

  #current(): FocusContribution | undefined {
    return this.#owners.ordered.find((owner) => owner.when?.() ?? true);
  }

  #dispatch(deliver: (handlers: TextInputHandlers) => void): void {
    const owner = this.#current();
    if (owner) {
      if (owner.text) deliver(owner.text);
      return;
    }
    for (const entry of this.#text.ordered) deliver(entry.handlers);
  }
}
