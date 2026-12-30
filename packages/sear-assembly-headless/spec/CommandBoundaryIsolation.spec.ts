/** @jest-environment node */

import { createHeadlessEditor, createHeadlessDocEditor } from '../src';
import {
  createSheetKernelEditor,
  SheetKernel,
  SheetChangesObservation,
  ExportSheetStateCommand,
  SheetClipboardWorkbookBridgeSymbol,
  type SheetClipboardWorkbookBridge,
} from '@searsuite/sear-assembly-sheet-kernel';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { CutRangeCommand, PasteRangeCommand, SheetClipboardCutSession } from '@searsuite/sear-plugin-clipboard';
import {
  ApplyFormatPainterCommand,
  CancelFormatPainterCommand,
  FormatPainterObservation,
  SheetFormatPainterSession,
  StartFormatPainterCommand,
} from '@searsuite/sear-plugin-format-painter';
import { SetRangeCellFillCommand } from '@searsuite/sear-plugin-cell-fill';
import { type Container } from '@searsuite/sear-foundation-di';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { SheetCellInputValidationRegistry } from '@searsuite/sear-domain-cell-types';
import { GetSelectionNavigation, SelectRangeCommand } from '@searsuite/sear-plugin-selection';
import { OpenCellEditorCommand, CancelCellEditCommand, IsCellEditingQuery } from '@searsuite/sear-plugin-cell-editor';
import { DocEditingStatePlugin, InsertDocTextCommand } from '@searsuite/sear-assembly-doc';
import { createWorkbookRuntime, ActivateWorkbookSheetCommand, CaptureWorkbookSessionStateCommand, UndoWorkbookCommand, RedoWorkbookCommand } from '@searsuite/sear-assembly-workbook-kernel';
import { createWorkbookDocumentState } from '@searsuite/sear-domain-workbook';

