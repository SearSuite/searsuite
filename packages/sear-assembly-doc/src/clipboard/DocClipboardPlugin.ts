import { type DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  deleteBackwardCommand,
  insertDocFragmentCommand,
  type TextClipboardData,
} from '@searsuite/sear-domain-commands';
import {
  compareCursor,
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
    queries.register(ReadDocClipboardSelectionQuery, () => {
      const { input, nodes } = this.#requireRuntime().document;
      const capture = readDocClipboardSelection(input.session.pendingDoc, input.session.docSelection, nodes);
      return capture ? { ...capture, data: this.#codecs.encode(capture.fragment, this.#codecContext()) } : null;
    });
  }
  public registerCommands(commands: DocCommandBus): void {
    commands.register(CutDocSelectionCommand, (expected) =>
      createDocCommand(
        CutDocSelectionCommand.id,
        () => {
          const { input, nodes } = this.#requireRuntime().document;
          const capture = readDocClipboardSelection(input.session.pendingDoc, input.session.docSelection, nodes);
          if (
            !capture ||
            compareCursor(capture.selection.anchor, expected.selection.anchor) !== 0 ||
            compareCursor(capture.selection.head, expected.selection.head) !== 0 ||
            capture.signature !== expected.signature
          ) {
            throw new SearError('Doc cut selection changed before the clipboard write completed.');
          }
          return input.createTransaction(deleteBackwardCommand());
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
          return this.#requireRuntime().document.input.createTransaction(
            fragment ? insertDocFragmentCommand(fragment) : (transaction) => transaction,
          );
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
    return fragment.blocks.every((block: unknown) => {
      if (!block || typeof block !== 'object') return false;
      const type: unknown = Reflect.get(block, 'type'),
        content: unknown = Reflect.get(block, 'content');
      if (typeof type !== 'string' || !nodes.isBlockType(type) || !Array.isArray(content)) return false;
      return content.every((child: unknown) => {
        if (!child || typeof child !== 'object') return false;
        const childType: unknown = Reflect.get(child, 'type'),
          children: unknown = Reflect.get(child, 'content');
        return (
          typeof childType === 'string' &&
          nodes.isTextType(childType) &&
          typeof Reflect.get(child, 'text') === 'string' &&
          (!nodes.isInlineBreakType(childType) || Reflect.get(child, 'text') === '\n') &&
          (children === undefined || (Array.isArray(children) && children.length === 0))
        );
      });
    });
  }
  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('DocClipboardPlugin is not configured.');
    return this.#runtime;
  }
}
