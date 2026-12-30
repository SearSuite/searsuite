/** @jest-environment node */

import {
  BaseDocumentPlugin,
  BasePlugin,
  ReadBaseDocumentQuery,
  ReadBaseHistoryStatusQuery,
  RedoBaseCommand,
  UndoBaseCommand,
  type BasePluginRuntimeContext,
} from '@searsuite/sear-assembly-base';
import { BaseKernel } from '@searsuite/sear-assembly-base-kernel';
import {
  AddBoardNodeCommand,
  BoardHistoryStatusObservation,
  BoardPlugin,
  ReadBoardDocumentQuery,
  UndoBoardCommand,
  type BoardPluginRuntimeContext,
} from '@searsuite/sear-assembly-board';
import { BoardKernel } from '@searsuite/sear-assembly-board-kernel';
import { defineQuery, type BaseCommandBus, type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { BoardNodeType } from '@searsuite/sear-domain-board';
import {
  createBaseValueOTOperation,
  createUpdateCellOTOperation,
  MatrixOTActionName,
  MatrixTransactionOT,
  type OTOperation,
  type UpdateCellOTOperation,
} from '@searsuite/sear-domain-ot';
import { createTransaction, type Transaction } from '@searsuite/sear-domain-transaction';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { createHeadlessBaseBookEditor, createHeadlessBoardEditor } from '../src';
import { createTestChannel } from './createTestChannel';

const Edit = defineCommand<'base', 'skip' | 'interleave' | 'partial-replay' | 'noop', void>('test.batch.edit');
const ReadCounter = defineQuery<void, number>('test.batch.counter');

@Injectable()
class Counter extends BasePlugin<number> {
  public static readonly symbol = Symbol('Counter');
  readonly #document: BaseDocumentPlugin;
  #runtime!: BasePluginRuntimeContext['runtime'];
  public override readonly transactionOT = {
    ownerId: 'test.counter',
    collaborative: true,
    definition: MatrixTransactionOT,
  };
  public override readonly documentState = {
    key: 'test.counter',
    capture: (count: number) => ({ count }),
    codec: {
      key: 'test.counter',
      serialize: ({ count }: { count?: number }) => count,
      deserialize: (value: unknown) => ({ count: Number(value) }),
    },
  };

  public constructor(@Inject(BaseDocumentPlugin.symbol) document: BaseDocumentPlugin) {
    super({ key: new PluginKey('Counter'), state: 0 });
    this.#document = document;
  }

  public configure({ runtime }: BasePluginRuntimeContext): void {
    this.#runtime = runtime;
  }

  public registerQueries(queries: QueryRegistry): void {
    queries.register(ReadCounter, () => this.getState());
  }

  public registerCommands(commands: BaseCommandBus): void {
    const runtime = this.#runtime;
    commands.register(Edit, (scenario) => {
      const edit = createTransaction(this.#document.key, [createBaseValueOTOperation('t', 'r', 'title', 'before', 'after')]);
      const count = (prev: number, value: number) => createTransaction(this.key, [createUpdateCellOTOperation([0, 0], value, prev)]);
      switch (scenario) {
        case 'noop': return runtime.commit(count(0, 9));
        case 'skip': return runtime.commit([count(0, 9), edit]);
        case 'interleave': return runtime.commit([count(0, 1), edit, count(1, 2)]);
        case 'partial-replay': return runtime.commit([edit, count(0, 5)]);
      }
    });
  }

  public apply(state: number, transaction: Transaction<OTOperation>): number | null {
    const [operation] = transaction.operations as UpdateCellOTOperation<number>[];
    const { value, prev } = operation![MatrixOTActionName.UpdateCell];
    if (value === 9 || (prev === 5 && value === 0)) return null;
    return state + value! - prev!;
  }
}

const ReadProjectionCount = defineQuery<void, number>('test.batch.projectionCount');

@Injectable()
class Projection extends BasePlugin<number> {
  public static readonly symbol = Symbol('Projection');
  public override readonly interestedIn = ['*'];
  public constructor() {
    super({ key: new PluginKey('Projection'), state: 0 });
  }
  public registerQueries(queries: QueryRegistry): void {
    queries.register(ReadProjectionCount, () => this.getState());
  }
  public apply(state: number): number {
    return state + 1;
  }
}

function openBook({ includeProjection = false } = {}) {
  const documentState = createBaseSnapshot();
  documentState.tableOrder.push('t');
  documentState.tables['t'] = {
    name: 'Tasks', primaryFieldId: 'title', fieldOrder: ['title'], fields: { title: { name: 'Title', type: 'text' } },
    recordOrder: ['r'], records: { r: { values: { title: 'before' } } }, views: {}, viewOrder: [],
  };
  const channel = createTestChannel('base.document');
  const editor = createHeadlessBaseBookEditor({
    documentState, collaboration: channel, plugins: includeProjection ? [Projection, Counter] : [Counter],
  });
  const read = () => [
    editor.queries.run(ReadCounter, undefined),
    editor.queries.run(ReadBaseDocumentQuery, undefined).tables['t'].records['r'].values['title'],
  ];
  const sent = () => channel.submitLocal.mock.calls.map(([id]) => id);
  return { editor, read, sent };
}

test('Base uses accepted transactions for history, undo and redo without sending a declined change', () => {
  const { editor, read, sent } = openBook();
  try {
    editor.commands.run(Edit, 'noop');
    expect(editor.queries.run(ReadBaseHistoryStatusQuery, undefined).canUndo).toBe(false);
    editor.commands.run(Edit, 'skip');
    expect(read()).toEqual([0, 'after']);
    expect(editor.commands.run(UndoBaseCommand, undefined).result).toBe(true);
    expect(read()).toEqual([0, 'before']);
    expect(editor.commands.run(RedoBaseCommand, undefined).result).toBe(true);
    expect(read()).toEqual([0, 'after']);
    expect(sent()).toEqual(['base.document', 'base.document', 'base.document']);
  } finally {
    editor.destroy();
  }
});

test('a wildcard projection does not turn a declined owner edit into a history or collaboration edit', () => {
  const { editor, read, sent } = openBook({ includeProjection: true });
  const count = () => editor.queries.run(ReadProjectionCount, undefined);
  try {
    editor.commands.run(Edit, 'noop');
    expect(count()).toBe(1);
    expect(editor.queries.run(ReadBaseHistoryStatusQuery, undefined).canUndo).toBe(false);
    expect(sent()).toEqual([]);
    editor.commands.run(Edit, 'skip');
    expect(count()).toBe(3);
    expect(read()).toEqual([0, 'after']);
    expect(editor.commands.run(UndoBaseCommand, undefined).result).toBe(true);
    expect(read()).toEqual([0, 'before']);
    expect(count()).toBe(4);
    expect(editor.commands.run(RedoBaseCommand, undefined).result).toBe(true);
    expect(read()).toEqual([0, 'after']);
    expect(count()).toBe(5);
    expect(sent()).toEqual(['base.document', 'base.document', 'base.document']);
  } finally {
    editor.destroy();
  }
});

test('Base publishes one interleaved batch in commit order independently of plugin registration order', () => {
  const { editor, read, sent } = openBook();
  try {
    editor.commands.run(Edit, 'interleave');
    expect(read()).toEqual([2, 'after']);
    expect(sent()).toEqual(['test.counter', 'base.document', 'test.counter']);
    expect(editor.commands.run(UndoBaseCommand, undefined).result).toBe(true);
    expect(read()).toEqual([0, 'before']);
    expect(sent().slice(3)).toEqual(['test.counter', 'base.document', 'test.counter']);
  } finally {
    editor.destroy();
  }
});

test('a declined first inverse keeps only the effective transaction for redo', () => {
  const { editor, read, sent } = openBook();
  try {
    editor.commands.run(Edit, 'partial-replay');
    expect(editor.commands.run(UndoBaseCommand, undefined).result).toBe(true);
    expect(read()).toEqual([5, 'before']);
    expect(editor.commands.run(RedoBaseCommand, undefined).result).toBe(true);
    expect(read()).toEqual([5, 'after']);
    expect(sent()).toEqual(['base.document', 'test.counter', 'base.document', 'base.document']);
  } finally {
    editor.destroy();
  }
});

test('a failed second seal preserves the original kernel owner for Base and Board', () => {
  let base!: BaseKernel;
  let board!: BoardKernel;
  @Injectable()
  class BaseProbe extends BasePlugin<null> {
    public static readonly symbol = Symbol('BaseProbe');
    public constructor() { super({ key: new PluginKey('BaseProbe'), state: null }); }
    public configure({ container }: BasePluginRuntimeContext): void { base = container.resolve(BaseKernel.symbol); }
    public apply(): null { return null; }
  }
  @Injectable()
  class BoardProbe extends BoardPlugin<null> {
    public static readonly symbol = Symbol('BoardProbe');
    public constructor() { super({ key: new PluginKey('BoardProbe'), state: null }); }
    public configure({ container }: BoardPluginRuntimeContext): void { board = container.resolve(BoardKernel.symbol); }
    public apply(): null { return null; }
  }
  const book = createHeadlessBaseBookEditor({ documentState: createBaseSnapshot(), plugins: [BaseProbe] });
  const editor = createHeadlessBoardEditor({ documentState: { nodes: [] }, plugins: [BoardProbe] });
  const foreign = {};
  for (const kernel of [base, board]) {
    expect(() => kernel.seal(() => {}, foreign)).toThrow(/already sealed/);
    expect(() => kernel.registerPublicationConsumer(() => {}, foreign)).toThrow(/assembly owner/);
    expect(() => kernel.destroy(foreign)).toThrow(/editor owner/);
  }
  expect(() => book.destroy()).not.toThrow();
  expect(() => editor.destroy()).not.toThrow();
});

test('Board submits an edit before the undo triggered by a history subscriber', () => {
  const channel = createTestChannel('board.nodes');
  const editor = createHeadlessBoardEditor({ documentState: { nodes: [] }, collaboration: channel });
  const remote = createTestChannel('board.nodes');
  const peer = createHeadlessBoardEditor({ documentState: { nodes: [] }, collaboration: remote });
  try {
    const stop = editor.observations.subscribe(BoardHistoryStatusObservation, ({ canUndo }) => {
      if (!canUndo) return;
      stop();
      editor.commands.run(UndoBoardCommand, undefined);
    });
    editor.commands.run(AddBoardNodeCommand, {
      type: BoardNodeType.Doc, resourceId: 'doc', x: 0, y: 0, width: 120, height: 100, zIndex: 0,
    });
    expect(channel.submitLocal).toHaveBeenCalledTimes(2);
    for (const [owner, operations] of channel.submitLocal.mock.calls) remote.receive(operations, owner);
    expect(peer.queries.run(ReadBoardDocumentQuery, undefined)).toEqual({ nodes: [] });
    expect(remote.submitLocal).not.toHaveBeenCalled();
  } finally {
    peer.destroy();
    editor.destroy();
  }
});
