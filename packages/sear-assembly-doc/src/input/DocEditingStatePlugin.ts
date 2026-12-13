import { type DocNavigationIntent } from '@searsuite/sear-domain-commands';
import { Plugin, PluginKey } from '@searsuite/sear-assembly-plugin';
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
} from '@searsuite/sear-domain-commands';
import {
  cloneRichDocument,
  DocNodeRegistry,
  DocSelection,
  RichDocNode,
  isCollapsed,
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
  /** Inline style keys changed by a semantic document command. */
  ChangedInlineStyles: 'docInput.changedInlineStyles',
  /** Transient insertion attrs staged by inline-style commands. */
  TypingAttrs: 'docInput.typingAttrs',
  PreserveTypingAttrs: 'docInput.preserveTypingAttrs',
} as const;

type DocEditingTransactionStep = Pick<DocStep, 'mapSelection'>;

/** Document content, selection and transient state owned by an active editing session. */
export interface DocEditingState {
  /** Pending document content owned by the current edit session. */
  pendingDoc: RichDocNode[];
  /** Current rich-document selection. */
  docSelection: DocSelection;
  /** Preferred x-position for repeated vertical cursor movement. */
  preferredX: number | null;
  /** Explicit next-input attrs; cleared by navigation or unrelated document changes. */
  typingAttrs?: Record<string, unknown>;
}

/** Owns document editing state and applies transactions from semantic feature plugins. */
@Injectable()
export class DocEditingStatePlugin extends Plugin<DocEditingState> {
  readonly #nodes: DocNodeRegistry;
  readonly #platform: Platform | undefined;

  /** DI token for resolving the document editing-state owner. */
  public static readonly symbol: symbol = Symbol.for('DocEditingStatePlugin');
  /** Stable transaction owner key for document editing state. */
  public static readonly pluginKey: PluginKey = new PluginKey('DocInput');
  /** All document data mutations use the shared RichDoc OT operation family. */
  public override readonly transactionOT = {
    ownerId: 'doc.input',
    definition: RichDocTransactionOT,
    relations: [RichDocTransactionOTRelation],
  } as const;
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
    @Inject(Platform.symbol)
    platform?: Platform,
  ) {
    super({
      key: DocEditingStatePlugin.pluginKey,
      state: {
        pendingDoc: [],
        docSelection: {
          anchor: { path: [0, 0], offset: 0 },
          head: { path: [0, 0], offset: 0 },
        },
        preferredX: null,
      },
    });
    this.#platform = platform;
    this.#nodes = nodes;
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

    const steps = transaction.getMeta<DocEditingTransactionStep[]>(DocEditingTransactionMeta.Steps) ?? [];
    let selection = nextState.docSelection;
    for (const step of steps) {
      selection = step.mapSelection(selection, nextState.pendingDoc);
    }
    const explicitSelection = transaction.getMeta<DocSelection>(DocEditingTransactionMeta.ReplaceSelection);
    if (explicitSelection) selection = explicitSelection;
    nextState.docSelection = this.#stateCommitToken ? cloneSelection(selection) : selection;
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

  /** Reads the insertion run, including staged typing attrs, without mutating persisted text. */
  public readInsertionTextNode(): TextNode | undefined {
    const state = this.session;
    if (!isCollapsed(state.docSelection)) return undefined;
    const node = resolveNode(state.pendingDoc, state.docSelection.head.path);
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
  public restoreSelection(selection: DocSelection): void {
    this.#replaceSessionState({ ...this.getState(), docSelection: cloneSelection(selection), preferredX: null });
    this.#notifySelectionListeners();
  }

  /** Replaces the current edit session document and selection. */
  public resetSession(doc: RichDocNode[], selection?: DocSelection): void {
    this.#assertDocumentRestorationOpen();
    const pendingDoc = this.#stateCommitToken ? cloneRichDocument(doc).map((node) => this.#nodes.create(node)) : doc;
    const docSelection = selection ?? {
      anchor: { path: [0, 0], offset: 0 },
      head: { path: [0, 0], offset: 0 },
    };
    this.#replaceSessionState({
      pendingDoc,
      docSelection: this.#stateCommitToken ? cloneSelection(docSelection) : docSelection,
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
      docSelection: {
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 0 },
      },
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
      tr.steps.map((step) => ({ mapSelection: step.mapSelection })),
    );
    transaction.setMeta(DocEditingTransactionMeta.PreferredX, tr.getMeta<number | null>('preferredX'));
    transaction.setMeta(DocEditingTransactionMeta.SelectionOnly, tr.getMeta<boolean>('selectionOnly') === true);
    transaction.setMeta(DocEditingTransactionMeta.TypingAttrs, tr.getMeta<Record<string, unknown>>('doc.typingAttrs'));
    transaction.setMeta(DocEditingTransactionMeta.PreserveTypingAttrs, tr.getMeta<boolean>('doc.preserveTypingAttrs'));
    transaction.setMeta(
      DocEditingTransactionMeta.ChangedInlineStyles,
      tr.getMeta<readonly string[]>('doc.changedInlineStyles'),
    );

    return transaction;
  }

  /** Builds a transaction for committed text input. */
  public createInputTransaction(text: string): Transaction {
    const attrs = this.session.typingAttrs;
    if (!attrs) return this.createTransaction(inputCommand(text));
    const node = this.readInsertionTextNode();
    const actual = resolveNode(this.session.pendingDoc, this.session.docSelection.head.path);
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

  /** Builds a transaction for soft-enter paragraph splitting. */
  public createSplitParagraphTransaction(): Transaction {
    return this.createTransaction(splitParagraphCommand());
  }

  /** Builds a transaction for Backspace deletion. */
  public createDeleteTransaction(): Transaction {
    return this.createTransaction(deleteBackwardCommand());
  }

  /** Builds a transaction that selects all content in the current document session. */
  public createSelectAllTransaction(): Transaction {
    return this.createTransaction(selectAllCommand());
  }

  /** Builds a RichDoc OT transaction that replaces the active document session. */
  public createReplaceDocumentTransaction(document: RichDocNode[], selection?: DocSelection): Transaction {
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
      selection ?? {
        anchor: { path: [0, 0], offset: 0 },
        head: { path: [0, 0], offset: 0 },
      },
    );
    return transaction;
  }

  /** Builds a transaction for arrow-key cursor navigation. */
  public createArrowTransaction(
    direction: DocCursorDirection,
    shiftKey: boolean,
    options: Pick<DocNavigationIntent, 'granularity' | 'pageHeight'> = {},
  ): Transaction {
    return this.createTransaction(moveCursorCommand(direction, shiftKey, options));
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

function cloneSelection(selection: DocSelection): DocSelection {
  return {
    ...selection,
    anchor: { ...selection.anchor, path: [...selection.anchor.path] },
    head: { ...selection.head, path: [...selection.head.path] },
  };
}
