/** @jest-environment node */
import { createEmptySheetDocumentState } from '@searsuite/sear-assembly-sheet-state';
import { createBaseSnapshot } from '@searsuite/sear-domain-base';
import {
  createHeadlessBaseBookEditor,
  createHeadlessBoardEditor,
  createHeadlessDocEditor,
  createHeadlessEditor,
} from '../src';

test('all four Node kernels initialize and tear down without loading a presentation or native input', () => {
  expect(typeof document).toBe('undefined');
  const editors = [
    createHeadlessEditor({ sheetState: createEmptySheetDocumentState(2, 2) }),
    createHeadlessDocEditor({ documentState: { document: [] } }),
    createHeadlessBoardEditor({ documentState: { nodes: [] } }),
    createHeadlessBaseBookEditor({ documentState: createBaseSnapshot() }),
  ];
  try {
    for (const editor of editors) {
      expect(editor.commands.getRegisteredCommandIds().filter((id) => id.startsWith('presentation.'))).toEqual([]);
    }
  } finally {
    for (const editor of editors) editor.destroy();
  }
  const loaded = Object.keys(require.cache).map((file) => file.replace(/\\/g, '/'));
  expect(loaded.some((file) => file.includes('/sear-assembly-headless/src/'))).toBe(true);
  const visual = /\/packages\/sear-(?:render(?:-[^/]+)?|browser-adapters|assembly-(?:core|setup))\//;
  expect(loaded.filter((file) => visual.test(file))).toEqual([]);
});
