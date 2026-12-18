import { SearError } from '@searsuite/sear-foundation-error';

import { DocCommandBus, defineDocCommand } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocTransaction } from '@searsuite/sear-domain-commands';
import { applyInlineTextStylePropertyMutation, readTextStyleAttrs, type RichTextInlineStyleContribution } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';

import { createDocCommand } from '../../plugin/DocPluginCommandUtils';
import { InlineTextStylePluginBase } from '../InlineTextStylePluginBase';

export enum ItalicTextStyleKey {
  Italic = 'italic',
}

export interface SetDocItalicInput {
  readonly italic: boolean | null;
}

export const SetDocItalicCommand = defineDocCommand<SetDocItalicInput>('doc.setItalic');
export const ToggleDocItalicCommand = defineDocCommand<void>('doc.toggleItalic');

/** Contributes italic rendering, mutation, and keyboard commands. */
@Injectable()
export class ItalicTextStylePlugin extends InlineTextStylePluginBase {
  public readonly repaint = true;
  public readonly reflow = true;
  public static readonly symbol = Symbol.for('ItalicTextStylePlugin');
  public constructor() {
    super(new PluginKey('DocItalicTextStyle'), createItalicContribution());
  }

  public override registerCommands(commands: DocCommandBus): void {
    commands.register(SetDocItalicCommand, this.#createSetItalicCommand.bind(this));
    commands.register(ToggleDocItalicCommand, this.#createToggleItalicCommand.bind(this));
  }

  #createSetItalicCommand(input: SetDocItalicInput) {
    const italic = normalizeBoolean(input?.italic, 'SetDocItalicCommand.italic');
    return createDocCommand(SetDocItalicCommand.id, () => this.createStyleTransaction(ItalicTextStyleKey.Italic, italic));
  }

  #createToggleItalicCommand() {
    return createDocCommand(ToggleDocItalicCommand.id, () => this.toggleStyleTransaction(ItalicTextStyleKey.Italic));
  }

}

export function createItalicContribution(): RichTextInlineStyleContribution {
  return {
    key: `text.${ItalicTextStyleKey.Italic}`,
    read: (input) => (isItalic(readTextStyleAttrs(input.attrs)) ? { [ItalicTextStyleKey.Italic]: true } : void 0),
    mutations: [{ styleKey: ItalicTextStyleKey.Italic, apply: applyItalicMutation, toggleShortcut: { key: 'i' }, acceptsTypographyValue: (value) => typeof value === 'boolean' }],
  };
}

function applyItalicMutation(input: {
  attrs: Record<string, unknown>;
  value: unknown | null;
}): Record<string, unknown> {
  return applyInlineTextStylePropertyMutation(
    input.attrs,
    ItalicTextStyleKey.Italic,
    normalizeBoolean(input.value, 'italic'),
  );
}

function normalizeBoolean(value: unknown, name: string): boolean | null {
  if (value === null || value === void 0 || value === false) return null;
  if (value !== true) throw new SearError(`${name} must be a boolean or null.`, { field: name, value });
  return true;
}

function isItalic(style: Readonly<Record<string, unknown>>): boolean {
  return style[ItalicTextStyleKey.Italic] === true;
}
