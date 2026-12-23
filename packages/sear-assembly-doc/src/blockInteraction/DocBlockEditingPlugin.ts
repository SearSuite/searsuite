import { defineDocCommand, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { cloneDocNodeWithFreshIds, type DocCommandContext } from '@searsuite/sear-domain-commands';
import { isDocBlockSelection, type DocBlockSelection } from '@searsuite/sear-domain-doc';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { CopyDocSelectionCommand } from '../clipboard/DocClipboardCommands';
import { DeleteDocBackwardCommand } from '../commands/DocEditingCommands';
import { DocEditingStatePlugin } from '../input/DocEditingStatePlugin';
import { createDocCommand } from '../plugin/DocPluginCommandUtils';
import { DocPlugin } from '../plugin/DocPluginContracts';
import { type DocBlockInteractionRegistry, type DocBlockMoveInput } from './DocBlockInteractionRegistry';
import { createMovedDocBlockSelection, DocBlockMovePlan, readDocRootBlockMoveRanges } from './DocBlockMovePlan';

/** Duplicates a selected complete document block with new node identities. */
export const DuplicateDocBlockCommand = defineDocCommand<void>('doc.block.duplicate');
/** Moves a selected block to the specified document boundary. */
export const MoveDocBlockCommand = defineDocCommand<DocBlockMoveInput>('doc.block.move');
/** Moves a selected block one position toward the start of the document. */
export const MoveDocBlockUpCommand = defineDocCommand<void>('doc.block.moveUp');
/** Moves a selected block one position toward the end of the document. */
export const MoveDocBlockDownCommand = defineDocCommand<void>('doc.block.moveDown');

/** Node features may opt into the common structural operations independently of their renderer. */
export function registerStandardDocBlockActions(registry: DocBlockInteractionRegistry, nodeType: string): void {
  registry.register({
    nodeType,
    move: MoveDocBlockCommand,
    moveMultiple: true,
    actions: [
      { command: CopyDocSelectionCommand, label: 'Copy block' },
      { command: DuplicateDocBlockCommand, label: 'Duplicate' },
      { command: MoveDocBlockUpCommand, label: 'Move up', isEnabled: ({ index }) => index > 0 },
      { command: MoveDocBlockDownCommand, label: 'Move down', isEnabled: ({ index, count }) => index + 1 < count },
      { command: DeleteDocBackwardCommand, label: 'Delete block', destructive: true },
    ],
  });
}

/** Reuses Doc selection and node OT for structural editing of complete blocks. */
@Injectable()
export class DocBlockEditingPlugin extends DocPlugin<null> {
  public static readonly symbol = Symbol.for('DocBlockEditingPlugin');
  public readonly repaint = true;
  public readonly reflow = true;
  readonly #input: DocEditingStatePlugin;

  public constructor(@Inject(DocEditingStatePlugin.symbol) input: DocEditingStatePlugin) {
    super({ key: new PluginKey('DocBlockEditing'), state: null });
    this.#input = input;
  }
  public registerState() { return { key: this.key, state: null }; }
  public apply(): null { return null; }
  public registerCommands(commands: DocCommandBus): void {
    commands.register(DuplicateDocBlockCommand, () => createDocCommand(DuplicateDocBlockCommand.id, () =>
      this.#input.createTransaction((transaction, state) => {
        const selected = readSingleRootBlock(state);
        if (!selected || !state.selectionRegistry) return transaction;
        const index = selected.to;
        transaction.insertNode([index], cloneDocNodeWithFreshIds(state.pendingDoc[selected.from], state.createNodeId));
        const next: DocBlockSelection = { ...selected, from: index, to: index + 1 };
        return transaction.setSelection(state.selectionRegistry.withPrimary([next]));
      })));
    commands.register(MoveDocBlockCommand, ({ boundary }) => this.#move(MoveDocBlockCommand.id, () => boundary, true));
    commands.register(MoveDocBlockUpCommand, () => this.#move(MoveDocBlockUpCommand.id, (selected) => selected.from - 1));
    commands.register(MoveDocBlockDownCommand, () => this.#move(MoveDocBlockDownCommand.id, (selected) => selected.to + 1));
  }

  #move(id: string, readBoundary: (selected: Pick<DocBlockSelection, 'from' | 'to'>) => number, multiple = false) {
    return createDocCommand(id, () => this.#input.createTransaction((transaction, state) => {
      const selected = readSingleRootBlock(state);
      const ranges = multiple
        ? readDocRootBlockMoveRanges(state.selectionState?.selections ?? [], state.pendingDoc.length)
        : selected ? [selected] : [];
      if (!ranges.length || !state.selectionRegistry) return transaction;
      const boundary = readBoundary(ranges[0]);
      if (!Number.isSafeInteger(boundary) || boundary < 0 || boundary > state.pendingDoc.length) return transaction;
      const plan = new DocBlockMovePlan(ranges, boundary);
      if (plan.isNoop) return transaction;
      for (const { from, to } of plan.moves()) transaction.moveNode([from], to);
      const next = createMovedDocBlockSelection(plan, selected);
      return transaction.setSelection(state.selectionRegistry.withPrimary([next]));
    }));
  }
}

function readSingleRootBlock(state: DocCommandContext): DocBlockSelection | undefined {
  const items = state.selectionState?.selections;
  if (items?.length !== 1) return undefined;
  const selected = items[0];
  return isDocBlockSelection(selected) && !selected.parentPath.length && selected.to === selected.from + 1 &&
    state.pendingDoc[selected.from] ? selected : undefined;
}
