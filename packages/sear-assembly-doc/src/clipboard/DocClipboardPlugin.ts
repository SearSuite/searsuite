import { type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  deleteBackwardCommand,
  insertDocFragmentCommand,
  editDocSelection,
  type TextClipboardData,
} from '@searsuite/sear-domain-commands';
import {
  equalDocSelectionState, normalizeDocForEdit, resolveNode, isDocTableSelection,
  DocClipboardMime,
  type DocClipboardFragment,
  type DocClipboardCodecContext,
} from '@searsuite/sear-domain-doc';
import { Inject, Injectable, Scope } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  DocPlugin,
  type DocPluginRuntimeContext,
  type DocPluginSetupContext,
  type DocPluginSetupRuntime,
  type DocPluginServiceContext,
} from '../plugin/DocPluginContracts';
import { createDocCommand } from '../plugin/DocPluginCommandUtils';
import { DocClipboardCodecRegistry } from './DocClipboardCodecRegistry';
import {
  ReadDocClipboardSelectionQuery,
  CaptureDocClipboardSelectionCommand,
  CutDocSelectionCommand,
  PasteDocClipboardCommand,
} from './DocClipboardCommands';
import { readDocClipboardSelection } from './readDocClipboardSelection';

/** Owns portable selection transfer and atomic cut/paste independently from native clipboard APIs. */
@Injectable()
export class DocClipboardPlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  public static readonly symbol = Symbol.for('DocClipboardPlugin');
  readonly #codecs: DocClipboardCodecRegistry;
  #runtime: DocPluginSetupRuntime | null = null;
  #destroying = false;

  public constructor(@Inject(DocClipboardCodecRegistry.symbol) codecs: DocClipboardCodecRegistry) {
    super({ key: new PluginKey('DocClipboard'), state: null });
    this.#codecs = codecs;
  }
  public static registerServices({ container }: DocPluginServiceContext): void {
    if (!container.hasBinding(DocClipboardCodecRegistry.symbol))
      container.register(DocClipboardCodecRegistry.symbol, DocClipboardCodecRegistry, Scope.Singleton);
  }
  public registerState() {
    return { key: this.key, state: null };
  }
  public apply(): null {
    return null;
  }
  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
  }
  public initialize(context: DocPluginRuntimeContext): void {
    this.#codecs.enforceWriteBoundary(() => {
      if (!this.#destroying && !context.runtime.commands.isExecuting())
        throw new SearError('Doc clipboard codecs must change through editor.commands.run(...).');
    });
  }
  public onEditorDestroy(): void {
    this.#destroying = true;
    this.#codecs.destroy();
    this.#runtime = null;
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocClipboardSelectionQuery, () => this.#captureSelection());
  }

  #captureSelection() {
    const { input, nodes } = this.#requireRuntime().document;
    const capture = readDocClipboardSelection(input.session.pendingDoc, input.session.docSelection, nodes, input.selectionRegistry);
    return capture ? { ...capture, data: this.#codecs.encode(capture.fragment, this.#codecContext()) } : null;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(CaptureDocClipboardSelectionCommand, () => ({
      id: CaptureDocClipboardSelectionCommand.id,
      execute: () => ({ pipeline: new Pipeline(CaptureDocClipboardSelectionCommand.id), capture: this.#captureSelection() }),
    }));
    commands.register(CutDocSelectionCommand, (expected) =>
      createDocCommand(
        CutDocSelectionCommand.id,
        () => {
          const { input, nodes } = this.#requireRuntime().document;
          const capture = readDocClipboardSelection(input.session.pendingDoc, input.session.docSelection, nodes, input.selectionRegistry);
          if (
            !capture ||
            !equalDocSelectionState(capture.selection, expected.selection) ||
            capture.signature !== expected.signature
          ) {
            throw new SearError('Doc cut selection changed before the clipboard write completed.');
          }
          return input.createDeleteTransaction();
        },
        [{ type: 'reset-caret-blink' }],
      ),
    );
    commands.register(PasteDocClipboardCommand, (input) =>
      createDocCommand(
        PasteDocClipboardCommand.id,
        () => {
          const data: TextClipboardData = input.plainText
            ? { formats: { [DocClipboardMime.Text]: input.data.formats[DocClipboardMime.Text] ?? '' } }
            : input.data;
          const fragment = this.#codecs.decode(data, this.#codecContext(), (value) => this.#acceptFragment(value));
          const { input: owner, nodes } = this.#requireRuntime().document;
          return owner.createTransaction((transaction, state) => {
            if (!fragment) return transaction;
            const updates = owner.selectionRegistry.paste(owner.session.docSelection, fragment,
              { document: owner.session.pendingDoc, nodes });
            if (updates) {
              for (const update of updates) {
                const path = [...update.path], node = resolveNode(state.pendingDoc, path);
                if (!node) return transaction;
                for (let index = node.content.length - 1; index >= 0; index--)
                  transaction.deleteNode([...path, index], node.content[index]);
                normalizeDocForEdit(update.content.map((block) => nodes.create(block))).forEach((block, index) =>
                  transaction.insertNode([...path, index], block));
              }
              return transaction;
            }
            if (owner.session.docSelection.selections.length && owner.session.docSelection.selections.every(isDocTableSelection)) return transaction;
            return editDocSelection(insertDocFragmentCommand(fragment), deleteBackwardCommand(), '')(transaction, state);
          });
        },
        [{ type: 'reset-caret-blink' }],
      ),
    );
  }
  #codecContext(): DocClipboardCodecContext {
    const nodes = this.#requireRuntime().document.nodes;
    return {
      defaultBlockType: nodes.requireDefaultBlockType(),
      defaultTextType: nodes.requireDefaultTextType(),
      inlineBreakType: nodes.getInlineBreakType(),
    };
  }
  #acceptFragment(fragment: DocClipboardFragment): boolean {
    if (!Array.isArray(fragment.blocks) || !fragment.blocks.length) return false;
    const nodes = this.#requireRuntime().document.nodes;
    const valid = (node: unknown): boolean => {
      if (!node || typeof node !== 'object') return false;
      const type = Reflect.get(node, 'type'), content = Reflect.get(node, 'content');
      if (typeof type !== 'string') return false;
      if (nodes.isTextType(type)) return typeof Reflect.get(node, 'text') === 'string' &&
        (!nodes.isInlineBreakType(type) || Reflect.get(node, 'text') === '\n') &&
        (content === undefined || Array.isArray(content) && !content.length);
      if (!Array.isArray(content) || !content.every(valid)) return false;
      try { nodes.createShallow(node as never); return true; } catch { return false; }
    };
    return fragment.blocks.every((block) => nodes.isBlockType(block.type) && valid(block));
  }

  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('DocClipboardPlugin is not configured.');
    return this.#runtime;
  }
}