import { createDocKernelEditor, DocKernel, ReadDocTextQuery } from '@searsuite/sear-assembly-doc-kernel';
import { DocNodeRegistry, ParagraphNode, TextNode } from '@searsuite/sear-domain-doc';
import { createSheetTransaction } from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { createUpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { SheetDataPlugin } from '@searsuite/sear-plugin-sheet-data';
import { SheetExternalHistory } from '@searsuite/sear-plugin-history';

const source = { start: [0, 0] as const, end: [0, 0] as const };

function initialSheet() {
  const state = createEmptySheetDocumentState(4, 4);
  state.sheetData.addItem(0, 0, { type: 'string', value: 'A1' });
  state.sheetData.addItem(1, 0, { type: 'string', value: 'A2' });
  return state;
}

it('detaches the public cut result from the source retained for a later paste', () => {
  const editor = createHeadlessEditor({ sheetState: initialSheet() });
  try {
    const cut = editor.commands.run(CutRangeCommand, { range: source });
    (cut.range.start as [number, number])[0] = 1;
    (cut.range.end as [number, number])[0] = 1;
    editor.commands.run(PasteRangeCommand, { payload: cut.payload, target: [0, 1] });
    const state = editor.commands.run(ExportSheetStateCommand, undefined).sheetState;
    expect(state.sheetData.getItem(0, 0)).toBeNull();
    expect(state.sheetData.getItem(1, 0)?.value).toBe('A2');
    expect(state.sheetData.getItem(0, 1)?.value).toBe('A1');
  } finally {
    editor.destroy();
  }
});

it('protects retained clipboard and borrowed format painter session handles', () => {
  let container!: Container;
  const session = new SheetFormatPainterSession();
  const editor = createSheetKernelEditor({
    sheetState: initialSheet(),
    adapters: {
      platform: NodePlatform,
      registerEnvironment: (value) => {
        container = value;
        container.registerInstance(SheetFormatPainterSession.symbol, session);
      },
    },
  });
  try {
    editor.commands.run(SetRangeCellFillCommand, { fills: [{ anchor: [0, 0], focus: [0, 0], fill: '#ff0000' }] });
    editor.commands.run(StartFormatPainterCommand, { source });
    expect(() => session.clear()).toThrow('editor.commands.run');
    expect(() => session.start(
      {} as never, { plan: () => [] }, { mode: null, source: null },
    )).toThrow('editor.commands.run');
    expect(editor.observations.getSnapshot(FormatPainterObservation).mode).not.toBeNull();
    editor.commands.run(ApplyFormatPainterCommand, { destination: { start: [1, 1], end: [1, 1] } });
    expect(editor.commands.run(ExportSheetStateCommand, undefined).sheetState.cellFills.getItem(1, 1)).toBe('#ff0000');
    editor.commands.run(CutRangeCommand, { range: source });
    const cutSession = container.resolve<SheetClipboardCutSession>(SheetClipboardCutSession.symbol);
    const pending = cutSession.getPending()!;
    expect(() => { (pending.range.start as [number, number])[0] = 1; }).toThrow();
    expect(() => cutSession.cancel()).toThrow('command');
    expect(cutSession.getPending()?.range).toEqual(source);
  } finally {
    editor.destroy();
  }
});

it('publishes Sheet command receipts without executable plans or stale edit callbacks', () => {
  const editor = createHeadlessEditor({ sheetState: initialSheet() });
  const observed: unknown[] = [];
  const stop = editor.commands.subscribe(event => { if (event.result) observed.push(event.result); });
  try {
    const first = editor.commands.run(SelectRangeCommand, { anchor: [0, 0], focus: [0, 0] });
    editor.commands.run(SelectRangeCommand, { anchor: [2, 2], focus: [2, 2] });
    const start = editor.commands.run(StartFormatPainterCommand, { source });
    editor.commands.run(CancelFormatPainterCommand, undefined);
    editor.commands.run(OpenCellEditorCommand, { row: 0, column: 0 });
    const cancel = editor.commands.run(CancelCellEditCommand, undefined);
    editor.commands.run(OpenCellEditorCommand, { row: 1, column: 1 });
    for (const result of [first, start, cancel, ...observed]) {
      expect(result).not.toHaveProperty('pipeline');
      expect(result).not.toHaveProperty('effects');
      expect(result).toHaveProperty('execution.command');
    }
    expect(Object.isFrozen(first.execution.steps)).toBe(true);
    expect(editor.queries.run(GetSelectionNavigation, undefined)).toMatchObject({ origin: [2, 2], cursor: [2, 2] });
    expect(editor.observations.getSnapshot(FormatPainterObservation).mode).toBeNull();
    expect(editor.queries.run(IsCellEditingQuery, undefined)).toBe(true);
    editor.commands.run(CancelCellEditCommand, undefined);
  } finally {
    stop();
    editor.destroy();
  }
});

it('publishes the same data-only receipt from Doc execution and lifecycle observations', () => {
  const editor = createHeadlessDocEditor({ documentState: { document: [] } });
  const observed: unknown[] = [];
  const stop = editor.commands.subscribe(event => { if (event.result) observed.push(event.result); });
  try {
    const result = editor.commands.run(InsertDocTextCommand, { text: 'safe' });
    expect(result).not.toHaveProperty('pipeline');
    expect(result.execution.command).toBe(InsertDocTextCommand.id);
    expect(observed).toEqual([result]);
    expect(Object.isFrozen(result.execution)).toBe(true);
  } finally {
    stop();
    editor.destroy();
  }
});

it('prepares a Workbook cut from the active Sheet command, rejecting arbitrary bridge calls', async () => {
  let mounted!: Container;
  const workbook = createWorkbookRuntime({
    documentState: createWorkbookDocumentState({
      id: 'audit',
      sheets: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
      sheetStates: { one: initialSheet(), two: createEmptySheetDocumentState(4, 4) },
    }),
    adapters: { platform: NodePlatform, registerEnvironment: (container) => { mounted = container; } },
  });
  const validateClear = jest.spyOn(SheetCellInputValidationRegistry.prototype, 'validateClear');
  try {
    const cut = workbook.sheets.getActiveEditor().commands.run(CutRangeCommand, { range: source });
    expect(validateClear).toHaveBeenCalledTimes(1);
    const bridge = mounted.resolve<SheetClipboardWorkbookBridge>(SheetClipboardWorkbookBridgeSymbol);
    expect(() => bridge.prepareCut(cut.payload.structured!.cutId!, 'one', { start: [1,0], end: [1,0] })).toThrow('mounted source Sheet');
    const preparation = (id: string) => workbook.commands.getRegisteredCommands().find((item) => item.id === id)!;
    const cutId = cut.payload.structured!.cutId!;
    expect(() => workbook.commands.run(preparation('workbook.clipboard.prepareCut'), {
      cutId, sourceId: 'one', range: source,
    })).toThrow('No pending clipboard request');
    const history = mounted.resolve<SheetExternalHistory>(SheetExternalHistory.symbol);
    const readSequence = () => (workbook.commands.run(CaptureWorkbookSessionStateCommand, undefined)
      .result.sessionState['workbook.history'] as { sequence: number }).sequence;
    const sequence = readSequence();
    expect(() => history.nextSequence()).toThrow('mounted Sheet');
    expect(readSequence()).toBe(sequence);

    workbook.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'two' });
    const targetBridge = mounted.resolve<SheetClipboardWorkbookBridge>(SheetClipboardWorkbookBridgeSymbol);
    const input = { payload: cut.payload, target: [0, 0] as const };
    expect(() => targetBridge.prepareMove(cut.payload.structured!.cutId!, 'one', 'two', input)).toThrow('mounted target Sheet');
    expect(() => workbook.commands.run(preparation('workbook.clipboard.prepareMove'), {
      cutId, sourceId: 'one', targetId: 'two', paste: input,
    })).toThrow('No pending clipboard request');

    const target = workbook.sheets.getActiveEditor();
    const stalePaste = target.commands.run(PasteRangeCommand, input);
    target.commands.run(SetRangeCellFillCommand, { fills: [{ anchor: [3, 3], focus: [3, 3], fill: '#ff0000' }] });
    await expect(stalePaste.completion).rejects.toThrow('paste target changed');
    expect(target.commands.run(ExportSheetStateCommand, undefined).sheetState.cellFills.getItem(3, 3)).toBe('#ff0000');
    expect(workbook.document.getState().sheetStates['one']!.sheetData.getItem(0, 0)?.value).toBe('A1');

    const paste = workbook.sheets.getActiveEditor().commands.run(PasteRangeCommand, { payload: cut.payload, target: [0, 0] });
    await paste.completion;
    const read = () => workbook.document.getState().sheetStates;
    expect(read()['one']!.sheetData.getItem(0, 0)).toBeNull();
    expect(read()['one']!.sheetData.getItem(1, 0)?.value).toBe('A2');
    expect(read()['two']!.sheetData.getItem(0, 0)?.value).toBe('A1');
    workbook.commands.run(UndoWorkbookCommand, undefined);
    expect(read()['one']!.sheetData.getItem(0, 0)?.value).toBe('A1');
    expect(read()['two']!.sheetData.getItem(0, 0)).toBeNull();
    workbook.commands.run(RedoWorkbookCommand, undefined);
    expect(read()['one']!.sheetData.getItem(0, 0)).toBeNull();
    expect(read()['two']!.sheetData.getItem(0, 0)?.value).toBe('A1');
  } finally {
    validateClear.mockRestore();
    workbook.destroy();
  }
});


