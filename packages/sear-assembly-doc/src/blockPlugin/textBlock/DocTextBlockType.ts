import { defineDocCommand, defineDocQuery } from '@searsuite/sear-assembly-commands';
import { defineStateObservation } from '@searsuite/sear-foundation-subscription';
import {
  DocSelectionTargetType,
  isDocTextSelection,
  readSelectedDocTextBlocks,
  resolveDocSelectionTextRanges,
  type DocSelectedTextBlock,
  type DocTextBlockChoice,
} from '@searsuite/sear-domain-doc';
import { SearError } from '@searsuite/sear-foundation-error';
import { createDocCommand } from '../../plugin/DocPluginCommandUtils';
import { type DocPluginSetupRuntime } from '../../plugin/DocPluginContracts';

/** An editor-local semantic preset id from ReadDocTextBlockTypeQuery. */
export type SetDocTextBlockTypeInput = { readonly id: string } | { readonly shortcut: number };

/** Projected block presets and the common selection value. */
export interface DocTextBlockTypeState {
  readonly choices: readonly DocTextBlockChoice[];
  readonly enabled: boolean;
  readonly mixed: boolean;
  readonly current: string | null;
}

/** Converts selected text blocks without recreating their children or their identities. */
export const SetDocTextBlockTypeCommand = defineDocCommand<SetDocTextBlockTypeInput>('doc.setTextBlockType');
/** Reads the editor's text-block choices and their applicability. */
export const ReadDocTextBlockTypeQuery = defineDocQuery<void, DocTextBlockTypeState>('doc.textBlock.readType');
/** Tracks the common semantic kind for all selected text blocks. */
export const DocTextBlockTypeObservation = defineStateObservation<DocTextBlockTypeState>('doc.textBlock.type');

type TextBlockEditor = DocPluginSetupRuntime['document']['input'];

function selectedBlocks(input: TextBlockEditor) {
  const nodes = input.nodeRegistry;
  const { pendingDoc: document, docSelection } = input.session;
  if (docSelection.selections.some((item) => isDocTextSelection(item) && item.draft)) return [];
  const context = { document, nodes };
  // An explicit cell range can be formatted. A whole container between two text endpoints is opaque.
  const targets = input.selectionRegistry.targets(docSelection, context).filter((item) =>
    item.type !== DocSelectionTargetType.Block || nodes.textBlock(document[item.path[0]]?.type));
  const blocks = new Map<string, DocSelectedTextBlock>();
  for (const range of resolveDocSelectionTextRanges(targets, context)) {
    for (const block of readSelectedDocTextBlocks(document, range, nodes)) {
      if (nodes.textBlock(block.node.type)) blocks.set(block.path.join('.'), block);
    }
  }
  return [...blocks.values()];
}

function matches({ node }: DocSelectedTextBlock, choice: DocTextBlockChoice) {
  return node.type === choice.type && Object.entries(choice.attrs ?? {}).every(([key, value]) => node.attrs[key] === value);
}

/** Uses a single projection for menus, keyboard dispatch and headless consumers. */
export function readDocTextBlockType(runtime: DocPluginSetupRuntime): DocTextBlockTypeState {
  const choices = runtime.document.nodes.textBlockChoices();
  const selected = selectedBlocks(runtime.document.input);
  const current = selected.length ? choices.find((choice) => selected.every((block) => matches(block, choice)))?.id ?? null : null;
  return { choices, enabled: selected.length > 0, current, mixed: !!selected.length && !current };
}

function preset(editor: TextBlockEditor, input: SetDocTextBlockTypeInput) {
  return editor.nodeRegistry.textBlockChoices().find((candidate) =>
    input && ('id' in input ? candidate.id === input.id : candidate.shortcut === input.shortcut));
}

/** Plans one semantic block edit for the owning Doc command or an embedded edit session. */
export function createTextBlockTransaction(editor: TextBlockEditor, input: SetDocTextBlockTypeInput) {
  const choice = preset(editor, input);
  if (!choice) throw new SearError('Unregistered text block preset.', { input });
  return editor.createTransaction((transaction, state) => {
    for (const block of selectedBlocks(editor)) {
      if (matches(block, choice)) continue;
      const next = editor.nodeRegistry.convertTextBlock(block.node, choice.type, choice.attrs);
      transaction.replaceNode(block.path, block.node, next);
    }
    return transaction.steps.length && state.selectionState ? transaction.setSelection(state.selectionState) : transaction;
  });
}

/** Resolves the preset against this editor and applies the entire conversion as one reversible change. */
export function createTextBlockConversion(runtime: DocPluginSetupRuntime, input: SetDocTextBlockTypeInput) {
  return createDocCommand(SetDocTextBlockTypeCommand.id, () => createTextBlockTransaction(runtime.document.input, input));
}
