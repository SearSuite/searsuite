/** @jest-environment node */
import { SheetRuntimeCapability, type SheetEditor } from '@searsuite/sear-assembly-commands';
import { createSheetKernelEditor } from '@searsuite/sear-assembly-sheet-kernel';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import {
  ActivateWorkbookSheetCommand,
  type WorkbookSheetClientFactoryInput,
  type WorkbookSheetSessionStateCaptureInput,
  type WorkbookSheetStateCaptureInput,
} from '@searsuite/sear-assembly-workbook-kernel';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { createWorkbookDocumentState } from '@searsuite/sear-domain-workbook';
import type { Container } from '@searsuite/sear-foundation-di';
import { XmlXPathAdapter } from '@searsuite/sear-foundation-platform';
import {
  createHeadlessBaseBookEditor, createHeadlessBoardEditor, createHeadlessDocEditor,
  createHeadlessEditor, createHeadlessWorkbookEditor,
} from '../src';

class Host {
  #created: unknown[] = [];
  onCreated(editor: unknown) { this.#created.push(editor); }
  get created() { return this.#created; }
}

it('keeps class-based assembly hooks on Doc, Board and Base', () => {
  const doc = new class extends Host { readonly documentState = { document: [] }; }();
  const board = new class extends Host { readonly documentState = { nodes: [] }; }();
  const base = new class extends Host { readonly documentState = createBaseSnapshot(); }();
  const editors = [createHeadlessDocEditor(doc), createHeadlessBoardEditor(board), createHeadlessBaseBookEditor(base)];
  try {
    [doc, board, base].forEach((host, index) => {
      expect(host.created).toHaveLength(1);
      expect(host.created[0]).toBe(editors[index]);
    });
  } finally {
    editors.forEach((editor) => editor.destroy());
  }
});

it('runs the original Sheet service hook, creation method and clock with their host as receiver', () => {
  const select = jest.fn();
  class SheetHost extends Host {
    readonly sheetState = createEmptySheetDocumentState(3, 3);
    #tick = 1000;
    #xpath: XmlXPathAdapter = { evaluate: () => ({ values: ['custom'] }) };
    get currentDateTime() {
      select();
      return this.read;
    }
    read() { return this.#tick++; }
    registerSheetServices(container: Container) { container.registerInstance(XmlXPathAdapter.symbol, this.#xpath); }
  }
  const host = new SheetHost();
  const editor = createHeadlessEditor(host);
  try {
    expect(editor.services.require(SheetRuntimeCapability.Formula).xmlXPath.evaluate('<a/>', '/a').values).toEqual(['custom']);
    expect(host.created[0]).toBe(editor);
    const platform = editor.services.require(SheetRuntimeCapability.Platform);
    expect(platform.currentDateTime()).toBe(1000);
    expect(platform.currentDateTime()).toBe(1001);
    expect(select).toHaveBeenCalledTimes(1);
  } finally {
    editor.destroy();
  }
});

it('keeps the same workbook host for the custom factory, capture callbacks and clock across remounts', () => {
  class WorkbookHost extends Host {
    readonly documentState = createWorkbookDocumentState({
      id: 'host',
      sheets: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      sheetStates: { a: createEmptySheetDocumentState(2, 2), b: createEmptySheetDocumentState(2, 2) },
    });
    #time = 42;
    #events: string[] = [];
    get events() { return this.#events; }
    currentDateTime() { return this.#time; }
    sheetClientFactory({ sheetId, configuration }: WorkbookSheetClientFactoryInput): SheetEditor {
      this.#events.push('mount ' + sheetId);
      return createSheetKernelEditor(configuration);
    }
    captureSheetState({ sheetId, sheetState }: WorkbookSheetStateCaptureInput) {
      this.#events.push('state ' + sheetId);
      return sheetState;
    }
    captureSheetSessionState({ sheetId, sessionState }: WorkbookSheetSessionStateCaptureInput) {
      this.#events.push('session ' + sheetId);
      return sessionState;
    }
  }
  const host = new WorkbookHost();
  const editor = createHeadlessWorkbookEditor(host);
  try {
    editor.commands.run(ActivateWorkbookSheetCommand, { sheetId: 'b' });
    expect(host.events.filter((event) => event.startsWith('mount'))).toEqual(['mount a', 'mount b']);
    expect(host.events).toEqual(expect.arrayContaining(['state a', 'session a']));
    expect(editor.sheets.getActiveEditor().services.require(SheetRuntimeCapability.Platform).currentDateTime()).toBe(42);
    expect(host.created[0]).toBe(editor);
  } finally {
    editor.destroy();
  }
});
