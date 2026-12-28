/**
 * Independent Board kernel composition for all presentation hosts.
 * @packageDocumentation
 */

export { BoardCommandBus } from '@searsuite/sear-assembly-commands';
export { BoardKernel } from './BoardKernel';
export {
  createBoardKernelEditor,
  prepareBoardKernel,
  type BoardEditor,
  type BoardKernelConfiguration,
} from './createBoardKernelEditor';
export type { EditorCollaborationChannel } from '@searsuite/sear-assembly-editor-kernel';
