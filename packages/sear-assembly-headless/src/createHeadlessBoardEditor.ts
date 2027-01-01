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
  const { onCreated } = options;
  return createBoardKernelEditor({
    documentState: options.documentState,
    ...(options.sessionState && { sessionState: options.sessionState }),
    ...(options.plugins && { plugins: options.plugins }),
    ...(options.collaboration && { collaboration: options.collaboration }),
    ...(onCreated && { onCreated: onCreated.bind(options) }),
    ...(options.resourceReader && { resourceReader: options.resourceReader }),
    adapters: { platform: NodePlatform },
  });
}
