import { PluginKey, PresentationPlugin, PresentationContributions, type PresentationContribution } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import type { TextClipboardHandlers, TextClipboardWritePlan } from './TextClipboardHandlers';
import { EditorShortcutScope, FocusPlugin, type InputScope } from './FocusPlugin';
import { ShortcutPlugin } from './ShortcutPlugin';
import { createShortcutHandler } from './ShortcutBindings';
import { TextInput } from './TextInput';

/** Each owner keeps its own serialization, selection semantics and transactional commands. */
export interface ClipboardContribution extends PresentationContribution {
  readonly scope?: InputScope;
  readonly when?: () => boolean;
  readonly handlers: TextClipboardHandlers;
  /** Check ownership again after asynchronous host I/O before committing an edit. */
  readonly shortcuts?: {
    readonly onCopy?: (isCurrent: () => boolean) => void;
    readonly onCut?: (isCurrent: () => boolean) => void;
    readonly onPaste?: (valuesOnly: boolean, isCurrent: () => boolean) => void;
  };
}

/** One clipboard dispatch point for native events, keyboard paths and embedded editors. */
@Injectable()
export class ClipboardPlugin extends PresentationPlugin {
  public static readonly symbol = Symbol.for('ClipboardPlugin');
  readonly #entries = new PresentationContributions<ClipboardContribution>();
  readonly #focus: FocusPlugin;
  readonly #shortcuts: ShortcutPlugin;
  readonly #input: TextInput | undefined;
  #stop: (() => void) | undefined;

  public constructor(
    @Inject(FocusPlugin.symbol) focus: FocusPlugin,
    @Inject(ShortcutPlugin.symbol) shortcuts: ShortcutPlugin,
    @Inject(TextInput.symbol, { optional: true }) input?: TextInput,
  ) {
    super(new PluginKey('ClipboardPlugin'));
    this.#focus = focus;
    this.#shortcuts = shortcuts;
    this.#input = input;
  }

  protected onInitialize(): () => void {
    const stop = this.#shortcuts.register({
      key: this.key.key,
      scope: EditorShortcutScope,
      priority: 50,
      handle: createShortcutHandler({
        onCopy: () => this.#invoke('onCopy'),
        onCut: () => this.#invoke('onCut'),
        onPaste: (valuesOnly) => this.#invoke('onPaste', valuesOnly),
      }),
    });
    return () => {
      this.#entries.clear();
      this.#stop?.();
      this.#stop = undefined;
      stop();
    };
  }

  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#entries.enforceRegistrationBoundary(assertWrite);
  }

  public register(entry: ClipboardContribution): () => void {
    if (this.disposed) throw new SearError('Clipboard plugin has been disposed.');
    const remove = this.#entries.register({
      ...entry,
      handlers: Object.freeze({ ...entry.handlers }),
      ...(entry.shortcuts ? { shortcuts: Object.freeze({ ...entry.shortcuts }) } : {}),
    });
    try {
      this.#stop ??= this.#input?.subscribeClipboard(this.input);
    } catch (error) {
      remove();
      throw error;
    }
    return () => {
      remove();
      if (!this.#entries.ordered.length) {
        this.#stop?.();
        this.#stop = undefined;
      }
    };
  }

  /** A parent presentation can forward native events without accessing the child's feature list. */
  public readonly input = Object.freeze<TextClipboardHandlers>({
    accepts: (action) => {
      const handlers = this.#current()?.handlers;
      return !!handlers?.[action] && (handlers.accepts?.(action) ?? true);
    },
    onCopy: () => this.#current()?.handlers.onCopy?.() ?? null,
    onCut: () => this.#cut(),
    capturePasteFormat: () => {
      const owner = this.#current();
      const request = owner?.handlers.capturePasteFormat?.();
      return request && { type: request.type, isCurrent: () => this.#current() === owner && request.isCurrent() };
    },
    onPaste: (data) => this.#current()?.handlers.onPaste?.(data),
  });

  #current(): ClipboardContribution | undefined {
    const scope = this.#focus.active;
    return this.#entries.ordered.find((entry) => (entry.scope === scope || entry.scope === EditorShortcutScope)
      && (entry.when?.() ?? true));
  }

  #invoke(name: 'onCopy' | 'onCut' | 'onPaste', valuesOnly = false): boolean {
    const owner = this.#current();
    const handlers = owner?.shortcuts;
    if (!handlers?.[name]) return false;
    const isCurrent = () => this.#current() === owner;
    if (name === 'onPaste') handlers.onPaste?.(valuesOnly, isCurrent);
    else handlers[name]?.(isCurrent);
    return true;
  }

  #cut(): TextClipboardWritePlan | null {
    const owner = this.#current();
    const plan = owner?.handlers.onCut?.();
    if (!plan) return null;
    let pending = true;
    const finish = (success: boolean) => {
      if (!pending) return;
      pending = false;
      if (success && owner === this.#current()) plan.commit();
      else plan.cancel?.();
    };
    return { data: plan.data, commit: () => finish(true), cancel: () => finish(false) };
  }
}
