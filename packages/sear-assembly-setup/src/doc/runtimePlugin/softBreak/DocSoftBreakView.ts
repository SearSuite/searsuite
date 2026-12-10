import { InsertDocSoftBreakCommand } from '@searsuite/sear-assembly-doc';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocView, type DocKeyboardHandlerRegistrationContext } from '../../DocViewContracts';

/** Bridges native soft-enter input to the optional inline break command owner. */
@Injectable()
export class DocSoftBreakView extends DocView {
  public static readonly symbol = Symbol.for('DocSoftBreakView');
  public constructor() {
    super(new PluginKey('DocSoftBreakView'));
  }
  public registerKeyboardHandlers({ bindings, commands }: DocKeyboardHandlerRegistrationContext): void {
    const insert = () => {
      if (commands.has(InsertDocSoftBreakCommand)) commands.run(InsertDocSoftBreakCommand, undefined);
    };
    bindings.registerKeyboardHandlers({ onSoftEnter: insert, onTextLineBreak: insert });
  }
}
