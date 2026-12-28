import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type EmbeddedEditorViewFactory } from '@searsuite/sear-render-context';
import { createEmbeddedDocViewFactory, type EmbeddedDocViewOptions } from '../../../embedded/createEmbeddedEditorViews';
import { BoardView } from '../../BoardView';

/** Selects Doc resource presentation using the existing embedded Doc assembly. */
@Injectable()
export class BoardDocView extends BoardView {
  public static readonly symbol = Symbol.for('BoardDocView');
  /** Host-owned resource resolution and editor adapter configuration. */
  public static readonly optionsSymbol = Symbol.for('BoardDocView.Options');

  readonly #options: EmbeddedDocViewOptions;

  public constructor(@Inject(BoardDocView.optionsSymbol) options: EmbeddedDocViewOptions) {
    super(new PluginKey('BoardDocView'));
    this.#options = options;
  }

  public registerEmbeddedViews(): readonly EmbeddedEditorViewFactory[] {
    return [createEmbeddedDocViewFactory(this.#options)];
  }
}
