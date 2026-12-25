import { defineDocCommand, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocNodeRegistry, DocNodeRole, type DocNodeRegistrar } from '@searsuite/sear-domain-doc';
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

/** Shares the same inline break definition across document and embedded editing sessions. */
export function registerSoftBreakDocNode(nodes: DocNodeRegistrar): void {
  nodes.register({
    type: SoftBreakNode.nodeType,
    role: DocNodeRole.InlineBreak,
    create: (schema) => new SoftBreakNode(schema),
  });
}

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
    registerSoftBreakDocNode(context.container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol));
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
          return runtime.document.input.createSoftBreakTransaction();
        },
        [{ type: 'reset-caret-blink' }],
      ),
    );
  }
}
