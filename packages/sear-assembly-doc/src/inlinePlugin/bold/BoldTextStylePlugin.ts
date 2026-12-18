import { SearError } from '@searsuite/sear-foundation-error';

import { DocCommandBus, defineDocCommand } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocTransaction } from '@searsuite/sear-domain-commands';
import { applyInlineTextStylePropertyMutation, readTextStyleAttrs, type RichTextInlineStyle, type RichTextInlineStyleContribution } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { InlineTextStylePluginBase } from '../InlineTextStylePluginBase';

import { createDocCommand } from '../../plugin/DocPluginCommandUtils';

/** Persisted style key owned by the bold text-style plugin. */
export enum BoldTextStyleKey {
  Bold = 'bold',
}

/** Input accepted by SetDocBoldCommand. A null or false value clears bold. */
export interface SetDocBoldInput {
  readonly bold: boolean | null;
}

/** Sets whether the selected document text is bold. */
export const SetDocBoldCommand = defineDocCommand<SetDocBoldInput>('doc.setBold');

/** Toggles bold on the selected document text. */
export const ToggleDocBoldCommand = defineDocCommand<void>('doc.toggleBold');

/** Contributes bold rendering and bold document commands. */
@Injectable()
export class BoldTextStylePlugin extends InlineTextStylePluginBase {
  public readonly repaint = true;
  public readonly reflow = true;
  /** DI token for resolving BoldTextStylePlugin. */
  public static readonly symbol = Symbol.for('BoldTextStylePlugin');

  public constructor() {
    super(new PluginKey('DocBoldTextStyle'), createBoldContribution());
  }

  public override registerCommands(commands: DocCommandBus): void {
    commands.register(SetDocBoldCommand, this.#createSetBoldCommand.bind(this));
    commands.register(ToggleDocBoldCommand, this.#createToggleBoldCommand.bind(this));
  }

  #createSetBoldCommand(input: SetDocBoldInput) {
    const bold = normalizeBold(input?.bold);
    return createDocCommand(SetDocBoldCommand.id, () => this.createStyleTransaction(BoldTextStyleKey.Bold, bold));
  }

  #createToggleBoldCommand() {
    return createDocCommand(ToggleDocBoldCommand.id, () => this.toggleStyleTransaction(BoldTextStyleKey.Bold));
  }

}

/** Creates the shared bold inline style contribution. */
export function createBoldContribution(): RichTextInlineStyleContribution {
  return {
    key: `text.${BoldTextStyleKey.Bold}`,
    read: readBold,
    mutations: [{ styleKey: BoldTextStyleKey.Bold, apply: applyBoldMutation, toggleShortcut: { key: 'b' }, acceptsTypographyValue: (value) => typeof value === 'boolean' }],
  };
}

function readBold(input: { readonly attrs: Record<string, unknown> }): RichTextInlineStyle | undefined {
  return isBold(readTextStyleAttrs(input.attrs)) ? { [BoldTextStyleKey.Bold]: true } : void 0;
}

function normalizeBold(value: unknown): boolean | null {
  if (value === null || value === void 0 || value === false) return null;
  if (value !== true)
    throw new SearError('SetDocBoldCommand.bold must be a boolean or null.', { field: 'bold', value });
  return true;
}

function applyBoldMutation(input: {
  readonly attrs: Record<string, unknown>;
  readonly value: unknown | null;
}): Record<string, unknown> {
  return applyInlineTextStylePropertyMutation(input.attrs, BoldTextStyleKey.Bold, normalizeBold(input.value));
}

function isBold(style: Readonly<Record<string, unknown>>): boolean {
  return style[BoldTextStyleKey.Bold] === true;
}
