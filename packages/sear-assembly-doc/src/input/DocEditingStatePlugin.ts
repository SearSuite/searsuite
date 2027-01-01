import { DocNavigationGranularity, type DocNavigationIntent } from '@searsuite/sear-domain-commands';
import { Plugin, PluginKey, type PluginDocumentStateContribution } from '@searsuite/sear-assembly-plugin';
import { LayoutSnapshot, lockLayoutSnapshot } from '@searsuite/sear-domain-doc';
import { createTransaction, Transaction } from '@searsuite/sear-domain-transaction';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';

import {
  deleteBackwardCommand,
  DocTransaction,
  inputCommand,
  insertDocFragmentCommand,
  moveCursorCommand,
  selectAllCommand,
  splitParagraphCommand,
  type DocCommand,
  type DocCursorDirection,
  type DocStep,
  mapDocSelectionSteps,
  createDocSelectionOTStep,
  editDocSelection,
  deleteContentCommand,
  type DocDeleteIntent,
  findDocTextPath,
} from '@searsuite/sear-domain-commands';
import {
  cloneRichDocument,
  DocNodeRegistry,
  DocSelectionRegistry,
  type DocSelectionState,
  type DocTextRange,
  resolveDocSelectionTextRanges,
  buildInlineTextRangePatchPlan,
  cloneDocSelectionState,
  captureDocSelectionState,
  createDocTextSelectionState,
  getPrimaryDocTextRange,
  getPrimaryDocSelection,
  isDocTextSelection,
  isDocBlockSelection,
  findSelectionTextPoint,
  compareCursor,
  DocSelectionUpdateMode,
  docTextPoint,
  resolveDocSelectionGesture,
  resolveSelectionCaret,
  equalDocSelectionState,
  isDocSelectionCaret,
  RichDocNode,
  normalizeSelection,
  resolveNode,
  type TextNode,
} from '@searsuite/sear-domain-doc';
import {
  RichDocOT,
  RichDocOTActionName,
  RichDocTransactionOT,
  RichDocTransactionOTRelation,
  type RichDocOTOperation,
} from '@searsuite/sear-domain-ot';

import { runOutsideCommandExecution } from '@searsuite/sear-assembly-plugin';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { createDocumentDraft } from './DocDocumentVersion';
import { adoptCommittedDocEditingState } from './lockCommittedDocEditingState';

/** Stable transaction metadata keys for document editing state and selection mapping. */
export const DocEditingTransactionMeta = {
  /** Ordered selection mapping steps produced by a rich-document command. */
  Steps: 'docInput.steps',
  /** Preferred x-position after cursor navigation. */
  PreferredX: 'docInput.preferredX',
  /** Whether the command changed selection only. */
  SelectionOnly: 'docInput.selectionOnly',
  /** Replacement selection payload for whole-session document commands. */
  ReplaceSelection: 'docInput.replaceSelection',
  /** Content render impact declared by the command's feature plugin. */
  RenderImpact: 'docInput.renderImpact',
  /** Transient insertion attrs staged by inline-style commands. */
  TypingAttrs: 'docInput.typingAttrs',
  PreserveTypingAttrs: 'docInput.preserveTypingAttrs',
} as const;

type DocEditingTransactionStep = DocStep;

/** Document content, selection and transient state owned by an active editing session. */
export interface DocEditingState {
  /** Pending document content owned by the current edit session. */
  pendingDoc: RichDocNode[];
  /** Current rich-document selection. */
  docSelection: DocSelectionState;
  /** Preferred x-position for repeated vertical cursor movement. */
  preferredX: number | null;
  /** Explicit next-input attrs; cleared by navigation or unrelated document changes. */
  typingAttrs?: Record<string, unknown>;
}

export type DocEditIntent =
  | { readonly kind: 'insert'; readonly text: string }
  | { readonly kind: 'navigate'; readonly target: DocTextRange }
  | { readonly kind: 'split' }
  | { readonly kind: 'delete'; readonly direction: DocDeleteIntent['direction'] };

