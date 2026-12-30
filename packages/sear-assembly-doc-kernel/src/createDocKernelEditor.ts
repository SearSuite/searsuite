import { assembleKernel } from '@searsuite/sear-assembly-plugin';
import { prepareDocKernel } from './DocKernelAssembly';
import { type DocEditor, type DocKernelConfiguration } from './DocKernelContracts';

/** Creates an independent document editor with no scene, text shaper or native input. */
export function createDocKernelEditor(options: DocKernelConfiguration): DocEditor {
  return assembleKernel((container, lifecycle) => prepareDocKernel(container, lifecycle, options), options.onCreated);
}
