import {
  createBoardKernelEditor,
  type BoardEditor,
  type BoardKernelConfiguration,
} from '@searsuite/sear-assembly-board-kernel';
import { NodePlatform } from '@searsuite/sear-node-adapters';

export type HeadlessBoardEditor = BoardEditor;
export type HeadlessBoardEditorOptions = Omit<BoardKernelConfiguration, 'adapters'>;

/** Shares Board business composition without allocating render or input services. */
export function createHeadlessBoardEditor(options: HeadlessBoardEditorOptions): HeadlessBoardEditor {
  return createBoardKernelEditor({ ...options, adapters: { platform: NodePlatform } });
}