/** A semantic extension plans a transaction or delegates to ordinary text editing. */
export type DocEditRule = (intent: DocEditIntent, state: Parameters<DocCommand>[1]) => DocCommand | undefined;

/** Owns document editing state and applies transactions from semantic feature plugins. */
@Injectable()
export class DocEditingStatePlugin extends Plugin<DocEditingState> {
  public readonly repaint = true;
  public readonly reflow = true;
  readonly #rules = new Set<DocEditRule>();

  /** Installs an editor-local semantic editing rule during feature configuration. */
  public registerEditRule(rule: DocEditRule): () => void {
    this.#rules.add(rule);
    return () => this.#rules.delete(rule);
  }

  #edit(intent: DocEditIntent, fallback: DocCommand): Transaction {
    if (!this.#rules.size) return this.createTransaction(fallback);
    return this.createTransaction((transaction, state) => {
      for (const rule of this.#rules) {
        const plan = rule(intent, state);
        if (plan) return plan(transaction, state);
      }
      return fallback(transaction, state);
    });
  }

  readonly #nodes: DocNodeRegistry;
  readonly #selections: DocSelectionRegistry;
  readonly #platform: Platform | undefined;

  /** DI token for resolving the document editing-state owner. */
  public static readonly symbol: symbol = Symbol.for('DocEditingStatePlugin');
  /** Stable transaction owner key for document editing state. */
  public static readonly pluginKey: PluginKey = new PluginKey('DocInput');
  /** All document data mutations use the shared RichDoc OT operation family. */
  public override readonly transactionOT = {
    ownerId: 'doc.input',
    collaborative: true,
    definition: RichDocTransactionOT,
    relations: [RichDocTransactionOTRelation],
  } as const;
  public override readonly documentState: PluginDocumentStateContribution<DocEditingState, { document: RichDocNode[] }> = {
    key: 'doc.input',
    capture: (state) => ({ document: cloneRichDocument(state.pendingDoc) }),
    codec: {
      key: 'doc.input',
      serialize: (state) => (state.document === undefined ? undefined : cloneRichDocument(state.document)),
      deserialize: (payload) => {
        if (!Array.isArray(payload)) throw new SearError('Expected a document node array.');
        return { document: payload.map((node) => this.#nodes.create(node)) };
      },
    },
  };
  readonly #documentListeners = new Set<() => void>();
  readonly #selectionListeners = new Set<() => void>();
  #lastSnapshot: LayoutSnapshot | null = null;
  #isCommandExecuting: (() => boolean) | null = null;
  #runWithoutMutationAuthority: <Value>(callback: () => Value) => Value = runOutsideCommandExecution;
  #stateCommitToken: object | null = null;
  #restorationSealed = false;
  #localNodeId = 0;

  /** Constructs the document editing-state owner without presentation services. */
  constructor(
    @Inject(DocNodeRegistry.symbol) nodes: DocNodeRegistry,
    @Inject(DocSelectionRegistry.symbol) selections: DocSelectionRegistry,
    @Inject(Platform.symbol)
    platform?: Platform,
  ) {
    super({
      key: DocEditingStatePlugin.pluginKey,
      state: {
        pendingDoc: [],
        docSelection: createDocTextSelectionState({ anchor: { path: [0, 0], offset: 0 }, head: { path: [0, 0], offset: 0 } }),
        preferredX: null,
      },
    });
    this.#platform = platform;
    this.#nodes = nodes;
    this.#selections = selections;
  }

  /** Binds the owning editor's command and commit boundary after initial state registration. */
  public enforceSessionWriteBoundary(
    isCommandExecuting: () => boolean,
    commitToken: object,
    runWithoutMutationAuthority: <Value>(callback: () => Value) => Value = runOutsideCommandExecution,
  ): void {
    if (this.#stateCommitToken) throw new SearError('Doc input write boundary is already installed.');
    Plugin.prototype.enforceStateWriteBoundary.call(this, commitToken);
    this.#isCommandExecuting = isCommandExecuting;
    this.#runWithoutMutationAuthority = runWithoutMutationAuthority;
    this.#stateCommitToken = commitToken;
    Plugin.prototype.setState.call(this, adoptCommittedDocEditingState(this.getState()), commitToken);
  }

  /** Closes the document initialization and session restoration phase. */
  public sealSessionRestoration(): void {
    this.#restorationSealed = true;
  }

  /** Registers document input state under the plugin key. */
  public registerState() {
    return { key: this.pluginKey, state: this.getState() };
  }

  /** Applies rich-document OT transactions owned by the document input plugin. */
  public apply(state: DocEditingState, transaction: Transaction): DocEditingState | null {
    if (transaction.pluginKey?.key !== this.pluginKey.key) return null;
    const nextState: DocEditingState = {
      pendingDoc: state.pendingDoc,
      docSelection: state.docSelection,
      preferredX: state.preferredX,
      ...(state.typingAttrs ? { typingAttrs: state.typingAttrs } : {}),
    };

    if (transaction.operations.length > 0) {
      const newRoot = RichDocOT.applyCopyOnWrite(
        { type: 'doc', content: nextState.pendingDoc },
        transaction.operations as RichDocOTOperation[],
        (schema) => this.#nodes.createShallow(schema),
        createDocumentDraft(state.pendingDoc, transaction.operations.length),
      );
      nextState.pendingDoc = Array.isArray(newRoot.content) ? (newRoot.content as RichDocNode[]) : [];
    }

    const steps = transaction.getMeta<DocEditingTransactionStep[]>(DocEditingTransactionMeta.Steps) ??
      (transaction.operations.length ? [createDocSelectionOTStep(transaction.operations as RichDocOTOperation[])] : []);
    const explicitSelection = transaction.getMeta<DocSelectionState>(DocEditingTransactionMeta.ReplaceSelection);
    const mapped = explicitSelection ?? mapDocSelectionSteps(this.#selections, state.docSelection, steps, nextState.pendingDoc, state.pendingDoc, this.#nodes);
    nextState.docSelection = this.#selections.normalize(mapped, { document: nextState.pendingDoc, nodes: this.#nodes });
    // Restore a caret only when a content mutation invalidated all selection targets.
    // Explicitly clearing focus must not manufacture a caret in the first paragraph.
    if (transaction.operations.length && !nextState.docSelection.selections.length &&
        state.docSelection.selections.length && !explicitSelection && nextState.pendingDoc.length) {
      nextState.docSelection = this.#initialSelection(nextState.pendingDoc);
    }
    if (equalDocSelectionState(nextState.docSelection, state.docSelection)) nextState.docSelection = state.docSelection;
    const typingAttrs = transaction.getMeta<Record<string, unknown>>(DocEditingTransactionMeta.TypingAttrs);
    if (typingAttrs !== undefined) nextState.typingAttrs = typingAttrs;
    else if (
      !transaction.getMeta<boolean>(DocEditingTransactionMeta.PreserveTypingAttrs) &&
      (steps.length > 0 || transaction.operations.length > 0 || explicitSelection)
    )
      delete nextState.typingAttrs;

    const preferredX = transaction.getMeta<number | null>(DocEditingTransactionMeta.PreferredX);
    nextState.preferredX = preferredX !== void 0 ? preferredX ?? null : null;

    return nextState;
  }

  /** Current document input session state. */
  public get session(): DocEditingState {
    return this.getState();
  }

  /** Schema capabilities used by feature commands and selection queries. */
  public get nodeRegistry(): DocNodeRegistry { return this.#nodes; }
  /** Selection target resolvers for the active editor. */
  public get selectionRegistry(): DocSelectionRegistry { return this.#selections; }

  /** Derives the current text planning range from the primary selection. */
  public readTextRange(): DocTextRange {
    const state = this.session;
    const range = getPrimaryDocTextRange(state.docSelection);
    if (range) return range;
    const point = state.docSelection.primary?.head;
    const primary = getPrimaryDocSelection(state.docSelection);
    const context = { document: state.pendingDoc, nodes: this.#nodes };
    const position = primary && this.#selections.caret(primary, context) ||
      point && resolveSelectionCaret(point, context) ||
      { path: findDocTextPath(state.pendingDoc, 'first', this.#nodes) ?? [0, 0], offset: 0 };
    return { anchor: position, head: position };
  }

  /** All editable text ranges contributed by the current selection. */
  public readSelectedTextRanges(): readonly DocTextRange[] {
    const { pendingDoc: document, docSelection } = this.session;
    const context = { document, nodes: this.#nodes };
    return resolveDocSelectionTextRanges(this.#selections.targets(docSelection, context), context);
  }

  /** Resolves inline formatting targets with the same ranges used by style commands. */
  public readSelectedTextPatches() {
    const document = this.session.pendingDoc;
    return this.readSelectedTextRanges().flatMap((range) => buildInlineTextRangePatchPlan(document, range, () => ({})));
  }

  #initialSelection(document: RichDocNode[]): DocSelectionState {
    const position = { path: findDocTextPath(document, 'first', this.#nodes) ?? [0, 0], offset: 0 };
    return createDocTextSelectionState({ anchor: position, head: position });
  }

  /** Reads the insertion run, including staged typing attrs, without mutating persisted text. */
  public readInsertionTextNode(): TextNode | undefined {
    const state = this.session;
    if (!isDocSelectionCaret(state.docSelection)) return undefined;
    const node = resolveNode(state.pendingDoc, this.readTextRange().head.path);
    if (!node || !this.#nodes.isTextType(node.type)) return undefined;
    return state.typingAttrs ? (Object.freeze({ ...node, attrs: state.typingAttrs }) as TextNode) : (node as TextNode);
  }

  /** Returns the derived layout snapshot used for vertical cursor movement. */
  public getLastSnapshot(): LayoutSnapshot | null {
    return this.#lastSnapshot;
  }

  /** Publishes committed document and selection projections after Core commits this plugin's transaction. */
  public onTransactionCommitted(transaction: Transaction): void {
    if (transaction.pluginKey?.key !== this.pluginKey.key) return;
    const documentChanged = transaction.operations.length > 0;
    if (documentChanged) this.#notifyDocumentListeners();
    this.#notifySelectionListeners();
  }

  /** Subscribes to committed document projection changes. */
  public subscribeDocument(listener: () => void): () => void {
    this.#documentListeners.add(listener);
    return () => this.#documentListeners.delete(listener);
  }

  /** Subscribes to committed selection projection changes. */
  public subscribeSelection(listener: () => void): () => void {
    this.#selectionListeners.add(listener);
    return () => this.#selectionListeners.delete(listener);
  }

  /** Replaces local selection during session restoration without changing document content. */
  public restoreSelection(selection: DocSelectionState): void {
    this.#replaceSessionState({ ...this.getState(), docSelection: captureDocSelectionState(selection), preferredX: null });
    this.#notifySelectionListeners();
  }

  /** Replaces the current edit session document and selection. */
  public resetSession(doc: RichDocNode[], selection?: DocSelectionState): void {
    this.#assertDocumentRestorationOpen();
    const pendingDoc = this.#stateCommitToken ? cloneRichDocument(doc).map((node) => this.#nodes.create(node)) : doc;
    const docSelection = selection ?? this.#initialSelection(pendingDoc);
    this.#replaceSessionState({
      pendingDoc,
      docSelection: this.#stateCommitToken ? cloneDocSelectionState(docSelection) : docSelection,
      preferredX: null,
    });
    this.#lastSnapshot = null;
    this.#notifyDocumentListeners();
    this.#notifySelectionListeners();
  }

  /** Clears the current edit session state. */
  public clearSession(): void {
    this.#assertDocumentRestorationOpen();
    this.#replaceSessionState({
      pendingDoc: [],
      docSelection: this.#initialSelection([]),
      preferredX: null,
    });
    this.#lastSnapshot = null;
  }

  #notifyDocumentListeners(): void {
    this.#runWithoutMutationAuthority(() =>
      this.#documentListeners.forEach((listener) => {
        try {
          listener();
        } catch (error) {
          this.#platform?.warn('Doc document listener failed.', error);
        }
      }),
    );
  }

  #notifySelectionListeners(): void {
    this.#runWithoutMutationAuthority(() =>
      this.#selectionListeners.forEach((listener) => {
        try {
          listener();
        } catch (error) {
          this.#platform?.warn('Doc selection listener failed.', error);
        }
      }),
    );
  }

  /** Stores the last layout snapshot for cursor navigation. */
  public setLastSnapshot(snapshot: LayoutSnapshot | null): void {
    if (this.#stateCommitToken && this.#restorationSealed && !this.#isCommandExecuting?.()) {
      throw new SearError('Doc layout changes must run through editor.commands.run(...).');
    }
    this.#lastSnapshot = snapshot ? lockLayoutSnapshot(snapshot) : null;
  }

  #assertDocumentRestorationOpen(): void {
    if (this.#stateCommitToken && this.#restorationSealed) {
      throw new SearError(
        'Assembled Doc content must change through editor.commands.run(...) with a RichDocOT transaction.',
      );
    }
  }

