/** @jest-environment node */
import {
  AddDocSelectionCommand,
  MergeDocTableCellsCommand,
  CutDocSelectionCommand,
  DeleteDocBackwardCommand,
  InsertDocTextCommand,
  MoveDocCursorCommand,
  PasteDocClipboardCommand,
  ReadDocClipboardSelectionQuery,
  RedoDocCommand,
  SetDocBoldCommand,
  SetDocSelectionCommand,
  UndoDocCommand,
  UpdateDocSelectionGestureCommand,
} from '@searsuite/sear-assembly-doc';
import { ReadDocDocumentQuery, ReadDocSelectionQuery } from '@searsuite/sear-assembly-doc-kernel';
import {
  createDocTextSelectionState,
  DocClipboardMime,
  DocNodeRegistry,
  DocSelectionPointType,
  DocSelectionType,
  DocSelectionUpdateMode,
  docTextPoint,
  type DocTextSelection,
  type DocCellSelectionPoint,
  type DocCursorPos,
} from '@searsuite/sear-domain-doc';
import { createHeadlessDocEditor } from '../src';

const paragraph = (text: string) => DocNodeRegistry.create({ type: 'paragraph', content: [{ type: 'text', text }] });
const table = () =>
  DocNodeRegistry.create({
    type: 'table',
    content: [
      ['A1', 'B1', 'C1'],
      ['A2', 'B2', 'C2'],
      ['A3', 'B3', 'C3'],
    ].map((row) => ({
      type: 'tableRow',
      content: row.map((text) => ({ type: 'tableCell', content: [paragraph(text)] })),
    })),
  });
const cell = (row: number, column: number): DocCellSelectionPoint => ({
  type: DocSelectionPointType.Cell,
  tablePath: [1],
  row,
  column,
});
const position = (rank: number, offset: number): DocCursorPos => ({ path: [rank, 0], offset });

