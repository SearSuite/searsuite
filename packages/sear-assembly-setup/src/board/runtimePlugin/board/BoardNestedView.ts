import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type EmbeddedEditorViewFactory } from '@searsuite/sear-render-context';
import {
  createEmbeddedBoardViewFactory,
  type EmbeddedBoardViewOptions,
} from '../../../embedded/createEmbeddedEditorViews';
import { BoardView } from '../../BoardView';

/** Selects nested Board resources through the same Board assembly and ancestry checks. */
@Injectable()
export class BoardNestedView extends BoardView {
  public static readonly symbol = Symbol.for('BoardNestedView');
  /** Host-owned nested Board resolution and assembly configuration. */
  public static readonly optionsSymbol = Symbol.for('BoardNestedView.Options');

  readonly #options: EmbeddedBoardViewOptions;

  public constructor(@Inject(BoardNestedView.optionsSymbol) options: EmbeddedBoardViewOptions) {
    super(new PluginKey('BoardNestedView'));
    this.#options = options;
  }

  public registerEmbeddedViews(): readonly EmbeddedEditorViewFactory[] {
    return [createEmbeddedBoardViewFactory(this.#options)];
  }
}
