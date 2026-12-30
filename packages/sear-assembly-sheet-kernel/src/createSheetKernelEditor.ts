import { type SheetEditor } from '@searsuite/sear-assembly-commands';
import { assembleKernel } from '@searsuite/sear-assembly-plugin';
import { prepareSheetKernel } from './SheetKernelAssembly';
import { type SheetKernelConfiguration } from './SheetKernelContracts';

/** Creates an isolated Sheet business editor without presentation services. */
export function createSheetKernelEditor(options: SheetKernelConfiguration): SheetEditor {
  return assembleKernel((container, lifecycle) => prepareSheetKernel(container, lifecycle, options), options.onCreated);
}