describe('unified Doc selection', () => {
  it('captures and clears a mixed text and rectangular selection atomically and restores it through history', () => {
    const original = [paragraph('before'), table(), paragraph('after')];
    const editor = createHeadlessDocEditor({ documentState: { document: original } });
    try {
      editor.commands.run(UpdateDocSelectionGestureCommand, {
        anchor: docTextPoint(position(0, 2)),
        head: cell(1, 1),
        mode: DocSelectionUpdateMode.Replace,
      });
      const selection = editor.queries.run(ReadDocSelectionQuery, undefined);
      expect(selection.selections.map((item) => item.type)).toEqual([DocSelectionType.Text, DocSelectionType.Table]);
      expect(new Set(selection.selections.map((item) => item.groupId)).size).toBe(1);
      const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
      expect(capture.data.formats[DocClipboardMime.Text]).toBe('fore\nA1\tB1\nA2\tB2');
      editor.commands.run(CutDocSelectionCommand, { selection: capture.selection, signature: capture.signature });
      const after = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      expect(Reflect.get(after[0].content[0], 'text')).toBe('be');
      expect(Reflect.get(after[1].content[0].content[0].content[0].content[0], 'text')).toBe('');
      expect(Reflect.get(after[1].content[0].content[2].content[0].content[0], 'text')).toBe('C1');
      expect(after[1].type).toBe('table');
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(original);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(selection);
      editor.commands.run(RedoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(after);
    } finally {
      editor.destroy();
    }
  });

  it('uses the same mixed range when dragging in reverse, and selects whole intervening tables as blocks', () => {
    const editor = createHeadlessDocEditor({
      documentState: { document: [paragraph('before'), table(), paragraph('after')] },
    });
    try {
      editor.commands.run(UpdateDocSelectionGestureCommand, {
        anchor: cell(1, 1),
        head: docTextPoint(position(0, 2)),
        mode: DocSelectionUpdateMode.Replace,
      });
      expect(editor.queries.run(ReadDocClipboardSelectionQuery, undefined)?.data.formats[DocClipboardMime.Text]).toBe(
        'fore\nA1\tB1\nA2\tB2',
      );
      editor.commands.run(UpdateDocSelectionGestureCommand, {
        anchor: docTextPoint(position(0, 2)),
        head: docTextPoint(position(2, 2)),
        mode: DocSelectionUpdateMode.Replace,
      });
      const selection = editor.queries.run(ReadDocSelectionQuery, undefined);
      expect(selection.selections.map((item) => item.type)).toEqual([
        DocSelectionType.Text,
        DocSelectionType.Block,
        DocSelectionType.Text,
      ]);
      editor.commands.run(DeleteDocBackwardCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document.some((node) => node.type === 'table')).toBe(
        false,
      );
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(selection);
    } finally {
      editor.destroy();
    }
  });

  it('replaces disjoint text ranges, remaps the multiple carets and preserves their history', () => {
    const editor = createHeadlessDocEditor({ documentState: { document: [paragraph('abcdef')] } });
    try {
      const first = { anchor: position(0, 1), head: position(0, 2) };
      editor.commands.run(SetDocSelectionCommand, { selection: createDocTextSelectionState(first) });
      const second: DocTextSelection = {
        id: '',
        groupId: '',
        type: DocSelectionType.Text,
        anchor: position(0, 4),
        head: position(0, 5),
      };
      editor.commands.run(AddDocSelectionCommand, {
        selections: [second],
        anchor: docTextPoint(second.anchor),
        head: docTextPoint(second.head),
      });
      const before = editor.queries.run(ReadDocSelectionQuery, undefined);
      editor.commands.run(InsertDocTextCommand, { text: 'XY' });
      expect(Reflect.get(editor.queries.run(ReadDocDocumentQuery, undefined).document[0].content[0], 'text')).toBe(
        'aXYcdXYf',
      );
      const after = editor.queries.run(ReadDocSelectionQuery, undefined);
      expect(after.selections).toHaveLength(2);
      editor.commands.run(MoveDocCursorCommand, { direction: 'left' });
      const moved = editor.queries.run(ReadDocSelectionQuery, undefined);
      expect(moved.selections.map((item) => (item as DocTextSelection).head.offset).sort((a, b) => a - b)).toEqual([
        2, 6,
      ]);
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocSelectionQuery, undefined)).toEqual(before);
    } finally {
      editor.destroy();
    }
  });

  it('transfers a merged rectangle at a new logical origin in one undoable paste', () => {
    const editor = createHeadlessDocEditor({
      documentState: { document: [paragraph('before'), table(), paragraph('after'), table()] },
    });
    try {
      const select = (anchor: DocCellSelectionPoint, head = anchor) =>
        editor.commands.run(UpdateDocSelectionGestureCommand, { anchor, head, mode: DocSelectionUpdateMode.Replace });
      select(cell(0, 0), cell(0, 1));
      editor.commands.run(MergeDocTableCellsCommand, undefined);
      select(cell(0, 0), cell(1, 1));
      const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
      const target = { ...cell(1, 1), tablePath: [3] };
      select(target);
      const read = () => editor.queries.run(ReadDocDocumentQuery, undefined).document[3];
      const before = read();
      editor.commands.run(PasteDocClipboardCommand, { data: capture.data });
      const result = read();
      expect(result.content[1].content).toHaveLength(2);
      expect(result.content[1].content[1]).toMatchObject({
        attrs: { colspan: 2 }, content: [{ content: [{ text: 'A1' }] }, { content: [{ text: 'B1' }] }],
      });
      expect(result.content[2].content.slice(1)).toMatchObject([
        { content: [{ content: [{ text: 'A2' }] }] }, { content: [{ content: [{ text: 'B2' }] }] },
      ]);
      editor.commands.run(UndoDocCommand, undefined);
      expect(read()).toEqual(before);
      editor.commands.run(RedoDocCommand, undefined);
      expect(read()).toEqual(result);
    } finally {
      editor.destroy();
    }
  });

  it('pastes a typed Sheet row over native table cells and restores the exact sparse attributes in one undo', () => {
    const editor = createHeadlessDocEditor({
      documentState: { document: [paragraph('before'), table(), paragraph('after')] },
    });
    try {
      editor.commands.run(UpdateDocSelectionGestureCommand, {
        anchor: cell(1, 1), head: cell(1, 1), mode: DocSelectionUpdateMode.Replace,
      });
      const before = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      const transfer = (id: string, value: string) => ({
        id, portable: { width: 2, height: 1, values: [[0, value]] },
      });
      const payload = JSON.stringify({
        kind: 'searsuite.sheet-range', version: 3, source: [0, 0],
        rows: [[{ type: 'number', data: { value: 15 } }, { type: 'string', data: { value: 'A\tB' } }]],
        formats: [[null, null]],
        ownerFormats: [transfer('sheet.cellFill', '#abcdef'), transfer('sheet.verticalAlignment', 'bottom')],
      });
      const channel = 'application/x-searsuite-sheet-range';
      const data = { formats: { [channel]: payload, 'text/plain': 'fallback' } };
      editor.commands.run(PasteDocClipboardCommand, {
        data: { formats: { [channel]: payload.replace('#abcdef', 'invalid') } },
      });
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(before);
      editor.commands.run(PasteDocClipboardCommand, { data });
      const after = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      expect(after[1].content[1].content.slice(1)).toMatchObject([
        { content: [{ content: [{ text: '15' }] }] },
        { content: [{ content: [{ text: 'A\tB' }] }] },
      ]);
      expect(after[1].attrs).toMatchObject({
        cellFills: { data: ['#abcdef'], indices: [0, 0, 1, 1], indptr: [1] },
        cellVerticalAlignments: { data: ['bottom'], indices: [0, 0, 1, 1], indptr: [1] },
      });
      editor.commands.run(UndoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(before);
      editor.commands.run(RedoDocCommand, undefined);
      expect(editor.queries.run(ReadDocDocumentQuery, undefined).document).toEqual(after);
      editor.commands.run(PasteDocClipboardCommand, { data, plainText: true });
      const plain = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      expect(plain[1].content[1].content[1]).toMatchObject({ content: [{ content: [{ text: 'fallback' }] }] });
      expect(plain[1].attrs).toEqual(after[1].attrs);
      editor.commands.run(PasteDocClipboardCommand, {
        data: { formats: { [channel]: '{', 'text/plain': 'safe fallback' } },
      });
      const fallback = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      expect(fallback[1].content[1].content[1]).toMatchObject({ content: [{ content: [{ text: 'safe fallback' }] }] });
      expect(fallback[1].attrs).toEqual(after[1].attrs);
    } finally {
      editor.destroy();
    }
  });

  it('formats both table and text targets and pastes a structured table region back into the Doc model', () => {
    const editor = createHeadlessDocEditor({
      documentState: { document: [paragraph('before'), table(), paragraph('after')] },
    });
    try {
      editor.commands.run(UpdateDocSelectionGestureCommand, {
        anchor: docTextPoint(position(0, 2)),
        head: cell(1, 1),
        mode: DocSelectionUpdateMode.Replace,
      });
      editor.commands.run(SetDocBoldCommand, { bold: true });
      const after = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      expect(after[0].content[1].attrs['textStyle'].bold).toBe(true);
      expect(after[1].content[0].content[0].content[0].content[0].attrs['textStyle'].bold).toBe(true);
      expect(after[1].content[0].content[2].content[0].content[0].attrs['textStyle']).toBeUndefined();
      editor.commands.run(UpdateDocSelectionGestureCommand, {
        anchor: cell(0, 0),
        head: cell(1, 1),
        mode: DocSelectionUpdateMode.Replace,
      });
      const capture = editor.queries.run(ReadDocClipboardSelectionQuery, undefined)!;
      editor.commands.run(UpdateDocSelectionGestureCommand, {
        anchor: cell(1, 1),
        head: cell(1, 1),
        mode: DocSelectionUpdateMode.Replace,
      });
      editor.commands.run(PasteDocClipboardCommand, { data: capture.data });
      const pasted = editor.queries.run(ReadDocDocumentQuery, undefined).document;
      expect(Reflect.get(pasted[1].content[1].content[1].content[0].content[0], 'text')).toBe('A1');
      expect(Reflect.get(pasted[1].content[2].content[2].content[0].content[0], 'text')).toBe('B2');
    } finally {
      editor.destroy();
    }
  });
});
