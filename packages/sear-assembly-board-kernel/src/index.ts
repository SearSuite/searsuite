/**
 * Independent Board kernel composition for all presentation hosts.
 * @packageDocumentation
 */

export { BoardCommandBus } from './BoardCommandBus';
export { BoardKernel } from './BoardKernel';
export {
  createBoardKernelEditor,
  prepareBoardKernel,
  type BoardEditor,
  type BoardKernelConfiguration,
} from './createBoardKernelEditor';
