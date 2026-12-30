/** @jest-environment node */

import {
  BaseDocumentObservation,
  BaseHistoryStatusObservation,
  BaseNavigationObservation,
  BasePlugin,
  ReadBaseDocumentQuery,
  ReadBaseHistoryStatusQuery,
  ReadBaseNavigationQuery,
  SelectBaseTableCommand,
  SetBaseValueCommand,
  UndoBaseCommand,
  UnregisterBaseFormulaFunctionCommand,
  type BasePluginRuntimeContext,
} from '@searsuite/sear-assembly-base';
import {
  AddBoardNodeCommand,
  BoardDocumentObservation,
  BoardHistoryStatusObservation,
  BoardPlugin,
  ReadBoardDocumentQuery,
  ReadBoardHistoryStatusQuery,
  UndoBoardCommand,
  type BoardPluginRuntimeContext,
} from '@searsuite/sear-assembly-board';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { Injectable } from '@searsuite/sear-foundation-di';
import { createHeadlessBaseBookEditor, createHeadlessBoardEditor } from '../src';
import { createTestChannel } from './createTestChannel';

test('Base document, navigation and formula contributions register by phase before the initial selection', () => {
  const phases: string[] = [];
  @Injectable()
  class PhaseProbe extends BasePlugin<null> {
    public static readonly symbol = Symbol('BasePhaseProbe');
    #runtime!: BasePluginRuntimeContext['runtime'];
    public constructor() { super({ key: new PluginKey('BasePhaseProbe'), state: null }); }
    public apply(): null { return null; }
    public configure({ runtime }: BasePluginRuntimeContext): void {
      this.#runtime = runtime;
      phases.push('configure');
      expect(runtime.commands.has(SetBaseValueCommand)).toBe(false);
      expect(runtime.commands.has(UndoBaseCommand)).toBe(false);
      expect(runtime.commands.has('base.collaboration.receive')).toBe(false);
      expect(runtime.commands.has(SelectBaseTableCommand)).toBe(false);
      expect(runtime.commands.has(UnregisterBaseFormulaFunctionCommand)).toBe(false);
    }
    public registerCommands(): void {
      phases.push('commands');
      const { commands, queries } = this.#runtime;
      expect(commands.has(SetBaseValueCommand)).toBe(true);
      expect(commands.has(UndoBaseCommand)).toBe(true);
      expect(commands.has('base.collaboration.receive')).toBe(true);
      expect(commands.has(SelectBaseTableCommand)).toBe(true);
      expect(commands.has(UnregisterBaseFormulaFunctionCommand)).toBe(true);
      expect(queries.has(ReadBaseDocumentQuery)).toBe(false);
      expect(queries.has(ReadBaseNavigationQuery)).toBe(false);
      expect(queries.has(ReadBaseHistoryStatusQuery)).toBe(false);
    }
    public registerQueries(): void {
      phases.push('queries');
      const { queries, observations } = this.#runtime;
      expect(queries.has(ReadBaseDocumentQuery)).toBe(true);
      expect(queries.has(ReadBaseNavigationQuery)).toBe(true);
      expect(queries.has(ReadBaseHistoryStatusQuery)).toBe(true);
      expect(observations.has(BaseHistoryStatusObservation)).toBe(false);
      expect(observations.has(BaseDocumentObservation)).toBe(false);
      expect(observations.has(BaseNavigationObservation)).toBe(false);
    }
    public registerObservations(): void {
      phases.push('observations');
      const { observations } = this.#runtime;
      expect(observations.has(BaseDocumentObservation)).toBe(true);
      expect(observations.has(BaseHistoryStatusObservation)).toBe(true);
      expect(observations.getSnapshot(BaseNavigationObservation).tableId).toBeNull();
    }
    public initialize({ runtime }: BasePluginRuntimeContext): void {
      phases.push('initialize');
      expect(runtime.observations.getSnapshot(BaseNavigationObservation).tableId).toBe('t');
    }
  }
  const documentState = createBaseSnapshot();
  documentState.tableOrder.push('t');
  documentState.tables['t'] = {
    name: 'Tasks', primaryFieldId: 'title', fieldOrder: ['title'], fields: { title: { name: 'Title', type: 'text' } },
    recordOrder: [], records: {}, views: {}, viewOrder: [],
  };
  const editor = createHeadlessBaseBookEditor({
    documentState, plugins: [PhaseProbe], collaboration: createTestChannel('base.document'),
  });
  editor.destroy();
  expect(phases).toEqual(['configure', 'commands', 'queries', 'observations', 'initialize']);
});

test('Board document commands, queries and observations are installed in their respective phases', () => {
  const phases: string[] = [];
  @Injectable()
  class PhaseProbe extends BoardPlugin<null> {
    public static readonly symbol = Symbol('BoardPhaseProbe');
    #runtime!: BoardPluginRuntimeContext['runtime'];
    public constructor() { super({ key: new PluginKey('BoardPhaseProbe'), state: null }); }
    public apply(): null { return null; }
    public configure({ runtime }: BoardPluginRuntimeContext): void {
      phases.push('configure');
      this.#runtime = runtime;
      expect(runtime.commands.has(AddBoardNodeCommand)).toBe(false);
      expect(runtime.commands.has(UndoBoardCommand)).toBe(false);
      expect(runtime.commands.has('board.collaboration.receive')).toBe(false);
    }
    public registerCommands(): void {
      phases.push('commands');
      expect(this.#runtime.commands.has(AddBoardNodeCommand)).toBe(true);
      expect(this.#runtime.commands.has(UndoBoardCommand)).toBe(true);
      expect(this.#runtime.commands.has('board.collaboration.receive')).toBe(true);
      expect(this.#runtime.queries.has(ReadBoardHistoryStatusQuery)).toBe(false);
      expect(this.#runtime.queries.has(ReadBoardDocumentQuery)).toBe(false);
    }
    public registerQueries(): void {
      phases.push('queries');
      expect(this.#runtime.queries.has(ReadBoardDocumentQuery)).toBe(true);
      expect(this.#runtime.queries.has(ReadBoardHistoryStatusQuery)).toBe(true);
      expect(this.#runtime.observations.has(BoardHistoryStatusObservation)).toBe(false);
      expect(this.#runtime.observations.has(BoardDocumentObservation)).toBe(false);
    }
    public registerObservations(): void {
      phases.push('observations');
      expect(this.#runtime.observations.has(BoardDocumentObservation)).toBe(true);
      expect(this.#runtime.observations.has(BoardHistoryStatusObservation)).toBe(true);
    }
  }
  const editor = createHeadlessBoardEditor({
    documentState: { nodes: [] }, plugins: [PhaseProbe], collaboration: createTestChannel('board.nodes'),
  });
  editor.destroy();
  expect(phases).toEqual(['configure', 'commands', 'queries', 'observations']);
});
