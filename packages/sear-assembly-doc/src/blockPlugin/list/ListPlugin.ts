import { defineDocCommand, defineDocQuery, type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocListAttribute, DocListKind, ListNode, ListItemNode, DocNodeRegistry, DocNodeRole, resolveNode } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { DocPlugin, type DocPluginServiceContext, type DocPluginSetupContext } from '../../plugin/DocPluginContracts';
import { createDocCommand } from '../../plugin/DocPluginCommandUtils';
import { DocEditingStatePlugin } from '../../input/DocEditingStatePlugin';
import { DocBlockInteractionRegistry, type DocBlockMoveInput } from '../../blockInteraction/DocBlockInteractionRegistry';
import { ListAction, listCommand, listEditRule, listRange } from './ListEditing';

/** Applies a structural change to the current text or sibling selection. */
export const EditDocListCommand = defineDocCommand<ListAction>('doc.list.edit');
/** Moves one or more selected sibling subtrees at a pre-move boundary. */
export const MoveDocListItemsCommand = defineDocCommand<DocBlockMoveInput>('doc.list.move');
/** Returns the enclosing list kind for keyboard and menu hosts. */
export const ReadDocListQuery = defineDocQuery<void, DocListKind | null>('doc.list.read');

const menu = [
  [ListAction.Restart, 'Restart numbering'],
  [ListAction.Bullet, 'Bulleted list'],
  [ListAction.Ordered, 'Numbered list'],
  [ListAction.Indent, 'Indent'],
  [ListAction.Outdent, 'Outdent'],
  [ListAction.Up, 'Move up'],
  [ListAction.Down, 'Move down'],
  [ListAction.Duplicate, 'Duplicate'],
  [ListAction.Remove, 'Turn into text'],
  [ListAction.Delete, 'Delete item'],
] as const;
const actions = menu.map(([action, label]) => ({
  action, label, command: defineDocCommand<void>(EditDocListCommand.id + '.' + action),
}));

/** Owns list schema, semantic input rules and item-level operations, including in headless editors. */
@Injectable()
export class ListPlugin extends DocPlugin<null> {
  /** Editor-local binding for list behavior. */
  public static readonly symbol = Symbol.for('ListPlugin');
  public readonly repaint = true;
  public readonly reflow = true;
  #input!: DocEditingStatePlugin;
  #release?: () => void;

  /** Constructs one owner for both numbering modes. */
  public constructor() { super({ key: new PluginKey('DocList'), state: null }); }
  public static registerServices({ container }: DocPluginServiceContext): void {
    const nodes = container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol);
    nodes.register({ type: ListNode.nodeType, flowContainer: true, role: DocNodeRole.Block, create: (schema) => new ListNode(schema) });
    nodes.register({ type: ListItemNode.nodeType, flowContainer: true, create: (schema) => new ListItemNode(schema) });
  }
  public registerState() { return { key: this.key, state: null }; }
  public apply(): null { return null; }
  public configure({ container, runtime }: DocPluginSetupContext): void {
    this.#input = runtime.document.input;
    this.#release = this.#input.registerEditRule(listEditRule);
    if (!container.hasBinding(DocBlockInteractionRegistry.symbol)) return;
    container.resolve<DocBlockInteractionRegistry>(DocBlockInteractionRegistry.symbol).register({
      nodeType: ListItemNode.nodeType,
      move: MoveDocListItemsCommand,
      actions: actions.map(({ command, action, label }) => ({
        command, label, destructive: action === ListAction.Delete,
        isVisible: ({ parent }) => action === ListAction.Restart
          ? parent?.attrs?.[DocListAttribute.Kind] === DocListKind.Ordered
          : parent?.attrs?.[DocListAttribute.Kind] !== action,
        isEnabled: ({ index, count, parent }) => {
          if (action === ListAction.Restart) return index > 0 || Number(parent?.attrs?.[DocListAttribute.Start] ?? 1) !== 1;
          if (action === ListAction.Down) return index + 1 < count;
          if (action === ListAction.Up || action === ListAction.Indent) return index > 0;
          return true;
        },
      })),
    });
  }
  public onEditorDestroy(): void { this.#release?.(); }
  public registerCommands(commands: DocCommandBus): void {
    commands.register(EditDocListCommand, (action) => createDocCommand(EditDocListCommand.id, () =>
      this.#input.createTransaction(listCommand(action))));
    for (const { action, command } of actions) commands.register(command, () =>
      createDocCommand(command.id, () => this.#input.createTransaction(listCommand(action))));
    commands.register(MoveDocListItemsCommand, ({ boundary, destinationPath }) =>
      createDocCommand(MoveDocListItemsCommand.id, () => this.#input.createTransaction(listCommand(ListAction.Down, boundary, destinationPath))));
  }
  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocListQuery, () => {
      const { pendingDoc, docSelection } = this.#input.session;
      const range = listRange(pendingDoc, docSelection);
      return range ? resolveNode(pendingDoc, range.path)!.attrs[DocListAttribute.Kind] as DocListKind : null;
    });
  }
}