  /** Builds a workspace transaction from a rich-document domain command. */
  public createTransaction(command: DocCommand, docTransaction: DocTransaction = new DocTransaction()): Transaction {
    let existingIds: Set<string> | undefined;
    if (this.session.typingAttrs) docTransaction.setMeta('doc.currentTypingAttrs', this.session.typingAttrs);
    const tr = command(docTransaction, {
      ...this.getState(),
      textRange: this.readTextRange(),
      selectionState: this.session.docSelection,
      selectionRegistry: this.#selections,
      lastSnapshot: this.#lastSnapshot,
      nodes: this.#nodes,
      createNodeId: () => {
        if (this.#platform) return this.#platform.createId('doc-node');
        existingIds ??= this.#collectNodeIds();
        let id: string;
        do {
          id = `local-doc-node-${++this.#localNodeId}`;
        } while (existingIds.has(id));
        return id;
      },
    });
    const transaction = createTransaction(this.pluginKey);
    transaction.addOperation(tr.steps.flatMap((s) => s.ops) as never);
    transaction.setMeta(
      DocEditingTransactionMeta.Steps,
      tr.steps,
    );
    transaction.setMeta(DocEditingTransactionMeta.PreferredX, tr.getMeta<number | null>('preferredX'));
    transaction.setMeta(DocEditingTransactionMeta.SelectionOnly, tr.getMeta<boolean>('selectionOnly') === true);
    transaction.setMeta(DocEditingTransactionMeta.TypingAttrs, tr.getMeta<Record<string, unknown>>('doc.typingAttrs'));
    transaction.setMeta(DocEditingTransactionMeta.PreserveTypingAttrs, tr.getMeta<boolean>('doc.preserveTypingAttrs'));
    return transaction;
  }

  /** Builds a transaction for committed text input. */
  public createInputTransaction(text: string): Transaction {
    const attrs = this.session.typingAttrs;
    if (!attrs || !isDocSelectionCaret(this.session.docSelection))
      return this.#edit({ kind: 'insert', text }, editDocSelection(inputCommand(text), deleteBackwardCommand(), text));
    const node = this.readInsertionTextNode();
    const actual = resolveNode(this.session.pendingDoc, this.readTextRange().head.path);
    const command =
      attrs && node && JSON.stringify(attrs) !== JSON.stringify(actual?.attrs)
        ? insertDocFragmentCommand({
            blocks: [{ type: this.#nodes.requireDefaultBlockType(), content: [{ type: node.type, text, attrs }] }],
          })
        : inputCommand(text);
    return this.createTransaction((transaction, state) => {
      command(transaction, state);
      transaction.setMeta('doc.preserveTypingAttrs', true);
      return transaction;
    });
  }

  #collectNodeIds(): Set<string> {
    const existing = new Set<string>();
    function collect(nodes: readonly RichDocNode[]): void {
      for (const node of nodes) {
        if (node.id) existing.add(node.id);
        if (node.content?.length) collect(node.content);
      }
    }
    collect(this.session.pendingDoc);
    return existing;
  }

  /** Plans an inline break using the registered inline node and the source run marks. */
  public createSoftBreakTransaction(): Transaction {
    const type = this.#nodes.getInlineBreakType();
    if (!type) throw new SearError('No inline break registered.');
    const start = normalizeSelection(this.readTextRange()).start;
    const source = this.readInsertionTextNode() ?? resolveNode(this.session.pendingDoc, start.path);
    const insertBreak = insertDocFragmentCommand({
      blocks: [{
        type: this.#nodes.requireDefaultBlockType(),
        content: [
          { type, text: '\n', attrs: source?.attrs ?? {} },
          { type: this.#nodes.requireDefaultTextType(), text: '', attrs: source?.attrs ?? {} },
        ],
      }],
    });
    return this.createTransaction(editDocSelection(insertBreak, deleteBackwardCommand(), '\n'));
  }

  /** Splits the current block with its registered editing policy. */
  public createSplitParagraphTransaction(): Transaction {
    return this.#edit({ kind: 'split' }, editDocSelection(splitParagraphCommand(), deleteBackwardCommand(), ""));
  }

  /** Builds a transaction for Backspace deletion. */
  public createDeleteTransaction(): Transaction {
    return this.#edit({ kind: 'delete', direction: 'backward' }, editDocSelection(deleteBackwardCommand(), deleteBackwardCommand()));
  }

  /** Deletes every selected semantic target in one transaction. */
  public createDeleteContentTransaction(intent: DocDeleteIntent): Transaction {
    return this.#edit({ kind: 'delete', direction: intent.direction }, editDocSelection(deleteContentCommand(intent), deleteBackwardCommand(), undefined, intent));
  }

  /** Builds a transaction that selects all content in the current document session. */
  public createSelectAllTransaction(): Transaction {
    return this.createTransaction(selectAllCommand());
  }

  /** Builds a RichDoc OT transaction that replaces the active document session. */
  public createReplaceDocumentTransaction(document: RichDocNode[], selection?: DocSelectionState): Transaction {
    const transaction = createTransaction(this.pluginKey);
    const operations: RichDocOTOperation[] = [];
    for (let index = this.session.pendingDoc.length - 1; index >= 0; index--) {
      operations.push({
        p: [index],
        [RichDocOTActionName.NodeDelete]: this.session.pendingDoc[index],
      } as RichDocOTOperation);
    }
    document.forEach((node, index) => {
      operations.push({
        p: [index],
        [RichDocOTActionName.NodeInsert]: node,
      } as RichDocOTOperation);
    });
    transaction.addOperation(operations);
    transaction.setMeta(
      DocEditingTransactionMeta.ReplaceSelection,
      selection ?? this.#initialSelection(document),
    );
    return transaction;
  }

  /** Builds a transaction for arrow-key cursor navigation. */
  public createArrowTransaction(
    direction: DocCursorDirection,
    shiftKey: boolean,
    options: Pick<DocNavigationIntent, 'granularity' | 'pageHeight'> = {},
  ): Transaction {
    const selection = this.session.docSelection;
    const primary = getPrimaryDocSelection(selection);
    const context = { document: this.session.pendingDoc, nodes: this.#nodes };
    if (selection.selections.length > 1 && selection.selections.every(isDocTextSelection) &&
        selection.selections.every((item) => !isDocTextSelection(item) || !item.draft)) {
      return this.createTransaction((transaction, state) => {
        let preferredX: number | null | undefined;
        const items = selection.selections.map((item) => {
          if (!isDocTextSelection(item)) return item;
          const movement = moveCursorCommand(direction, shiftKey, options)(new DocTransaction(), { ...state, textRange: item });
          const next = movement.steps.at(-1)?.selection;
          const range = next && getPrimaryDocTextRange(next);
          if (item.id === primary?.id) preferredX = movement.getMeta<number | null>('preferredX');
          return range ? { ...item, ...range } : item;
        });
        const focused = items.find((item) => item.id === primary?.id);
        const next = this.#selections.withPrimary(items, focused ? { selectionId: focused.id, ...this.#selections.bounds(focused) } : null);
        return transaction.setSelection(next).setMeta('preferredX', preferredX).setMeta('selectionOnly', true);
      });
    }
    // A continuous range crossing an embedded block collapses once, at its outer editable edge.
    if (!shiftKey && (direction === 'left' || direction === 'right') && primary &&
        selection.selections.some(isDocBlockSelection) &&
        selection.selections.every(item => item.groupId === primary.groupId && (isDocBlockSelection(item) || isDocTextSelection(item)))) {
      const ranges = selection.selections.filter(isDocTextSelection).map(normalizeSelection)
        .sort((a, b) => compareCursor(a.start, b.start));
      const caret = direction === 'left' ? ranges[0]?.start : ranges.at(-1)?.end;
      if (caret) return this.createTransaction(tr =>
        tr.setTextSelection({ anchor: caret, head: caret }).setMeta('selectionOnly', true));
    }
    if (!shiftKey && direction === 'right' && primary && isDocBlockSelection(primary) && !primary.parentPath.length) {
      const index = Math.min(primary.to, context.document.length - 1);
      const block = context.document[index];
      const point = block && findSelectionTextPoint(block, [index], index === primary.to ? 'start' : 'end', context);
      if (point) {
        const caret = { path: [...point.path], offset: point.offset };
        return this.createTransaction((tr) => tr.setTextSelection({ anchor: caret, head: caret }).setMeta('selectionOnly', true));
      }
    }
    if (primary && !isDocTextSelection(primary)) {
      const moved = this.#selections.navigate(primary, {
        row: direction === 'up' ? -1 : direction === 'down' ? 1 : 0,
        column: direction === 'left' ? -1 : direction === 'right' ? 1 : 0,
        ...(options.granularity === DocNavigationGranularity.Line ? { lineEdge: true } : {}),
      }, shiftKey, context);
      if (moved) {
        const bounds = this.#selections.bounds(moved);
        const anchor = shiftKey ? selection.primary?.anchor ?? bounds.anchor : bounds.anchor;
        const items = shiftKey ? resolveDocSelectionGesture(anchor, bounds.head, this.#selections, context) : [moved];
        const next = this.#selections.selectGroup(selection, items, anchor, bounds.head,
          shiftKey ? DocSelectionUpdateMode.Extend : DocSelectionUpdateMode.Replace, context);
        return this.createTransaction((tr) => tr.setSelection(next).setMeta('selectionOnly', true));
      }
    }
    if (shiftKey && selection.primary) {
      return this.createTransaction((transaction, state) => {
        const movement = moveCursorCommand(direction, true, options)(new DocTransaction(), state);
        const next = movement.steps.at(-1)?.selection;
        const head = next && getPrimaryDocTextRange(next)?.head;
        if (!head) return transaction;
        const anchor = selection.primary!.anchor, point = docTextPoint(head);
        const items = resolveDocSelectionGesture(anchor, point, this.#selections, context);
        return transaction.setSelection(this.#selections.selectGroup(selection, items, anchor, point, DocSelectionUpdateMode.Extend, context))
          .setMeta('preferredX', movement.getMeta('preferredX')).setMeta('selectionOnly', true);
      });
    }
    return this.createTransaction((transaction, state) => {
      const movement = moveCursorCommand(direction, false, options)(transaction, state);
      const next = movement.steps.at(-1)?.selection;
      const target = next && getPrimaryDocTextRange(next);
      if (target && target.head.path[0] !== state.textRange.head.path[0]) {
        for (const rule of this.#rules) {
          const plan = rule({ kind: 'navigate', target }, state);
          if (plan) return plan(movement, state);
        }
      }
      return movement;
    });
  }

  #replaceSessionState(state: DocEditingState): void {
    if (this.#restorationSealed && this.#isCommandExecuting && !this.#isCommandExecuting()) {
      throw new SearError('Doc input session changes must run through editor.commands.run(...).');
    }
    Plugin.prototype.setState.call(
      this,
      this.#stateCommitToken ? adoptCommittedDocEditingState(state) : state,
      this.#stateCommitToken ?? undefined,
    );
  }
}
