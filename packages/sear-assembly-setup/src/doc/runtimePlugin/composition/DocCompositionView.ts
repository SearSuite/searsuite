import { DocCompositionManager } from '@searsuite/sear-assembly-core';
import { TextInputKind, type TextInputEvent } from '@searsuite/sear-domain-commands';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

import { ClearDocCompositionCommand, SetDocCompositionCommand } from '@searsuite/sear-assembly-doc';
import { DocViewRuntimeCapability } from '../../DocViewCapabilities';
import { DocView, type DocViewRuntime, type DocViewSetupContext } from '../../DocViewContracts';
import { DocCompositionViewKey } from '../../DocViewKeys';

/** Owns optional IME composition text state and render invalidation. */
@Injectable()
export class DocCompositionView extends DocView {
  /** DI token for resolving DocCompositionView. */
  public static readonly symbol = Symbol.for('DocCompositionView');

  #runtime: DocViewRuntime | null = null;
  #composition: DocCompositionManager | null = null;
  #disposeTextHandlers: (() => void) | null = null;

  /** Creates a DocCompositionView instance. */
  public constructor() {
    super(DocCompositionViewKey);
  }

  public configure(context: DocViewSetupContext): void {
    this.#runtime = context.runtime;
    this.#composition = context.runtime.extensions.get(DocViewRuntimeCapability.Composition) ?? null;
    const bindings = context.runtime.extensions.get(DocViewRuntimeCapability.InputBindings);
    if (!bindings) return;
    this.#disposeTextHandlers = bindings.registerTextHandlers({
      onTextInput: this.#handleTextInput.bind(this),
    });
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#disposeTextHandlers?.();
    this.#disposeTextHandlers = null;
    this.#composition = null;
    this.#runtime = null;
  }

  #handleTextInput(event: TextInputEvent): void {
    const commands = this.#requireRuntime().commands;
    if (!commands.has(SetDocCompositionCommand) || !commands.has(ClearDocCompositionCommand)) return;
    if (event.kind === TextInputKind.Text) {
      this.#requireRuntime().commands.run(ClearDocCompositionCommand, void 0);
    } else {
      this.#requireRuntime().commands.run(SetDocCompositionCommand, {
        text: event.text,
        caretOffset: event.caretOffset,
      });
    }
  }

  #requireRuntime(): DocViewRuntime {
    if (!this.#runtime) throw new SearError('DocCompositionView is not configured.');
    return this.#runtime;
  }
}
