/** @jest-environment node */
import { paraText, stringToRichDoc } from '@searsuite/sear-domain-doc';
import { DocEditModel, createDocEditStyleRegistry } from '../src';
import { DocEditingStatePlugin } from '../src/input/DocEditingStatePlugin';

describe('DocEditModel without presentation', () => {
  it('combines typing styles in one run and undoes them with the insertion', () => {
    const model = new DocEditModel(stringToRichDoc('a'));
    model.setInlineStyle({ attrs: { bold: true, italic: true } });
    model.handleInput({ type: 'insertText', text: 'Z' });
    expect(model.getDocument().map(paraText)).toEqual(['aZ']);
    expect(model.getDocument()[0]!.content?.[1]).toMatchObject({
      text: 'Z', attrs: { textStyle: { bold: true, italic: true } },
    });
    model.handleInput({ type: 'keyDown', key: 'z', ctrlKey: true });
    expect(model.getDocument().map(paraText)).toEqual(['a']);
    model.dispose();
  });

  it('replaces a selection with multiline text in one transaction and restores the suffix on undo and redo', () => {
    const model = new DocEditModel(stringToRichDoc('before OLD after'));
    const selection = { anchor: { path: [0, 0], offset: 7 }, head: { path: [0, 0], offset: 10 } };
    model.setSelection(selection);
    const apply = jest.spyOn(DocEditingStatePlugin.prototype, 'apply');
    try {
      model.handleInput({ type: 'insertText', text: 'a\r\n\nb\n' });
      expect(apply).toHaveBeenCalledTimes(1);
      expect(model.getDocument().map(paraText)).toEqual(['before a', '', 'b', ' after']);
      expect(model.getSelection().head).toMatchObject({ path: [3, 0], offset: 0 });
      model.handleInput({ type: 'keyDown', key: 'z', ctrlKey: true });
      expect(model.getDocument().map(paraText)).toEqual(['before OLD after']);
      expect(model.getSelection()).toEqual(selection);
      model.handleInput({ type: 'keyDown', key: 'z', ctrlKey: true, shiftKey: true });
      expect(model.getDocument().map(paraText)).toEqual(['before a', '', 'b', ' after']);
    } finally {
      apply.mockRestore();
      model.dispose();
    }
  });

  it('owns multiline input and OT undo/redo without a renderer', () => {
    const model = new DocEditModel(stringToRichDoc('seed'));
    model.handleInput({ type: 'insertText', text: '\n中文😀' });
    expect(model.getDocument().map(paraText).join('\n')).toBe('seed\n中文😀');
    model.handleInput({ type: 'keyDown', key: 'z', ctrlKey: true });
    expect(model.getDocument().map(paraText).join('\n')).toBe('seed');
    model.handleInput({ type: 'keyDown', key: 'z', ctrlKey: true, shiftKey: true });
    expect(model.getDocument().map(paraText).join('\n')).toBe('seed\n中文😀');
    model.dispose();
  });

  it('toggles an extension style and projects its typography through the registered contribution', () => {
    const styles = createDocEditStyleRegistry();
    styles.register({
      key: 'text.custom',
      read: ({ attrs }) => attrs['custom'] === true ? { custom: true } : undefined,
      mutations: [{
        styleKey: 'custom',
        toggleShortcut: { key: 'k' },
        acceptsTypographyValue: (value) => typeof value === 'boolean',
        apply: ({ attrs, value }) => ({ ...attrs, custom: value === true }),
      }],
    });
    const model = new DocEditModel(stringToRichDoc('test'), undefined, undefined, styles);
    model.setSelection({ anchor: { path: [0, 0], offset: 0 }, head: { path: [0, 0], offset: 4 } });
    model.handleInput({ type: 'keyDown', key: 'k', ctrlKey: true });
    expect(model.getDocument()[0].content[0].attrs?.['custom']).toBe(true);
    model.handleInput({ type: 'keyDown', key: 'k', ctrlKey: true });
    expect(model.getDocument()[0].content[0].attrs?.['custom']).toBe(false);
    expect(styles.readTypography({ custom: true, unsupported: true })).toEqual({ custom: true });
    model.dispose();
  });

  it('detaches retained snapshots and guards all document mutations', () => {
    let writing = true;
    const model = new DocEditModel(stringToRichDoc('original'), () => {
      if (!writing) throw new Error('command required');
    });
    const snapshot = model.getDocument();
    snapshot[0]!.content = [];
    expect(model.getDocument().map(paraText).join('\n')).toBe('original');
    writing = false;
    expect(() => model.handleInput({ type: 'insertText', text: 'x' })).toThrow('command required');
    expect(() => model.setSelection(model.getSelection())).toThrow('command required');
    expect(() => model.cancel()).toThrow('command required');
    writing = true;
    model.dispose();
  });
});

it('keeps a semantic heading in a cell draft through an inline break and history replay', () => {
  const model = new DocEditModel(stringToRichDoc('Title'));
  try {
    model.handleInput({ type: 'keyDown', key: '2', ctrlKey: true, altKey: true });
    expect(model.getDocument()[0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
    model.handleInput({ type: 'keyDown', key: 'Enter', altKey: true });
    expect(model.getDocument()).toHaveLength(1);
    expect(model.getDocument()[0].content.map((node) => node.type)).toContain('softBreak');
    model.handleInput({ type: 'keyDown', key: 'z', ctrlKey: true });
    expect(model.getDocument()[0].type).toBe('heading');
    model.handleInput({ type: 'keyDown', key: 'z', ctrlKey: true });
    expect(model.getDocument()[0].type).toBe('paragraph');
  } finally { model.dispose(); }
});

it('BUG-1502 forward deletion past the document end preserves the last character', () => {
  const model = new DocEditModel(stringToRichDoc('abc'));
  try {
    model.handleInput({ type:'deleteContent', direction:'forward' });
    expect(model.getDocument().map(paraText)).toEqual(['abc']);
    expect(model.getSelection().head.offset).toBe(3);
  } finally { model.dispose(); }
});
it('BUG-1503 forward deletion records the original cursor for undo and repeat', () => {
  const model = new DocEditModel(stringToRichDoc('ABC'));
  try {
    const head = { path:[0,0], offset:0 };
    model.setSelection({ anchor:head, head });
    model.handleInput({ type:'deleteContent', direction:'forward' });
    expect(model.getDocument().map(paraText)).toEqual(['BC']);
    model.handleInput({ type:'keyDown', key:'z', ctrlKey:true });
    expect(model.getSelection().head.offset).toBe(0);
    model.handleInput({ type:'deleteContent', direction:'forward' });
    expect(model.getDocument().map(paraText)).toEqual(['BC']);
  } finally { model.dispose(); }
});
