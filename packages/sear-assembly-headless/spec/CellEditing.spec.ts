/** @jest-environment node */

import { ExportSheetStateCommand } from '@searsuite/sear-assembly-sheet-kernel';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import {
  OpenCellEditorCommand,
  HandleDocumentInputCommand,
  CommitCellEditCommand,
  CancelCellEditCommand,
  IsCellEditingQuery,
} from '@searsuite/sear-plugin-cell-editor';
import { UndoSheetCommand, RedoSheetCommand, SheetHistoryStatusObservation } from '@searsuite/sear-plugin-history';
import { Injectable } from '@searsuite/sear-foundation-di';
import {
  CollaborationStatusObservation,
  ConnectSheetCollaborationCommand,
  HeadlessCollabTransport,
  type CollaborationClientMessage,
  type CollaborationServerMessage,
} from '@searsuite/sear-plugin-collab';
import { TextInputKind } from '@searsuite/sear-domain-commands';
import { SheetPlugin } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import type { Transaction } from '@searsuite/sear-domain-transaction';
import { createHeadlessEditor } from '../src';

describe('headless cell editing', () => {
  it('keeps the sheet transport in commit order when a history subscriber immediately undoes a cell edit', async () => {
    const sent: CollaborationClientMessage[] = [];
    let receive!: (message: CollaborationServerMessage) => void;
    @Injectable()
    class RecordingTransport extends HeadlessCollabTransport {
      public override send(message: CollaborationClientMessage): void { sent.push(message); }
      public override subscribe(handler: typeof receive) {
        receive = handler;
        return () => {};
      }
    }
    @Injectable()
    class MutatingListener extends SheetPlugin<null> {
      public static readonly symbol = Symbol('MutatingListener');
      public constructor() { super({ key: new PluginKey('MutatingListener'), state: null }); }
      public registerState() { return { key: this.key, state: null }; }
      public apply(): null { return null; }
      public override onTransactionCommitted(transaction: Transaction): void {
        if (transaction.operations.length) transaction.operations[0]!.p[0] = 99;
        transaction.operations.length = 0;
      }
    }
    const editor = createHeadlessEditor({
      sheetState: createEmptySheetDocumentState(4, 4), collabTransport: RecordingTransport, plugins: [MutatingListener],
    });
    try {
      await editor.commands.run(ConnectSheetCollaborationCommand, {
        url: 'ws://example.test', resourceId: 'test-sheet',
      }).completion;
      const stop = editor.observations.subscribe(SheetHistoryStatusObservation, ({ canUndo }) => {
        if (!canUndo) return;
        stop();
        editor.commands.run(UndoSheetCommand, undefined);
      });
      editor.commands.run(OpenCellEditorCommand, { row: 1, column: 2 });
      editor.commands.run(HandleDocumentInputCommand, { kind: TextInputKind.Text, text: '123' });
      editor.commands.run(CommitCellEditCommand, undefined);
      expect(editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(1, 2)).toBeNull();
      expect(editor.observations.getSnapshot(CollaborationStatusObservation).pendingCount).toBe(2);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ payload: [{ p: [1, 2], uc: { value: { value: 123 }, prev: null } }] });
      receive({ ...sent[0]!, kind: 'accepted', serverRevision: 1 });
      expect(sent[1]).toMatchObject({ payload: [{ p: [1, 2], uc: { value: null, prev: { value: 123 } } }] });
      receive({ ...sent[1]!, kind: 'accepted', serverRevision: 2 });
      expect(editor.observations.getSnapshot(CollaborationStatusObservation).pendingCount).toBe(0);
    } finally {
      editor.destroy();
    }
  });

  it('edits, commits and replays a cell using the same business commands as a view', () => {
    const editor = createHeadlessEditor({ sheetState: createEmptySheetDocumentState(4, 4) });
    editor.commands.run(OpenCellEditorCommand, { row: 1, column: 2 });
    expect(editor.queries.run(IsCellEditingQuery, undefined)).toBe(true);
    editor.commands.run(HandleDocumentInputCommand, { kind: TextInputKind.Text, text: '123' });
    editor.commands.run(CommitCellEditCommand, undefined);
    expect(editor.queries.run(IsCellEditingQuery, undefined)).toBe(false);
    const read = () => editor.commands.run(ExportSheetStateCommand, undefined).sheetState.sheetData.getItem(1, 2);
    expect(read()?.value).toBe(123);
    editor.commands.run(UndoSheetCommand, undefined);
    expect(read()).toBeNull();
    editor.commands.run(RedoSheetCommand, undefined);
    expect(read()?.value).toBe(123);
    editor.commands.run(OpenCellEditorCommand, { row: 1, column: 2, replaceContent: true });
    editor.commands.run(HandleDocumentInputCommand, { kind: TextInputKind.Text, text: 'discard' });
    editor.commands.run(CancelCellEditCommand, undefined);
    expect(read()?.value).toBe(123);
    editor.destroy();
  });
});
