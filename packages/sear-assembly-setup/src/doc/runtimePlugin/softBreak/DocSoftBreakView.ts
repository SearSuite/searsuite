import { InsertDocSoftBreakCommand } from '@searsuite/sear-assembly-doc';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { DocView, type DocKeyboardHandlerRegistrationContext, type DocViewSetupContext } from '../../DocViewContracts';
import { layoutDocText } from '../paragraph/layoutDocParagraph';

/** Bridges native soft-enter input to the optional inline break command owner. */
@Injectable()
export class DocSoftBreakView extends DocView {
  public static readonly symbol = Symbol.for('DocSoftBreakView');
  #dispose: (() => void) | undefined;
  public constructor() {
    super(new PluginKey('DocSoftBreakView'));
  }
  public configure({ container }: DocViewSetupContext): void {
    this.#dispose = container
      .resolve<DocBlockLayoutRegistry>(DocBlockLayoutRegistry.symbol)
      .register({ nodeType: 'softBreak', layout: layoutDocText });
  }
  public destroyView(): void {
    this.#dispose?.();
    this.#dispose = undefined;
  }
  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    const insert = () => {
      if (commands.has(InsertDocSoftBreakCommand)) commands.run(InsertDocSoftBreakCommand, undefined);
    };
    bindings.registerKeyboardHandlers({ onSoftEnter: insert, onTextLineBreak: insert }, { priority: 20 });
  }
}
