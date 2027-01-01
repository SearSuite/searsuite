import { type DocCommandBus, type DocCommandEffect, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  deleteBackwardCommand,
  insertDocFragmentCommand,
  editDocSelection,
  type TextClipboardData,
} from '@searsuite/sear-domain-commands';
import {
  equalDocSelectionState, captureDocSelectionState, normalizeDocForEdit, resolveNode, isDocTableSelection,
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
  ReadDocPasteFormatQuery,
  CaptureDocClipboardSelectionCommand,
  CutDocSelectionCommand,
  PasteDocClipboardCommand,
} from './DocClipboardCommands';
import { prepareDocTablePaste } from '../blockPlugin/table/prepareDocTablePaste';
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
    queries.register(ReadDocPasteFormatQuery, () =>
      this.#codecs.preferredPasteFormat(this.#requireRuntime().document.input.session.docSelection));
  }

  #captureSelection() {
    const { input, nodes } = this.#requireRuntime().document;
    const capture = readDocClipboardSelection(input.session.pendingDoc, input.session.docSelection, nodes, input.selectionRegistry);
    return capture ? { ...capture, data: this.#codecs.encode(capture.fragment, { ...this.#codecContext(), selection: capture.selection }) } : null;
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
    commands.register(PasteDocClipboardCommand, (input) => {
      const effects: DocCommandEffect[] = [{ type: 'reset-caret-blink' }];
      return createDocCommand(
        PasteDocClipboardCommand.id,
        () => {
          const data: TextClipboardData = input.plainText
            ? { formats: { [DocClipboardMime.Text]: input.data.formats[DocClipboardMime.Text] ?? '' } }
            : input.data;
          const { input: owner, nodes } = this.#requireRuntime().document;
          const fragment = this.#codecs.decode(data, { ...this.#codecContext(), selection: captureDocSelectionState(owner.session.docSelection) },
            (value) => this.#acceptFragment(value));
          return owner.createTransaction((transaction, state) => {
            if (!fragment) return transaction;
            const source = {
              document: owner.session.pendingDoc, nodes,
              onMergeConflict: () => effects.push({ type: 'paste-merge-conflict' }),
            };
            const prepared = prepareDocTablePaste(owner.session.docSelection, fragment, source);
            const context = prepared?.context ?? source;
            const updates = owner.selectionRegistry.paste(prepared?.selection ?? owner.session.docSelection,
              prepared?.transfer ?? fragment, context);
            if (updates) {
              if (prepared && 'resize' in prepared) prepared.resize.steps.forEach((step) => transaction.addStep(step));
              for (const update of updates) {
                const path = [...update.path], node = resolveNode(context.document, path);
                if (!node) return transaction;
                if ('remove' in update) {
                  transaction.deleteNode(path, node);
                  continue;
                }
                if ('attribute' in update) {
                  transaction.updateAttrs(path, update.attribute, update.value, node.attrs[update.attribute]);
                  continue;
                }
                for (let index = node.content.length - 1; index >= 0; index--)
                  transaction.deleteNode([...path, index], node.content[index]);
                normalizeDocForEdit(update.content.map((block) => nodes.create(block))).forEach((block, index) =>
                  transaction.insertNode([...path, index], block));
              }
              if (prepared?.mixed) {
                const { blocks, caret } = prepared.mixed;
                return insertDocFragmentCommand({ blocks })(transaction, { ...state, textRange: caret });
              }
              return transaction;
            }
            if (prepared || owner.session.docSelection.selections.length && owner.session.docSelection.selections.every(isDocTableSelection)) return transaction;
            return editDocSelection(insertDocFragmentCommand(fragment), deleteBackwardCommand(), '')(transaction, state);
          });
        },
        effects,
      );
    });
  }
  #codecContext(): DocClipboardCodecContext {
    const nodes = this.#requireRuntime().document.nodes;
    return {
      defaultBlockType: nodes.requireDefaultBlockType(),
      textBlocks: nodes.textBlockChoices(),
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
