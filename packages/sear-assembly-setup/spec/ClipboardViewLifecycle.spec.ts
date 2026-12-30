import { SheetClipboard } from '@searsuite/sear-plugin-clipboard';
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
