/**
 * Independent Base kernel composition for all presentation hosts.
 * @packageDocumentation
 */

export { BaseCommandBus } from '@searsuite/sear-assembly-commands';
export { BaseKernel } from './BaseKernel';
export {
  createBaseKernelEditor,
  prepareBaseKernel,
  type BaseEditor,
  type BaseKernelConfiguration,
} from './createBaseKernelEditor';
export type { EditorCollaborationChannel } from '@searsuite/sear-assembly-editor-kernel';

export { BaseFormulaPlugin } from './BaseFormulaPlugin';
export { createBaseFormulaFunctionPlugin } from './createBaseFormulaFunctionPlugin';

export { createBaseFieldPlugin, type BaseFieldDefinition } from '@searsuite/sear-assembly-base';
