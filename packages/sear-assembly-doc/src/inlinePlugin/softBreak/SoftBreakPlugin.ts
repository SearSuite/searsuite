import { defineDocCommand, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { insertDocFragmentCommand } from '@searsuite/sear-domain-commands';
import { DocNodeRegistry, DocNodeRole, normalizeSelection, resolveNode } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  DocPlugin,
  type DocPluginServiceContext,
  type DocPluginSetupContext,
  type DocPluginSetupRuntime,
} from '../../plugin/DocPluginContracts';
import { createDocCommand } from '../../plugin/DocPluginCommandUtils';
import { SoftBreakNode } from './SoftBreakNode';

/** Inserts a paragraph-local line break without adding paragraph flow spacing. */
export const InsertDocSoftBreakCommand = defineDocCommand<void>('doc.insertSoftBreak');

/** Owns inline break schema and reversible semantic insertion; native keys belong to its View. */
@Injectable()
export class SoftBreakPlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  public static readonly symbol = Symbol.for('SoftBreakPlugin');
  #runtime: DocPluginSetupRuntime | null = null;
  public constructor() {
    super({ key: new PluginKey('DocSoftBreak'), state: null });
  }
  public registerState() {
    return { key: this.key, state: null };
  }
  public apply(_state: null, _transaction: unknown): null {
    return null;
  }
  public static registerServices(context: DocPluginServiceContext): void {
    context.container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol).register({
      type: SoftBreakNode.nodeType,
      role: DocNodeRole.InlineBreak,
      create: (schema) => new SoftBreakNode(schema),
    });
  }
  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
  }
  public onEditorDestroy(): void {
    this.#runtime = null;
  }
  public registerCommands(commands: DocCommandBus): void {
    commands.register(InsertDocSoftBreakCommand, () =>
      createDocCommand(
        InsertDocSoftBreakCommand.id,
        () => {
          const runtime = this.#runtime;
          if (!runtime) throw new SearError('SoftBreakPlugin is not configured.');
          const input = runtime.document.input;
          const start = normalizeSelection(input.session.docSelection).start;
          const source = input.readInsertionTextNode() ?? resolveNode(input.session.pendingDoc, start.path);
          return input.createTransaction(
            insertDocFragmentCommand({
              blocks: [
                {
                  type: runtime.document.nodes.requireDefaultBlockType(),
                  content: [
                    { type: SoftBreakNode.nodeType, text: '\n', attrs: source?.attrs ?? {} },
                    { type: runtime.document.nodes.requireDefaultTextType(), text: '', attrs: source?.attrs ?? {} },
                  ],
                },
              ],
            }),
          );
        },
        [{ type: 'reset-caret-blink' }],
      ),
    );
  }
}
