import {
  createTextBlockConversion, DocTextBlockTypeObservation, ReadDocTextBlockTypeQuery,
  readDocTextBlockType, SetDocTextBlockTypeCommand,
} from '../textBlock/DocTextBlockType';
import { DocBlockInteractionRegistry } from '../../blockInteraction/DocBlockInteractionRegistry';
import { registerStandardDocBlockActions } from '../../blockInteraction/DocBlockEditingPlugin';
import { type ObservationRegistry, type defineStateObservation } from '@searsuite/sear-foundation-subscription';
import {
  DocParagraphStyleObservation,
  ReadDocParagraphStyleQuery,
  readDocParagraphStyleState,
  type DocParagraphStyleState,
} from './ParagraphStyleState';
import { DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { DocTransaction } from '@searsuite/sear-domain-commands';
import {
  createDefaultRichTextBlockFlowContribution,
  createRichTextLineSpacingContribution,
  DocNodeRegistry,
  ParagraphNode,
  readSelectedDocTextBlocks,
  registerParagraphDocNode,
  RichTextParagraphAttribute,
  type RichTextBlockFlowRegistry,
  type RichTextLineBoxRegistry,
  type RichTextLineSpacing,
} from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

import {
  LoadDocumentCommand,
  SplitDocParagraphCommand,
  type LoadDocumentInput,
} from '../../commands/DocEditingCommands';
import { createDocCommand } from '../../plugin/DocPluginCommandUtils';
import {
  DocPlugin,
  type DocPluginServiceContext,
  type DocPluginSetupContext,
  type DocPluginSetupRuntime,
} from '../../plugin/DocPluginContracts';

import {
  SetDocLineSpacingCommand,
  SetDocParagraphSpacingAfterCommand,
  type SetDocLineSpacingInput,
  type SetDocParagraphSpacingAfterInput,
} from './ParagraphCommands';

/** Registers paragraph and text node model support plus block-level commands. */
@Injectable()
export class ParagraphPlugin extends DocPlugin<null> {
  public readonly repaint = true;
  public readonly reflow = true;
  /** DI token for resolving ParagraphPlugin. */
  public static readonly symbol = Symbol.for('ParagraphPlugin');

  #runtime: DocPluginSetupRuntime | null = null;

  /** Creates a ParagraphPlugin instance. */
  public constructor() {
    super({ key: new PluginKey('DocParagraph'), state: null });
  }

  /** Registers paragraph node model support owned by this plugin. */
  public static registerServices(context: DocPluginServiceContext): void {
    registerParagraphDocNode(context.container.resolve<DocNodeRegistry>(DocNodeRegistry.symbol));
  }

  public registerState() {
    return { key: this.key, state: null };
  }

  public apply(_state: null, _transaction: unknown): null {
    return null;
  }

  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
    if (context.container.hasBinding(DocBlockInteractionRegistry.symbol))
      registerStandardDocBlockActions(context.container.resolve(DocBlockInteractionRegistry.symbol), ParagraphNode.nodeType);
  }

  public registerLineBoxes(registry: RichTextLineBoxRegistry): void {
    registry.register(createRichTextLineSpacingContribution());
  }

  public registerBlockFlows(registry: RichTextBlockFlowRegistry): void {
    registry.register(createDefaultRichTextBlockFlowContribution());
  }

  public onEditorDestroy(): void {
    this.#runtime = null;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(SetDocTextBlockTypeCommand, (value) => createTextBlockConversion(this.#requireRuntime(), value));
    commands.register(LoadDocumentCommand, this.#createLoadDocumentCommand.bind(this));
    commands.register(SplitDocParagraphCommand, this.#createSplitParagraphCommand.bind(this));
    commands.register(SetDocLineSpacingCommand, this.#createSetLineSpacingCommand.bind(this));
    commands.register(SetDocParagraphSpacingAfterCommand, this.#createSetParagraphSpacingAfterCommand.bind(this));
  }

  public registerQueries(queries: DocQueryRegistry): void {
    queries.register(ReadDocTextBlockTypeQuery, () => readDocTextBlockType(this.#requireRuntime()));
    queries.register(ReadDocParagraphStyleQuery, () => this.#readStyle());
  }

  public registerObservations(observations: ObservationRegistry): void {
    this.#observe(observations, DocParagraphStyleObservation, () => this.#readStyle());
    this.#observe(observations, DocTextBlockTypeObservation, () => readDocTextBlockType(this.#requireRuntime()),
      (before, after) => before.choices === after.choices && before.current === after.current && before.enabled === after.enabled);
  }

  #observe<T>(observations: ObservationRegistry, definition: ReturnType<typeof defineStateObservation<T>>, read: () => T,
    equal: (left: T, right: T) => boolean = (left, right) => JSON.stringify(left) === JSON.stringify(right),
  ): void {
    observations.register(definition, {
      getSnapshot: () => read(),
      subscribe: (listener) => {
        const input = this.#requireRuntime().document.input;
        let previous = read();
        const publish = () => {
          const next = read();
          if (equal(previous, next)) return;
          previous = next;
          listener(next);
        };
        const document = input.subscribeDocument(publish);
        const selection = input.subscribeSelection(publish);
        return () => {
          document();
          selection();
        };
      },
    });
  }

  #readStyle(): DocParagraphStyleState {
    const { input, nodes } = this.#requireRuntime().document;
    return readDocParagraphStyleState(input.session.pendingDoc, input.readSelectedTextRanges(), nodes);
  }

  #createLoadDocumentCommand(input: LoadDocumentInput) {
    const plugin = this;
    function createLoadDocumentTransaction() {
      return plugin.#requireRuntime().document.input.createReplaceDocumentTransaction(input.document);
    }
    return createDocCommand(LoadDocumentCommand.id, createLoadDocumentTransaction);
  }

  #createSplitParagraphCommand() {
    return createDocCommand(SplitDocParagraphCommand.id, this.#createSplitParagraphTransaction.bind(this), [
      { type: 'reset-caret-blink' },
    ]);
  }

  #createSetLineSpacingCommand(input: SetDocLineSpacingInput) {
    const lineSpacing = normalizeLineSpacing(input?.lineSpacing);
    return createDocCommand(SetDocLineSpacingCommand.id, () =>
      this.#createParagraphAttributeTransaction(RichTextParagraphAttribute.LineSpacing, lineSpacing),
    );
  }

  #createSetParagraphSpacingAfterCommand(input: SetDocParagraphSpacingAfterInput) {
    const spacingAfter = normalizeSpacingAfter(input?.spacingAfter);
    return createDocCommand(SetDocParagraphSpacingAfterCommand.id, () =>
      this.#createParagraphAttributeTransaction(RichTextParagraphAttribute.SpacingAfter, spacingAfter),
    );
  }

  #createParagraphAttributeTransaction(key: string, value: unknown | undefined) {
    const runtime = this.#requireRuntime();
    return runtime.document.input.createTransaction((transaction, currentState) => {
      const blocks = new Map<string, ReturnType<typeof readSelectedDocTextBlocks>[number]>();
      for (const range of runtime.document.input.readSelectedTextRanges()) {
        for (const block of readSelectedDocTextBlocks(currentState.pendingDoc, range, currentState.nodes))
          blocks.set(block.path.join('.'), block);
      }
      for (const { path, node } of blocks.values()) transaction.updateAttrs(path, key, value, node.attrs[key]);
      return transaction;
    }, new DocTransaction());
  }

  #createSplitParagraphTransaction() {
    return this.#requireRuntime().document.input.createSplitParagraphTransaction();
  }

  #requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError('ParagraphPlugin is not configured.');
    return this.#runtime;
  }
}

function normalizeLineSpacing(value: RichTextLineSpacing | null | undefined): RichTextLineSpacing | undefined {
  if (value === null || value === void 0) return void 0;
  if (
    !value ||
    (value.mode !== 'auto' && value.mode !== 'multiple' && value.mode !== 'atLeast' && value.mode !== 'exact')
  ) {
    throw new SearError('SetDocLineSpacingCommand.lineSpacing has an unsupported mode.', {
      field: 'lineSpacing.mode',
      mode: value?.mode,
    });
  }
  if (value.mode === 'auto') return { mode: 'auto' };
  if (typeof value.value !== 'number' || !Number.isFinite(value.value) || value.value <= 0) {
    throw new SearError('SetDocLineSpacingCommand.lineSpacing.value must be a positive finite number.', {
      field: 'lineSpacing.value',
      value: value.value,
    });
  }
  return { mode: value.mode, value: value.value };
}

function normalizeSpacingAfter(value: number | null | undefined): number | undefined {
  if (value === null || value === void 0) return void 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new SearError(
      'SetDocParagraphSpacingAfterCommand.spacingAfter must be a non-negative finite number or null.',
      { field: 'spacingAfter', value },
    );
  }
  return value;
}
