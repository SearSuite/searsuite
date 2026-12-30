import { ClipboardPlugin } from '@searsuite/sear-render-input';
import { SheetClipboard, SheetClipboardCutSession } from '@searsuite/sear-plugin-clipboard';
import { HandleDocumentInputCommand, SheetFormulaBarObservation } from '@searsuite/sear-plugin-cell-editor';
import { SelectRangeCommand } from '@searsuite/sear-plugin-selection';
import { Platform } from '@searsuite/sear-foundation-platform';
import { createSheetEditorHarness } from './support/SheetEditorHarness';

it('ignores clipboard read completion after its visual session has been destroyed', async () => {
  const { editor, container, keyboard } = createSheetEditorHarness();
  let complete!: (payload: { plainText: string }) => void;
  const pending = new Promise<{ plainText: string }>((resolve) => {
    complete = resolve;
  });
  jest.spyOn(container.resolve<SheetClipboard>(SheetClipboard.symbol), 'read').mockReturnValue(pending);
  const warn = jest.spyOn(container.resolve<Platform>(Platform.symbol), 'warn').mockImplementation(() => {});
  expect(keyboard.dispatch({ key: 'v', ctrlKey: true })).toBe(true);
  editor.destroy();
  complete({ plainText: 'late' });
  await pending;
  await Promise.resolve();
  expect(warn).not.toHaveBeenCalled();
});

it('does not paste a pending grid read into a newly focused cell editor', async () => {
  const { editor, container, keyboard } = createSheetEditorHarness();
  try {
    let complete!: (payload: { plainText: string }) => void;
    const pending = new Promise<{ plainText: string }>((resolve) => { complete = resolve; });
    const read = jest.spyOn(container.resolve<SheetClipboard>(SheetClipboard.symbol), 'read').mockReturnValue(pending);
    editor.commands.run(SelectRangeCommand, { anchor: [0, 0], focus: [0, 0] });
    expect(keyboard.dispatch({ key: 'v', ctrlKey: true })).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    editor.commands.run(HandleDocumentInputCommand, { kind: 'text', text: 'current' });
    complete({ plainText: 'late' });
    await pending;
    await Promise.resolve();
    expect(editor.observations.getSnapshot(SheetFormulaBarObservation).text).toBe('current');
  } finally {
    editor.destroy();
  }
});

it('releases pending cut intent on transport failure and when an edit takes focus', async () => {
  const { editor, container } = createSheetEditorHarness();
  try {
    const plugin = container.resolve<ClipboardPlugin>(ClipboardPlugin.symbol);
    const transport = container.resolve<SheetClipboard>(SheetClipboard.symbol);
    const session = container.resolve<SheetClipboardCutSession>(SheetClipboardCutSession.symbol);
    const warn = jest.spyOn(container.resolve<Platform>(Platform.symbol), 'warn').mockImplementation(() => {});
    editor.commands.run(SelectRangeCommand, { anchor: [0, 0], focus: [0, 0] });
    const write = jest.spyOn(transport, 'write').mockImplementationOnce(() => { throw new Error('denied'); });
    expect(plugin.invoke('cut')).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('Clipboard capture failed.', expect.any(Error));
    expect(session.getPending()).toBeNull();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    write.mockReturnValueOnce(pending);
    expect(plugin.invoke('cut')).toBe(true);
    expect(session.getPending()).not.toBeNull();
    editor.commands.run(HandleDocumentInputCommand, { kind: 'text', text: 'current' });
    finish();
    await pending;
    await Promise.resolve();
    expect(session.getPending()).toBeNull();
    expect(editor.observations.getSnapshot(SheetFormulaBarObservation).text).toBe('current');
  } finally {
    editor.destroy();
  }
});

it('reports explicit paste errors to the invoking control while its scope still owns clipboard input', async () => {
  const { editor, container } = createSheetEditorHarness();
  try {
    const plugin = container.resolve<ClipboardPlugin>(ClipboardPlugin.symbol);
    const transport = container.resolve<SheetClipboard>(SheetClipboard.symbol);
    const onError = jest.fn();
    const denied = new Error('denied');
    const read = jest.spyOn(transport, 'read').mockRejectedValue(denied);
    expect(plugin.invoke('paste', { onError })).toBe(true);
    await Promise.resolve();
    expect(onError).toHaveBeenCalledWith(denied);
    expect(plugin.invoke('paste', { onError })).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    editor.commands.run(SelectRangeCommand, { anchor: [1, 0], focus: [1, 0] });
    editor.commands.run(HandleDocumentInputCommand, { kind: 'text', text: 'current' });
    await Promise.resolve();
    expect(onError).toHaveBeenCalledTimes(1);
  } finally {
    editor.destroy();
  }
});
