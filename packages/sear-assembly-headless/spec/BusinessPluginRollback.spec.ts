/** @jest-environment node */

import { BasePlugin } from '@searsuite/sear-assembly-base';
import { BoardPlugin } from '@searsuite/sear-assembly-board';
import { SheetPlugin } from '@searsuite/sear-assembly-commands';
import { DocPlugin } from '@searsuite/sear-assembly-doc';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import { Injectable } from '@searsuite/sear-foundation-di';
import { createHeadlessBaseBookEditor, createHeadlessBoardEditor, createHeadlessDocEditor, createHeadlessEditor } from '../src';

test('Sheet releases resolved owners in reverse order when a query contribution fails', () => {
  const released: string[] = [];
  @Injectable()
  class First extends SheetPlugin<null> {
    public static readonly symbol: symbol = Symbol('first');
    public constructor() { super({ key: new PluginKey('Owner'), state: null }); }
    public apply(): null { return null; }
    public registerState() { return { key: this.key, state: null }; }
    public onEditorDestroy(): void { released.push('first'); }
  }
  @Injectable()
  class Second extends First {
    public static override readonly symbol: symbol = Symbol('second');
    public registerQueries(): void { throw new Error('query registration failed'); }
    public override onEditorDestroy(): void { released.push('second'); }
  }
  expect(() => createHeadlessEditor({
    sheetState: createEmptySheetDocumentState(2, 2), plugins: [First, Second],
  })).toThrow('query registration failed');
  expect(released).toEqual(['second', 'first']);
});

test('Doc releases earlier owners when a later constructor fails', () => {
  const released = jest.fn();
  @Injectable()
  class First extends DocPlugin<null> {
    public static readonly symbol: symbol = Symbol('first');
    public readonly repaint = false;
    public readonly reflow = false;
    public constructor() { super({ key: new PluginKey('Owner'), state: null }); }
    public apply(): null { return null; }
    public registerState() { return { key: this.key, state: null }; }
    public onEditorDestroy(): void { released(); }
  }
  @Injectable()
  class Second extends First {
    public static override readonly symbol: symbol = Symbol('second');
    public constructor() {
      super();
      throw new Error('constructor failed');
    }
  }
  expect(() => createHeadlessDocEditor({
    documentState: { document: [] }, plugins: [First, Second],
  })).toThrow('constructor failed');
  expect(released).toHaveBeenCalledTimes(1);
});

test('Board releases both owners when the second owner reuses the first state key', () => {
  const key = new PluginKey('Conflict');
  const released: string[] = [];
  @Injectable()
  class First extends BoardPlugin<null> {
    public static readonly symbol: symbol = Symbol('first');
    public constructor() { super({ key, state: null }); }
    public apply(): null { return null; }
    public onEditorDestroy(): void { released.push('first'); }
  }
  @Injectable()
  class Second extends First {
    public static override readonly symbol: symbol = Symbol('second');
    public override onEditorDestroy(): void { released.push('second'); }
  }
  expect(() => createHeadlessBoardEditor({
    documentState: { nodes: [] }, plugins: [First, Second],
  })).toThrow('already exists');
  expect(released).toEqual(['second', 'first']);
});

test('Base releases each owner once after rejected state registration and normal teardown', () => {
  const released: string[] = [];
  @Injectable()
  class First extends BasePlugin<null> {
    public static readonly symbol: symbol = Symbol('first');
    public constructor() { super({ key: new PluginKey('Owner'), state: null }); }
    public apply(): null { return null; }
    public onEditorDestroy(): void { released.push('first'); }
  }
  @Injectable()
  class Second extends First {
    public static override readonly symbol: symbol = Symbol('second');
    public override registerState(): never { throw new Error('state rejected'); }
    public override onEditorDestroy(): void { released.push('second'); }
  }
  expect(() => createHeadlessBaseBookEditor({
    documentState: createBaseSnapshot(), plugins: [First, Second],
  })).toThrow('state rejected');
  expect(released).toEqual(['second', 'first']);
  const book = createHeadlessBaseBookEditor({ documentState: createBaseSnapshot(), plugins: [First] });
  book.destroy();
  book.destroy();
  expect(released).toEqual(['second', 'first', 'first']);
});