it('delivers Sheet publications without write authority and isolates each detailed observer', () => {
  let container!: Container;
  const editor = createSheetKernelEditor({
    sheetState: initialSheet(),
    adapters: { platform: NodePlatform, registerEnvironment: (value) => { container = value; } },
  });
  try {
    const kernel = container.resolve<SheetKernel>(SheetKernel.symbol);
    const write = () => kernel.executePipeline(new Pipeline('probe').addTransaction('probe', createSheetTransaction(
      SheetDataPlugin.pluginKey, [createUpdateCellOTOperation([2, 2], { type: 'string', value: 'probe' }, null)],
    )));
    const errors: unknown[] = [];
    const stopCommits = kernel.subscribeCommits(() => {
      try { write(); } catch (error) { errors.push(error); }
    });
    const stopPublications = kernel.subscribePublications(({ changes }) => {
      for (const entries of changes.values()) entries.forEach((entry) => { entry.operations.length = 0; });
      (changes as Map<unknown, unknown>).clear();
    });
    const detached = jest.fn();
    const stopDetached = kernel.subscribePublications(({ changes }) => detached(changes.size));
    const changes = jest.fn();
    const stopChanges = editor.observations.subscribe(SheetChangesObservation, changes);
    expect(() => kernel.registerPublicationConsumer(write, {})).toThrow('assembly owner');
    editor.commands.run(SetRangeCellFillCommand, { fills: [{ anchor: [0, 0], focus: [0, 0], fill: '#ff0000' }] });
    expect(errors).toEqual([expect.objectContaining({ message: expect.stringContaining('editor.commands.run') })]);
    expect(detached).toHaveBeenCalledWith(expect.any(Number));
    expect(detached.mock.calls[0]?.[0]).toBeGreaterThan(0);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(2, 2)).toBeNull();
    [stopCommits, stopPublications, stopDetached, stopChanges].forEach((stop) => stop());
  } finally {
    editor.destroy();
  }
});

it('delivers Doc publications without write authority', () => {
  function documentOf(text: string) {
    return [DocNodeRegistry.create({
      type: ParagraphNode.nodeType, attrs: {},
      content: [{ type: TextNode.nodeType, attrs: {}, content: [], text }],
    })];
  }
  let container!: Container;
  const editor = createDocKernelEditor({
    documentState: { document: documentOf('before') },
    adapters: { platform: NodePlatform, registerEnvironment: (value) => { container = value; } },
  });
  try {
    const kernel = container.resolve<DocKernel>(DocKernel.symbol);
    const input = container.resolve<DocEditingStatePlugin>(DocEditingStatePlugin.symbol);
    const errors: unknown[] = [];
    const stop = kernel.subscribePublications(() => {
      try {
        kernel.executePipeline(new Pipeline('probe').addTransaction('probe', input.createReplaceDocumentTransaction(documentOf('probe'))));
      } catch (error) {
        errors.push(error);
      }
    });
    editor.commands.run(InsertDocTextCommand, { text: 'normal' });
    expect(errors).toEqual([expect.objectContaining({ message: expect.stringContaining('editor.commands.run') })]);
    expect(editor.queries.run(ReadDocTextQuery, undefined)).toBe('normalbefore');
    stop();
  } finally {
    editor.destroy();
  }
});
