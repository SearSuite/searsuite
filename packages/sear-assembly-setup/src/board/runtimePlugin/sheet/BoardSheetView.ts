import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type EmbeddedEditorViewFactory } from '@searsuite/sear-render-context';
import {
  createEmbeddedSheetViewFactory,
  type EmbeddedSheetViewOptions,
} from '../../../embedded/createEmbeddedEditorViews';
import { BoardView } from '../../BoardView';

/** Selects Sheet resource presentation using the existing embedded Sheet assembly. */
@Injectable()
export class BoardSheetView extends BoardView {
  public static readonly symbol = Symbol.for('BoardSheetView');
  /** Host-owned resource resolution and editor adapter configuration. */
  public static readonly optionsSymbol = Symbol.for('BoardSheetView.Options');

  readonly #options: EmbeddedSheetViewOptions;

  public constructor(@Inject(BoardSheetView.optionsSymbol) options: EmbeddedSheetViewOptions) {
    super(new PluginKey('BoardSheetView'));
    this.#options = options;
  }

  public registerEmbeddedViews(): readonly EmbeddedEditorViewFactory[] {
    return [createEmbeddedSheetViewFactory(this.#options)];
  }
}
